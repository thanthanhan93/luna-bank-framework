// Pure helpers shared by measures.
import { LOG_PLATFORMS } from '../../entity/log.mjs';
import { isoWeek } from '../../entity/audit-history.mjs';

export const PI_REMOVAL_WEEK = '2026-W47';
export const PI_REMOVAL_MONTH = '2026-11';
export const CLEAN_TYPES = ['merge', 'compress', 'demote', 'promote', 'remove'];

/** @param {unknown} detail */
export function parseCleanTokens(detail) {
  if (typeof detail !== 'string') return null;
  const before = detail.match(/\bbefore=(\d+)\b/);
  const after = detail.match(/\bafter=(\d+)\b/);
  if (!before || !after) return null;
  return Number(before[1]) - Number(after[1]);
}
export const ISO_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
export const MONTH_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;
export const DAY_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
/** @param {unknown} week */
export const hasPreRemovalPiWeek = week => typeof week === 'string' && ISO_WEEK_RE.test(week) && week <= PI_REMOVAL_WEEK;
/** @param {unknown} d */
export const hasPreRemovalPiDay = d => typeof d === 'string' && DAY_RE.test(d) && isoWeek(new Date(Date.parse(`${d}T00:00:00Z`))) <= PI_REMOVAL_WEEK;
/** @param {unknown} mo */
const hasPreRemovalPiMonth = mo => typeof mo === 'string' && MONTH_RE.test(mo) && mo <= PI_REMOVAL_MONTH;

/** @param {number} k @param {number} n */
export const share = (k, n) => (n ? k / n : null);

