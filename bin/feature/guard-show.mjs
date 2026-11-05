// Guard show: prints the full block of one guard (declaration, counts per version, per-CLI coverage, message, check.mjs source). Used by: bin/cmd/guard.mjs (lazy).
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readGuards, CHECK_FILE } from '../entity/guard.mjs';
import { readSignals } from '../entity/guard-signal.mjs';
import { SILENT, CLIS, findGuard, tally, byVersion, coverage, cliCoverage, eventsOf, clisOf } from '../entity/guard-view.mjs';
import { BANK, HOME, NO_BANK } from '../infra/roots.mjs';
import { load2 } from '../infra/fs.mjs';
import { one } from '../infra/util.mjs';

const USAGE = 'usage: bank.mjs guard show <id> [--scope <scope>]';
const join2 = (v, sep) => (v == null ? [] : [].concat(v)).map(x => one(x)).join(sep);
const indent = text => {
  const t = text.replace(/\r\n/g, '\n').replace(/\n$/, '');
  return t.trim() === '' ? ['  (empty)'] : t.split('\n').map(l => '  ' + l);
};
const fixtureCount = dir => { try { return readdirSync(join(dir, 'fixtures')).filter(f => f.endsWith('.json')).length; } catch { return 0; } };
const counts = t => `runs=${t.runs} fires=${t.fires} errors=${t.errors} caps=${t.caps} pending=${t.pending} delivered=${t.delivered}`;
const silentCounts = t => ` changed=${t.changed} unchanged=${t.unchanged} ran=${t.ran} failed=${t.failed}`;

export async function showLines(guard, recs, { bank, home = HOME, snapRoot }) {
  const fm = guard.fm ?? {}, effect = String(fm.effect ?? ''), silent = SILENT.includes(effect);
  const extra = t => (silent ? silentCounts(t) : '');
  const cov = coverage(guard.fm, { bank, home });
  const out = [
    `id: ${guard.id}`,
    `scope: ${guard.scope}`,
    `behaviour: ${one(fm.behaviour ?? '')}`,
    `witness: ${join2(fm.source, ' | ')}`,
    `parent: ${one(fm.parent ?? '')}`,
    `event: ${eventsOf(fm).join(', ')}`,
    `fact: ${one(fm.fact ?? '')}`,
    `effect: ${effect}`,
    `agent sees fire: ${silent ? 'no' : 'yes'}`,
    `cli: ${clisOf(fm).join(', ')}`,
    `created: ${one(fm.created ?? '')}`,
    `version: ${guard.version}`,
  ];
  if (fm['false-positive'] !== undefined) out.push(`false-positive: ${one(fm['false-positive'])}`);
  out.push(`tests: ${fixtureCount(guard.dir)} fixture(s)`);
  out.push(`counts (all versions): ${counts(tally(recs, guard.id))}${extra(tally(recs, guard.id))}`);
  for (const v of byVersion(recs, guard.id)) out.push(`counts v${v.version}${v.version === guard.version ? ' (current)' : ''}: ${counts(v)}${extra(v)}`);
  for (const cli of CLIS) out.push(`coverage ${cliCoverage(guard, cli, cov).line}`);
  out.push(`parent coverage: ${cov.line}`);
  if (effect === 'snapshot') {
    const { snapshotRoot, SNAPSHOT_RETENTION_DAYS } = await import('./guard-effect-snapshot.mjs'); // lazy: a hot command must not reach a cold feature statically
    out.push(`snapshots: ${join(snapRoot ?? snapshotRoot(), guard.id)}/ (kept ${SNAPSHOT_RETENTION_DAYS} days)`);
  }
  out.push('message:', ...indent(guard.body ?? ''));
  if (guard.hasCheck) out.push('check.mjs (trusted code):', ...indent(load2(join(guard.dir, CHECK_FILE))));
  return out;
}

export async function main(args, ctx) {
  let id = '', scope = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--scope' && i + 1 < args.length && !args[i + 1].startsWith('--')) scope = args[++i];
    else if (!args[i].startsWith('--') && !id) id = args[i];
    else { console.error(USAGE); return 2; }
  }
  if (!id) { console.error(USAGE); return 2; }
  const bank = ctx?.bank ?? BANK;
  if (!existsSync(bank)) { console.error(NO_BANK); return 2; }
  const found = findGuard(readGuards(bank), id, scope);
  if (found.error === 'unknown') { console.error(`bank: guard show: unknown guard ${id}`); return 2; }
  if (found.error === 'ambiguous') { console.error(`bank: guard show: ${id} is declared in scopes ${found.scopes.join(', ')}; pass --scope <scope>`); return 2; }
  let recs = [];
  try { recs = readSignals(bank); } catch (e) { console.error(`bank: guard show: signals unreadable (${e.code ?? e.message})`); }
  for (const l of await showLines(found.guard, recs, { bank, home: HOME })) console.log(l);
  return 0;
}
