// Curate role runner: spawns `claude -p --bare` on 9router with the role's agent passed inline and path-scoped tools.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, statSync, lstatSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { ROOT } from '../../infra/roots.mjs';
import { bgEnv } from '../../infra/util.mjs';
import { spawnDetached } from '../../infra/detach.mjs';
import { FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR } from '../../entity/skill.mjs';
import { cacheRoot } from '../../entity/cache.mjs';
import { stuckError } from '../../entity/run-state.mjs';
import { cfg } from '../../infra/config.mjs';
import { realOrSelf, underDir } from '../../infra/fs.mjs';
import { parse } from '../../infra/frontmatter.mjs';
import { agySandboxProfile, sandboxed, sandboxAvailable } from '../../infra/agy-sandbox.mjs';
import { cleanJson } from './repair.mjs';

/** @typedef {'extractor' | 'writer' | 'drafter'} CurateRole */
/** @typedef {{ agent: string, model: string, effort?: string, budgetUsd: number, timeoutMs: number }} RoleSpec */

/** @type {Record<CurateRole, RoleSpec>} */
export const ROLES = {
  extractor: { agent: 'curate-extractor', model: cfg('curate.extractor_model'), effort: cfg('curate.extractor_effort') || undefined, budgetUsd: cfg('curate.extractor_budget_cents') / 100, timeoutMs: cfg('curate.agent_timeout_ms') },
  writer: { agent: 'curate-writer', model: cfg('curate.writer_model'), effort: cfg('curate.writer_effort') || undefined, budgetUsd: cfg('curate.writer_budget_cents') / 100, timeoutMs: cfg('curate.agent_timeout_ms') },
  drafter: { agent: 'curate-drafter', model: cfg('curate.drafter_model'), effort: cfg('curate.drafter_effort') || undefined, budgetUsd: cfg('curate.drafter_budget_cents') / 100, timeoutMs: cfg('curate.agent_timeout_ms') },
};

const AGENT_DIR = join(ROOT, 'prompts', 'commands', 'curate', 'agents');
const list = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map(s => s.trim()).filter(Boolean);

// `--bare` offers only Bash, Edit and Read, no Write tool (claude 2.1.318, live probe 2026-11-08). Edit with an empty old_string creates a file, so Edit stands in for Write; `--allowedTools` under dontAsk confines it to the run dir.
export const BARE_NOTE = 'Runner note: this run has no Write tool. To write a file, call Edit with old_string "" and the full content as new_string. Edit is allowed only under the run directory.';

/**
 * @param {CurateRole} role
 * @param {string} [file]
 * @returns {string}
 */
export function agentsJson(role, file = join(AGENT_DIR, `${ROLES[role].agent}.md`)) {
  const r = ROLES[role];
  const { fm, body } = parse(readFileSync(file, 'utf8'));
  const def = /** @type {{ description: unknown, prompt: string, model: string, tools?: string[], disallowedTools?: string[] }} */ ({ description: fm?.description ?? '', prompt: `${body.trim()}\n\n${BARE_NOTE}`, model: r.model });
  if (fm?.tools) def.tools = list(fm.tools);
  def.disallowedTools = [...new Set([...list(fm?.disallowedTools), 'Bash'])];
  return JSON.stringify({ [r.agent]: def });
}

// `//abs` form from realpath: plain `$R/**` is denied when a parent is a symlink (macOS /var).
/**
 * @param {string} tool
 * @param {string} p
 * @returns {string}
 */
const scope = (tool, p) => `${tool}(//${realOrSelf(p)}/**)`;

/**
 * @param {{ role: CurateRole, runDir: string, bank: string, prompt: string }} opts
 * @returns {string[]}
 */
export function claudeArgv({ role, runDir, bank, prompt }) {
  const r = ROLES[role];
  return ['-p', prompt, '--bare', '--setting-sources', '', '--agents', agentsJson(role), '--agent', r.agent,
    '--model', r.model, '--output-format', 'stream-json', '--verbose', '--max-budget-usd', String(r.budgetUsd),
    '--permission-mode', 'dontAsk', '--tools', 'Read,Edit,Write', '--disallowedTools', 'Bash',
    '--allowedTools', scope('Read', bank),
    ...(role === 'drafter' ? [scope('Read', FRAMEWORK_SKILLS_DIR), scope('Read', FRAMEWORK_COMMANDS_DIR)] : []),
    scope('Edit', runDir), scope('Write', runDir),
    ...(r.effort ? ['--effort', r.effort] : [])];
}

