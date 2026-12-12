// bank audit report: runs the measures on the collected history and prints one line per result.
import { BANK } from '../../infra/roots.mjs';
import { comparePeriods } from '../../entity/period.mjs';


/**
 * @template {Record<string, unknown> & { period: unknown, base: string }} T
 * @param {T[]} results
 * @param {boolean} all
 * @returns {T[]}
 */
export function newest(results, all) {
  if (all) return results;
  const top = new Map();
  for (const r of results) if (typeof r.period === 'string' && (!top.has(r.base) || comparePeriods(r.period, top.get(r.base)) > 0)) top.set(r.base, r.period);
  return results.filter(r => r.period === null || r.period === top.get(r.base));
}

/** @param {{ id: unknown, period?: unknown, error?: unknown, value?: unknown, n?: unknown, unit?: unknown, missing: unknown[], current?: unknown, covers?: { sessions?: unknown[], topic?: unknown, live?: unknown } }} r */
export const line = r => `${r.id}  ${r.period ?? '-'}  ${r.error ? `error: ${r.error}` : `${r.value === null ? 'null' : r.value}  n=${r.n}  ${r.unit}`}${r.missing.length ? `  missing: ${r.missing.join(',')}` : ''}${Array.isArray(r.covers?.sessions) && r.covers.sessions.length ? `  sessions: ${r.covers.sessions.join(',')}` : ''}${r.covers?.topic ? `  topic: ${r.covers.topic}` : ''}${r.covers?.live === true ? '  live' : r.covers?.live === false ? '  not yet reliable' : ''}${r.current ? '  (current)' : ''}`;

/**
 * One result per measure period of its own window: the coarser calendar grains of a recompute measure (`coarser: true`) are for `bank ui`, and would outrank the measure's own newest period.
 * @param {{ bank?: string, now?: number, id?: string | null, all?: boolean, offline?: boolean }} opts
 * @returns {Promise<{ error?: string, results?: Array<Record<string, unknown>>, skippedRows?: string[], skippedMeasures?: string[] }>}
 */
export async function report({ bank, now = Date.now(), id = null, all = false, offline = false }) {
  const { runMeasures } = await import('./measure-run.mjs'), { MEASURES } = await import('./measures.mjs');
  const known = MEASURES.map(m => m.name);
  if (id && !known.includes(id)) return { error: `unknown measure id ${id} (known: ${known.join(', ')})` };
  const run = await runMeasures({ bank, now, ids: id ? [id] : null, offline });
  const rows = new Map(await Promise.all(MEASURES.map(async m => /** @type {[string, string]} */ ([m.name, (await m.load()).default.row]))));
  const tagged = run.results.filter(r => !r.coarser).map(r => ({ ...r, base: known.find(k => r.id === k || r.id.startsWith(`${k}.`)) ?? r.id }));
  return { ...run, results: newest(tagged, all).map(({ base, ...r }) => ({ ...r, row: rows.get(base) ?? null })) };
}

const USAGE = 'usage: bank.mjs audit report [--id x] [--all] [--json] [--offline] | --pr <n> [--json]';

/** @param {string[]} args @param {string} [bank] @param {Record<string, unknown>} [opts] */
export async function reportMain(args, bank = BANK, opts = {}) {
  const eq = args.find(a => a.startsWith('--id=')), at = args.indexOf('--id'), id = eq ? eq.slice(5) : at >= 0 ? args[at + 1] : null;
  if ((eq || at >= 0) && !id) { console.error(USAGE); return 2; }
  const prEq = args.find(a => a.startsWith('--pr=')), prAt = args.indexOf('--pr'), hasPr = Boolean(prEq || prAt >= 0);
  const rawPr = prEq ? prEq.slice(5) : prAt >= 0 ? args[prAt + 1] : null;
  if (hasPr) {
    if (eq || at >= 0 || args.includes('--all') || !rawPr || !/^[1-9]\d*$/.test(rawPr)) { console.error(USAGE); return 2; }
    const { prImpact, formatPrImpact } = await import('./pr-impact.mjs');
    const impact = await prImpact({ pr: Number(rawPr), bank, offline: args.includes('--offline'), runReport: report, ...opts });
    if (args.includes('--json')) console.log(JSON.stringify(impact, null, 2));
    else for (const l of formatPrImpact(impact)) console.log(l);
    return 0;
  }
  const r = await report({ bank, id, all: args.includes('--all'), offline: args.includes('--offline') });
  if (r.error) { console.error(`bank: audit report: ${r.error}`); return 2; }
  const results = /** @type {Array<{ id: unknown, row?: unknown, missing: unknown[] }>} */ (r.results);
  const skippedRows = /** @type {string[]} */ (r.skippedRows);
  const skippedMeasures = /** @type {string[]} */ (r.skippedMeasures);
  if (args.includes('--json')) { console.log(JSON.stringify({ results, skipped: skippedMeasures.sort() }, null, 2)); return 0; }
  const groups = new Map();
  for (const x of results) groups.set(x.row, [...(groups.get(x.row) ?? []), x]);
  for (const [row, xs] of [...groups].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) { console.log(`${row}`); for (const x of xs) console.log(`  ${line(x)}`); }
  for (const s of skippedRows) console.error(`bank: audit report: row skipped: ${s}`);
  for (const m of skippedMeasures) console.error(`bank: audit report: ${m} skipped (--offline)`);
  return 0;
}
