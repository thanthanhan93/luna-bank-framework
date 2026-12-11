// Grain migration: replaces the week rows of the collector-gated kinds with day rows, one week at a time, taking each day from raw; a stored value stays when raw would only rebuild it from state that has since changed. Used by: bin/feature/audit/audit-snapshot.mjs.
import { DAY_GRAIN_FROM, KIND_TABLE, weekRowAllowed } from '../../entity/audit-kinds.mjs';
import { replaceRows } from '../../entity/audit-history.mjs';
import { COLLECTORS } from './collectors.mjs';

/** @typedef {Record<string, any>} Row */

/** @param {Row[]} history */
const weekRowsToMigrate = history => history.filter(r => Object.hasOwn(DAY_GRAIN_FROM, r.kind) && r.day === undefined && !weekRowAllowed(r.kind, r.week));

/** Key a day row shares with the week row it replaces: its key with the day left out. @param {Row} r */
const weekKeyOf = r => /** @type {(r: Row) => string} */ (KIND_TABLE[/** @type {keyof typeof KIND_TABLE} */ (r.kind)].key)({ ...r, day: undefined });

/** Fields the history stamps on a row when it is written. */
const STAMPED = new Set(['v', 'key', 'at', 'week']);

/** The day row for a week row: when raw holds that one row in the same week, the week row's stored values with the day raw gives (project and note paths resolve against files that may have moved since); otherwise the rows raw gives. @param {Row} legacy @param {Row[]} fresh */
const dayRowsFor = (legacy, fresh) => {
  if (fresh.length !== 1 || fresh[0].week !== legacy.week) return fresh;
  const stored = Object.fromEntries(Object.entries(legacy).filter(([field]) => !STAMPED.has(field)));
  return [{ ...stored, day: fresh[0].day }];
};

/** @param {Row[]} rows @param {(r: Row) => string} by */
const groupBy = (rows, by) => {
  /** @type {Map<string, Row[]>} */
  const groups = new Map();
  for (const r of rows) { const k = by(r), g = groups.get(k); if (g) g.push(r); else groups.set(k, [r]); }
  return groups;
};

/**
 * A week is replaced only when raw still holds every one of its week rows: otherwise the week stays as it is and is reported in `kept`.
 * @param {{ bank: string, now?: number, history: Row[], collectors?: typeof COLLECTORS }} opts
 * @returns {Promise<{ replaced: Record<string, { weeks: number, removed: number, added: number }>, kept: Array<{ kind: string, week: string, rows: number, missing: number }>, failed: string[] }>}
 */
export async function migrateGrain({ bank, now = Date.now(), history, collectors = COLLECTORS }) {
  const result = { replaced: /** @type {Record<string, { weeks: number, removed: number, added: number }>} */ ({}), kept: /** @type {Array<{ kind: string, week: string, rows: number, missing: number }>} */ ([]), failed: /** @type {string[]} */ ([]) };
  for (const [kind, legacy] of groupBy(weekRowsToMigrate(history), r => r.kind)) {
    const entry = collectors.find(c => c.name === kind);
    /** @type {Row[]} */
    let fresh;
    try { fresh = await (await /** @type {NonNullable<typeof entry>} */ (entry).load()).default.collect({ bank, now, history: [] }); }
    catch (e) { result.failed.push(`grain ${kind}: ${/** @type {Error} */ (e).message}`); continue; }
    const byWeekKey = groupBy(fresh, weekKeyOf);
    const drop = new Set(), add = /** @type {Row[]} */ ([]);
    let weeks = 0;
    for (const [week, rows] of groupBy(legacy, r => r.week)) {
      const missing = rows.filter(r => !byWeekKey.has(r.key)).length;
      if (missing) { result.kept.push({ kind, week, rows: rows.length, missing }); continue; }
      weeks++;
      for (const r of rows) { drop.add(`${kind}\n${r.key}`); add.push(...dayRowsFor(r, byWeekKey.get(r.key) ?? [])); }
    }
    if (!weeks) continue;
    try { replaceRows(bank, drop, add, new Date(now)); }
    catch (e) { result.failed.push(`grain ${kind}: ${/** @type {Error} */ (e).message}`); continue; }
    result.replaced[kind] = { weeks, removed: drop.size, added: add.length };
  }
  return result;
}
