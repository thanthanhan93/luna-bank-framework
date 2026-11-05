// Guard dispatcher: runs the guards of one hook event, fails open, records every run and fire. Used by: bin/cmd/guard.mjs `run`.
// Static imports are entity and infra only (`bank guard run` is a hot command); limits, check, reply, relay and the effect modules load by dynamic import.
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { readGuards, EVENTS, EFFECTS, CLIS, MOMENT_OF } from '../entity/guard.mjs';
import { appendSignal } from '../entity/guard-signal.mjs';
import { matchGuard, matchError } from '../entity/guard-match.mjs';
import { effectPath } from '../entity/guard-lint.mjs';

const LIM = () => import('./guard-limits.mjs'), CHECK = () => import('./guard-check.mjs'), REPLY = () => import('./guard-reply.mjs'), RELAY = () => import('./guard-effect-relay.mjs'), EFFECT = name => import('./guard-effect-' + name + '.mjs');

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

function fireOf(g, d, event, chosenEffect) {
  const fm = g.fm, body = String(g.body ?? '').trim();
  const own = list(fm.paths), file = event.tool_input?.file_path;
  return {
    id: g.id, effect: chosenEffect, version: g.version,
    message: d.detail ? `${body}\n${d.detail}` : body,
    paths: own.length ? own : typeof file === 'string' ? [file] : [],
    command: fm.command, rewrite: d.rewrite,
  };
}

async function step(x, g, decide, timeoutMs) {
  try {
    rec(x, { guard: g.id, version: g.version, kind: 'run' });
    if (!g.fm) return fail(x, g, 'unreadable');
    const declaredEffects = list(g.fm.effect);
    if (!declaredEffects.length || !declaredEffects.every(e => EFFECTS.includes(e))) return fail(x, g, 'unknown-effect');
    const bad = matchError(g.fm);
    if (bad) return fail(x, g, bad);
    if (!matchGuard(g.fm, x.event)) return null;
    const d = await decide(g, x.event, { timeoutMs });
    if (d.error) return fail(x, g, 'check');
    if (!d.fire) return null;
    const chosenEffect = d.effect ?? (declaredEffects.length === 1 ? declaredEffects[0] : null);
    if (!chosenEffect || !declaredEffects.includes(chosenEffect) || !EFFECTS.includes(chosenEffect)) {
      return fail(x, g, 'check');
    }
    return fireOf(g, d, x.event, chosenEffect);
  } catch { return fail(x, g, 'crash'); }
}

// Outcome evidence of a silent effect: a failed effect keeps its own detail, else the digest, else the byte count.
function evidence(out, result) {
  if (result === 'failed' && typeof out.detail === 'string' && out.detail) return out.detail;
  if (typeof out?.digest === 'string' && out.digest) return 'digest:' + out.digest;
  if (typeof out?.bytes === 'number') return 'bytes:' + out.bytes;
  return '';
}

async function act(x, f, load, timeoutMs) {
  let mod;
  try { mod = await load(f.effect); } catch {}
  if (typeof mod?.default !== 'function') return fail(x, f, 'no-effect:' + f.effect);
  try {
    const out = await mod.default(f, { sid: x.sid, cwd: x.event.cwd || process.cwd(), now: x.now, bank: x.bank, project: proj(x), timeoutMs });
    const result = ['changed', 'unchanged', 'failed'].includes(out?.result) ? { result: out.result } : {};
    const detail = evidence(out, result.result);
    rec(x, { guard: f.id, version: f.version, kind: 'fire', effect: f.effect, ...result, ...(detail && { detail }) });
  } catch { fail(x, f, 'effect'); }
}

// Two fixes sharing a path are not performed; each records overlap naming the other.
function fixOverlaps(x, fixes) {
  const skip = new Set();
  fixes.forEach((a, i) => fixes.slice(i + 1).forEach(b => {
    if (!a.paths.some(p => b.paths.includes(p))) return;
    skip.add(a); skip.add(b);
    fail(x, a, 'overlap:' + b.id); fail(x, b, 'overlap:' + a.id);
  }));
  return skip;
}

