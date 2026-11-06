// Guard dispatcher: runs the guards of one hook event, fails open, records every run and fire. Used by: bin/cmd/guard.mjs `run`.
// Static imports are entity and infra only (`bank guard run` is a hot command); limits, check, reply, inject queue and the effect modules load by dynamic import.
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { readGuards, EVENTS, EFFECTS, CLIS, MOMENT_OF } from '../entity/guard.mjs';
import { appendSignal } from '../entity/guard-signal.mjs';
import { matchGuard, matchError } from '../entity/guard-match.mjs';
import { effectPath } from '../entity/guard-effects.mjs';

const LIM = () => import('./guard-limits.mjs'), CHECK = () => import('./guard-check.mjs'), REPLY = () => import('./guard-reply.mjs'), QUEUE = () => import('./guard-inject-queue.mjs');

const list = v => v == null ? [] : [].concat(v).map(String);
const none = () => ({ reply: null, wrote: false });
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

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
  if (r.kind === 'error' && r.guard !== '-' && !x.errs.has(r.guard)) x.errs.set(r.guard, r.detail);
}
const fail = (x, g, detail) => rec(x, { guard: g.id, version: g.version, kind: 'error', detail });

function fireOf(g, d, event) {
  const fm = g.fm, body = String(g.body ?? '').trim();
  const own = list(fm.paths), file = event.tool_input?.file_path;
  return {
    id: g.id, effect: String(fm.effect), version: g.version,
    message: d.detail ? `${body}\n${d.detail}` : body,
    paths: own.length ? own : typeof file === 'string' ? [file] : [],
    command: fm.command, rewrite: d.rewrite,
  };
}

async function step(x, g, decide, timeoutMs) {
  try {
    rec(x, { guard: g.id, version: g.version, kind: 'run' });
    if (!g.fm) return fail(x, g, 'unreadable');
    if (!EFFECTS.includes(String(g.fm.effect))) return fail(x, g, 'unknown-effect');
    const bad = matchError(g.fm);
    if (bad) return fail(x, g, bad);
    if (!matchGuard(g.fm, x.event)) return null;
    const d = await decide(g, x.event, { timeoutMs });
    if (d.error) return fail(x, g, 'check');
    return d.fire ? fireOf(g, d, x.event) : null;
  } catch { return fail(x, g, 'crash'); }
}

// An inject without a direct channel on this CLI either queues for the next prompt-submit (claude, pi) or has no channel (opencode).
const direct = (x, f) => f.effect !== 'inject' || effectPath(x.m, 'inject', x.cli) !== 'none';

async function flow(x, targeted, drained, lim) {
  const { composeReply } = await REPLY();
  const decide = targeted.length ? (await CHECK()).decide : null;
  const timeoutMs = Math.floor(lim.DISPATCH_TIMEOUT_MS() * 0.75);
  const found = (await Promise.all(targeted.map(g => step(x, g, decide, timeoutMs)))).filter(Boolean);
  const shown = [];
  for (const f of found) {
    if (direct(x, f)) { shown.push(f); continue; }
    if (effectPath('prompt-submit', 'inject', x.cli) !== 'none') {
      const out = await (await QUEUE()).default(f, { bank: x.bank, project: proj(x), sid: x.sid, now: x.now });
      if (out?.result === 'failed') fail(x, f, 'queue:' + out.detail);
    } else fail(x, f, 'no-channel');
  }
  shown.push(...drained);
  const reply = composeReply(x.m, shown).reply;
  for (const f of shown) if (!f.drained) rec(x, { guard: f.id, version: f.version, kind: 'fire', effect: f.effect });
  const told = [...x.errs].filter(([id]) => lim.firstError(x.sid, id)).map(([id, detail]) => `guard ${id}: ${detail} (failed open; later errors are recorded only)`);
  return { reply: told.length ? { ...(reply ?? {}), systemMessage: told.join('\n') } : reply, wrote: x.wrote };
}

async function run(x) {
  let guards;
  try { guards = (x.deps.readGuards ?? readGuards)(x.bank); }
  catch { rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'read-declarations' }); return { reply: null, wrote: x.wrote }; }
  // An inject is always targeted: without a direct channel it queues for the next prompt-submit instead.
  const targeted = guards.filter(g => !g.fm || (list(g.fm.event).includes(x.m) && (!g.fm.cli || list(g.fm.cli).includes(x.cli)) && (!EFFECTS.includes(String(g.fm.effect)) || String(g.fm.effect) === 'inject' || effectPath(x.m, String(g.fm.effect), x.cli) !== 'none')));
  const lim = await LIM();
  let drained = [];
  if (x.m === 'prompt-submit' && x.event.session_id) {
    try {
      const out = await (x.deps.drain ?? (await QUEUE()).drain)(x.sid, { bank: x.bank, project: proj(x), now: x.now });
      drained = out.map(({ id, message }) => ({ id, effect: 'inject', message, drained: true }));
    } catch { drained = []; }
  }
  if (!targeted.length && !drained.length) return none();
  const p = flow(x, targeted, drained, lim);
  p.catch(() => {});
  try {
    const out = await lim.withDeadline(p, lim.DISPATCH_TIMEOUT_MS());
    if (!out.timedOut) return out.value;
    rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'timeout' });
    return { reply: null, wrote: x.wrote };
  } catch {
    rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'crash' });
    return { reply: null, wrote: x.wrote };
  } finally { x.dead = true; }
}

export async function dispatch({ moment, cli, event, bank = BANK, now = new Date() } = {}, deps = {}) {
  const m = moment ?? MOMENT_OF[event?.hook_event_name];
  if (!EVENTS.includes(m) || !CLIS.includes(cli) || !isObj(event)) return none();
  const x = { m, cli, event, bank, now, deps, sid: String(event.session_id || 'unknown'), wrote: false, dead: false, noProject: false, errs: new Map() };
  try { return await run(x); } catch { x.dead = true; return { reply: null, wrote: x.wrote }; }
}
