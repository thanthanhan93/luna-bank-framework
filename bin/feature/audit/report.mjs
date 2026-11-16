// bank audit report: runs the measures on the collected history and prints one line per result.
import { BANK } from '../../infra/roots.mjs';


// The newest period of each measure id family (the id without its `.<split>` suffix) unless `all`.
export function newest(results, all) {
  if (all) return results;
  const top = new Map();
  for (const r of results) if (r.period !== null && (!top.has(r.base) || r.period > top.get(r.base))) top.set(r.base, r.period);
  return results.filter(r => r.period === null || r.period === top.get(r.base));
}

export const line = r => `${r.id}  ${r.period ?? '-'}  ${r.error ? `error: ${r.error}` : `${r.value === null ? 'null' : r.value}  n=${r.n}  ${r.unit}`}${r.missing.length ? `  missing: ${r.missing.join(',')}` : ''}${r.current ? '  (current)' : ''}`;

export async function report({ bank, now = Date.now(), id = null, all = false, offline = false }) {
  // dynamic: a static import would put the measure engine on the hot path of `audit` (structure[hotpath])
  const { runMeasures } = await import('./measure-run.mjs'), { MEASURES } = await import('./measures.mjs');
  const known = MEASURES.map(m => m.name);
  if (id && !known.includes(id)) return { error: `unknown measure id ${id} (known: ${known.join(', ')})` };
  const run = await runMeasures({ bank, now, ids: id ? [id] : null, offline });
  const rows = new Map(await Promise.all(MEASURES.map(async m => [m.name, (await m.load()).default.row])));
  const tagged = run.results.map(r => ({ ...r, base: known.find(k => r.id === k || r.id.startsWith(`${k}.`)) ?? r.id }));
  return { ...run, results: newest(tagged, all).map(({ base, ...r }) => ({ ...r, row: rows.get(base) ?? null })) };
}

export async function reportMain(args, bank = BANK) {
  const eq = args.find(a => a.startsWith('--id=')), at = args.indexOf('--id'), id = eq ? eq.slice(5) : at >= 0 ? args[at + 1] : null;
  if ((eq || at >= 0) && !id) { console.error('usage: bank.mjs audit report [--id x] [--all] [--json] [--offline]'); return 2; }
  const r = await report({ bank, id, all: args.includes('--all'), offline: args.includes('--offline') });
  if (r.error) { console.error(`bank: audit report: ${r.error}`); return 2; }
  if (args.includes('--json')) { console.log(JSON.stringify({ results: r.results, skipped: r.skippedMeasures.sort() }, null, 2)); return 0; }
  const groups = new Map();
  for (const x of r.results) groups.set(x.row, [...(groups.get(x.row) ?? []), x]);
  for (const [row, xs] of [...groups].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) { console.log(`${row}`); for (const x of xs) console.log(`  ${line(x)}`); }
  for (const s of r.skippedRows) console.error(`bank: audit report: row skipped: ${s}`);
  for (const m of r.skippedMeasures) console.error(`bank: audit report: ${m} skipped (--offline)`);
  return 0;
}
