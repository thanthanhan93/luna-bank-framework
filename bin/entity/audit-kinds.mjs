// Audit kinds entity: the one owner of the history row kinds (audit spec R6): name, version, key function and one field schema per version.
import { nullable, checkFields, sampleFields, schemaPaths } from './audit-schema.mjs';
import { GUARD_KINDS, SIGNAL_EFFECTS } from './guard-signal.mjs';
import { comparePeriods, periodKind, weekOfDay } from './period.mjs';

/** @param {readonly string[]} names */
const counts = names => Object.fromEntries(names.map(n => [n, 'number']));

const GUARD_V1 = { project: 'string', guard: 'string', kinds: counts(GUARD_KINDS), results: counts(['changed', 'unchanged', 'failed']) };
const GUARD_V2 = { ...GUARD_V1, platform: 'string', effects: counts(SIGNAL_EFFECTS) };
const GUARD_V4 = { project: 'string', guard: 'string', kinds: counts(GUARD_KINDS), platform: 'string', effects: counts(SIGNAL_EFFECTS), day: 'string' };

const SESSION_COST_V1 = {
  platform: 'string', session: 'string', '?parent': 'string|null', agent: 'string|null', model: 'string|null', project: 'string|null', directory: 'string',
  cost: 'number|null', '?costEstimated': 'boolean', tokens: { in: 'number', out: 'number', cacheRead: 'number', cacheWrite: 'number' }, unmatched: 'number',
};

const BANK_USE_V1 = { platform: 'string', session: 'string', project: 'string', searches: { calls: 'number', known: 'number', zero: 'number' }, reads: 'array' };

const TOOL_EVENTS_V1 = { ts: 'string', sid: 'string', seq: 'number', cli: 'string', tool: 'string', ok: 'boolean', '?exit': 'number|null', '?error': 'string|null', project: 'string' };

const HOOK_LATENCY_V1 = { platform: 'string', session: 'string', hookEvent: 'string', durations: 'array' };

const TEST_RUN_WEEK_V1 = { project: 'string', runs: 'number', failedRuns: 'number', tests: 'array' };

const CURATE_RUN_V1 = {
  '?day': 'string', run: 'string', project: 'string|null', state: 'string', step: 'string|null', class: 'string|null',
  costUsd: 'number|null', costUnknown: 'number|null', roleCosts: 'object|null', durationMs: 'number|null', manual: 'boolean|null',
  drafts: 'number|null', newNotes: 'number|null', updates: 'number|null', applied: 'number|null', declined: 'number|null', vetoed: 'number|null',
  appliedByKind: nullable({ rule: 'number', skill: 'number', note: 'number' }),
  committed: 'boolean', files: 'array',
};

const CURATE_RUN_V2 = { ...CURATE_RUN_V1, findings: nullable({ bySeverity: 'object', byClass: 'object' }) };
const BY_LAYER = nullable({ rule: 'number', skill: 'number' });
const BY_SCOPE = { project: 'number', global: 'number' };
const CURATE_RUN_V3 = { ...CURATE_RUN_V2, source: 'string', declinedByKind: BY_LAYER, vetoedByKind: BY_LAYER, skippedByKind: BY_LAYER };
const CURATE_ROLE_V1 = { run: 'string', role: 'string', attempt: 'number', '?step': 'string|null', '?model': 'string|null', '?effort': 'string|null', ok: 'boolean', '?costUsd': 'number|null', '?durationMs': 'number|null' };

/** @typedef {Record<string, any>} AuditRow */

/** Key head of a row: its week, plus its day when it is a day row (v with a `day` field); a week row keeps the week-only key. @param {AuditRow} r */
const weekDayPrefix = r => (r.day ? `${r.week}|${r.day}|` : `${r.week}|`);

/** @param {AuditRow} r */
const dayOf = r => (typeof r.at === 'string' && r.at.length >= 10 ? r.at.slice(0, 10) : '');

