// Guard check decision: match prefilter, then isolated check.mjs, plus the fixtures runner. Used by: guard dispatcher.
// check.mjs author contract: `export default (event, ctx) => boolean | {fire: boolean, detail?: string}`; sync or async.
//   `event` is the canonical Claude Code hook JSON; the check reads and decides, it performs nothing.
//   `ctx.state.dir` is the guard's state dir (`<bank>/.cache/guard-state/<scope>/<id>`, created by the dispatcher) or '' when none.
//   `detail` is the guard's own words and must not carry the fact value (the dispatcher records it).
// check.mjs runs in a child node process (real timeout, isolation, fresh module load per run); the event goes in on stdin, the result comes back as one JSON line on fd 3, stdout and stderr are discarded.
// decide never rejects. `error` is one of: bad-regex:<key>, no-fact-reading, load: <msg>, no-export, throw: <msg>, bad-return, timeout, exit:<n>, no-result, spawn.
// Timeout is key `timeouts.guard_check_ms` in config/defaults.json (env BANK_GUARD_CHECK_TIMEOUT_MS); on timeout the whole process group is killed and the guard fails open (fire false, error recorded).
// Fixtures: `fixtures/<name>.json` = {expect: 'fire'|'pass', event[, env]}; runFixtures lists failing names plus no-fixtures, missing-fire, missing-pass.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECK_FILE, FIXTURE_NAME_RE } from '../entity/guard.mjs';
import { hasMatch, matchError, matchGuard } from '../entity/guard-match.mjs';
import { cfg } from '../infra/config.mjs';
import { redact } from '../infra/secrets.mjs';
import { one, readJson } from '../infra/util.mjs';

export const checkTimeoutMs = () => cfg('timeouts.guard_check_ms');

const RUNNER = `
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const out = o => fs.writeSync(3, JSON.stringify(o) + '\\n');
const event = JSON.parse(fs.readFileSync(0, 'utf8'));
let mod;
try { mod = await import(pathToFileURL(process.argv[1]).href); }
catch (e) { out({ ok: false, kind: 'load', message: String(e?.message ?? e) }); process.exit(0); }
if (typeof mod.default !== 'function') { out({ ok: false, kind: 'no-export' }); process.exit(0); }
let value;
try { value = await mod.default(event, { state: { dir: process.env.BANK_GUARD_STATE_DIR || '' } }); }
catch (e) { out({ ok: false, kind: 'throw', message: String(e?.message ?? e) }); process.exit(0); }
out({ ok: true, value });
process.exit(0);
`;

const clean = s => one(redact(String(s))).slice(0, 200);
// Stderr diagnostic for the fail-open paths of `decide` (proposal 4.2): one line, stdout and the return value unchanged.
const dlog = (where, detail) => { try { console.error(`bank guard: ${where}: ${detail}`); } catch {} };

function runChild(path, dir, event, timeoutMs, extraEnv = {}) {
  return new Promise(resolve => {
    let done = false, timer, child;
    const settle = r => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
    try {
      const env = { ...process.env, ...extraEnv };
      child = spawn(process.execPath, ['--input-type=module', '-e', RUNNER, path], { cwd: dir, detached: true, env, stdio: ['pipe', 'ignore', 'ignore', 'pipe'] });
    } catch { return settle({ spawnError: true }); }
    const chunks = [];
    child.on('error', () => settle({ spawnError: true }));
    child.stdin.on('error', () => {});
    child.stdio[3].on('data', c => chunks.push(c));
    child.on('close', code => settle({ code, out: Buffer.concat(chunks).toString('utf8') }));
    timer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
      settle({ timedOut: true });
    }, timeoutMs);
    child.stdin.end(JSON.stringify(event));
  });
}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function normalise(v) {
  if (v === true || v === false) return { fire: v };
  if (!isObj(v) || typeof v.fire !== 'boolean') return { fire: false, error: 'bad-return' };
  if (v.detail !== undefined && typeof v.detail !== 'string') return { fire: false, error: 'bad-return' };
  const r = { fire: v.fire };
  if (v.detail !== undefined) r.detail = clean(v.detail);
  return r;
}

const parseLine = out => {
  try { const o = JSON.parse(String(out).trim().split('\n').pop()); return isObj(o) ? o : null; } catch { return null; }
};

export async function decide(guard, event, { timeoutMs = checkTimeoutMs(), env = {} } = {}) {
  try {
    const fm = guard?.fm;
    const bad = matchError(fm);
    if (bad) return { fire: false, error: bad };
    if (!matchGuard(fm, event)) return { fire: false };
    const path = join(guard.dir, CHECK_FILE);
    if (!existsSync(path) && existsSync(guard.dir)) return hasMatch(fm) ? { fire: true } : { fire: false, error: 'no-fact-reading' };
    const r = await runChild(path, guard.dir, event, timeoutMs, env);
    if (r.spawnError) { dlog(guard?.id || 'check', 'spawn'); return { fire: false, error: 'spawn' }; }
    if (r.timedOut) return { fire: false, error: 'timeout' };
    const o = parseLine(r.out);
    if (o?.ok === false) {
      if (o.kind === 'load') return { fire: false, error: clean('load: ' + o.message) };
      if (o.kind === 'no-export') return { fire: false, error: 'no-export' };
      if (o.kind === 'throw') return { fire: false, error: clean('throw: ' + o.message) };
    }
    if (o?.ok === true) return normalise(o.value);
    return { fire: false, error: r.code ? `exit:${r.code}` : 'no-result' };
  } catch (e) {
    const error = clean('throw: ' + (e?.message ?? e));
    dlog(guard?.id || 'check', error);
    return { fire: false, error };
  }
}

export async function runFixtures(guard) {
  try {
    let names = [];
    try { names = readdirSync(join(guard.dir, 'fixtures')).filter(n => n.endsWith('.json')).sort(); } catch {}
    if (!names.length) return { pass: false, failed: ['no-fixtures'] };
    const stage = mkdtempSync(join(tmpdir(), 'bank-guard-fixture-'));
    try {
      const failed = [];
      let fires = 0, passes = 0;
      for (const n of names) {
        const name = n.slice(0, -'.json'.length);
        if (!FIXTURE_NAME_RE.test(name)) { failed.push(name); continue; }
        let f;
        try { f = readJson(join(guard.dir, 'fixtures', n)); } catch { failed.push(name); continue; }
        if (!isObj(f) || !['fire', 'pass'].includes(f.expect) || !isObj(f.event)) { failed.push(name); continue; }
        if (f.env !== undefined && (!isObj(f.env) || !Object.values(f.env).every(v => typeof v === 'string'))) { failed.push(name); continue; }
        if (f.expect === 'fire') fires++; else passes++;
        const env = { BANK_GUARD_STATE_DIR: stage, ...(isObj(f.env) ? f.env : {}) };
        const r = await decide(guard, f.event, { env });
        if (r.error || r.fire !== (f.expect === 'fire')) failed.push(name);
      }
      if (!fires) failed.push('missing-fire');
      if (!passes) failed.push('missing-pass');
      return { pass: failed.length === 0, failed };
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  } catch {
    return { pass: false, failed: ['no-fixtures'] };
  }
}
