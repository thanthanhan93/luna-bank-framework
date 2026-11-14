// Guard dispatcher: runs the guards of one hook event, fails open, records every run and fire. Used by: bin/cmd/guard.mjs `run`.
// Static imports are entity and infra only (`bank guard run` is a hot command); limits, check and reply load by dynamic import. No queue: an inject replies at its moment or not at all.
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { readGuards, CELLS, CLIS, MOMENT_OF } from '../entity/guard.mjs';
import { cacheRoot } from '../entity/cache.mjs';
import { appendSignal } from '../entity/guard-signal.mjs';
import { matchGuard, matchError } from '../entity/guard-match.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LIM = () => import('./guard-limits.mjs'), CHECK = () => import('./guard-check.mjs'), REPLY = () => import('./guard-reply.mjs');

const list = v => v == null ? [] : [].concat(v).map(String);
const none = () => ({ reply: null, wrote: false });
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Stderr diagnostic for every fail-open path (proposal 4.2): one line, stdout and exit code unchanged.
const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
const dlog = (where, detail) => { try { console.error(`bank guard: ${where}: ${oneLine(detail)}`); } catch {} };

// Dispatch state: `dead` turns every later record into a no-op once the process has answered.
const proj = x => (x.project ??= project(x.event.cwd || ''));
function write(x, r) {
  const agent = x.event.agent_id ? { agent_id: String(x.event.agent_id) } : {};
  if (appendSignal({ ...r, ...agent }, { bank: x.bank, project: proj(x), sid: x.sid, now: x.now })) x.wrote = true;
}
function rec(x, r) {
  if (x.dead) return;
  if (!x.noProject) { x.noProject = true; if (proj(x) === '') write(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'no-project' }); }
  write(x, r);
  // A quiet error (not-a-cell) is recorded but never told in the reply: its channel is the stderr diagnostic from `fail`.
  if (r.kind === 'error' && !r.quiet && r.guard !== '-' && !x.errs.has(r.guard)) x.errs.set(r.guard, r.detail);
}
const fail = (x, g, detail, quiet, err) => { rec(x, { guard: g.id, version: g.version, kind: 'error', detail, quiet }); dlog(g.id, err ? `${detail}: ${err?.message ?? err}` : detail); };

function fireOf(g, d, effect) {
  const body = String(g.body ?? '').trim();
  return {
    id: g.id, effect, version: g.version,
    message: d.detail ? `${body}\n${d.detail}` : body,
  };
}

async function step(x, g, decide, timeoutMs) {
  try {
    rec(x, { guard: g.id, version: g.version, kind: 'run' });
    if (!g.fm) return fail(x, g, 'unreadable');
    const declared = list(g.fm.effect);
    if (declared.length !== 1 || !Object.values(CELLS).flat().includes(declared[0])) return fail(x, g, 'unknown-effect');
    const [effect] = declared;
    if (!CELLS[x.m].includes(effect)) return fail(x, g, 'not-a-cell', true);
    const bad = matchError(g.fm);
    if (bad) return fail(x, g, bad);
    if (!matchGuard(g.fm, x.event)) return null;
    // Best-effort state dir for the check (`ctx.state.dir`); on mkdir failure the check runs with no env and a stderr diagnostic is logged.
    let env = {};
    if (g.hasCheck) {
      try {
        const stateDir = join(cacheRoot(x.bank), 'guard-state', g.scope, g.id);
        mkdirSync(stateDir, { recursive: true });
        env = { BANK_GUARD_STATE_DIR: stateDir };
      } catch (e) { env = {}; dlog(g.id, `state-dir: ${e?.message ?? e}`); }
    }
    const d = await decide(g, x.event, { timeoutMs, env });
    if (d.error) return fail(x, g, `check: ${d.error}`);
    if (!d.fire) return null;
    return fireOf(g, d, effect);
  } catch (e) { return fail(x, g, 'crash', false, e); }
}

async function flow(x, targeted, lim) {
  const { composeReply } = await REPLY();
  const { decide } = await CHECK();
  const timeoutMs = Math.floor(lim.DISPATCH_TIMEOUT_MS() * 0.75);
  const shown = (await Promise.all(targeted.map(g => step(x, g, decide, timeoutMs)))).filter(Boolean);
  const reply = composeReply(x.m, shown).reply;
  for (const f of shown) rec(x, { guard: f.id, version: f.version, kind: 'fire', effect: f.effect });
  const told = [...x.errs].filter(([id]) => lim.firstError(x.sid, id)).map(([id, detail]) => `guard ${id}: ${detail} (failed open; later errors are recorded only)`);
  return { reply: told.length ? { ...(reply ?? {}), systemMessage: told.join('\n') } : reply, wrote: x.wrote };
}

async function run(x) {
  let guards;
  try { guards = (x.deps.readGuards ?? readGuards)(x.bank); }
  catch (e) { rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'read-declarations' }); dlog('dispatcher', `read-declarations: ${e?.message ?? e}`); return { reply: null, wrote: x.wrote }; }
  // Targeted by moment only: an unknown effect or a pair outside CELLS is targeted so its error is recorded.
  const targeted = guards.filter(g => !g.fm || list(g.fm.event).includes(x.m));
  if (!targeted.length) return none();
  const lim = await LIM();
  const p = flow(x, targeted, lim);
  p.catch(() => {});
  try {
    const out = await lim.withDeadline(p, lim.DISPATCH_TIMEOUT_MS());
    if (!out.timedOut) return out.value;
    rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'timeout' });
    dlog('dispatcher', 'timeout');
    return { reply: null, wrote: x.wrote };
  } catch (e) {
    rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'crash' });
    dlog('dispatcher', `crash: ${e?.message ?? e}`);
    return { reply: null, wrote: x.wrote };
  } finally { x.dead = true; }
}

export async function dispatch({ moment, cli, event, bank = BANK, now = new Date() } = {}, deps = {}) {
  const m = moment ?? MOMENT_OF[event?.hook_event_name];
  if (!Object.hasOwn(CELLS, m) || !CLIS.includes(cli) || !isObj(event)) return none();
  const x = { m, cli, event, bank, now, deps, sid: String(event.session_id || 'unknown'), wrote: false, dead: false, noProject: false, errs: new Map() };
  try { return await run(x); } catch (e) { x.dead = true; dlog('dispatcher', `crash: ${e?.message ?? e}`); return { reply: null, wrote: x.wrote }; }
}
