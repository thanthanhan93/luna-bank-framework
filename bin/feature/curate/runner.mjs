// Curate role runner: spawns `claude -p --bare` on 9router with the role's agent passed inline and path-scoped tools.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../infra/roots.mjs';
import { bgEnv, readJson } from '../../infra/util.mjs';
import { unitsFile } from '../../entity/run.mjs';
import { stubTranscript } from '../../entity/stub.mjs';
import { FRAMEWORK_SKILLS_DIR } from '../../entity/skill.mjs';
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

// Transcript files of batch k's units, from the `transcript:` line of each unit's stub: the only files outside the bank an extractor may Read. An unreadable stub and non-file values (`?`, `opencode ...`) give none for that unit.
export function batchTranscripts({ runDir, bank, project, k }) {
  let R;
  try { R = readJson(unitsFile(runDir)); } catch { return []; }
  const out = [];
  for (const i of R.batches?.[k - 1] ?? []) {
    const stub = R.units[i]?.stub;
    if (!stub) continue;
    let f = '';
    try { f = stubTranscript(readFileSync(join(bank, 'work', project, 'log', stub), 'utf8')).path; } catch {}
    if (f.startsWith('/')) out.push(f);
  }
  return out;
}

// `reads`: extra files the role may Read besides the bank (extractor transcripts). Prompt must stay argv[1] and `--bare` argv[2].
export function runnerArgv({ role, runDir, bank, prompt, reads = [] }) {
  const r = ROLES[role];
  return ['-p', prompt, '--bare', '--setting-sources', '', '--agents', agentsJson(role), '--agent', r.agent,
    '--model', r.model, '--output-format', 'json', '--max-budget-usd', String(r.budgetUsd),
    '--permission-mode', 'dontAsk', '--tools', 'Read,Edit,Write', '--disallowedTools', 'Bash',
    '--allowedTools', scope('Read', bank), ...reads.map(f => `Read(//${realOrSelf(f)})`),
    ...(role === 'drafter' ? [scope('Read', FRAMEWORK_SKILLS_DIR)] : []),
    scope('Edit', runDir), scope('Write', runDir),
    ...(r.effort ? ['--effort', r.effort] : [])];
}

// 9router vars map to the Anthropic ones; unset or empty source omits the key (spawn would stringify undefined), an inherited ANTHROPIC_API_KEY is dropped, and 9router maps role aliases to provider models via config defaults.
export function runnerEnv(env = process.env) {
  const { ANTHROPIC_BASE_URL: _u, ANTHROPIC_API_KEY: _k, ...rest } = bgEnv(env);
  return {
    ...rest,
    ...(env.NINEROUTER_URL && {
      ANTHROPIC_BASE_URL: env.NINEROUTER_URL,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: cfg('paths.router_haiku_model', env),
      ANTHROPIC_DEFAULT_SONNET_MODEL: cfg('paths.router_sonnet_model', env),
      ANTHROPIC_DEFAULT_OPUS_MODEL: cfg('paths.router_opus_model', env),
    }),
    ...(env.NINEROUTER_KEY && { ANTHROPIC_API_KEY: env.NINEROUTER_KEY }),
  };
}

// stdout of `--output-format json` is an array of events; the entry with type 'result' carries the outcome.
export function parseResult(stdout) {
  let j;
  try { j = JSON.parse(stdout); } catch { return { ok: false, error: 'no result entry' }; }
  const e = Array.isArray(j) ? j.find(x => x?.type === 'result') : (j?.type === 'result' ? j : null); // this claude version prints one object, the plan expects an array: take both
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
  let j;
  try { j = JSON.parse(stdout); } catch { return ''; }
  const e = Array.isArray(j) ? j.find(x => x?.type === 'result') : (j?.type === 'result' ? j : null);
  return typeof e?.result === 'string' ? e.result : '';
}

const tail = (s, n = 500) => s.length > n ? s.slice(-n) : s;

export function runRole({ role, runDir, bank = join(runDir, '..'), prompt, reads, timeoutMs = ROLES[role].timeoutMs, graceMs = cfg('timeouts.curate_kill_grace_ms'), saveTo, out: expectedOut, spawnImpl = spawn }) {
  return new Promise(resolve => {
    let out = '', err = '', timedOut = false, done = false, timer, killTimer;
    const t0 = Date.now();
    const save = () => { if (saveTo) try { writeFileSync(saveTo, out); } catch {} }; // raw stdout for debugging; a failure never changes the result
    const fin = v => { if (!done) { done = true; clearTimeout(timer); clearTimeout(killTimer); resolve(v); } };
    const signal = sig => { try { process.kill(-c.pid, sig); } catch { try { c.kill(sig); } catch {} } };
    let c;
    try {
      // detached: own process group, so the timeout can SIGKILL the whole tree (-pid)
      c = spawnImpl('claude', runnerArgv({ role, runDir, bank, prompt, reads }), { cwd: runDir, env: runnerEnv(), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (e) { return fin({ ok: false, code: null, error: e.message }); }
    // SIGINT first: the CLI prints its result entry (with total_cost_usd) before exiting. The group is SIGKILLed on close or at the grace end, whichever comes first, so a child that ignores the interrupt (MCP server, tool child) never outlives the call.
    timer = setTimeout(() => {
      timedOut = true;
      signal('SIGINT');
      killTimer = setTimeout(() => signal('SIGKILL'), graceMs);
    }, timeoutMs);
    c.stdout.on('data', d => { out += d; });
    c.stderr.on('data', d => { err = tail(err + d); });
    c.on('error', e => fin({ ok: false, code: null, error: e.message }));
    c.on('close', code => {
      save();
      if (timedOut) {
        signal('SIGKILL');
        const p = parseResult(out);
        return fin({ ok: false, code, error: 'timeout', ...(p.costUsd !== undefined && { costUsd: p.costUsd }) });
      }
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
          if (st.mtimeMs < t0) {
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
