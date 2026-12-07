// Shared client cache for /api/audit-measures across Audit lens screens. Used by: bin/feature/ui/views/audit-overview.mjs, bin/feature/ui/views/audit-tasks.mjs, bin/feature/ui/views/dashboard.mjs.
import { ui } from './state.mjs';

/**
 * @typedef {{ number: number, title: string, mergedAt: string, kind: 'prompt' | 'guard' }} AuditPr
 * @typedef {{ results: import('./audit-data.mjs').MeasureRow[], prs?: AuditPr[] }} AuditMeasuresPayload
 */

/** @type {{ fetched: boolean, data: AuditMeasuresPayload | null, loading: boolean, error: string | null }} */
let auditState = { fetched: false, data: null, loading: false, error: null };
/** @type {() => void} */
let onDataReady = () => {};

/** @param {() => void} fn */
export function setAuditMeasuresRefresh(fn) {
  onDataReady = fn;
}

/** @param {AuditMeasuresPayload | null} data */
export function setAuditMeasuresData(data) {
  auditState = { fetched: true, data, loading: false, error: null };
}

export function resetAuditMeasuresData() {
  auditState = { fetched: false, data: null, loading: false, error: null };
}

export function getAuditMeasuresState() {
  return auditState;
}

export function ensureAuditMeasuresLoaded() {
  if (auditState.fetched || auditState.loading) return auditState;
  auditState = { fetched: true, data: null, loading: true, error: null };
  ui.api('/api/audit-measures')
    .then(async (res) => {
      if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
      const json = await res.json();
      auditState = { fetched: true, data: json, loading: false, error: null };
      onDataReady();
    })
    .catch(() => {
      auditState = { fetched: true, data: null, loading: false, error: 'Failed to load audit measures.' };
      onDataReady();
    });
  return auditState;
}

/**
 * @typedef {{
 *   totalRuns: number,
 *   okRuns: number,
 *   failRuns: number,
 *   manualRuns: number,
 *   totalCost: number,
 *   failedCost: number,
 *   roleCalls: number,
 *   totalRoleCost: number,
 *   retryCalls: number,
 *   retryCost: number,
 *   roleStats: Array<[string, { role: string, calls: number, ok: number, cost: number }]>,
 *   retryByRole: Array<[string, number]>,
 *   retryCostByRole: Array<[string, number]>,
 *   claimsFact: number,
 *   claimsLesson: number,
 *   notesNew: number,
 *   notesUpdated: number,
 *   notesSkip: number,
 *   draftsTotal: number,
 *   draftsSkill: number,
 *   draftsRule: number,
 *   appliedCount: number,
 *   appliedSkill: number,
 *   appliedRule: number,
 *   scopeCounts: { note: { project: number, global: number }, skill: { project: number, global: number }, rule: { project: number, global: number } },
 * }} AuditCuratePayload
 */

/** @type {{ fetched: boolean, data: AuditCuratePayload | null, loading: boolean, error: string | null }} */
let curateState = { fetched: false, data: null, loading: false, error: null };
/** @type {() => void} */
let onCurateReady = () => {};

/** @param {() => void} fn */
export function setAuditCurateRefresh(fn) {
  onCurateReady = fn;
}

/** @param {AuditCuratePayload | null} data */
export function setAuditCurateData(data) {
  curateState = { fetched: true, data, loading: false, error: null };
}

export function resetAuditCurateData() {
  curateState = { fetched: false, data: null, loading: false, error: null };
}

export function ensureAuditCurateLoaded() {
  if (curateState.fetched || curateState.loading) return curateState;
  curateState = { fetched: true, data: null, loading: true, error: null };
  ui.api('/api/audit-curate')
    .then(async (res) => {
      if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
      const json = await res.json();
      curateState = { fetched: true, data: json, loading: false, error: null };
      onCurateReady();
    })
    .catch(() => {
      curateState = { fetched: true, data: null, loading: false, error: 'Failed to load curate cache.' };
      onCurateReady();
    });
  return curateState;
}
