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
