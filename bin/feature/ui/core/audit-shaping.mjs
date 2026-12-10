// Audit data shaping helpers for suffix aggregation, grouping, guard fires, and p50-p95 bands. Used by: bin/feature/ui/core/audit-data.mjs, bin/feature/ui/core/audit-catalog.mjs.
import { CLIS, CURATE_ROLES, ROLES } from './charts.mjs';
import { isoWeekUtc, currentMonthUtc, isoWeekToMonth, parseRowPeriod, shapeWeekRows, extractSeries, expandRange, nextMonth } from './audit-data.mjs';

/** @typedef {import('./audit-data.mjs').MeasureRow} MeasureRow */
/** @typedef {import('./audit-data.mjs').ShapedSeries} ShapedSeries */

/** @param {string} raw */
export function classifyCli(raw) {
  const s = raw.replace(/^cli\./, '');
  if (s === 'claude-code' || s === 'claude') return 'claude';
  return CLIS.includes(s) ? s : 'other';
}

/** @param {string} raw */
export function classifyRole(raw) {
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
 * Combine a list of { value, n } samples for one period by sum, max, or n-weighted mean.
 * @param {Array<{ value: number, n: number | null }>} items
 * @param {'sum' | 'mean' | 'max'} agg
 */
function combineSamples(items, agg) {
  let totalN = 0;
  let hasN = false;
  if (agg === 'max') {
    let mx = -Infinity;
    for (const it of items) {
      if (it.value > mx) mx = it.value;
      if (it.n != null) { totalN += it.n; hasN = true; }
    }
    return { value: mx === -Infinity ? null : mx, n: hasN ? totalN : null };
  }
  if (agg === 'sum') {
    let sum = 0;
    for (const it of items) {
      sum += it.value;
      if (it.n != null) { totalN += it.n; hasN = true; }
    }
    return { value: sum, n: hasN ? totalN : null };
  }
  let wSum = 0;
  let wTotal = 0;
  for (const it of items) {
    const w = it.n != null && it.n > 0 ? it.n : 1;
    wSum += it.value * w;
    wTotal += w;
    if (it.n != null) { totalN += it.n; hasN = true; }
  }
  return { value: wTotal > 0 ? wSum / wTotal : null, n: hasN ? totalN : null };
}

/**
 * Aggregate all suffix rows matching `${measureId}.*` (or exact `measureId`) into one series.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {{ per?: 'day' | 'week' | 'month', agg?: 'sum' | 'mean' | 'max', nowWeek?: string, nowMonth?: string, filter?: (suffix: string, row: MeasureRow) => boolean }} [opts]
 * @returns {ShapedSeries}
 */
export function aggregateSuffixSeries(results, measureId, opts = {}) {
  const agg = opts.agg || 'sum';
  const prefix = `${measureId}.`;
  /** @type {Array<{ kind: string, period: string, suffix: string, row: MeasureRow, value: number | null, n: number | null }>} */
  const matched = [];
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (parsed.baseId !== measureId && !parsed.baseId.startsWith(prefix)) continue;
    const suffix = parsed.baseId === measureId ? '' : parsed.baseId.slice(prefix.length);
    if (opts.filter && !opts.filter(suffix, r)) continue;
    const value = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : null;
    matched.push({ kind: parsed.kind, period: parsed.period, suffix, row: r, value, n });
  }

  const weekRecs = matched.filter((m) => m.kind === 'week');
  const monthRecs = matched.filter((m) => m.kind === 'month');
  const used = weekRecs.length ? weekRecs : monthRecs.length ? monthRecs : matched;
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
    const byPeriod = /** @type {Map<string, Array<{ value: number, n: number | null }>>} */ (new Map());
    for (const m of recs) {
      let list = byPeriod.get(m.period);
      if (!list) byPeriod.set(m.period, list = []);
      if (m.value != null) list.push({ value: m.value, n: m.n });
    }
    return new Map([...byPeriod].map(([period, list]) => [period, list.length ? combineSamples(list, agg) : { value: null, n: null }]));
  };

  if (!weekRecs.length && monthRecs.length) {
    const byMonth = combineByPeriod(monthRecs);
    const months = [...byMonth.keys()].sort();
    const periods = expandRange(months[0], months[months.length - 1], nextMonth);
    const nowMonth = opts.nowMonth || currentMonthUtc();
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

  if (!weekRecs.length && matched.length) {
    const latestBySuffix = new Map(matched.map((m) => [m.suffix, m]));
    const latest = [...latestBySuffix.values()];
    const known = latest.filter((m) => m.value != null).map((m) => ({ value: /** @type {number} */ (m.value), n: m.n }));
    const { value, n } = known.length ? combineSamples(known, agg) : { value: null, n: null };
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

  const weekRows = [...combineByPeriod(weekRecs)].map(([period, { value, n }]) => ({ period, value, n }));
  return shapeWeekRows(weekRows, { ...opts, unit, missingFields, allMissing });
}

/**
 * Group suffix rows of a measure into named series via a classifier.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {(suffix: string, row: MeasureRow) => string | null} classifyFn
 * @param {{ per?: 'day' | 'week' | 'month', agg?: 'sum' | 'mean' | 'max', nowWeek?: string, nowMonth?: string, keys?: readonly string[] }} [opts]
 */
export function groupSeriesBySuffix(results, measureId, classifyFn, opts = {}) {
  const agg = opts.agg || 'sum';
  const prefix = `${measureId}.`;
  const byGroupWeek = /** @type {Map<string, Map<string, Array<{ value: number, n: number | null }>>>} */ (new Map());
  const allWeeks = new Set();
  const missingSet = new Set();
  let matchedCount = 0;
  let hasNumeric = false;

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || parsed.kind !== 'week') continue;
    const suffix = parsed.baseId.slice(prefix.length);
    const grp = classifyFn(suffix, r);
    if (!grp) continue;
    matchedCount++;
    allWeeks.add(parsed.period);
    if (Array.isArray(r.missing)) for (const f of r.missing) missingSet.add(f);
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : null;
    if (val != null) {
      hasNumeric = true;
      let gw = byGroupWeek.get(grp);
      if (!gw) byGroupWeek.set(grp, gw = new Map());
      let list = gw.get(parsed.period);
      if (!list) gw.set(parsed.period, list = []);
      list.push({ value: val, n });
    }
  }

  const keys = opts.keys ? [...opts.keys].filter((k) => byGroupWeek.has(k)) : [...byGroupWeek.keys()];
  const groups = /** @type {Map<string, Array<number | null>>} */ (new Map());
  let periods = /** @type {string[]} */ ([]);
  let run = /** @type {boolean[]} */ ([]);
  let storedWeekly = false;

  for (const k of keys) {
    const gw = byGroupWeek.get(k);
    const weekRows = [...allWeeks].map((period) => {
      const list = gw?.get(period);
      if (!list || !list.length) return { period, value: null, n: null };
      const { value, n } = combineSamples(list, agg);
      return { period, value, n };
    });
    const shaped = shapeWeekRows(weekRows, opts);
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
 * @param {{ per?: 'day' | 'week' | 'month', nowWeek?: string, nowMonth?: string }} [opts]
 * @returns {ShapedSeries}
 */
export function shapeGuardFires(results, measureId, opts = {}) {
  const prefix = `${measureId}.`;
  const byWeek = /** @type {Map<string, { fires: number, platN: Map<string, number> }>} */ (new Map());

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || parsed.kind !== 'week') continue;
    const suffix = parsed.baseId.slice(prefix.length);
    const dot = suffix.lastIndexOf('.');
    const platform = dot >= 0 ? suffix.slice(dot + 1) : suffix;
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : 0;
    if (val == null || n <= 0) continue;
    let w = byWeek.get(parsed.period);
    if (!w) byWeek.set(parsed.period, w = { fires: 0, platN: new Map() });
    w.fires += val * n;
    w.platN.set(platform, Math.max(w.platN.get(platform) || 0, n));
  }

  const weekRows = [...byWeek.entries()].map(([period, w]) => {
    let sessions = 0;
    for (const n of w.platN.values()) sessions += n;
    return { period, value: sessions > 0 ? w.fires / sessions : null, n: sessions };
  });
  return shapeWeekRows(weekRows, { ...opts, agg: 'mean', unit: 'fires/session', allMissing: false });
}

