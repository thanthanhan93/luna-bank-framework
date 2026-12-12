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

/** Top-level fields the current version of `kind` declares. @param {string} kind */
const currentFields = kind => {
  const k = KIND_TABLE[/** @type {keyof typeof KIND_TABLE} */ (kind)];
  return new Set(['kind', ...Object.keys(/** @type {Record<number, Record<string, unknown>>} */ (k.fields)[k.v]).map(f => f.replace(/^\?/, ''))]);
};

/** The day row for a week row: when raw holds that one row in the same week, the week row's stored values of the fields the current version declares, with the day raw gives (project and note paths resolve against files that may have moved since); otherwise the rows raw gives. @param {Row} legacy @param {Row[]} fresh */
const dayRowsFor = (legacy, fresh) => {
  if (fresh.length !== 1 || fresh[0].week !== legacy.week) return fresh;
  const keep = currentFields(legacy.kind);
  const stored = Object.fromEntries(Object.entries(legacy).filter(([field]) => !STAMPED.has(field) && keep.has(field)));
  return [{ ...stored, day: fresh[0].day }];
};

/** @param {Row[]} rows @param {(r: Row) => string} by */
const groupBy = (rows, by) => {
  /** @type {Map<string, Row[]>} */
  const groups = new Map();
  for (const r of rows) { const k = by(r), g = groups.get(k); if (g) g.push(r); else groups.set(k, [r]); }
  return groups;
};

/** @typedef {{ kind: string, week: string, rows: number, why: string }} KeptWeek */

/**
 * A week is replaced only when raw still holds every one of its week rows and none of its rows lands in a week that stays as week rows: otherwise the week stays as it is and is reported in `kept`.
 * @param {{ bank: string, now?: number, history: Row[], collectors?: typeof COLLECTORS }} opts
 * @returns {Promise<{ replaced: Record<string, { weeks: number, removed: number, added: number }>, kept: KeptWeek[], failed: string[] }>}
 */
export async function migrateGrain({ bank, now = Date.now(), history, collectors = COLLECTORS }) {
  const result = { replaced: /** @type {Record<string, { weeks: number, removed: number, added: number }>} */ ({}), kept: /** @type {KeptWeek[]} */ ([]), failed: /** @type {string[]} */ ([]) };
  for (const [kind, legacy] of groupBy(weekRowsToMigrate(history), r => r.kind)) {
    const entry = collectors.find(c => c.name === kind);
    /** @type {Row[]} */
    let fresh;
    try { fresh = await (await /** @type {NonNullable<typeof entry>} */ (entry).load()).default.collect({ bank, now, history: [] }); }
    catch (e) { result.failed.push(`grain ${kind}: ${/** @type {Error} */ (e).message}`); continue; }
    const byWeekKey = groupBy(fresh, weekKeyOf);
    const plans = new Map([...groupBy(legacy, r => r.week)].map(([week, rows]) => [week, { rows, days: rows.flatMap(r => dayRowsFor(r, byWeekKey.get(r.key) ?? [])), missing: rows.filter(r => !byWeekKey.has(r.key)).length }]));
    const held = new Map([...plans].filter(([, p]) => p.missing).map(([week, p]) => [week, `raw lacks ${p.missing} of its rows`]));
    for (let grew = true; grew;) {
      grew = false;
      for (const [week, p] of plans) {
        const into = p.days.find(d => held.has(d.week));
        if (!held.has(week) && into) { held.set(week, `a resumed session would land in ${into.week}, which stays as week rows`); grew = true; }
      }
    }
    for (const [week, why] of held) result.kept.push({ kind, week, rows: plans.get(week)?.rows.length ?? 0, why });
    const drop = new Set(), add = /** @type {Row[]} */ ([]);
    for (const [week, p] of plans) {
      if (held.has(week)) continue;
      for (const r of p.rows) drop.add(`${kind}\n${r.key}`);
      add.push(...p.days);
    }
    if (!drop.size) continue;
    try { const written = replaceRows(bank, drop, add, new Date(now)); result.replaced[kind] = { weeks: plans.size - held.size, removed: drop.size, added: written.length }; }
    catch (e) { result.failed.push(`grain ${kind}: ${/** @type {Error} */ (e).message}`); }
  }
  return result;
}