export const KIND_TABLE = Object.freeze({
  'curate-run': {
    name: 'curate-run', v: 4, key: /** @param {AuditRow} r */ r => `${r.run}|${r.state}`,
    fields: {
      1: CURATE_RUN_V1, 2: CURATE_RUN_V2, 3: CURATE_RUN_V3,
      4: { ...CURATE_RUN_V3, claimsFact: 'number|null', claimsLesson: 'number|null', draftedByKind: nullable({ note: 'number', skill: 'number', rule: 'number' }), appliedByScope: nullable({ note: BY_SCOPE, skill: BY_SCOPE, rule: BY_SCOPE }) },
    },
  },
  'curate-end': {
    name: 'curate-end', v: 1, key: /** @param {AuditRow} r */ r => `${r.run}|${r.endedAt}`,
    fields: { 1: { '?day': 'string', run: 'string', '?project': 'string|null', state: 'string', '?step': 'string|null', '?class': 'string|null', '?costUsd': 'number|null', '?costUnknown': 'number|null', '?durationMs': 'number|null', '?manual': 'boolean|null', endedAt: 'number' } },
  },
  'curate-role': {
    name: 'curate-role', v: 2, key: /** @param {AuditRow} r */ r => `${r.run}|${r.role}|${r.attempt}`,
    fields: { 1: { ...CURATE_ROLE_V1, '?day': 'string' }, 2: { ...CURATE_ROLE_V1, day: 'string' } },
  },
  'curate-units': {
    name: 'curate-units', v: 1, key: /** @param {AuditRow} r */ r => r.run,
    fields: { 1: { run: 'string', '?project': 'string|null', '?budget': 'number|null', '?units': 'number|null', '?batches': 'number|null' } },
  },
  'curate-finding': {
    name: 'curate-finding', v: 1, key: /** @param {AuditRow} r */ r => `${r.run}|${r.seq}`,
    fields: { 1: { run: 'string', seq: 'number', severity: 'string', '?step': 'string|null', '?role': 'string|null', '?attempt': 'number|null', '?class': 'string|null' } },
  },
  guard: {
    name: 'guard', v: 4, key: /** @param {AuditRow} r */ r => (r.platform === undefined ? `${r.week}|${r.project}|${r.guard}` : `${weekDayPrefix(r)}${r.platform}|${r.project}|${r.guard}`),
    fields: { 1: GUARD_V1, 2: GUARD_V2, 3: { ...GUARD_V2, day: 'string' }, 4: GUARD_V4 },
  },
  'guard-sessions': {
    name: 'guard-sessions', v: 2, key: /** @param {AuditRow} r */ r => `${weekDayPrefix(r)}${r.platform}`,
    fields: { 1: { platform: 'string', sessions: 'number' }, 2: { platform: 'string', sessions: 'number', day: 'string' } },
  },
  'context-size': {
    name: 'context-size', v: 1, key: /** @param {AuditRow} r */ r => (dayOf(r) ? `${r.week}|${dayOf(r)}|${r.scope}` : `${r.week}|${r.scope}`),
    fields: { 1: { scope: 'string', rules: 'number', '?works': 'number', index: 'number', lines: 'number', skills: 'number', '?total': 'number', session: 'number', warn: 'number' } },
  },
  'session-cost': {
    name: 'session-cost', v: 2, key: /** @param {AuditRow} r */ r => (r.platform === 'opencode' || r.platform === 'agy' ? `${r.platform}|${r.session}` : `${r.platform}|${r.session}|${r.agent}`),
    fields: { 1: SESSION_COST_V1, 2: { ...SESSION_COST_V1, day: 'string' } },
  },
  'context-turns': {
    name: 'context-turns', v: 1, key: /** @param {AuditRow} r */ r => `${r.platform}|${r.session}`,
    fields: { 1: { day: 'string', platform: 'string', session: 'string', cost: 'number|null', context: 'array', compactions: 'array' } },
  },
  'skill-use': {
    name: 'skill-use', v: 1, key: /** @param {AuditRow} r */ r => `${r.week}|${r.scope}/${r.skill}`,
    fields: { 1: { scope: 'string', skill: 'string', loads: 'number', subLoads: 'number', sessions: 'number|null', misses: 'number|null' } },
  },
  'bank-use': {
    name: 'bank-use', v: 2, key: /** @param {AuditRow} r */ r => `${r.platform}|${r.session}`,
    fields: { 1: BANK_USE_V1, 2: { ...BANK_USE_V1, day: 'string' } },
  },
  snapshot: {
    name: 'snapshot', v: 1, key: /** @param {AuditRow} r */ r => { const d = dayOf(r), base = d ? `${r.week}|${d}` : r.week; return r.partial ? `${base}|partial` : base; },
    fields: { 1: { '?partial': 'boolean' } },
  },
  'orca-run': {
    name: 'orca-run', v: 1, key: /** @param {AuditRow} r */ r => `${r.project}|${r.item}|${r.handoffAt}`,
    fields: { 1: {
      project: 'string', item: 'string', lead: 'string', cli: 'string',
      handoffAt: 'string', endedAt: 'string', end: 'string',
      '?pr': 'number|null', '?commits': 'number|null', sessions: 'array', '?dispatcherSession': 'string|null', '?ownerTurns': 'number|null',
    } },
  },
  'role-map-misses': {
    name: 'role-map-misses', v: 1, key: /** @param {AuditRow} r */ r => `${r.ts}|${r.handle}|${r.source ?? ''}`,
    fields: { 1: { ts: 'string', handle: 'string', waitedMs: 'number', '?source': 'string|null' } },
  },
  'session-role': {
    name: 'session-role', v: 1, key: /** @param {AuditRow} r */ r => `${r.session}|${r.role}`,
    fields: { 1: { session: 'string', role: 'string' } },
  },
  'rule-skill-stock': {
    name: 'rule-skill-stock', v: 1, key: /** @param {AuditRow} r */ r => (dayOf(r) ? `${r.week}|${dayOf(r)}|${r.scope}` : `${r.week}|${r.scope}`),
    fields: { 1: {
      scope: 'string',
      ruleCount: 'number',
      ruleTokens: 'number',
      skillCount: 'number',
      skillDescTokens: 'number',
      skillBodyTokens: 'number',
    } },
  },
  'role-invariants': {
    name: 'role-invariants', v: 1,
    key: /** @param {AuditRow} r */ r => (r.invariant ? `${r.week}|${r.role}|${r.cli}|${r.session}|${r.invariant}|${r.evidence ?? 0}` : `${r.week}|${r.role}|${r.cli}|${r.session}|checked`),
    fields: { 1: {
      role: 'string',
      cli: 'string',
      session: 'string',
      '?checked': 'boolean',
      '?invariant': 'string|null',
      '?evidence': 'number|null',
    } },
  },
  'tool-events': {
    name: 'tool-events', v: 2,
    key: /** @param {AuditRow} r */ r => `${r.ts}|${r.sid}|${r.seq}`,
    fields: { 1: TOOL_EVENTS_V1, 2: { ...TOOL_EVENTS_V1, day: 'string' } },
  },
  'session-idle': {
    name: 'session-idle', v: 1,
    key: /** @param {AuditRow} r */ r => `${r.platform}|${r.session}|${r.agent}`,
    fields: { 1: {
      platform: 'string', session: 'string', agent: 'string|null',
      model: 'string|null', project: 'string|null', directory: 'string',
      turns: 'number', idleGaps: 'number', idleMs: 'number',
      rewriteTokens: 'number', '?rewriteUsd': 'number|null', totalCacheWrite: 'number',
    } },
  },
  compactions: {
    name: 'compactions', v: 1,
    key: /** @param {AuditRow} r */ r => (r.platform === 'opencode' ? `${r.platform}|${r.session}` : `${r.platform}|${r.session}|${r.agent}`),
    fields: { 1: {
      platform: 'string', session: 'string', '?parent': 'string|null',
      agent: 'string|null', count: 'number',
    } },
  },
  'hook-latency': {
    name: 'hook-latency', v: 2,
    key: /** @param {AuditRow} r */ r => `${r.platform}|${r.session}|${r.hookEvent}`,
    fields: { 1: HOOK_LATENCY_V1, 2: { ...HOOK_LATENCY_V1, failed: 'number|null' } },
  },
  'test-run-week': {
    name: 'test-run-week', v: 3, key: /** @param {AuditRow} r */ r => `${weekDayPrefix(r)}${r.project}`,
    fields: { 1: TEST_RUN_WEEK_V1, 2: { ...TEST_RUN_WEEK_V1, day: 'string' }, 3: { ...TEST_RUN_WEEK_V1, day: 'string', '?orphansMax': 'number' } },
  },
  'orca-dispatch-error': {
    name: 'orca-dispatch-error', v: 1, key: /** @param {AuditRow} r */ r => r.dispatch,
    fields: { 1: {
      dispatch: 'string',
      project: 'string',
      item: 'string|null',
      cli: 'string',
      role: 'string',
      state: 'string',
      stage: 'string',
      class: 'string',
      error: 'string',
      ts: 'string',
    } },
  },
});

