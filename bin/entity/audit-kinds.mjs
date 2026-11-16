// Audit kinds entity: the one owner of the history row kinds (audit spec R6): name, version, key function and one field schema per version.
// A row on disk is { v, kind, key, week, at, ...fields }; the common fields `v kind key week at` are in no schema. `key` is unique within `kind`, so a rerun appends nothing.
// Schema language: bin/entity/audit-schema.mjs. A field added later bumps the kind's `v` and adds `fields[v]`; old rows keep their own version's schema.
// Field notes:
// - curate-run: key `<run>|<state>` (ready -> reviewed gives a second row); week of the run start. v1 is the shape of the rows written before `findings` existed; v2 adds `findings` (null when the run has no findings file); v3 adds `source` (`dir`: the run dir was read, `ledger`: only `runs.jsonl` was left) and `declinedByKind`, `vetoedByKind`, `skippedByKind` (null without `apply.json`; skipped drafts are those of `drafts.json` with `skip`).
// - curate-end: one row per `runs.jsonl` line, raw; `endedAt` is the line's `at` (ms), kept apart from the row's own `at`; key `<run>|<endedAt>`; week of `endedAt`.
// - guard: one row per ended ISO week, platform, project and guard. v1 (no `platform`, no `effects`) is the shape written before; its key is `<week>|<project>|<guard>`. `effects` counts `fire` records by effect.
// - guard-sessions: one row per ended ISO week and platform; `sessions` is the distinct signal files (one per session and day) over all guards. The denominator of the guard fires-per-session measures.
// - context-size: the `bank check` sizes row; `warn` is the CONTEXT_WARN it was compared to.
// - measure: one audit script measure; `covers` only on session measures; a failed measure writes key `<week>|<id>|error` with `error` and value null.
// - skill-use: one row per learned skill per ended ISO week (bin/feature/skill-use.mjs `weeklyUse`); `misses` and `sessions` are null without match-command.
// - session-cost: key has no week (a session resumed after its row was written keeps one row); one row per session and agent (bin/feature/audit-session-cost.mjs); `parent` only opencode child sessions, Claude Code rows omit it.
// - bank-use: key has no week (a resumed session keeps one row); one row per session in an ended week; `searches` counts `bank search` calls, those with a known result and the zero-hit ones; `reads` lists the bank-relative `knowledge/**/*.md` paths the session read (bin/feature/audit-bank-scan.mjs).
// - snapshot: written last, marks a completed snapshot; a snapshot where a measure failed has `partial: true` and key `<week>|partial`; `--due` ignores it.
import { nullable, checkFields, sampleFields, schemaPaths } from './audit-schema.mjs';
import { SIGNAL_KINDS, SIGNAL_RESULTS, SIGNAL_EFFECTS } from './guard-signal.mjs';

const counts = names => Object.fromEntries(names.map(n => [n, 'number']));

const GUARD_V1 = { project: 'string', guard: 'string', kinds: counts(SIGNAL_KINDS), results: counts(SIGNAL_RESULTS) };

const CURATE_RUN_V1 = {
  run: 'string', project: 'string|null', state: 'string', step: 'string|null', class: 'string|null',
  costUsd: 'number|null', costUnknown: 'number|null', roleCosts: 'object|null', durationMs: 'number|null', manual: 'boolean|null',
  drafts: 'number|null', newNotes: 'number|null', updates: 'number|null', applied: 'number|null', declined: 'number|null', vetoed: 'number|null',
  appliedByKind: nullable({ rule: 'number', skill: 'number', note: 'number' }),
  committed: 'boolean', files: 'array',
};

const CURATE_RUN_V2 = { ...CURATE_RUN_V1, findings: nullable({ bySeverity: 'object', byClass: 'object' }) };
const BY_LAYER = nullable({ rule: 'number', skill: 'number' });

