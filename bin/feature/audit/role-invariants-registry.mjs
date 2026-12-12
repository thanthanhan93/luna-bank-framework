// Invariant topics, precision gate and the role-session entry points (checkRoleSession). Used by: bin/feature/audit/role-invariants.mjs.
import { readFileSync } from 'node:fs';
import { LEAD_CHECKS, PROTOCOL_TOPICS, checkLeadSession } from './role-invariants-lead-report.mjs';
import { DISPATCHER_CHECKS, checkDispatcherSession } from './role-invariants-dispatcher-merge.mjs';
import { BRAINSTORMER_CHECKS } from './role-invariants-brainstormer.mjs';
import { isDispatcher, isBrainstormer, isLead } from './role-invariants-shared.mjs';
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

const TOPIC_BY_INVARIANT = new Map(
  [...LEAD_CHECKS, ...DISPATCHER_CHECKS, ...BRAINSTORMER_CHECKS].map(c => [c.id, c.topic]),
);

const TOPIC_LABEL_BY_ID = new Map(PROTOCOL_TOPICS.map(t => [t.id, t.label]));

/**
 * Look up the protocol topic id for an invariant id.
 *
 * @param {string} id
 * @returns {string | null}
 */
export function invariantTopic(id) {
  return TOPIC_BY_INVARIANT.get(id) ?? null;
}

/**
 * Look up the human-readable protocol topic label for an invariant id.
 *
 * @param {string} id
 * @returns {string | null}
 */
export function invariantTopicLabel(id) {
  const topic = invariantTopic(id);
  return topic ? (TOPIC_LABEL_BY_ID.get(topic) ?? topic) : null;
}

export const PRECISION_BAR = 0.9;

export const PRECISION_MIN_SAMPLES = 10;

/**
 * Validate and parse labeled sample entries from a precision manifest file.
 *
 * @param {string | URL} manifestPath
 * @returns {Array<{ invariant: string, role: string, sessionId: string, evidence: number, label: 'tp' | 'fp', reason?: string }>}
 */
export function readPrecisionSamples(manifestPath) {
  if (!manifestPath) throw new Error('manifestPath is required');
  const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!raw || !Array.isArray(raw.samples) || raw.samples.length === 0) {
    throw new Error('Precision manifest must contain a non-empty samples array');
  }
  const seen = new Set();
  /** @type {Array<{ invariant: string, role: string, sessionId: string, evidence: number, label: 'tp' | 'fp', reason?: string }>} */
  const samples = [];
  for (let i = 0; i < raw.samples.length; i++) {
    const entry = raw.samples[i];
    if (!entry || typeof entry !== 'object') throw new Error(`Invalid sample at index ${i}`);
    if ('text' in entry || 'body' in entry || 'command' in entry) {
      throw new Error(`Sample at index ${i} contains raw transcript fields`);
    }
    if (typeof entry.invariant !== 'string' || !entry.invariant) throw new Error(`Sample at index ${i} missing invariant`);
    if (typeof entry.role !== 'string' || !entry.role) throw new Error(`Sample at index ${i} missing role`);
    if (typeof entry.sessionId !== 'string' || !entry.sessionId) throw new Error(`Sample at index ${i} missing sessionId`);
    if (!Number.isInteger(entry.evidence) || entry.evidence < 0) throw new Error(`Sample at index ${i} invalid evidence`);
    if (entry.label !== 'tp' && entry.label !== 'fp') throw new Error(`Sample at index ${i} invalid label`);
    const key = `${entry.invariant}\t${entry.sessionId}\t${entry.evidence}`;
    if (seen.has(key)) throw new Error(`Duplicate sample key ${key}`);
    seen.add(key);
    samples.push(entry);
  }
  return samples;
}

/**
 * Derive per-invariant precision counts `{ tp, n }` from a validated sample list or manifest path.
 *
 * @param {string | URL | Array<{ invariant: string, label: string }>} manifestOrSamples
 * @returns {Record<string, { tp: number, n: number }>}
 */
export function loadInvariantPrecision(manifestOrSamples) {
  const samples = Array.isArray(manifestOrSamples) ? manifestOrSamples : readPrecisionSamples(manifestOrSamples);
  /** @type {Record<string, { tp: number, n: number }>} */
  const table = {};
  for (const entry of samples) {
    const bucket = (table[entry.invariant] ??= { tp: 0, n: 0 });
    bucket.n += 1;
    if (entry.label === 'tp') bucket.tp += 1;
  }
  return table;
}

/** @type {Record<string, { tp: number, n: number }>} */
export const INVARIANT_PRECISION = {
  L1: { tp: 20, n: 20 },
  D6: { tp: 16, n: 21 },
  D11: { tp: 1, n: 1 },
};

/**
 * Evaluate whether an invariant meets the owner's precision bar (PRECISION_BAR = 0.9 with at least
 * PRECISION_MIN_SAMPLES = 10 labeled hits).
 * Live Rules shows every invariant; below either threshold it is labelled "not yet reliable" and
 * excluded from the Report card.
 *
 * @param {string} id
 * @param {Record<string, { tp: number, n: number }>} [table]
 * @returns {{ meetsBar: boolean, rate: number | null, tp: number, n: number }}
 */
export function invariantPrecisionGate(id, table = INVARIANT_PRECISION) {
  const sample = table[id];
  if (!sample || sample.n <= 0) return { meetsBar: false, rate: null, tp: 0, n: 0 };
  const rate = sample.tp / sample.n;
  return { meetsBar: sample.n >= PRECISION_MIN_SAMPLES && rate >= PRECISION_BAR, rate, tp: sample.tp, n: sample.n };
}

/**
 * Run all brainstormer invariant checks B1-B7 (excluding eval-only B4) on one session.
 *
 * @param {NormalizedSession} session
 * @param {{ bank?: string, project?: string }} [opts]
 * @returns {InvariantViolation[]}
 */
export function checkBrainstormerSession(session, opts = {}) {
  return BRAINSTORMER_CHECKS.flatMap(({ check }) => check(session, opts));
}

/**
 * Run the role-appropriate invariant checks on one normalized session.
 *
 * @param {NormalizedSession} session
 * @param {{ bank?: string, project?: string }} [opts]
 * @returns {InvariantViolation[]}
 */
export function checkRoleSession(session, opts = {}) {
  if (isDispatcher(session)) return checkDispatcherSession(session);
  if (isBrainstormer(session)) return checkBrainstormerSession(session, opts);
  if (isLead(session)) return checkLeadSession(session);
  return [];
}