/** @param {Array<number | null | undefined>} xs */
export const median = xs => { if (!xs.length) return null; const s = /** @type {number[]} */ ([...xs]).sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** @param {Array<number | null | undefined>} xs @param {number} p */
export const percentile = (xs, p) => { if (!xs.length) return null; const s = /** @type {number[]} */ ([...xs]).sort((a, b) => a - b); return s[Math.min(s.length, Math.ceil(p * s.length)) - 1]; };

/** @param {string} day */
export const nextDay = day => new Date(Date.parse(`${day}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);

/** @param {string} iso */
const month = iso => String(iso).slice(0, 7);
/** @param {string} iso */
const day = iso => String(iso).slice(0, 10);

/** @param {Array<{ date: string, k: number }>} items @param {string} unit */
export const perDay = (items, unit) => {
  const m = new Map();
  for (const { date, k } of items) { const g = m.get(day(date)) || { k: 0, n: 0 }; g.k += k; g.n++; m.set(day(date), g); }
  return [...m].sort().map(([d, g]) => ({ suffix: d, value: g.k, n: g.n, unit }));
};

/** @param {Array<{ date: string, k: number }>} items @param {string} unit */
export const perMonth = (items, unit) => {
  const m = new Map();
  for (const { date, k } of items) { const g = m.get(month(date)) || { k: 0, n: 0 }; g.k += k; g.n++; m.set(month(date), g); }
  return [...m].sort().map(([mo, g]) => ({ suffix: mo, value: g.k, n: g.n, unit }));
};

/** @template {Record<string, unknown>} T @param {T[]} rows @param {string} field @returns {T[]} */
export function latestPer(rows, field) {
  const last = new Map();
  for (const r of rows) {
    const prev = last.get(r[field]);
    if (!prev || String(r.at ?? '') >= String(prev.at ?? '')) last.set(r[field], r);
  }
  return [...last.values()];
}

/** @type {Record<string, (mine: Array<{ cost?: number | null, costEstimated?: boolean }>) => string[]>} */
const SESSION_GAP = {
  'claude-code': mine => (mine.some(r => r.cost === null) ? ['router-db'] : []),
  opencode: mine => (mine.length ? [] : ['opencode-db']),
  agy: mine => (!mine.length ? ['agy-data'] : [
    ...(mine.some(r => r.cost === null) ? ['cost'] : []),
    ...(mine.some(r => r.costEstimated) ? ['cost-estimated'] : []),
  ]),
};

/** @param {any[]} rows @param {(mine: any[], sessions: Set<any>) => number | null} pick @param {string} unit @param {unknown} [period] @param {(mine: any[]) => { num: number, den: number }} [parts] */
export function perPlatformSessions(rows, pick, unit, period = rows[0]?.week, parts) {
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  return Object.entries(SESSION_GAP).map(([pf, gapOf]) => {
    const mine = rows.filter(r => r.platform === pf), sessions = new Set(mine.map(r => r.parent ?? r.session));
    return { suffix: pf, value: mine.length ? pick(mine, sessions) : null, n: sessions.size, ...(mine.length && parts && parts(mine)), unit, missing: [...pi, ...gapOf(mine)] };
  });
}

/** @param {{ stubs?: Array<{ platform: string, writes: string[] }>, logs?: Array<{ date: string, text: string, platform: string, name: string }> }} tree @param {(text: string) => number} perLog @param {string} unit @param {string[]} missing */
export function perLogMonth(tree, perLog, unit, missing) {
  const seen = new Map();
  for (const stub of tree?.stubs ?? []) if (stub.platform !== 'unknown') for (const name of stub.writes) seen.set(name, new Set([...(seen.get(name) ?? []), stub.platform]));
  const viaStub = new Map([...seen].filter(([, platforms]) => platforms.size === 1).map(([name, platforms]) => [name, [...platforms][0]]));
  const items = (tree?.logs ?? []).map(l => ({ date: l.date, k: perLog(l.text), platform: l.platform !== 'unknown' ? l.platform : viaStub.get(l.name) ?? 'unknown' }));
  const split = LOG_PLATFORMS.flatMap(pf => perMonth(items.filter(i => i.platform === pf), unit).map(r => ({ ...r, suffix: `${r.suffix}.${pf}` })));
  return [...perMonth(items, unit), ...split].map(r => ({ ...r, missing: [...missing, ...(hasPreRemovalPiMonth(r.suffix.slice(0, 7)) ? ['pi'] : [])] }));
}

/** @template {Record<string, unknown>} T @param {T[]} rows @param {(mine: T[]) => number | null} pick @param {string} unit @param {{ n?: (mine: T[]) => number, period?: unknown }} [opts] */
export const perPlatform = (rows, pick, unit, { n = r => r.length, period = rows[0]?.week } = {}) => {
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  return ['claude-code', 'opencode'].map(pf => {
    const mine = rows.filter(r => r.platform === pf);
    return { suffix: pf, value: mine.length ? pick(mine) : null, n: mine.length ? n(mine) : 0, unit, missing: mine.length ? pi : [...pi, 'source'] };
  });
};

/** @param {Record<string, Array<Record<string, any>>>} rows @param {(f: any) => number} pick */
export function perRunFindings(rows, pick) {
  const latest = new Map(latestPer(rows['curate-run'], 'run').map(r => [r.run, r]));
  const runs = [...new Set(rows['curate-end'].map(e => e.run))];
  if (!runs.length) return [];
  const have = runs.map(run => latest.get(run)?.findings).filter(Boolean);
  if (!have.length) return [];
  return [{ value: have.reduce((/** @type {number} */ a, f) => a + pick(/** @type {Record<string, any>} */ (f)), 0) / have.length, n: have.length, missing: have.length < runs.length ? ['findings.jsonl'] : [] }];
}

/** @param {Record<string, Array<Record<string, any>>>} rows @param {string} effect @param {unknown} [period] */
export function guardFiresPerSession(rows, effect, period = rows['guard-sessions']?.[0]?.week) {
  const v2 = rows.guard.filter(r => r.platform !== undefined);
  if (!v2.length) return rows.guard.length ? [{ value: null, n: 0 }] : [];
  const sessions = new Map(rows['guard-sessions'].map(r => [r.platform, r.sessions]));
  const fires = new Map();
  for (const r of v2) { const id = `${r.guard}\t${r.platform}`; fires.set(id, (fires.get(id) ?? 0) + r.effects[effect]); }
  const guards = [...new Set(v2.map(r => r.guard))].sort();
  const piSplit = hasPreRemovalPiWeek(period);
  return guards.flatMap(g => [...sessions].sort().map(([pf, n]) => ({ suffix: `${g}.${pf}`, value: share(fires.get(`${g}\t${pf}`) ?? 0, n), n, unit: 'fires/session', missing: ['eval-rule', ...(pf === 'claude-code' && piSplit ? ['pi-split'] : [])] })));
}