/**
 * Extract p50..p95 band series per group.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {(suffix: string, row: MeasureRow) => { group: string, stat: 'p50' | 'p95' } | null} parseFn
 * @param {{ per?: 'day' | 'week' | 'month', nowWeek?: string, nowMonth?: string }} [opts]
 */
export function extractBandSeries(results, measureId, parseFn, opts = {}) {
  const prefix = `${measureId}.`;
  const byGroupStat = /** @type {Map<string, { p50: Array<{ period: string, value: number | null, n: number | null }>, p95: Array<{ period: string, value: number | null, n: number | null }> }>} */ (new Map());
  const allWeeks = new Set();

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || parsed.kind !== 'week') continue;
    const info = parseFn(parsed.baseId.slice(prefix.length), r);
    if (!info) continue;
    allWeeks.add(parsed.period);
    let entry = byGroupStat.get(info.group);
    if (!entry) byGroupStat.set(info.group, entry = { p50: [], p95: [] });
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : null;
    entry[info.stat].push({ period: parsed.period, value: val, n });
  }

  const weekList = [...allWeeks].sort();
  let periods = /** @type {string[]} */ ([]);
  let run = /** @type {boolean[]} */ ([]);
  const bands = /** @type {Map<string, { p50: Array<number | null>, p95: Array<number | null> }>} */ (new Map());

  if (!weekList.length) return { periods, run, bands };

  const dummy = shapeWeekRows(weekList.map((period) => ({ period, value: 0, n: 1 })), opts);
  periods = dummy.periods;
  run = dummy.run;

  for (const [grp, entry] of byGroupStat) {
    const s50 = shapeWeekRows(entry.p50, { ...opts, agg: 'mean' });
    const s95 = shapeWeekRows(entry.p95, { ...opts, agg: 'mean' });
    bands.set(grp, {
      p50: periods.map((p) => { const i = s50.periods.indexOf(p); return i >= 0 ? s50.values[i] : null; }),
      p95: periods.map((p) => { const i = s95.periods.indexOf(p); return i >= 0 ? s95.values[i] : null; }),
    });
  }
  return { periods, run, bands };
}

