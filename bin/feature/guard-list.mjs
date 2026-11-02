// Guard list: prints one row per guard with its signal counts, last fire and coverage. Used by: bin/cmd/guard.mjs (lazy).
import { existsSync } from 'node:fs';
import { readGuards } from '../entity/guard.mjs';
import { readSignals } from '../entity/guard-signal.mjs';
import { SILENT, tally, coverage } from '../entity/guard-view.mjs';
import { BANK, HOME, NO_BANK } from '../infra/roots.mjs';
import { clip } from '../infra/fs.mjs';
import { one } from '../infra/util.mjs';

const HEADER = ['id', 'scope', 'effect', 'runs', 'fires', 'errors', 'last', 'coverage', 'behaviour'];
const USAGE = 'usage: bank.mjs guard list [--scope <scope>] [--json]';
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function rowOf(g, recs, ctx) {
  const effect = String(g.fm?.effect ?? '-'), t = tally(recs, g.id), cov = coverage(g.fm, ctx);
  return {
    id: g.id, scope: g.scope, effect, runs: t.runs, fires: t.fires, errors: t.errors,
    last: t.last ? t.last.slice(0, 10) : '-',
    coverage: cov.state === 'nothing-left' ? 'nothing left' : cov.state,
    local: cov.local, changed: t.changed, failed: t.failed,
    silent: SILENT.includes(effect),
    behaviour: clip(one(g.fm?.behaviour ?? ''), 60),
  };
}

const rowsOf = (guards, recs, ctx) => [...guards].sort((a, b) => cmp(a.scope, b.scope) || cmp(a.id, b.id)).map(g => rowOf(g, recs, ctx));

export function listLines(guards, recs, { bank, home = HOME }) {
  const table = [HEADER, ...rowsOf(guards, recs, { bank, home }).map(r => [
    r.id, r.scope, r.effect, String(r.runs),
    r.silent ? `${r.fires} (changed=${r.changed} failed=${r.failed})` : String(r.fires),
    String(r.errors), r.last, r.coverage + (r.local ? ' (local)' : ''), r.behaviour,
  ])];
  const w = HEADER.map((_, i) => Math.max(...table.map(r => [...r[i]].length)));
  return table.map(r => r.map((c, i) => (i === r.length - 1 ? c : c + ' '.repeat(w[i] - [...c].length))).join('  ').trimEnd());
}

export async function main(args, ctx) {
  let scope = '', json = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') json = true;
    else if (args[i] === '--scope' && i + 1 < args.length && !args[i + 1].startsWith('--')) scope = args[++i];
    else { console.error(USAGE); return 2; }
  }
  const bank = ctx?.bank ?? BANK;
  if (!existsSync(bank)) { console.error(NO_BANK); return 2; }
  const guards = readGuards(bank).filter(g => !scope || g.scope === scope);
  let recs = [];
  try { recs = readSignals(bank); } catch (e) { console.error(`bank: guard list: signals unreadable (${e.code ?? e.message})`); }
  if (!guards.length) { console.log('no guards'); return 0; }
  if (json) {
    console.log(JSON.stringify(rowsOf(guards, recs, { bank, home: HOME }).map(({ id, scope: s, effect, runs, fires, errors, last, coverage, local, changed, failed, behaviour }) => ({ id, scope: s, effect, runs, fires, errors, last, coverage: coverage + (local ? ' (local)' : ''), changed, failed, behaviour }))));
    return 0;
  }
  for (const l of listLines(guards, recs, { bank, home: HOME })) console.log(l);
  return 0;
}
