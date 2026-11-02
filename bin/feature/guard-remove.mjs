// Guard remove command: warns of references and same-event guards, reruns the others' fixtures, then moves the guard to .removed/. Used by: bin/cmd/guard.mjs (lazy).
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readGuards } from '../entity/guard.mjs';
import { findGuard, guardRefs, sameEvent, coverage, refKey } from '../entity/guard-view.mjs';
import { removeGuard, readRemoved, REASON_CLASSES } from '../entity/guard-removed.mjs';
import { BANK, NO_BANK } from '../infra/roots.mjs';

const USAGE = `usage: bank.mjs guard remove <id> --class <${REASON_CLASSES.join('|')}> --reason <text> [--scope <scope>]`;
const FLAGS = ['--class', '--reason', '--scope'];
const say = line => console.log(line);
const hasFixtures = g => { try { return readdirSync(join(g.dir, 'fixtures')).some(n => n.endsWith('.json')); } catch { return false; } };

export const isJudged = g => g?.fm?.['false-positive'] != null;

async function rerunOthers(others) {
  for (const o of others) {
    let state;
    if (!hasFixtures(o)) state = 'no fixtures';
    else if (isJudged(o)) state = 'not rerun (model-judged)';
    else {
      try { const { runFixtures } = await import('./guard-check.mjs'); const r = await runFixtures(o); state = r.pass ? 'pass' : `FAIL ${r.failed.join(', ')}`; }
      catch { state = 'FAIL (runner error)'; }
    }
    say(`fixtures ${refKey(o)}: ${state}`);
  }
}

function parseArgs(args) {
  const opt = {}, pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (FLAGS.includes(a)) {
      const v = args[++i];
      if (v === undefined || v.startsWith('--') || Object.hasOwn(opt, a)) return null;
      opt[a] = v;
    } else if (a.startsWith('--')) return null;
    else pos.push(a);
  }
  return pos.length === 1 ? { id: pos[0], cls: opt['--class'], reason: opt['--reason'], scope: opt['--scope'] ?? '' } : null;
}

export async function main(args, ctx) {
  const p = parseArgs(args);
  if (!p || !REASON_CLASSES.includes(p.cls) || p.reason === undefined) { console.error(USAGE); return 2; }
  const bank = ctx?.bank ?? BANK;
  if (!existsSync(bank)) { console.error(NO_BANK); return 2; }
  const fail = msg => { console.error(`bank: guard remove: ${msg}`); return 2; };
  const guards = readGuards(bank);
  const found = findGuard(guards, p.id, p.scope);
  if (found.error === 'ambiguous') return fail(`${p.id} exists in scopes ${found.scopes.join(', ')}; pass --scope <scope>`);
  if (found.error) {
    const gone = readRemoved(bank).find(r => r.id === p.id && (!p.scope || r.scope === p.scope));
    return fail(gone ? `${p.id} is already removed (${gone.removed.at(-1)?.date ?? 'date unknown'})` : `no guard ${p.id}`);
  }
  const g = found.guard, others = guards.filter(o => refKey(o) !== refKey(g));
  say(`removing ${refKey(g)} (${p.cls})`);
  for (const ref of guardRefs(guards, g)) say(`warning: ${ref} names ${g.id}`);
  for (const s of sameEvent(guards, g)) say(`same event: ${s.ref} (${s.events.join(', ')}, ${s.effect})`);
  say(`coverage after removal: ${coverage(g.fm, { bank }).line}`);
  await rerunOthers(others);
  const { snapshotRoot } = await import('./guard-effect-snapshot.mjs'); // lazy: a hot command must not reach a cold feature statically
  const snap = join(snapshotRoot(), g.id);
  const snapshots = existsSync(snap) ? snap : '';
  let res;
  try { res = removeGuard(g.id, { reasonClass: p.cls, reason: p.reason, who: process.env.USER || 'unknown', bank, scope: g.scope, snapshots }); }
  catch (e) {
    if (e?.code === 'record') { console.error(`bank: guard remove: ${e.message}`); return 1; }
    if (['unknown', 'ambiguous', 'bad-class', 'bad-reason'].includes(e?.code)) return fail(e.message);
    throw e;
  }
  say(`removed ${refKey(g)} -> guards/${g.scope}/.removed/${g.id}/${res.hash}`);
  if (snapshots) say(`snapshots kept: ${snapshots} (until retention expires)`);
  return 0;
}
