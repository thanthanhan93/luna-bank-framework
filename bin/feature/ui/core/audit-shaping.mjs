// Audit data shaping helpers for suffix aggregation, grouping, guard fires, and p50-p95 bands. Used by: bin/feature/ui/core/audit-data.mjs, bin/feature/ui/core/audit-catalog.mjs.
import { CLIS, ROLES } from './charts.mjs';
import { parseRowPeriod, shapeDayRows, shapeWeekRows, extractSeries } from './audit-data.mjs';
import { combineSamples, commonCombineKind, sampleOf } from '../../../entity/audit-combine.mjs';
import { isoWeek, dayOf, monthOf, weekOfDay, monthOfDay, expandRange, comparePeriods } from '../../../entity/period.mjs';

/** @typedef {import('./audit-data.mjs').MeasureRow} MeasureRow */
/** @typedef {import('./audit-data.mjs').ShapedSeries} ShapedSeries */
/** @typedef {import('./audit-data.mjs').Sample} Sample */

/** @param {string} raw */
export function classifyCli(raw) {
  const s = raw.replace(/^cli\./, '');
  if (s === 'claude-code' || s === 'claude') return 'claude';
  return CLIS.includes(s) ? s : 'other';
}

const CURATE_AGENTS = new Set(['curate-extractor', 'curate-drafter', 'curate-writer', 'curate-dedup']);

/**
 * Role bucket of a raw role name; the owner session (`user`) has none unless `keepUser` (Live views).
 * @param {string} raw @param {boolean} [keepUser]
 * @returns {string | null}
 */
export function classifyRole(raw, keepUser = false) {
  if (raw === 'user') return keepUser ? 'user' : null;
  if (CURATE_AGENTS.has(raw)) return 'curate';
  return ROLES.includes(raw) ? raw : 'other';
}

/** @param {string} raw */
export function classifyModel(raw) {
  const s = raw.toLowerCase();
  if (s.includes('opus')) return 'opus';
  if (s.includes('sonnet')) return 'sonnet';
  if (s.includes('gemini')) return 'gemini';
  return 'other';
}

/**
 * Kind that joins `count` suffix rows of one period: the explicit one, else the series' own kind; a recompute series cannot join two rows without an explicit one.
 * @param {number} count
 * @param {import('./audit-data.mjs').Agg | undefined} merge
 * @param {import('./audit-data.mjs').Agg} agg
 * @returns {import('./audit-data.mjs').Agg}
 */
function joinKind(count, merge, agg) {
  if (merge) return merge;
  if (agg === 'recompute' && count > 1) throw new Error('a recompute series needs an explicit merge kind to join its suffix rows');
  return agg;
}

/**
 * Aggregate all suffix rows matching `${measureId}.*` (or exact `measureId`) into one series.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {{ per?: 'day' | 'week' | 'month', merge?: import('./audit-data.mjs').Agg, nowDay?: string, nowWeek?: string, nowMonth?: string, filter?: (suffix: string, row: MeasureRow) => boolean }} [opts]
 * @returns {ShapedSeries}
 */