// The continue fires of one dispatch share one bump; a refused bump drops them all and records cap.
function capContinues(x, lim, fires, guards) {
  const conts = fires.filter(f => f.effect === 'continue');
  if (!conts.length) return fires;
  const own = conts.map(f => Number(guards.find(g => g.id === f.id)?.fm['max-continues'])).filter(n => Number.isInteger(n) && n > 0);
  if (lim.bumpContinue(x.event.session_id, Math.min(lim.MAX_CONTINUES(), ...own)).ok) return fires;
  for (const f of conts) rec(x, { guard: f.id, version: f.version, kind: 'cap' });
  return fires.filter(f => f.effect !== 'continue');
}

const versionOf = (fires, id) => fires.find(f => f.id === id)?.version ?? '';

async function flow(x, targeted, drained, lim) {
  const { composeReply, SILENT_EFFECTS } = await REPLY();
  const decide = targeted.length ? (await CHECK()).decide : null;
  const timeoutMs = Math.floor(lim.DISPATCH_TIMEOUT_MS() * 0.75);
  const found = (await Promise.all(targeted.map(g => step(x, g, decide, timeoutMs)))).filter(Boolean);
  const fires = capContinues(x, lim, found, targeted);
  const acts = fires.filter(f => SILENT_EFFECTS.includes(f.effect));
  const skip = fixOverlaps(x, acts.filter(f => f.effect === 'fix'));
  const startMs = Date.now();
  await Promise.all(acts.filter(f => !skip.has(f)).map(f => {
    const elapsed = Date.now() - startMs;
    const left = Math.max(0, lim.DISPATCH_TIMEOUT_MS() - elapsed);
    return act(x, f, x.deps.load ?? EFFECT, left);
  }));
  const shown = [...fires.filter(f => !SILENT_EFFECTS.includes(f.effect)), ...drained];
  const first = composeReply(x.m, shown);
  const dropped = new Set();
  for (const { ids: [a, b] } of first.errors) { fail(x, { id: a, version: versionOf(fires, a) }, 'overlap:' + b); fail(x, { id: b, version: versionOf(fires, b) }, 'overlap:' + a); dropped.add(a).add(b); }
  // composeReply shows the message of an overlapped rewrite; none of its fires applies, so compose again without them.
  const reply = dropped.size ? composeReply(x.m, shown.filter(f => !dropped.has(f.id))).reply : first.reply;
  for (const f of shown) if (!f.drained && !dropped.has(f.id)) rec(x, { guard: f.id, version: f.version, kind: 'fire', effect: f.effect, ...(f.effect === 'ask' && { detail: 'ask-unconfirmed' }) });
  const told = [...x.errs].filter(([id]) => lim.firstError(x.sid, id)).map(([id, detail]) => `guard ${id}: ${detail} (failed open; later errors are recorded only)`);
  return { reply: told.length ? { ...(reply ?? {}), systemMessage: told.join('\n') } : reply, wrote: x.wrote };
}

async function run(x) {
  let guards;
  try { guards = (x.deps.readGuards ?? readGuards)(x.bank); }
  catch { rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'read-declarations' }); return { reply: null, wrote: x.wrote }; }
  const targeted = guards.filter(g => !g.fm || (list(g.fm.event).includes(x.m) && (!g.fm.cli || list(g.fm.cli).includes(x.cli)) && (!list(g.fm.effect).every(e => EFFECTS.includes(e)) || list(g.fm.effect).some(e => effectPath(x.m, e, x.cli) !== 'none'))));
  const lim = await LIM();
  let drained = [];
  if (x.m === 'prompt-submit' && x.event.session_id) {
    lim.resetContinues(x.sid);
    try {
      const out = await (x.deps.drain ?? (await RELAY()).drain)(x.sid, { bank: x.bank, project: proj(x), now: x.now });
      drained = out.map(({ id, message }) => ({ id, effect: 'inject', message, drained: true }));
    } catch { drained = []; }
  }
  if (!targeted.length && !drained.length) return none();
  const p = flow(x, targeted, drained, lim);
  p.catch(() => {});
  try {
    const out = await lim.withDeadline(p, lim.DISPATCH_TIMEOUT_MS());
    if (!out.timedOut) return out.value;
    try { (await EFFECT('fix')).killActiveFixes(); } catch {}
    rec(x, { guard: '-', version: '', kind: 'dispatcher', detail: 'timeout' });
    return { reply: null, wrote: x.wrote };
  } catch {
    try { (await EFFECT('fix')).killActiveFixes(); } catch {}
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