/** @type {Record<CurateRole, string>} */
const AGY_MODEL_KEYS = {
  extractor: 'curate.agy_extractor_model',
  writer: 'curate.agy_writer_model',
  drafter: 'curate.agy_drafter_model',
};

/**
 * @param {CurateRole} role
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ model: string, effort: string | null }}
 */
export function roleModel(role, env = process.env) {
  if (cfg('curate.backend', env) === 'agy') {
    return { model: cfg(AGY_MODEL_KEYS[role], env), effort: null };
  }
  return { model: ROLES[role].model, effort: ROLES[role].effort ?? null };
}

/**
 * @param {{ role: CurateRole, runDir: string, bank?: string, prompt: string }} opts
 * @returns {string[]}
 */
export function agyArgv({ role, runDir, bank = join(runDir, '..'), prompt }) {
  const { body } = parse(readFileSync(join(AGENT_DIR, `${ROLES[role].agent}.md`), 'utf8'));
  const realRun = realOrSelf(runDir);
  const settings = {
    permissions: {
      // Advisory only: agy reads outside every read_file entry (source: live probe 2026-12-12, /etc/hosts); agySandboxCommand enforces the scope.
      allow: [
        `write_file(${realRun})`,
        `edit_file(${realRun})`,
        `read_file(${realOrSelf(bank)})`,
        ...(role === 'drafter' ? [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR].map(d => `read_file(${realOrSelf(d)})`) : []),
      ],
    },
  };
  return [
    '-p', `${body.trim()}\n\n${prompt}`,
    '--model', cfg(AGY_MODEL_KEYS[role]),
    '--output-format', 'stream-json',
    '--disable-slash-commands',
    '--sandbox',
    '--settings', JSON.stringify(settings),
  ];
}

/**
 * @param {{ role: CurateRole, runDir: string, bank: string, bin: string, argv: string[] }} opts
 * @returns {{ cmd: string, args: string[] }}
 */
function agySandboxCommand({ role, runDir, bank, bin, argv }) {
  const readDirs = [bank, ...(role === 'drafter' ? [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR] : [])];
  return sandboxed(bin, argv, agySandboxProfile({ readDirs, writeDirs: [runDir] }));
}

export function runnerEnv(env = process.env) {
  const { env: rest, extraEnv } = runnerEnvParts(env);
  return { ...rest, ...extraEnv };
}

/** @param {NodeJS.ProcessEnv} [env] @returns {{ env: Record<string, string | undefined>, extraEnv: Record<string, string | undefined> }} */
function runnerEnvParts(env = process.env) {
  const rest = /** @type {Record<string, string | undefined>} */ ({ ...bgEnv(env) });
  delete rest.ANTHROPIC_BASE_URL;
  delete rest.ANTHROPIC_API_KEY;
  const agentTimeoutMs = cfg('curate.agent_timeout_ms', env);
  return { env: rest, extraEnv: {
    CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS: String(agentTimeoutMs / 10), // derived from agent_timeout_ms (1/10): a stream that goes silent after the headers is aborted and re-sent after this
    API_TIMEOUT_MS: String(agentTimeoutMs / 6), // derived from agent_timeout_ms (1/6): a request the router never answers is re-sent after this, not after the CLI's 10 min default
    ...(env.NINEROUTER_URL && {
      ANTHROPIC_BASE_URL: env.NINEROUTER_URL,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: cfg('external.router_haiku_model', env),
      ANTHROPIC_DEFAULT_SONNET_MODEL: cfg('external.router_sonnet_model', env),
      ANTHROPIC_DEFAULT_OPUS_MODEL: cfg('external.router_opus_model', env),
    }),
    ...(env.NINEROUTER_KEY && { ANTHROPIC_API_KEY: env.NINEROUTER_KEY }),
  } };
}

/**
 * @param {unknown} stdout
 * @param {(e: any) => boolean} [match]
 * @returns {Record<string, unknown> | null}
 */
const resultEntry = (stdout, match = e => e?.type === 'result') => {
  const s = String(stdout).trim();
  try { const j = JSON.parse(s); return (Array.isArray(j) ? j.find(match) : (match(j) ? j : null)) ?? null; } catch {}
  for (const l of s.split('\n').reverse()) { try { const e = JSON.parse(l); if (match(e)) return e; } catch {} }
  return null;
};

/**
 * @param {unknown} stdout
 * @returns {{ ok: boolean, error?: string, costUsd?: number }}
 */
