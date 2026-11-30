// Measure tool-errors-per-session: weekly stub tool errors and top categories.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { stubToolErrors } from '../../../entity/stub.mjs';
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
 * @param {unknown} _rows
 * @param {{ forever?: { 'bank-tree'?: { stubs?: Array<{ date?: string, text?: string }> } } }} ctx
 */
function compute(_rows, { forever }) {
  const stubs = forever?.['bank-tree']?.stubs ?? [];
  const byWeek = new Map();
  for (const s of stubs) {
    if (!s?.date || s.date === '?') continue;
    const ms = Date.parse(`${s.date}T12:00:00Z`);
    if (!Number.isFinite(ms)) continue;
    const w = isoWeek(new Date(ms));
    let g = byWeek.get(w);
    if (!g) byWeek.set(w, g = { sessions: 0, errSessions: 0, errors: 0, cats: new Map(), detailLines: 0 });
    g.sessions++;
    const { count, lines } = stubToolErrors(s.text ?? '');
    if (count > 0) {
      g.errSessions++;
      g.errors += count;
    }
    for (const l of lines) {
      g.detailLines++;
      const c = categorize(l);
      g.cats.set(c, (g.cats.get(c) ?? 0) + 1);
    }
  }
  const out = [];
  for (const [week, g] of [...byWeek].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    out.push(
      { period: week, value: g.errors / g.sessions, n: g.sessions, unit: 'errors/session' },
      { period: week, suffix: 'sessions-with-errors', value: share(g.errSessions, g.sessions), n: g.sessions, unit: 'share' },
    );
    const top = [...g.cats].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
    for (const [cat, cnt] of top) out.push({ period: week, suffix: `top.${cat}`, value: cnt, n: g.detailLines, unit: 'errors' });
  }
  return out;
}

export default {
  id: 'tool-errors-per-session',
  row: 'bank-memory / No repeated mistakes',
  inputs: { kinds: {}, forever: ['bank-tree'] },
  window: 'week',
  unit: 'errors/session',
  compute,
  cases: [{
    now: 0,
    rows: {},
    forever: {
      'bank-tree': {
        stubs: [
          { date: '2026-11-25', text: '# Log stub\n\nsignals:\n- tool errors: 3\n  - EISDIR: illegal operation\n  - File does not exist\n' },
          { date: '2026-11-25', text: '# Log stub\n\nuser turns: 1\n' },
        ],
      },
    },
    expected: [
      { id: 'tool-errors-per-session', period: '2026-W48', value: 1.5, n: 2, unit: 'errors/session', missing: [] },
      { id: 'tool-errors-per-session.sessions-with-errors', period: '2026-W48', value: 0.5, n: 2, unit: 'share', missing: [] },
      { id: 'tool-errors-per-session.top.eisdir', period: '2026-W48', value: 1, n: 2, unit: 'errors', missing: [] },
      { id: 'tool-errors-per-session.top.file-not-found', period: '2026-W48', value: 1, n: 2, unit: 'errors', missing: [] },
    ],
  }],
};
