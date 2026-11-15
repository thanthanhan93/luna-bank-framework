// Curate role runner: spawns `claude -p --bare` on 9router with the role's agent passed inline and path-scoped tools.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../infra/roots.mjs';
import { bgEnv } from '../../infra/util.mjs';
import { FRAMEWORK_SKILLS_DIR } from '../../entity/skill.mjs';
import { stuckError } from '../../entity/run-state.mjs';
import { cfg } from '../../infra/config.mjs';
import { realOrSelf } from '../../infra/fs.mjs';
import { parse } from '../../infra/frontmatter.mjs';
import { cleanJson } from './repair.mjs';

// Model aliases equal each agent file's frontmatter `model:` (runner.test.mjs asserts it); `effort` is not in frontmatter and goes to `--effort`. Caps are tuned later from `costUsd` in status.json.
export const ROLES = {
  extractor: { agent: 'curate-extractor', model: 'haiku', effort: 'low', budgetUsd: 5, timeoutMs: cfg('timeouts.curate_extractor_ms') },
  writer: { agent: 'curate-writer', model: 'sonnet', effort: 'low', budgetUsd: 5, timeoutMs: cfg('timeouts.curate_writer_ms') },
  drafter: { agent: 'curate-drafter', model: 'sonnet', budgetUsd: 5, timeoutMs: cfg('timeouts.curate_drafter_ms') },
};

const AGENT_DIR = join(ROOT, 'agent-skills', 'user-invoked', 'curate', 'agents');
const list = v => (Array.isArray(v) ? v : String(v ?? '').split(',')).map(s => s.trim()).filter(Boolean);

// `--bare` offers only Bash, Edit and Read, no Write tool (claude 2.1.318, live probe 2026-11-08). Edit with an empty old_string creates a file, so Edit stands in for Write; `--allowedTools` under dontAsk confines it to the run dir.
export const BARE_NOTE = 'Runner note: this run has no Write tool. To write a file, call Edit with old_string "" and the full content as new_string. Edit is allowed only under the run directory.';

// JSON for `--agents`: the role's agent file as an inline definition (`--bare` does not load ~/.claude/agents) plus BARE_NOTE. Bash is always disallowed; Edit is never disallowed (it replaces Write). `file` overrides the agent file (test seam).
export function agentsJson(role, file = join(AGENT_DIR, `${ROLES[role].agent}.md`)) {
  const r = ROLES[role];
  const { fm, body } = parse(readFileSync(file, 'utf8'));
  const def = { description: fm?.description ?? '', prompt: `${body.trim()}\n\n${BARE_NOTE}`, model: r.model };
  if (fm?.tools) def.tools = list(fm.tools);
  def.disallowedTools = [...new Set([...list(fm?.disallowedTools).filter(t => t !== 'Edit'), 'Bash'])];
  return JSON.stringify({ [r.agent]: def });
}

// `//abs` form from realpath: plain `$R/**` is denied when a parent is a symlink (macOS /var).
const scope = (tool, p) => `${tool}(//${realOrSelf(p)}/**)`;

// Prompt must stay argv[1] and `--bare` argv[2].
export function runnerArgv({ role, runDir, bank, prompt }) {
  const r = ROLES[role];
  return ['-p', prompt, '--bare', '--setting-sources', '', '--agents', agentsJson(role), '--agent', r.agent,
    '--model', r.model, '--output-format', 'stream-json', '--verbose', '--max-budget-usd', String(r.budgetUsd),
    '--permission-mode', 'dontAsk', '--tools', 'Read,Edit,Write', '--disallowedTools', 'Bash',
    '--allowedTools', scope('Read', bank),
    ...(role === 'drafter' ? [scope('Read', FRAMEWORK_SKILLS_DIR)] : []),
    scope('Edit', runDir), scope('Write', runDir),
    ...(r.effort ? ['--effort', r.effort] : [])];
}

// 9router vars map to the Anthropic ones; unset or empty source omits the key (spawn would stringify undefined), an inherited ANTHROPIC_API_KEY is dropped, and 9router maps role aliases to provider models via config defaults.
export function runnerEnv(env = process.env) {
  const { ANTHROPIC_BASE_URL: _u, ANTHROPIC_API_KEY: _k, ...rest } = bgEnv(env);
  return {
    ...rest,
    CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS: String(cfg('timeouts.curate_stream_idle_ms', env)), // a stream that goes silent after the headers is aborted and re-sent after this
    API_TIMEOUT_MS: String(cfg('timeouts.curate_api_timeout_ms', env)), // a request the router never answers is re-sent after this, not after the CLI's 10 min default
    ...(env.NINEROUTER_URL && {
      ANTHROPIC_BASE_URL: env.NINEROUTER_URL,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: cfg('paths.router_haiku_model', env),
      ANTHROPIC_DEFAULT_SONNET_MODEL: cfg('paths.router_sonnet_model', env),
      ANTHROPIC_DEFAULT_OPUS_MODEL: cfg('paths.router_opus_model', env),
    }),
    ...(env.NINEROUTER_KEY && { ANTHROPIC_API_KEY: env.NINEROUTER_KEY }),
  };
}