export function parseResult(stdout) {
  const e = resultEntry(stdout);
  if (!e) return { ok: false, error: 'no result entry' };
  const res = /** @type {{ ok: boolean, error?: string, costUsd?: number }} */ ({ ok: true });
  if (typeof e.total_cost_usd === 'number') res.costUsd = e.total_cost_usd;
  if (e.is_error === true || (typeof e.subtype === 'string' && e.subtype.startsWith('error'))) {
    res.ok = false;
    const text = typeof e.result === 'string' ? e.result.trim() : '';
    res.error = typeof e.subtype === 'string' && e.subtype.startsWith('error') ? e.subtype : `is_error${text ? `: ${text.slice(0, 200)}` : ''}`;
  }
  return res;
}

/**
 * @param {unknown} stdout
 * @returns {{ ok: boolean, error?: string, response?: string, usage?: Record<string, unknown> }}
 */
export function parseAgyResult(stdout) {
  const entry = resultEntry(stdout, e => e?.event === 'result');
  if (!entry) return { ok: false, error: 'no result entry' };
  const r = entry.result && typeof entry.result === 'object' ? /** @type {Record<string, unknown>} */ (entry.result) : {};
  const denied = Array.isArray(r.denied_actions) ? r.denied_actions : [];
  const res = /** @type {{ ok: boolean, error?: string, response?: string, usage?: Record<string, unknown> }} */ ({
    ok: r.status === 'SUCCESS' && denied.length === 0,
  });
  if (typeof r.response === 'string') res.response = r.response;
  if (r.usage && typeof r.usage === 'object') res.usage = /** @type {Record<string, unknown>} */ (r.usage);
  if (!res.ok) {
    if (denied.length > 0) {
      const names = denied.map((/** @type {any} */ d) => d?.action || d?.display_name || 'unknown').join(', ');
      res.error = `denied_actions: ${names}`;
    } else {
      const text = typeof r.response === 'string' ? r.response.trim() : '';
      res.error = `${typeof r.status === 'string' ? r.status : 'error'}${text ? `: ${text.slice(0, 200)}` : ''}`;
    }
  }
  return res;
}

/**
 * @param {unknown} stdout
 * @returns {string}
 */
export function resultText(stdout) {
  const e = resultEntry(stdout);
  return typeof e?.result === 'string' ? e.result : '';
}

/**
 * @param {string} s
 * @param {number} [n]
 * @returns {string}
 */
const tail = (s, n = cfg('curate.tail_chars')) => s.length > n ? s.slice(-n) : s;

/**
 * @param {(entry: any, step: (key: string | null | undefined) => string | null) => string | null} onEntry
 * @param {number} [limit]
 * @returns {(chunk: string) => string | null}
 */
function ndjsonWatch(onEntry, limit = cfg('context.curate_stuck_turns')) {
  let buf = '';
  /** @type {string | null | undefined} */
  let last = null;
  let n = 0;
  const step = (/** @type {string | null | undefined} */ key) => {
    n = key && key === last ? n + 1 : (key ? 1 : 0);
    last = key;
    return n >= limit ? stuckError(n, /** @type {string} */ (key).slice(0, 200)) : null;
  };
  return chunk => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = /** @type {string} */ (lines.pop());
    for (const l of lines) {
      let e; try { e = JSON.parse(l); } catch { continue; }
      const err = onEntry(e, step);
      if (err) return err;
    }
    return null;
  };
}

/**
 * @param {unknown} stdout
 * @returns {string | undefined}
 */
function initModel(stdout) {
  const s = String(stdout).trim();
  if (!s) return undefined;
  const pick = (/** @type {unknown} */ x) => {
    const o = /** @type {{ type?: unknown, subtype?: unknown, model?: unknown } | null} */ (x);
    return o?.type === 'system' && o?.subtype === 'init' && typeof o.model === 'string' && o.model ? o.model : undefined;
  };
  let parsed = false;
  if (s.startsWith('[')) {
    try {
      const j = JSON.parse(s);
      parsed = true;
      if (Array.isArray(j)) {
        for (const x of j) { const m = pick(x); if (m) return m; }
      }
    } catch { parsed = false; }
  }
  if (!parsed) {
    for (const l of s.split('\n')) {
      let e;
      try { e = JSON.parse(l); } catch { continue; }
      const m = pick(e);
      if (m) return m;
    }
  }
  return undefined;
}

/**
 * @param {number} [limit]
 * @returns {(chunk: string) => string | null}
 */
