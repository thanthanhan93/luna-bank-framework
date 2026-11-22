// Pure helpers shared by measures.
import { LOG_PLATFORMS } from '../../entity/log.mjs';

// Historical pi adapter removal cutoff: pi was active through 2026-W47 / 2026-11; pre-removal periods preserve `pi` / `pi-split` in `missing` so read-time reports do not rewrite historical completeness.
export const PI_REMOVAL_WEEK = '2026-W47';
export const PI_REMOVAL_MONTH = '2026-11';
const ISO_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const MONTH_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;
export const hasPreRemovalPiWeek = week => typeof week === 'string' && ISO_WEEK_RE.test(week) && week <= PI_REMOVAL_WEEK;
const hasPreRemovalPiMonth = mo => typeof mo === 'string' && MONTH_RE.test(mo) && mo <= PI_REMOVAL_MONTH;

export const share = (k, n) => (n ? k / n : null);

export const median = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const month = iso => String(iso).slice(0, 7);

export const perMonth = (items, unit) => {
  const m = new Map();
  for (const { date, k } of items) { const g = m.get(month(date)) || { k: 0, n: 0 }; g.k += k; g.n++; m.set(month(date), g); }
  return [...m].sort().map(([mo, g]) => ({ suffix: mo, value: g.k, n: g.n, unit }));
};

// The newest row per distinct `field` value (a kind whose key carries a state, curate-run `<run>|<state>`, has several rows per entity); `at` orders rows, file order breaks ties.
export function latestPer(rows, field) {
  const last = new Map();
  for (const r of rows) {
    const prev = last.get(r[field]);
    if (!prev || String(r.at ?? '') >= String(prev.at ?? '')) last.set(r[field], r);
  }
  return [...last.values()];
}

// `pick(rows, sessions)`: value of a platform's rows; `sessions`: distinct sessions (an opencode child counts as its parent).
export function perPlatformSessions(rows, pick, unit, period = rows[0]?.week) {
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  return ['claude-code', 'opencode'].map(pf => {
    const mine = rows.filter(r => r.platform === pf), sessions = new Set(mine.map(r => r.parent ?? r.session));
    const gap = pf === 'claude-code' ? (mine.some(r => r.cost === null) ? ['router-db'] : []) : (mine.length ? [] : ['opencode-db']);
    return { suffix: pf, value: mine.length ? pick(mine, sessions) : null, n: sessions.size, unit, missing: [...pi, ...gap] };
  });
}

export function perLogMonth(tree, perLog, unit, missing) {
  const seen = new Map();
  for (const stub of tree?.stubs ?? []) if (stub.platform !== 'unknown') for (const name of stub.writes) seen.set(name, new Set([...(seen.get(name) ?? []), stub.platform]));
  const viaStub = new Map([...seen].filter(([, platforms]) => platforms.size === 1).map(([name, platforms]) => [name, [...platforms][0]]));
  const items = (tree?.logs ?? []).map(l => ({ date: l.date, k: perLog(l.text), platform: l.platform !== 'unknown' ? l.platform : viaStub.get(l.name) ?? 'unknown' }));
  const split = LOG_PLATFORMS.flatMap(pf => perMonth(items.filter(i => i.platform === pf), unit).map(r => ({ ...r, suffix: `${r.suffix}.${pf}` })));
  return [...perMonth(items, unit), ...split].map(r => ({ ...r, missing: [...missing, ...(hasPreRemovalPiMonth(r.suffix.slice(0, 7)) ? ['pi'] : [])] }));
}

// `pick(rows)` over one platform's rows; a platform with no rows has value null and `missing: ['source']`; pre-removal weeks (`<= PI_REMOVAL_WEEK`) include `'pi'`.
export const perPlatform = (rows, pick, unit, { n = r => r.length, period = rows[0]?.week } = {}) => {
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  return ['claude-code', 'opencode'].map(pf => {
    const mine = rows.filter(r => r.platform === pf);
    return { suffix: pf, value: mine.length ? pick(mine) : null, n: mine.length ? n(mine) : 0, unit, missing: mine.length ? pi : [...pi, 'source'] };
  });
};

// Mean of `pick(findings)` per run over the runs of `curate-end` (already cut to its last runs); a run without a `curate-run` row or without findings is not counted and `missing` names findings.jsonl.
export function perRunFindings(rows, pick) {
  const latest = new Map(latestPer(rows['curate-run'], 'run').map(r => [r.run, r]));
  const runs = [...new Set(rows['curate-end'].map(e => e.run))];
  if (!runs.length) return [];
  const have = runs.map(run => latest.get(run)?.findings).filter(Boolean);
  if (!have.length) return [];
  return [{ value: have.reduce((a, f) => a + pick(f), 0) / have.length, n: have.length, missing: have.length < runs.length ? ['findings.jsonl'] : [] }];
}

// Per guard and platform: fires of `effect` over the week's sessions of that platform (guard-sessions). Only v2 guard rows (with `platform`) count; a week with v1 rows only gives one empty result, which the engine reports as missing.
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