export function aggregateSuffixSeries(results, measureId, opts = {}) {
  const prefix = `${measureId}.`;
  /** @type {Array<Sample & { kind: string, period: string, suffix: string, row: MeasureRow }>} */
  const matched = [];
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (parsed.baseId !== measureId && !parsed.baseId.startsWith(prefix)) continue;
    const suffix = parsed.baseId === measureId ? '' : parsed.baseId.slice(prefix.length);
    if (opts.filter && !opts.filter(suffix, r)) continue;
    matched.push({ kind: parsed.kind, period: parsed.period, suffix, row: r, ...sampleOf(r) });
  }

  const agg = commonCombineKind(matched.map((m) => m.row));
  const dayRecs = matched.filter((m) => m.kind === 'day');
  const weekRecs = matched.filter((m) => m.kind === 'week');
  const monthRecs = matched.filter((m) => m.kind === 'month');
  const used = dayRecs.length ? dayRecs : weekRecs.length ? weekRecs : monthRecs.length ? monthRecs : matched;
  const missingSet = new Set();
  let unit = null;
  for (const m of used) {
    if (!unit && m.row.unit) unit = m.row.unit;
    if (Array.isArray(m.row.missing)) for (const f of m.row.missing) missingSet.add(f);
  }
  const missingFields = [...missingSet].sort();
  const allMissing = used.length > 0 && !used.some((m) => m.value != null) && missingSet.size > 0;

  /** @param {typeof matched} recs */
  const combineByPeriod = (recs) => {
    const byPeriod = /** @type {Map<string, Sample[]>} */ (new Map());
    for (const m of recs) {
      let list = byPeriod.get(m.period);
      if (!list) byPeriod.set(m.period, list = []);
      if (m.value != null || m.num != null || m.samples?.length) list.push(m);
    }
    return new Map([...byPeriod].map(([period, list]) => [period, list.length ? combineSamples(list, joinKind(list.length, opts.merge, agg)) : { value: null, n: null }]));
  };

  if (!dayRecs.length && !weekRecs.length && monthRecs.length) {
    const byMonth = combineByPeriod(monthRecs);
    const months = [...byMonth.keys()].sort(comparePeriods);
    const periods = expandRange(months[0], months[months.length - 1]);
    const nowMonth = opts.nowMonth || monthOf(Date.now());
    return {
      kind: 'month',
      periods,
      run: periods.map((p) => p === nowMonth),
      values: periods.map((p) => byMonth.get(p)?.value ?? null),
      counts: periods.map((p) => byMonth.get(p)?.n ?? null),
      unit,
      missingFields,
      allMissing,
      storedWeekly: false,
      isNonPeriod: false,
    };
  }

  if (!dayRecs.length && !weekRecs.length && matched.length) {
    const latestBySuffix = new Map(matched.map((m) => [m.suffix, m]));
    const latest = [...latestBySuffix.values()];
    const known = latest.filter((m) => m.value != null);
    const { value, n } = known.length ? combineSamples(known, joinKind(known.length, opts.merge, agg)) : { value: null, n: null };
    return {
      kind: 'non-period',
      periods: [latest[latest.length - 1].period || 'all'],
      run: [false],
      values: [value],
      counts: [n],
      unit,
      missingFields,
      allMissing,
      storedWeekly: false,
      isNonPeriod: true,
    };
  }

  const weekRows = [...combineByPeriod(weekRecs)].map(([period, sample]) => ({ period, ...sample }));
  if (dayRecs.length) {
    const dayRows = [...combineByPeriod(dayRecs)].map(([period, sample]) => ({ period, ...sample }));
    const monthRows = [...combineByPeriod(monthRecs)].map(([period, sample]) => ({ period, ...sample }));
    return shapeDayRows(dayRows, { ...opts, agg, weekRows, monthRows, unit, missingFields, allMissing });
  }
  return shapeWeekRows(weekRows, { ...opts, agg, unit, missingFields, allMissing });
}

/**
 * Group suffix rows of a measure into named series via a classifier.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {(suffix: string, row: MeasureRow) => string | null} classifyFn
 * @param {{ per?: 'day' | 'week' | 'month', merge?: import('./audit-data.mjs').Agg, nowDay?: string, nowWeek?: string, nowMonth?: string, keys?: readonly string[] }} [opts]
 */