function stuckWatch(limit = cfg('context.curate_stuck_turns')) {
  /** @type {Map<string, string>} */
  const uses = new Map();
  return ndjsonWatch((e, step) => {
    const content = Array.isArray(e?.message?.content) ? e.message.content : [];
    for (const b of content) {
      if (b?.type === 'tool_use') uses.set(b.id, `${b.name} ${JSON.stringify(b.input)}`);
      if (b?.type !== 'tool_result') continue;
      const err = step(b.is_error ? uses.get(b.tool_use_id) : null);
      if (err) return err;
    }
    return null;
  }, limit);
}

/**
 * @param {unknown} params
 * @returns {string | null}
 */
function extractTargetPath(params) {
  if (!params || typeof params !== 'object') return null;
  for (const [k, v] of Object.entries(params)) {
    if (k.toLowerCase() === 'path' && typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

/**
 * @param {number} [limit]
 * @param {string} [runDir]
 * @returns {(chunk: string) => string | null}
 */
export function agyStuckWatch(limit = cfg('context.curate_stuck_turns'), runDir) {
  /** @type {Map<string, number>} */
  const lastStep = new Map();
  const realRun = runDir ? realOrSelf(runDir) : null;
  return ndjsonWatch((e, step) => {
    if (e?.event !== 'step_update') return null;
    const s = e.step_update;
    if (s?.step_type !== 'tool') return null;
    const name = s.tool_name ?? s.tool_info?.name ?? 'tool';
    if (realRun && (name === 'write_file' || name === 'edit_file')) {
      const targetPath = extractTargetPath(s.tool_info?.parameters);
      if (targetPath && !underDir(resolve(realRun, targetPath), realRun)) {
        return `out-of-run-dir ${name}: ${targetPath}`;
      }
    }
    const failed = s.state === 'ERROR' || s.state === 'FAILED' || Boolean(s.error);
    const key = `${name} ${JSON.stringify(s.tool_info?.parameters ?? {})}`;
    if (failed) {
      if (typeof s.step_index === 'number') {
        if (lastStep.get(key) === s.step_index) return null;
        lastStep.set(key, s.step_index);
      }
      return step(key);
    }
    if (s.state === 'DONE') {
      lastStep.delete(key);
      return step(null);
    }
    return null;
  }, limit);
}

/**
 * @param {string} bank
 * @param {string} runDir
 * @param {number} sinceMs
 * @returns {string[]}
 */
export function findOutOfRunWrites(bank, runDir, sinceMs) {
  const realBank = realOrSelf(bank);
  const realRun = realOrSelf(runDir);
  const realCache = realOrSelf(cacheRoot(bank));
  const realGit = realOrSelf(join(bank, '.git'));
  const cutoff = sinceMs - cfg('curate.out_stale_slack_ms');
  const isIgnoredDir = (/** @type {string} */ p) => [realRun, realCache, realGit].some(d => p === d || p.startsWith(d + sep));
  /** @type {string[]} */
  const hits = [];
  const walk = (/** @type {string} */ dir) => {
    if (isIgnoredDir(dir)) return;
    let ents;
    try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.isSymbolicLink()) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      if (!e.isFile()) continue;
      let st;
      try { st = lstatSync(full); } catch { continue; }
      if (st.mtimeMs >= cutoff) hits.push(full);
    }
  };
  walk(realBank);
  return hits.sort();
}

/**
 * @typedef {{
 *   ok: boolean,
 *   code: number | null,
 *   error?: string,
 *   costUsd?: number,
 *   costUnknown?: boolean,
 *   stuck?: boolean,
 *   output?: boolean,
 *   model?: string,
 * }} SpawnRoleResult
 */

/**
 * @param {{
 *   role: CurateRole,
 *   runDir: string,
 *   bank?: string,
 *   prompt: string,
 *   timeoutMs?: number,
 *   saveTo?: string,
 *   out?: string,
 *   fresh?: boolean,
 *   spawnImpl?: typeof spawn,
 *   canSandbox?: boolean,
 * }} opts
 * @returns {Promise<SpawnRoleResult>}
 */
export function spawnRole({ role, runDir, bank = join(runDir, '..'), prompt, timeoutMs = ROLES[role].timeoutMs, saveTo, out: expectedOut, fresh = true, spawnImpl = spawn, canSandbox = sandboxAvailable() }) {
  return new Promise(resolve => {
    const backend = cfg('curate.backend');
    if (backend !== 'claude' && backend !== 'agy') {
      return resolve({ ok: false, code: null, error: `unknown curate.backend: ${backend}` });
    }
    if (backend === 'agy' && !canSandbox) {
      return resolve({ ok: false, code: null, error: 'curate.backend=agy needs macOS sandbox-exec to confine agy reads; not available on this host' });
    }
    let out = '', err = '', timedOut = false, done = false;
    /** @type {string | null} */
    let stuck = null;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const isAgy = backend === 'agy';
    const watch = isAgy ? agyStuckWatch(undefined, runDir) : stuckWatch();
    const t0 = Date.now();
    const save = () => { if (saveTo) try { writeFileSync(saveTo, out); } catch (e) { console.error(`bank: ${saveTo}: ${/** @type {Error} */ (e).message}`); } };
    const fin = (/** @type {SpawnRoleResult} */ v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    if (fresh && expectedOut) try { rmSync(expectedOut, { force: true }); } catch {}
    let c;
    try {
      const { cmd, args } = isAgy
        ? agySandboxCommand({ role, runDir, bank, bin: cfg('paths.agy_bin'), argv: agyArgv({ role, runDir, bank, prompt }) })
        : { cmd: 'claude', args: claudeArgv({ role, runDir, bank, prompt }) };
      const { env, extraEnv } = isAgy ? { env: bgEnv(), extraEnv: {} } : runnerEnvParts();
      c = /** @type {import('node:child_process').ChildProcessByStdio<null, import('node:stream').Readable, import('node:stream').Readable>} */ (spawnDetached(cmd, args, { cwd: runDir, env, extraEnv, stdio: ['ignore', 'pipe', 'pipe'], spawnFn: spawnImpl }));
    } catch (e) { return fin({ ok: false, code: null, error: /** @type {Error} */ (e).message }); }
    timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-/** @type {number} */ (c.pid), 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch {} }
    }, timeoutMs);
    c.stdout.on('data', d => {
      out += d;
      if (stuck || timedOut) return;
      stuck = watch(String(d));
      if (stuck) { clearTimeout(timer); try { process.kill(-/** @type {number} */ (c.pid), 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch {} } }
    });
    c.stderr.on('data', d => { err = tail(err + d); });
    c.on('error', e => fin({ ok: false, code: null, error: e.message }));
    c.on('close', code => {
      save();
      if (!stuck && !timedOut) stuck = watch('\n');
      const model = initModel(out);
      if (timedOut) return fin({ ok: false, code, error: 'timeout', costUnknown: true, ...(model !== undefined && { model }) });
      if (stuck) return fin({ ok: false, code, error: stuck, stuck: true, costUnknown: true, ...(model !== undefined && { model }) });
      const res = /** @type {SpawnRoleResult} */ ({ ok: code === 0, code });
      if (model !== undefined) res.model = model;
      const p = isAgy ? parseAgyResult(out) : parseResult(out);
      if (code !== 0) res.error = (!p.ok && p.error !== 'no result entry' ? p.error : tail(err.trim())) || `exit ${code}`;
      if (!isAgy && /** @type {ReturnType<typeof parseResult>} */ (p).costUsd !== undefined) {
        res.costUsd = /** @type {ReturnType<typeof parseResult>} */ (p).costUsd;
      }
      if (isAgy) res.costUnknown = true;
      if (code === 0 && !p.ok) { res.ok = false; res.error = p.error; }
      if (res.ok && isAgy) {
        const writes = findOutOfRunWrites(bank, runDir, t0);
        if (writes.length > 0) {
          const shown = writes.slice(0, 5).join(', ');
          const extra = writes.length > 5 ? ` (+${writes.length - 5} more)` : '';
          res.ok = false;
          res.error = `out-of-run-dir writes: ${shown}${extra}`;
        }
      }
      if (res.ok && expectedOut) {
        let reason = 'missing';
        try {
          const st = statSync(expectedOut);
          // Linux records inode times on a coarse clock that can lag Date.now()
          // by up to a jiffy, so a file written during this run reads as fresh;
          // only an output from an earlier attempt is stale.
          if (fresh && st.mtimeMs < t0 - cfg('curate.out_stale_slack_ms')) {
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
          const errObj = /** @type {Error} */ (e);
          const why = reason === 'parse error' && errObj.message ? errObj.message : reason;
          const rt = (isAgy ? (/** @type {ReturnType<typeof parseAgyResult>} */ (p).response ?? '') : resultText(out)).slice(0, 200);
          res.ok = false;
          res.output = true;
          res.error = `output ${expectedOut}: ${why}; result: ${rt}`;
        }
      }
      fin(res);
    });
  });
}
