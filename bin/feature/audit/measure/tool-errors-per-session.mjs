// Measure tool-errors-per-session: weekly tool errors per session and top categories from tool-events. Used by: bin/feature/audit/measures.mjs.
import { share } from '../measure-kit.mjs';

/** @type {Array<[string, RegExp]>} */
const CATEGORIES = [
  ['permission-denied', /permission.*denied|don't ask mode|user doesn't want|rejected/i],
  ['eisdir', /eisdir|illegal operation on a directory/i],
  ['file-not-found', /does not exist|enoent|no such file/i],
  ['edit-mismatch', /string to replace|not unique|matches of the string|old_string|not found in file|has not been read/i],
  ['hook-block', /hook|git-guard|tool-cap|denied by pre-tool/i],
  ['timeout', /timeout|timed out|etimedout/i],
  ['command-exit', /exit code|command failed|non-zero/i],
];

/** @param {string} line */
const categorize = line => {
  for (const [name, re] of CATEGORIES) if (re.test(line)) return name;
  return 'other';
};

/**
 * @param {{ 'tool-events'?: Array<{ week?: string, sid?: string, ok?: boolean, error?: string | null }> }} rows
 */
function compute(rows) {
  const events = rows?.['tool-events'] ?? [];
  const byWeek = new Map();
  for (const r of events) {
    if (!r?.week) continue;
    let g = byWeek.get(r.week);
    if (!g) byWeek.set(r.week, g = { sids: new Set(), errSids: new Set(), errors: 0, cats: new Map() });
    if (r.sid) g.sids.add(r.sid);
    if (r.ok === false) {
      g.errors++;
      if (r.sid) g.errSids.add(r.sid);
      const c = categorize(r.error ?? '');
      g.cats.set(c, (g.cats.get(c) ?? 0) + 1);
    }
  }
  const out = [];
  for (const [week, g] of [...byWeek].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const sessions = g.sids.size;
    if (!sessions) continue;
    out.push(
      { period: week, value: g.errors / sessions, n: sessions, unit: 'errors/session' },
      { period: week, suffix: 'sessions-with-errors', value: share(g.errSids.size, sessions), n: sessions, unit: 'share' },
    );
    const top = [...g.cats].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
    for (const [cat, cnt] of top) out.push({ period: week, suffix: `top.${cat}`, value: cnt, n: g.errors, unit: 'errors' });
  }
  return out;
}

export default {
  id: 'tool-errors-per-session',
  combine: 'recompute',
  row: 'bank-memory / No repeated mistakes',
  inputs: { kinds: { 'tool-events': ['sid', 'ok', 'error'] } },
  window: 'week',
  unit: 'errors/session',
  compute,
  cases: [{
    now: 0,
    rows: {
      'tool-events': [
        { week: '2026-W48', sid: 's1', ok: true },
        { week: '2026-W48', sid: 's1', ok: false, error: 'EISDIR: illegal operation' },
        { week: '2026-W48', sid: 's1', ok: false, error: 'File does not exist' },
        { week: '2026-W48', sid: 's1', ok: false, error: 'EISDIR: illegal operation on a directory' },
        { week: '2026-W48', sid: 's2', ok: true },
      ],
    },
    expected: [
      { id: 'tool-errors-per-session', period: '2026-W48', value: 1.5, n: 2, unit: 'errors/session', missing: [] },
      { id: 'tool-errors-per-session.sessions-with-errors', period: '2026-W48', value: 0.5, n: 2, unit: 'share', missing: [] },
      { id: 'tool-errors-per-session.top.eisdir', period: '2026-W48', value: 2, n: 3, unit: 'errors', missing: [] },
      { id: 'tool-errors-per-session.top.file-not-found', period: '2026-W48', value: 1, n: 3, unit: 'errors', missing: [] },
    ],
  }],
};