export function groupSeriesBySuffix(results, measureId, classifyFn, opts = {}) {
  /** @type {MeasureRow[]} */
  const kindRows = [];
  const prefix = `${measureId}.`;
  const byGroupDay = /** @type {Map<string, Map<string, Sample[]>>} */ (new Map());
  const byGroupWeek = /** @type {Map<string, Map<string, Sample[]>>} */ (new Map());
  const allDays = new Set();
  const allWeeks = new Set();
  const missingSet = new Set();
  let matchedCount = 0;
  let hasNumeric = false;

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || (parsed.kind !== 'day' && parsed.kind !== 'week')) continue;
    const suffix = parsed.baseId.slice(prefix.length);
    const grp = classifyFn(suffix, r);
    if (!grp) continue;
    matchedCount++;
    kindRows.push(r);
    const byGroup = parsed.kind === 'day' ? byGroupDay : byGroupWeek;
    (parsed.kind === 'day' ? allDays : allWeeks).add(parsed.period);
    if (Array.isArray(r.missing)) for (const f of r.missing) missingSet.add(f);
    const sample = sampleOf(r);
    if (sample.value != null || sample.num != null || sample.samples?.length) {
      if (sample.value != null) hasNumeric = true;
      let gw = byGroup.get(grp);
      if (!gw) byGroup.set(grp, gw = new Map());
      let list = gw.get(parsed.period);
      if (!list) gw.set(parsed.period, list = []);
      list.push(sample);
    }
  }

  const agg = commonCombineKind(kindRows);
  const keys = opts.keys
    ? [...opts.keys].filter((k) => byGroupDay.has(k) || byGroupWeek.has(k))
    : [...new Set([...byGroupDay.keys(), ...byGroupWeek.keys()])];
  const groups = /** @type {Map<string, Array<number | null>>} */ (new Map());
  let periods = /** @type {string[]} */ ([]);
  let run = /** @type {boolean[]} */ ([]);
  let storedWeekly = false;

  /** @param {Map<string, Sample[]> | undefined} gw @param {Set<string>} periodSet */
  const toRows = (gw, periodSet) => [...periodSet].map((period) => {
    const list = gw?.get(period);
    if (!list || !list.length) return { period, value: null, n: null };
    return { period, ...combineSamples(list, joinKind(list.length, opts.merge, agg)) };
  });

  for (const k of keys) {
    const weekRows = toRows(byGroupWeek.get(k), allWeeks);
    const shaped = allDays.size
      ? shapeDayRows(toRows(byGroupDay.get(k), allDays), { ...opts, agg, weekRows })
      : shapeWeekRows(weekRows, { ...opts, agg });
    if (!periods.length && shaped.periods.length) {
      periods = shaped.periods;
      run = shaped.run;
      storedWeekly = shaped.storedWeekly;
    }
    groups.set(k, shaped.values);
  }

  return {
    periods,
    run,
    storedWeekly,
    groups,
    allMissing: matchedCount > 0 && !hasNumeric && missingSet.size > 0,
  };
}

/**
 * Shape guard-block-fires-per-session or guard-inject-fires-per-session rows:
 * each row is fires/session for (guard, platform); total rate = sum(value * n) / sum(distinct platform n).
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {{ per?: 'day' | 'week' | 'month', nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 * @returns {ShapedSeries}
 */
export function shapeGuardFires(results, measureId, opts = {}) {
  const prefix = `${measureId}.`;
  /** @type {MeasureRow[]} */
  const kindRows = [];
  const byDay = /** @type {Map<string, { fires: number, platN: Map<string, number> }>} */ (new Map());
  const byWeek = /** @type {Map<string, { fires: number, platN: Map<string, number> }>} */ (new Map());

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || (parsed.kind !== 'day' && parsed.kind !== 'week')) continue;
    const suffix = parsed.baseId.slice(prefix.length);
    const dot = suffix.lastIndexOf('.');
    const platform = dot >= 0 ? suffix.slice(dot + 1) : suffix;
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : 0;
    if (val == null || n <= 0) continue;
    kindRows.push(r);
    const target = parsed.kind === 'day' ? byDay : byWeek;
    let w = target.get(parsed.period);
    if (!w) target.set(parsed.period, w = { fires: 0, platN: new Map() });
    w.fires += val * n;
    w.platN.set(platform, Math.max(w.platN.get(platform) || 0, n));
  }

  /** @param {Map<string, { fires: number, platN: Map<string, number> }>} map */
  const toRows = (map) => [...map.entries()].map(([period, w]) => {
    let sessions = 0;
    for (const n of w.platN.values()) sessions += n;
    return { period, value: sessions > 0 ? w.fires / sessions : null, n: sessions };
  });
  const weekRows = toRows(byWeek);
  const agg = commonCombineKind(kindRows);
  if (byDay.size) {
    return shapeDayRows(toRows(byDay), { ...opts, weekRows, agg, unit: 'fires/session', allMissing: false });
  }
  return shapeWeekRows(weekRows, { ...opts, agg, unit: 'fires/session', allMissing: false });
}