/**
 * The one grain of each collector-gated kind is the day. Value: the first day of that grain, a Monday; a week row (no `day`) is valid only in a week before it, where raw is gone and the day cannot be re-collected. `null`: day rows from the first write, no week row is valid.
 * @type {Readonly<Record<string, string | null>>}
 */
export const DAY_GRAIN_FROM = Object.freeze({
  'session-cost': null,
  'bank-use': null,
  'tool-events': null,
  'test-run-week': null,
  guard: '2026-11-16',
  'guard-sessions': '2026-11-16',
});

/** Is a week row of `kind` in `week` valid: the week ends before the kind's day grain starts. @param {string} kind @param {unknown} week */
export function weekRowAllowed(kind, week) {
  const from = DAY_GRAIN_FROM[kind];
  if (!from) return false;
  const first = weekOfDay(from);
  return periodKind(week) === 'week' && first !== null && comparePeriods(/** @type {string} */ (week), first) < 0;
}

/** Grain problems of a stored row: a gated kind's row without `day` outside the weeks before its day grain. @param {string} kind @param {AuditRow} row @returns {string[]} */
export function grainProblems(kind, row) {
  if (!Object.hasOwn(DAY_GRAIN_FROM, kind) || row.day !== undefined || weekRowAllowed(kind, row.week)) return [];
  return [`${kind}: week row in ${row.week}, the kind stores day rows from ${DAY_GRAIN_FROM[kind] ?? 'its first row'}`];
}

/** @param {string} kind @param {unknown} row @param {number} [v] @param {Record<string, { name: string, v: number, key: (r: AuditRow) => string, fields: Record<number, Record<string, unknown>> }>} [table] @returns {string[]} */
export function checkRow(kind, row, v, table = KIND_TABLE) {
  const k = Object.hasOwn(table, kind) ? table[kind] : null;
  if (!k) return [`unknown kind ${kind}`];
  const schema = k.fields[v ?? k.v];
  return schema ? checkFields(schema, row) : [`${kind}: no schema for v ${v}`];
}

/** @param {string} kind @param {Record<string, { fields: Record<number, Record<string, unknown>>, v: number }>} [table] */
export const sampleRow = (kind, table = KIND_TABLE) => sampleFields(table[kind].fields[table[kind].v]);

/** @param {string} kind @param {{ v: number }} row @param {Record<string, { fields: Record<number, Record<string, unknown>>, v: number }>} [table] */
export function missingPaths(kind, row, table = KIND_TABLE) {
  const k = table[kind], have = new Set(schemaPaths(k.fields[row.v] ?? {}));
  return schemaPaths(k.fields[k.v]).filter(p => !have.has(p));
}
