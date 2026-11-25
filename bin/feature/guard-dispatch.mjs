// Guard dispatcher: runs the guards of one hook event, fails open, records every run and fire. Used by: bin/cmd/guard.mjs `run`.
// Static imports are entity and infra only (`bank guard run` is a hot command); limits, check and reply load by dynamic import. The caller calls `sent()` once the reply is on stdout. No queue: an inject replies at its moment or not at all.
import { BANK } from '../infra/roots.mjs';
import { cfg } from '../infra/config.mjs';
import { project } from '../infra/git.mjs';
import { readGuards, CELLS, CLIS, MOMENT_OF } from '../entity/guard.mjs';
import { cacheRoot } from '../entity/cache.mjs';
import { appendSignal } from '../entity/guard-signal.mjs';
import { matchGuard, matchError } from '../entity/guard-match.mjs';
import { orcaTerminalHandle, readRoleEntry, resolveHandleRole, markWorkerSession } from '../entity/role-map.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LIM = () => import('./guard-limits.mjs'), CHECK = () => import('./guard-check.mjs'), REPLY = () => import('./guard-reply.mjs');

const list = v => v == null ? [] : [].concat(v).map(String);
const none = () => ({ reply: null, wrote: false, sent: () => {} });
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

// Builds the one reply from the fires decided so far; notices are offered, and claimed only by `sent()` once the reply is on stdout.
function answer(x, compose, failure) {
  if (failure) rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: failure });
  const shown = [...x.fires];
  let reply = compose ? compose(x.m, shown).reply : null;
  if (reply?.hookSpecificOutput && x.event.hook_event_name === 'SessionStart') {
    reply = { ...reply, hookSpecificOutput: { ...reply.hookSpecificOutput, hookEventName: 'SessionStart' } };
  }
  for (const f of shown) rec(x, { guard: f.id, version: f.version, kind: 'fire', effect: f.effect });
  x.dead = true;
  const notes = [...x.errs].map(([id, detail]) => [id, `guard ${id}: ${detail} (failed open; later errors are recorded only)`]);
  if (failure) notes.push([DISPATCHER_KEY, `guards failed open for this event: ${failure} (later dispatcher errors are recorded only)`]);
  const fresh = x.lim ? notes.filter(([k]) => x.lim.unclaimed(x.sid, k)) : [];
  return {
    reply: fresh.length ? { ...(reply ?? {}), systemMessage: fresh.map(n => n[1]).join('\n') } : reply,
    wrote: x.wrote,
    sent: () => { for (const [k] of fresh) x.lim.claim(x.sid, k); },
  };
}
const DISPATCHER_KEY = '-dispatcher', HEARTBEAT_KEY = '-heartbeat';

async function flow(x, targeted, budgetMs) {
  const decide = x.deps.decide ?? (await CHECK()).decide;
  const timeoutMs = Math.max(1, Math.floor(budgetMs * 0.75));
  await Promise.all(targeted.map(async g => { const f = await step(x, g, decide, timeoutMs); if (f && !x.dead) x.fires.push(f); }));
}

async function run(x) {
  let guards;
  try { guards = (x.deps.readGuards ?? readGuards)(x.bank); }
  catch (e) {
    dlog('dispatcher', `read-declarations: ${e?.message ?? e}`);
    x.lim = await LIM();
    return answer(x, null, 'read-declarations');
  }
  if (!guards.length) return none();
  const lim = x.lim = await LIM();
  // One heartbeat per session, written even when no guard targets the event: `bank check` reads it to tell a dispatcher that never ran.
  if (lim.unclaimed(x.sid, HEARTBEAT_KEY)) { rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'heartbeat' }); if (x.wrote) lim.claim(x.sid, HEARTBEAT_KEY); }
  // A `<project>` guard runs only in that project. Targeted by moment only otherwise: an unknown effect or a pair outside CELLS is targeted so its error is recorded.
  const targeted = guards.filter(g => (g.scope === 'global' || g.scope === proj(x)) && (!g.fm || list(g.fm.event).includes(x.m)));
  if (!targeted.length) return { ...none(), wrote: x.wrote };
  const { composeReply } = await REPLY();
  const budgetMs = Math.max(1, lim.DISPATCH_TIMEOUT_MS() - (x.waitedMs || 0));
  const p = flow(x, targeted, budgetMs);
  p.catch(() => {});
  try {
    const out = await lim.withDeadline(p, budgetMs);
    if (!out.timedOut) return answer(x, composeReply);
    dlog('dispatcher', 'timeout');
    return answer(x, composeReply, 'timeout');
  } catch (e) {
    dlog('dispatcher', `crash: ${e?.message ?? e}`);
    return answer(x, composeReply, 'crash');
  }
}

export async function dispatch({ moment, cli, event, bank = BANK, now = new Date() } = {}, deps = {}) {
  const m = moment ?? MOMENT_OF[event?.hook_event_name];
  if (!Object.hasOwn(CELLS, m) || !CLIS.includes(cli) || !isObj(event)) return none();
  let ev = event, waitedMs = 0;
  if (!ev.agent_id) {
    const handle = orcaTerminalHandle();
    if (ev.hook_event_name === 'SessionStart') {
      if (!handle || m !== 'subagent-start') return none();
      const waitBudget = Math.max(0, cfg('timeouts.guard_dispatch_ms') - cfg('timeouts.guard_check_ms'));
      const roleInfo = await resolveHandleRole(handle, { bank, waitMs: Math.min(cfg('timeouts.role_map_wait_ms'), waitBudget), source: 'guard subagent-start' });
      waitedMs = roleInfo.waitedMs || 0;
      if (!roleInfo.hit || roleInfo.mode !== 'worker') return none();
      markWorkerSession(ev.session_id, bank);
      ev = { ...ev, agent_id: String(ev.session_id || handle), agent_type: roleInfo.role, top_level_worker: true };
    } else if (handle) {
      const entry = readRoleEntry(handle, bank);
      if (entry?.mode === 'worker') {
        ev = { ...ev, agent_id: String(ev.session_id || handle), agent_type: entry.role, top_level_worker: true };
      }
    }
  }
  const x = { m, cli, event: ev, bank, now, deps, waitedMs, sid: String(ev.session_id || 'unknown'), wrote: false, dead: false, noProject: false, errs: new Map(), fires: [], lim: null };
  try { return await run(x); } catch (e) { x.dead = true; dlog('dispatcher', `crash: ${e?.message ?? e}`); return { reply: null, wrote: x.wrote, sent: () => {} }; }
}