/**
 * Extract p50..p95 band series per group.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {(suffix: string, row: MeasureRow) => { group: string, stat: 'p50' | 'p95' } | null} parseFn
 * @param {{ per?: 'day' | 'week' | 'month', nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 */
export function extractBandSeries(results, measureId, parseFn, opts = {}) {
  const prefix = `${measureId}.`;
  /** @type {MeasureRow[]} */
  const kindRows = [];
  /** @typedef {{ period: string, value: number | null, n: number | null }} BandRow */
  const byGroupStat = /** @type {Map<string, { p50Day: BandRow[], p95Day: BandRow[], p50Week: BandRow[], p95Week: BandRow[] }>} */ (new Map());
  const allDays = new Set();
  const allWeeks = new Set();

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || (parsed.kind !== 'day' && parsed.kind !== 'week')) continue;
    const info = parseFn(parsed.baseId.slice(prefix.length), r);
    if (!info) continue;
    kindRows.push(r);
    (parsed.kind === 'day' ? allDays : allWeeks).add(parsed.period);
    let entry = byGroupStat.get(info.group);
    if (!entry) byGroupStat.set(info.group, entry = { p50Day: [], p95Day: [], p50Week: [], p95Week: [] });
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : null;
    const key = /** @type {'p50Day' | 'p95Day' | 'p50Week' | 'p95Week'} */ (`${info.stat}${parsed.kind === 'day' ? 'Day' : 'Week'}`);
    entry[key].push({ period: parsed.period, value: val, n });
  }

  const dayList = [...allDays].sort(comparePeriods);
  const weekList = [...allWeeks].sort(comparePeriods);
  let periods = /** @type {string[]} */ ([]);
  let run = /** @type {boolean[]} */ ([]);
  let storedWeekly = false;
  const bands = /** @type {Map<string, { p50: Array<number | null>, p95: Array<number | null> }>} */ (new Map());

  if (!dayList.length && !weekList.length) return { periods, run, storedWeekly, bands };

  const agg = commonCombineKind(kindRows);
  const dummy = dayList.length
    ? shapeDayRows(dayList.map((period) => ({ period, value: 0, n: 1 })), { ...opts, agg, weekRows: weekList.map((period) => ({ period, value: 0, n: 1 })) })
    : shapeWeekRows(weekList.map((period) => ({ period, value: 0, n: 1 })), { ...opts, agg });
  periods = dummy.periods;
  run = dummy.run;
  storedWeekly = dummy.storedWeekly;

  for (const [grp, entry] of byGroupStat) {
    const s50 = entry.p50Day.length
      ? shapeDayRows(entry.p50Day, { ...opts, weekRows: entry.p50Week, agg })
      : shapeWeekRows(entry.p50Week, { ...opts, agg });
    const s95 = entry.p95Day.length
      ? shapeDayRows(entry.p95Day, { ...opts, weekRows: entry.p95Week, agg })
      : shapeWeekRows(entry.p95Week, { ...opts, agg });
    bands.set(grp, {
      p50: periods.map((p) => { const i = s50.periods.indexOf(p); return i >= 0 ? s50.values[i] : null; }),
      p95: periods.map((p) => { const i = s95.periods.indexOf(p); return i >= 0 ? s95.values[i] : null; }),
    });
  }
  return { periods, run, storedWeekly, bands };
}