/**
 * Shape `session-start-composition.<scope>.{rules,index,skills,works}` by picking the largest scope per week.
 * @param {MeasureRow[] | null | undefined} results
 * @param {{ per?: 'day' | 'week' | 'month', nowWeek?: string, nowMonth?: string }} [opts]
 */
export function shapeSessionStartComposition(results, opts = {}) {
  const prefix = 'session-start-composition.';
  const byWeekScope = /** @type {Map<string, Map<string, { rules: number, index: number, skills: number, works: number }>>} */ (new Map());
  const missingSet = new Set();
  let matched = 0;
  let hasNum = false;

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || parsed.kind !== 'week') continue;
    const rest = parsed.baseId.slice(prefix.length);
    const dot = rest.lastIndexOf('.');
    if (dot < 0) continue;
    const scope = rest.slice(0, dot);
    const part = rest.slice(dot + 1);
    if (part !== 'rules' && part !== 'index' && part !== 'skills' && part !== 'works') continue;
    matched++;
    if (Array.isArray(r.missing)) for (const f of r.missing) missingSet.add(f);
    if (r.value == null || !Number.isFinite(Number(r.value))) continue;
    hasNum = true;
    let wm = byWeekScope.get(parsed.period);
    if (!wm) byWeekScope.set(parsed.period, wm = new Map());
    let sc = wm.get(scope);
    if (!sc) wm.set(scope, sc = { rules: 0, index: 0, skills: 0, works: 0 });
    sc[part] = Number(r.value);
  }

  /** @type {Array<{ period: string, value: number | null, n: number | null }>} */
  const ruleRows = [];
  /** @type {Array<{ period: string, value: number | null, n: number | null }>} */
  const indexRows = [];
  /** @type {Array<{ period: string, value: number | null, n: number | null }>} */
  const skillRows = [];
  for (const [period, wm] of byWeekScope) {
    let best = /** @type {{ rules: number, index: number, skills: number, works: number } | null} */ (null);
    let bestTot = -1;
    for (const sc of wm.values()) {
      const tot = sc.rules + sc.index + sc.skills + sc.works;
      if (tot > bestTot) { bestTot = tot; best = sc; }
    }
    if (!best) continue;
    ruleRows.push({ period, value: best.rules, n: 1 });
    indexRows.push({ period, value: best.index, n: 1 });
    skillRows.push({ period, value: best.skills, n: 1 });
  }

  const sR = shapeWeekRows(ruleRows, { ...opts, agg: 'mean' });
  const sI = shapeWeekRows(indexRows, { ...opts, agg: 'mean' });
  const sS = shapeWeekRows(skillRows, { ...opts, agg: 'mean' });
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
 * @param {{ per?: 'day' | 'week' | 'month', nowWeek?: string, nowMonth?: string }} [opts]
 */