export const KIND_TABLE = Object.freeze({
  'curate-run': {
    name: 'curate-run', v: 3, key: r => `${r.run}|${r.state}`,
    fields: { 1: CURATE_RUN_V1, 2: CURATE_RUN_V2, 3: { ...CURATE_RUN_V2, source: 'string', declinedByKind: BY_LAYER, vetoedByKind: BY_LAYER, skippedByKind: BY_LAYER } },
  },
  'curate-end': {
    name: 'curate-end', v: 1, key: r => `${r.run}|${r.endedAt}`,
    fields: { 1: { run: 'string', '?project': 'string|null', state: 'string', '?step': 'string|null', '?class': 'string|null', '?costUsd': 'number|null', '?costUnknown': 'number|null', '?durationMs': 'number|null', '?manual': 'boolean|null', endedAt: 'number' } },
  },
  guard: {
    name: 'guard', v: 2, key: r => (r.platform === undefined ? `${r.week}|${r.project}|${r.guard}` : `${r.week}|${r.platform}|${r.project}|${r.guard}`),
    fields: { 1: GUARD_V1, 2: { ...GUARD_V1, platform: 'string', effects: counts(SIGNAL_EFFECTS) } },
  },
  'guard-sessions': {
    name: 'guard-sessions', v: 1, key: r => `${r.week}|${r.platform}`,
    fields: { 1: { platform: 'string', sessions: 'number' } },
  },
  'context-size': {
    name: 'context-size', v: 1, key: r => `${r.week}|${r.scope}`,
    fields: { 1: { scope: 'string', rules: 'number', works: 'number', index: 'number', lines: 'number', skills: 'number', '?total': 'number', session: 'number', warn: 'number' } },
  },
  'session-cost': {
    name: 'session-cost', v: 1, key: r => (r.platform === 'opencode' ? `opencode|${r.session}` : `${r.platform}|${r.session}|${r.agent}`),
    fields: { 1: {
      platform: 'string', session: 'string', '?parent': 'string|null', agent: 'string|null', model: 'string|null', project: 'string|null', directory: 'string',
      cost: 'number|null', tokens: { in: 'number', out: 'number', cacheRead: 'number', cacheWrite: 'number' }, unmatched: 'number',
    } },
  },
  'skill-use': {
    name: 'skill-use', v: 1, key: r => `${r.week}|${r.scope}/${r.skill}`,
    fields: { 1: { scope: 'string', skill: 'string', loads: 'number', subLoads: 'number', sessions: 'number|null', misses: 'number|null' } },
  },
  'bank-use': {
    name: 'bank-use', v: 1, key: r => `${r.platform}|${r.session}`,
    fields: { 1: { platform: 'string', session: 'string', project: 'string', searches: { calls: 'number', known: 'number', zero: 'number' }, reads: 'array' } },
  },
  measure: {
    name: 'measure', v: 1, key: r => (r.error ? `${r.week}|${r.id}|error` : `${r.week}|${r.id}`),
    fields: { 1: { id: 'string', '?row': 'string|null', value: 'number|null', n: 'number', unit: 'string', '?covers': 'string', missing: 'array', '?error': 'string' } },
  },
  snapshot: {
    name: 'snapshot', v: 1, key: r => (r.partial ? `${r.week}|partial` : r.week),
    fields: { 1: { '?partial': 'boolean' } },
  },
});

export function checkRow(kind, row, v, table = KIND_TABLE) {
  const k = Object.hasOwn(table, kind) ? table[kind] : null;
  if (!k) return [`unknown kind ${kind}`];
  const schema = k.fields[v ?? k.v];
  return schema ? checkFields(schema, row) : [`${kind}: no schema for v ${v}`];
}

export const sampleRow = (kind, table = KIND_TABLE) => sampleFields(table[kind].fields[table[kind].v]);

export function missingPaths(kind, row, table = KIND_TABLE) {
  const k = table[kind], have = new Set(schemaPaths(k.fields[row.v] ?? {}));
  return schemaPaths(k.fields[k.v]).filter(p => !have.has(p));
}