/**
 * Shape `session-start-composition.<scope>.{rules,index,skills,works}` by picking the largest scope per week.
 * @param {MeasureRow[] | null | undefined} results
 * @param {{ per?: 'day' | 'week' | 'month', nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 */
export function shapeSessionStartComposition(results, opts = {}) {
  const prefix = 'session-start-composition.';
  /** @type {MeasureRow[]} */
  const kindRows = [];
  const byDayScope = /** @type {Map<string, Map<string, { rules: number, index: number, skills: number, works: number }>>} */ (new Map());
  const byWeekScope = /** @type {Map<string, Map<string, { rules: number, index: number, skills: number, works: number }>>} */ (new Map());
  const missingSet = new Set();
  let matched = 0;
  let hasNum = false;

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || (parsed.kind !== 'day' && parsed.kind !== 'week')) continue;
    const rest = parsed.baseId.slice(prefix.length);
    const dot = rest.lastIndexOf('.');
    if (dot < 0) continue;
    const scope = rest.slice(0, dot);
    const part = rest.slice(dot + 1);
    if (part !== 'rules' && part !== 'index' && part !== 'skills' && part !== 'works') continue;
    matched++;
    kindRows.push(r);
    if (Array.isArray(r.missing)) for (const f of r.missing) missingSet.add(f);
    if (r.value == null || !Number.isFinite(Number(r.value))) continue;
    hasNum = true;
    const target = parsed.kind === 'day' ? byDayScope : byWeekScope;
    let wm = target.get(parsed.period);
    if (!wm) target.set(parsed.period, wm = new Map());
    let sc = wm.get(scope);
    if (!sc) wm.set(scope, sc = { rules: 0, index: 0, skills: 0, works: 0 });
    sc[part] = Number(r.value);
  }

  /** @param {Map<string, Map<string, { rules: number, index: number, skills: number, works: number }>>} map */
  const pickRows = (map) => {
    /** @type {Array<{ period: string, value: number | null, n: number | null }>} */
    const rules = [];
    /** @type {Array<{ period: string, value: number | null, n: number | null }>} */
    const index = [];
    /** @type {Array<{ period: string, value: number | null, n: number | null }>} */
    const skills = [];
    for (const [period, wm] of map) {
      let best = /** @type {{ rules: number, index: number, skills: number, works: number } | null} */ (null);
      let bestTot = -1;
      for (const sc of wm.values()) {
        const tot = sc.rules + sc.index + sc.skills + sc.works;
        if (tot > bestTot) { bestTot = tot; best = sc; }
      }
      if (!best) continue;
      rules.push({ period, value: best.rules, n: 1 });
      index.push({ period, value: best.index, n: 1 });
      skills.push({ period, value: best.skills, n: 1 });
    }
    return { rules, index, skills };
  };

  const agg = commonCombineKind(kindRows);
  const wRows = pickRows(byWeekScope);
  const dRows = pickRows(byDayScope);
  const shapePart = (/** @type {Array<{ period: string, value: number | null, n: number | null }>} */ d, /** @type {Array<{ period: string, value: number | null, n: number | null }>} */ w) =>
    (dRows.rules.length ? shapeDayRows(d, { ...opts, weekRows: w, agg }) : shapeWeekRows(w, { ...opts, agg }));

  const sR = shapePart(dRows.rules, wRows.rules);
  const sI = shapePart(dRows.index, wRows.index);
  const sS = shapePart(dRows.skills, wRows.skills);
  return {
    periods: sR.periods,
    run: sR.run,
    storedWeekly: sR.storedWeekly,
    rules: sR.values,
    index: sI.values,
    skills: sS.values,
    allMissing: matched > 0 && !hasNum && missingSet.size > 0,
  };
}

/**
 * Shape `rule-skill-stock` total layer tokens per period and per-scope counts/tokens for latest period.
 * @param {MeasureRow[] | null | undefined} results
 * @param {{ per?: 'day' | 'week' | 'month', nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 */