export function shapeRuleSkillStock(results, opts = {}) {
  const sRule = extractSeries(results, 'rule-skill-stock', { ...opts, agg: 'mean', suffix: 'total.rule-tokens' });
  const sDesc = extractSeries(results, 'rule-skill-stock', { ...opts, agg: 'mean', suffix: 'total.skill-desc-tokens' });
  const sBody = extractSeries(results, 'rule-skill-stock', { ...opts, agg: 'mean', suffix: 'total.skill-body-tokens' });
  const skillTokens = sRule.periods.map((p) => {
    const di = sDesc.periods.indexOf(p);
    const bi = sBody.periods.indexOf(p);
    const dv = di >= 0 ? sDesc.values[di] : null;
    const bv = bi >= 0 ? sBody.values[bi] : null;
    return dv == null && bv == null ? null : (dv ?? 0) + (bv ?? 0);
  });

  const prefix = 'rule-skill-stock.';
  let latestWeek = '';
  for (const r of results || []) {
    const parsed = parseRowPeriod(r);
    if (parsed.baseId.startsWith(prefix) && parsed.kind === 'week' && parsed.period > latestWeek) {
      latestWeek = parsed.period;
    }
  }

  const byScope = /** @type {Map<string, { scope: string, rules: number, skills: number, tokens: number }>} */ (new Map());
  if (latestWeek) {
    for (const r of results || []) {
      const parsed = parseRowPeriod(r);
      if (!parsed.baseId.startsWith(prefix) || parsed.period !== latestWeek || r.value == null) continue;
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
 * Shape `cleanup-actions-per-month` counts and tokens saved per action kind across months.
 * @param {MeasureRow[] | null | undefined} results
 * @param {{ nowMonth?: string }} [opts]
 */
export function shapeCleanupActions(results, opts = {}) {
  const nowMonth = opts.nowMonth || currentMonthUtc();
  const prefix = 'cleanup-actions-per-month.clean-';
  const months = new Set();
  const byKindMonth = /** @type {Map<string, Map<string, { count: number, tokens: number }>>} */ (new Map());

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix) || r.value == null) continue;
    const parsed = parseRowPeriod(r);
    if (parsed.kind !== 'month') continue;
    const rest = parsed.baseId.slice(prefix.length);
    const m = rest.match(/^(.+)-(count|tokens)$/);
    if (!m) continue;
    const [, kind, metric] = m;
    months.add(parsed.period);
    let km = byKindMonth.get(kind);
    if (!km) byKindMonth.set(kind, km = new Map());
    let cell = km.get(parsed.period);
    if (!cell) km.set(parsed.period, cell = { count: 0, tokens: 0 });
    cell[/** @type {'count' | 'tokens'} */ (metric)] = Number(r.value);
  }

  const periods = [...months].sort();
  const run = periods.map((p) => p === nowMonth);
  const kinds = [...byKindMonth.entries()].map(([kind, km]) => ({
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

/**
 * Shape `curate-role-cost-and-timeouts` for the latest available period per curate role.
 * @param {MeasureRow[] | null | undefined} results
 */
export function shapeCurateRoleCost(results) {
  const prefix = 'curate-role-cost-and-timeouts.';
  let latest = '';
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix)) continue;
    const p = parseRowPeriod(r).period;
    if (p > latest) latest = p;
  }
  if (!latest) return [];
  const byRole = /** @type {Map<string, { role: string, avgCost: number | null, failShare: number | null, durationMs: number | null, n: number }>} */ (new Map());
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix)) continue;
    if (parseRowPeriod(r).period !== latest) continue;
    const rest = r.id.slice(prefix.length);
    const dot = rest.indexOf('.');
    if (dot < 0) continue;
    const metric = rest.slice(0, dot);
    const role = rest.slice(dot + 1);
    let entry = byRole.get(role);
    if (!entry) byRole.set(role, entry = { role, avgCost: null, failShare: null, durationMs: null, n: Number(r.n ?? 0) });
    const val = r.value == null ? null : Number(r.value);
    if (metric === 'avg-cost') entry.avgCost = val;
    else if (metric === 'fail-share') entry.failShare = val;
    else if (metric === 'duration-median') entry.durationMs = val;
  }
  return CURATE_ROLES.filter((r) => byRole.has(r)).map((r) => /** @type {NonNullable<ReturnType<typeof byRole.get>>} */ (byRole.get(r)));
}

