// Measure tool-errors-per-session: tool errors (toolErrorClass `error`, docs/adr/0035-session-error-signals.md) per session and top categories from tool-events, per day (a week row of legacy history stays weekly). Used by: bin/feature/audit/measures.mjs.
import { share } from '../measure-kit.mjs';
import { toolErrorClass } from '../../../entity/tool-event.mjs';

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
 * One period of tool events: errors per session, the share of sessions with an error, and the error count of every category. A session that works across days counts in each day, so the ratios are not additive.
 * @param {{ 'tool-events'?: Array<{ sid?: string, tool?: string, ok?: boolean, error?: string | null }> }} rows
 */
function compute(rows) {
  const events = rows?.['tool-events'] ?? [];
  const sids = new Set(), errSids = new Set(), cats = new Map();
  let errors = 0;
  for (const r of events) {
    if (r.sid) sids.add(r.sid);
    if (r.ok === false && toolErrorClass(r.tool, r.error) === 'error') {
      errors++;
      if (r.sid) errSids.add(r.sid);
      const c = categorize(r.error ?? '');
      cats.set(c, (cats.get(c) ?? 0) + 1);
    }
  }
  const sessions = sids.size;
  if (!sessions) return [];
  const out = [
    { value: errors / sessions, n: sessions, unit: 'errors/session' },
    { suffix: 'sessions-with-errors', value: share(errSids.size, sessions), n: sessions, unit: 'share' },
  ];
  for (const [cat, cnt] of [...cats].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) out.push({ suffix: `top.${cat}`, value: cnt, n: errors, unit: 'errors' });
  return out;
}

/** Day rows of one week: the per-category error counts add up, whatever the day's rank of the category (eight categories exist, so every one is emitted). */
const ROLLUP = {
  now: 0,
  rows: { 'tool-events': [
    { week: '2026-W48', day: '2026-11-25', at: '2026-11-25T00:00:00Z', sid: 's1', ok: false, error: 'EISDIR: illegal operation' },
    { week: '2026-W48', day: '2026-11-25', at: '2026-11-25T00:00:00Z', sid: 's1', ok: true },
    { week: '2026-W48', day: '2026-11-26', at: '2026-11-26T00:00:00Z', sid: 's2', ok: false, error: 'EISDIR: illegal operation on a directory' },
    { week: '2026-W48', day: '2026-11-26', at: '2026-11-26T00:00:00Z', sid: 's2', ok: false, error: 'File does not exist' },
    ...['timeout', 'git-guard stopped', 'string to replace not found', 'permission denied', 'exit code 1', 'file does not exist', 'zzz'].map(error => ({ week: '2026-W48', day: '2026-11-25', at: '2026-11-25T00:00:00Z', sid: 's1', ok: false, error: `${error} x` })),
    ...Array.from({ length: 3 }, () => ({ week: '2026-W48', day: '2026-11-25', at: '2026-11-25T00:00:00Z', sid: 's1', ok: false, error: 'EISDIR again' })),
    ...Array.from({ length: 4 }, () => ({ week: '2026-W48', day: '2026-11-26', at: '2026-11-26T00:00:00Z', sid: 's2', ok: false, error: 'something else' })),
  ] },
};

export default {
  id: 'tool-errors-per-session',
  rollupCase: ROLLUP,
  combine: /** @param {string} s */ s => (s.startsWith('top.') ? 'sum' : 'recompute'),
  row: 'bank-memory / No repeated mistakes',
  inputs: { kinds: { 'tool-events': ['sid', 'tool', 'ok', 'error'] } },
  window: 'day-or-week',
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
  }, {
    now: 0,
    rows: {
      'tool-events': [
        { week: '2026-W48', sid: 's1', tool: 'Bash', ok: false, error: 'Exit code 1' },
        { week: '2026-W48', sid: 's1', tool: 'Bash', ok: false, error: 'Exit code 128 fatal: bad revision' },
        { week: '2026-W48', sid: 's1', tool: 'Bash', ok: false, error: 'Permission for this action has been denied by the auto mode classifier.' },
        { week: '2026-W48', sid: 's1', tool: 'Bash', ok: false, error: 'Claude Code is temporarily unavailable, so auto mode cannot determine the safety of Bash right now.' },
        { week: '2026-W48', sid: 's2', tool: 'Read', ok: false, error: 'Exit code 1' },
      ],
    },
    expected: [
      { id: 'tool-errors-per-session', period: '2026-W48', value: 1, n: 2, unit: 'errors/session', missing: [] },
      { id: 'tool-errors-per-session.sessions-with-errors', period: '2026-W48', value: 1, n: 2, unit: 'share', missing: [] },
      { id: 'tool-errors-per-session.top.command-exit', period: '2026-W48', value: 2, n: 2, unit: 'errors', missing: [] },
    ],
  }],
};