export function shapeRuleSkillStock(results, opts = {}) {
  const sRule = extractSeries(results, 'rule-skill-stock', { ...opts, suffix: 'total.rule-tokens' });
  const sDesc = extractSeries(results, 'rule-skill-stock', { ...opts, suffix: 'total.skill-desc-tokens' });
  const sBody = extractSeries(results, 'rule-skill-stock', { ...opts, suffix: 'total.skill-body-tokens' });
  const skillTokens = sRule.periods.map((p) => {
    const di = sDesc.periods.indexOf(p);
    const bi = sBody.periods.indexOf(p);
    const dv = di >= 0 ? sDesc.values[di] : null;
    const bv = bi >= 0 ? sBody.values[bi] : null;
    return dv == null && bv == null ? null : (dv ?? 0) + (bv ?? 0);
  });

  const prefix = 'rule-skill-stock.';
  let latestDay = '';
  let latestWeek = '';
  for (const r of results || []) {
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix)) continue;
    if (parsed.kind === 'day' && parsed.period > latestDay) latestDay = parsed.period;
    else if (parsed.kind === 'week' && parsed.period > latestWeek) latestWeek = parsed.period;
  }
  const latestPeriod = latestDay || latestWeek;

  const byScope = /** @type {Map<string, { scope: string, rules: number, skills: number, tokens: number }>} */ (new Map());
  if (latestPeriod) {
    for (const r of results || []) {
      const parsed = parseRowPeriod(r);
      if (!parsed.baseId.startsWith(prefix) || parsed.period !== latestPeriod || r.value == null) continue;
      const rest = parsed.baseId.slice(prefix.length);
      const dot = rest.lastIndexOf('.');
      if (dot < 0) continue;
      const scope = rest.slice(0, dot);
      const key = rest.slice(dot + 1);
      if (scope === 'total') continue;
      let entry = byScope.get(scope);
      if (!entry) byScope.set(scope, entry = { scope, rules: 0, skills: 0, tokens: 0 });
      const val = Number(r.value);
      if (key === 'rule-count') entry.rules = val;
      else if (key === 'skill-count') entry.skills = val;
      else if (key === 'rule-tokens' || key === 'skill-desc-tokens' || key === 'skill-body-tokens') entry.tokens += val;
    }
  }
  const scopeRows = [...byScope.values()].sort((a, b) => b.tokens - a.tokens);

  return {
    periods: sRule.periods,
    run: sRule.run,
    storedWeekly: sRule.storedWeekly,
    ruleTokens: sRule.values,
    skillTokens,
    scopeRows,
    allMissing: sRule.allMissing && sDesc.allMissing && sBody.allMissing,
  };
}

/**
 * Extract batch token savings from `cleanup-tokens-saved-per-batch.batch-*`.
 * @param {MeasureRow[] | null | undefined} results
 */
export function shapeCleanupBatches(results) {
  const prefix = 'cleanup-tokens-saved-per-batch.batch-';
  /** @type {Array<{ label: string, tokens: number }>} */
  const batches = [];
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix) || r.value == null) continue;
    batches.push({ label: r.id.slice(prefix.length), tokens: Number(r.value) });
  }
  batches.sort((a, b) => a.label.localeCompare(b.label));
  return { batches };
}

/**
 * Shape `cleanup-actions-per-month` counts and tokens saved per action kind across periods.
 * @param {MeasureRow[] | null | undefined} results
 * @param {{ per?: 'day' | 'week' | 'month', nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 */