/**
 * Shape `curate-accepted-items-per-run.{median,p90}.{note,skill,rule}`.
 * @param {MeasureRow[] | null | undefined} results
 */
export function shapeCurateAcceptedPerRun(results) {
  const prefix = 'curate-accepted-items-per-run.';
  const layers = ['note', 'skill', 'rule'];
  const byLayer = /** @type {Map<string, { layer: string, median: number | null, p90: number | null, n: number }>} */ (new Map());
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix)) continue;
    const [stat, layer] = r.id.slice(prefix.length).split('.');
    if (!layer || (stat !== 'median' && stat !== 'p90')) continue;
    let entry = byLayer.get(layer);
    if (!entry) byLayer.set(layer, entry = { layer, median: null, p90: null, n: Number(r.n ?? 0) });
    if (r.value != null) entry[stat] = Number(r.value);
  }
  return layers.filter((l) => byLayer.has(l)).map((l) => /** @type {NonNullable<ReturnType<typeof byLayer.get>>} */ (byLayer.get(l)));
}

/**
 * Shape `curate-decline-reasons-by-layer` kept vs declined shares and top decline reasons per layer.
 * @param {MeasureRow[] | null | undefined} results
 */
export function shapeCurateDeclineByLayer(results) {
  const prefix = 'curate-decline-reasons-by-layer.';
  const layers = ['note', 'skill', 'rule'];
  let latest = '';
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix)) continue;
    const p = parseRowPeriod(r).period;
    if (p > latest) latest = p;
  }
  if (!latest) return [];

  const byLayer = /** @type {Map<string, { declinedShare: number | null, reasons: Map<string, number> }>} */ (new Map());
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix) || r.value == null) continue;
    if (parseRowPeriod(r).period !== latest) continue;
    const rest = r.id.slice(prefix.length);
    if (rest.startsWith('declined-share.')) {
      const layer = rest.slice('declined-share.'.length);
      let entry = byLayer.get(layer);
      if (!entry) byLayer.set(layer, entry = { declinedShare: null, reasons: new Map() });
      entry.declinedShare = Number(r.value);
    } else if (rest.startsWith('reason.')) {
      const parts = rest.slice('reason.'.length).split('.');
      const layer = parts[0];
      const reason = parts.slice(1).join('.');
      if (!layer || !reason) continue;
      let entry = byLayer.get(layer);
      if (!entry) byLayer.set(layer, entry = { declinedShare: null, reasons: new Map() });
      entry.reasons.set(reason, (entry.reasons.get(reason) ?? 0) + Number(r.value));
    }
  }

  return layers
    .filter((l) => byLayer.has(l) && byLayer.get(l)?.declinedShare != null)
    .map((l) => {
      const entry = /** @type {NonNullable<ReturnType<typeof byLayer.get>>} */ (byLayer.get(l));
      const declinedShare = /** @type {number} */ (entry.declinedShare);
      const topReasons = [...entry.reasons.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 4);
      return {
        layer: l,
        keptShare: Math.max(0, 1 - declinedShare),
        declinedShare,
        topReasons,
      };
    });
}

export { isoWeekUtc, currentMonthUtc, isoWeekToMonth };
