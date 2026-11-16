// Pure helpers shared by measures.
import { LOG_PLATFORMS } from '../../entity/log.mjs';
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
export function perPlatformSessions(rows, pick, unit) {
  return ['claude-code', 'opencode'].map(pf => {
    const mine = rows.filter(r => r.platform === pf), sessions = new Set(mine.map(r => r.parent ?? r.session));
    const gap = pf === 'claude-code' ? (mine.some(r => r.cost === null) ? ['router-db'] : []) : (mine.length ? [] : ['opencode-db']);
    return { suffix: pf, value: mine.length ? pick(mine, sessions) : null, n: sessions.size, unit, missing: ['pi', ...gap] };
  });
}

export function perLogMonth(tree, perLog, unit, missing) {
  const seen = new Map();
  for (const stub of tree?.stubs ?? []) if (stub.platform !== 'unknown') for (const name of stub.writes) seen.set(name, new Set([...(seen.get(name) ?? []), stub.platform]));
  const viaStub = new Map([...seen].filter(([, platforms]) => platforms.size === 1).map(([name, platforms]) => [name, [...platforms][0]]));
  const items = (tree?.logs ?? []).map(l => ({ date: l.date, k: perLog(l.text), platform: l.platform !== 'unknown' ? l.platform : viaStub.get(l.name) ?? 'unknown' }));
  const split = LOG_PLATFORMS.flatMap(pf => perMonth(items.filter(i => i.platform === pf), unit).map(r => ({ ...r, suffix: `${r.suffix}.${pf}` })));
  return [...perMonth(items, unit), ...split].map(r => ({ ...r, missing }));
}