export function shapeCleanupActions(results, opts = {}) {
  const prefix = 'cleanup-actions-per-month.clean-';
  /** @type {Array<{ kind: 'day' | 'month', period: string, actionKind: string, metric: 'count' | 'tokens', value: number }>} */
  const dayRows = [];
  /** @type {Array<{ kind: 'day' | 'month', period: string, actionKind: string, metric: 'count' | 'tokens', value: number }>} */
  const monthRows = [];

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix) || r.value == null) continue;
    const parsed = parseRowPeriod(r);
    if (parsed.kind !== 'day' && parsed.kind !== 'month') continue;
    const m = parsed.baseId.slice(prefix.length).match(/^(.+)-(count|tokens)$/);
    if (!m) continue;
    const entry = {
      kind: parsed.kind,
      period: parsed.period,
      actionKind: m[1],
      metric: /** @type {'count' | 'tokens'} */ (m[2]),
      value: Number(r.value),
    };
    if (parsed.kind === 'day') dayRows.push(entry);
    else monthRows.push(entry);
  }

  const byKindPeriod = /** @type {Map<string, Map<string, { count: number, tokens: number }>>} */ (new Map());
  /** @param {string} actionKind @param {string | null} bucket @param {'count' | 'tokens'} metric @param {number} value */
  const addCell = (actionKind, bucket, metric, value) => {
    if (bucket === null) return;
    let km = byKindPeriod.get(actionKind);
    if (!km) byKindPeriod.set(actionKind, km = new Map());
    let cell = km.get(bucket);
    if (!cell) km.set(bucket, cell = { count: 0, tokens: 0 });
    cell[metric] += value;
  };

  const per = opts.per || 'week';
  let now = opts.nowMonth || monthOf(Date.now());
  if (dayRows.length) {
    if (per === 'day') {
      now = opts.nowDay || dayOf(Date.now());
      for (const r of dayRows) addCell(r.actionKind, r.period, r.metric, r.value);
    } else if (per === 'week') {
      now = opts.nowWeek || isoWeek();
      for (const r of dayRows) addCell(r.actionKind, weekOfDay(r.period), r.metric, r.value);
    } else {
      const dayMonths = new Set(dayRows.map((r) => monthOfDay(r.period)));
      for (const r of monthRows) {
        if (!dayMonths.has(r.period)) addCell(r.actionKind, r.period, r.metric, r.value);
      }
      for (const r of dayRows) addCell(r.actionKind, monthOfDay(r.period), r.metric, r.value);
    }
  } else {
    for (const r of monthRows) addCell(r.actionKind, r.period, r.metric, r.value);
  }

  const periodSet = new Set();
  for (const km of byKindPeriod.values()) for (const p of km.keys()) periodSet.add(p);
  const periods = [...periodSet].sort(comparePeriods);
  const run = periods.map((p) => p === now);
  const kinds = [...byKindPeriod.entries()].map(([kind, km]) => ({
    kind,
    counts: periods.map((p) => km.get(p)?.count ?? 0),
    tokens: periods.map((p) => km.get(p)?.tokens ?? 0),
  }));
  return { periods, run, kinds };
}

/**
 * Extract sorted list of never-loaded skills from `skill-miss-share.never-loaded.<scope/name>`.
 * @param {MeasureRow[] | null | undefined} results
 * @returns {string[]}
 */
export function shapeNeverLoadedSkills(results) {
  const prefix = 'skill-miss-share.never-loaded.';
  const set = new Set();
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix)) continue;
    set.add(r.id.slice(prefix.length));
  }
  return [...set].sort();
}

/**
 * Extract unread/total active notes from `knowledge-notes-unread-90d`.
 * @param {MeasureRow[] | null | undefined} results
 */
export function shapeUnreadNotes90d(results) {
  const rows = (results || []).filter((r) => r && !r.error && typeof r.id === 'string' && r.id.startsWith('knowledge-notes-unread-90d'));
  const pick = rows.find((r) => r.id === 'knowledge-notes-unread-90d.claude-code') || rows.find((r) => r.value != null) || rows[0];
  if (!pick || pick.value == null) {
    return { unread: 0, total: 0, read: 0, missingFields: /** @type {string[]} */ ([]) };
  }
  const unread = Math.max(0, Number(pick.value));
  const total = Math.max(unread, Number(pick.n ?? unread));
  return {
    unread,
    total,
    read: Math.max(0, total - unread),
    missingFields: Array.isArray(pick.missing) ? pick.missing : [],
  };
}