// The 'result' event of stdout: `--output-format stream-json` prints one event per line; a JSON array or a single object (`--output-format json`) is read too.
const resultEntry = stdout => {
  const s = String(stdout).trim();
  try { const j = JSON.parse(s); return (Array.isArray(j) ? j.find(x => x?.type === 'result') : (j?.type === 'result' ? j : null)) ?? null; } catch {}
  for (const l of s.split('\n').reverse()) { try { const e = JSON.parse(l); if (e?.type === 'result') return e; } catch {} }
  return null;
};

export function parseResult(stdout) {
  const e = resultEntry(stdout);
  if (!e) return { ok: false, error: 'no result entry' };
  const res = { ok: true };
  if (typeof e.total_cost_usd === 'number') res.costUsd = e.total_cost_usd;
  if (e.is_error === true || (typeof e.subtype === 'string' && e.subtype.startsWith('error'))) {
    res.ok = false;
    // a subtype like 'success' next to is_error:true says nothing; the real reason is the result text
    const text = typeof e.result === 'string' ? e.result.trim() : '';
    res.error = typeof e.subtype === 'string' && e.subtype.startsWith('error') ? e.subtype : `is_error${text ? `: ${text.slice(0, 200)}` : ''}`;
  }
  return res;
}

export function resultText(stdout) {
  const e = resultEntry(stdout);
  return typeof e?.result === 'string' ? e.result : '';
}

const tail = (s, n = 500) => s.length > n ? s.slice(-n) : s;

// Stream watcher: feed() takes stdout chunks; returns the stuck message once `limit` tool calls in a row fail with the same tool and input (a model repeating a garbled Read path never recovers), else null.
export function stuckWatch(limit = cfg('context.curate_stuck_turns')) {
  const uses = new Map();
  let buf = '', last = null, n = 0;
  return chunk => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const l of lines) {
      let e; try { e = JSON.parse(l); } catch { continue; }
      const content = Array.isArray(e?.message?.content) ? e.message.content : [];
      for (const b of content) {
        if (b?.type === 'tool_use') uses.set(b.id, `${b.name} ${JSON.stringify(b.input)}`);
        if (b?.type !== 'tool_result') continue;
        const key = b.is_error ? uses.get(b.tool_use_id) : null;
        n = key && key === last ? n + 1 : (key ? 1 : 0);
        last = key;
        if (n >= limit) return stuckError(n, key.slice(0, 200));
      }
    }
    return null;
  };
}

export function runRole({ role, runDir, bank = join(runDir, '..'), prompt, timeoutMs = ROLES[role].timeoutMs, saveTo, out: expectedOut, fresh = true, spawnImpl = spawn }) {
  return new Promise(resolve => {
    let out = '', err = '', timedOut = false, stuck = null, done = false, timer;
    const watch = stuckWatch();
    const t0 = Date.now();
    const save = () => { if (saveTo) try { writeFileSync(saveTo, out); } catch {} }; // raw stdout for debugging; a failure never changes the result
    const fin = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    // the role creates files with Edit old_string "" (BARE_NOTE), which refuses an existing file: a fresh call must start without the earlier attempt's output
    if (fresh && expectedOut) try { rmSync(expectedOut, { force: true }); } catch {}
    let c;
    try {
      // detached: own process group, so the timeout can SIGKILL the whole tree (-pid)
      c = spawnImpl('claude', runnerArgv({ role, runDir, bank, prompt }), { cwd: runDir, env: runnerEnv(), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (e) { return fin({ ok: false, code: null, error: e.message }); }
    timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-c.pid, 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch {} }
    }, timeoutMs);
    c.stdout.on('data', d => {
      out += d;
      if (stuck || timedOut) return;
      stuck = watch(String(d));
      if (stuck) { clearTimeout(timer); try { process.kill(-c.pid, 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch {} } }
    });
    c.stderr.on('data', d => { err = tail(err + d); });
    c.on('error', e => fin({ ok: false, code: null, error: e.message }));
    c.on('close', code => {
      save();
      if (timedOut) return fin({ ok: false, code, error: 'timeout', costUnknown: true }); // SIGKILL: no source reports the spend, so it is unknown, not 0
      if (stuck) return fin({ ok: false, code, error: stuck, stuck: true, costUnknown: true });
      const res = { ok: code === 0, code };
      const p = parseResult(out);
      // the stdout result entry holds the real reason (subtype); stderr carries only warnings
      if (code !== 0) res.error = (!p.ok && p.error !== 'no result entry' ? p.error : tail(err.trim())) || `exit ${code}`;
      if (p.costUsd !== undefined) res.costUsd = p.costUsd;
      if (code === 0 && !p.ok) { res.ok = false; res.error = p.error; }
      if (res.ok && expectedOut) {
        let reason = 'missing';
        try {
          const st = statSync(expectedOut);
          if (fresh && st.mtimeMs < t0) { // fresh false: a retry may keep the valid output an earlier attempt wrote
            reason = 'stale';
            throw new Error();
          }
          reason = 'parse error';
          const text = readFileSync(expectedOut, 'utf8');
          try { JSON.parse(text); } catch (pe) {
            const cleaned = cleanJson(text);
            if (cleaned === null) throw pe;
            writeFileSync(expectedOut, cleaned);
          }
        } catch (e) {
          const why = reason === 'parse error' && e.message ? e.message : reason;
          const rt = resultText(out).slice(0, 200);
          res.ok = false;
          res.output = true;
          res.error = `output ${expectedOut}: ${why}; result: ${rt}`;
        }
      }
      fin(res);
    });
  });
}
