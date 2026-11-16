// Pure helpers shared by measures (bin/feature/audit/measure/) and the older script measures (bin/feature/audit-measures.mjs). No I/O.
export const share = (k, n) => (n ? k / n : null);

export const median = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export const month = iso => String(iso).slice(0, 7);

// One result per calendar month of `date`: value = sum of k, n = items in the month.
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

export const sum = xs => xs.reduce((a, b) => a + b, 0);

// One result per platform for the weekly session measures; `pick(rows, sessions)` gives the value of a platform's rows, `sessions` the distinct sessions (an opencode child counts as its parent, as a Claude Code subagent does).
// `pi` has no source reader: missing. A Claude Code row without cost names the router DB missing; an opencode platform with no rows names the opencode DB missing.
export function perPlatformSessions(rows, pick, unit) {
  return ['claude-code', 'opencode'].map(pf => {
    const mine = rows.filter(r => r.platform === pf), sessions = new Set(mine.map(r => r.parent ?? r.session));
    const gap = pf === 'claude-code' ? (mine.some(r => r.cost === null) ? ['router-db'] : []) : (mine.length ? [] : ['opencode-db']);
    return { suffix: pf, value: mine.length ? pick(mine, sessions) : null, n: sessions.size, unit, missing: ['pi', ...gap] };
  });
}
