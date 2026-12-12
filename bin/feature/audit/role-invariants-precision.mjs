// Measure role-invariant precision from the registry table, or verify it against a labeled sample manifest, without rerunning bank baselines. Used by: bin/feature/audit/role-invariants.test.mjs.
import { pathToFileURL } from 'node:url';
import {
  INVARIANT_PRECISION,
  PRECISION_BAR,
  checkRoleSession,
  invariantPrecisionGate,
  loadInvariantPrecision,
  readPrecisionSamples,
} from './role-invariants.mjs';
import { normalizeSession } from './role-normalize.mjs';
import { mapRoleSessions } from './role-sessions.mjs';

/**
 * Build per-invariant precision summary `{ tp, n, rate, meetsBar }` from a `{ tp, n }` table.
 *
 * @param {Record<string, { tp: number, n: number }>} table
 * @returns {Record<string, { tp: number, n: number, rate: number | null, meetsBar: boolean }>}
 */
function summarizeTable(table) {
  /** @type {Record<string, { tp: number, n: number, rate: number | null, meetsBar: boolean }>} */
  const summary = {};
  for (const id of Object.keys(table).sort()) {
    const gate = invariantPrecisionGate(id, table);
    summary[id] = { tp: gate.tp, n: gate.n, rate: gate.rate, meetsBar: gate.meetsBar };
  }
  return summary;
}

/** @param {Array<{ invariant: string, label: string }>} samples */
function summarizeSamples(samples) {
  return summarizeTable(loadInvariantPrecision(samples));
}

/**
 * Summarize precision metrics: the registry table `INVARIANT_PRECISION` without a manifest, or a labeled sample manifest
 * (`manifestPath`) that can also be verified against local transcripts (`verify` requires `manifestPath`).
 *
 * @param {{
 *   manifestPath?: string | URL,
 *   verify?: boolean,
 *   mapSessions?: typeof mapRoleSessions,
 *   normalize?: typeof normalizeSession,
 * }} [opts]
 */
export function measurePrecision({
  manifestPath,
  verify = false,
  mapSessions = mapRoleSessions,
  normalize = normalizeSession,
} = {}) {
  if (!manifestPath) {
    if (verify) throw new Error('verify needs a manifestPath');
    return { bar: PRECISION_BAR, summary: summarizeTable(INVARIANT_PRECISION), verification: null };
  }
  const samples = readPrecisionSamples(manifestPath);
  if (!verify) return { bar: PRECISION_BAR, summary: summarizeSamples(samples), verification: null };

  const neededIds = new Set(samples.map(s => s.sessionId));
  /** @type {Map<string, { role: string | null, hits: Set<string> }>} */
  const hitsBySession = new Map();
  /** @type {Record<string, number>} */
  const liveTotals = {};
  for (const entry of mapSessions()) {
    const session = normalize(entry);
    if (!session) continue;
    const violations = checkRoleSession(session);
    for (const v of violations) {
      liveTotals[v.invariant] = (liveTotals[v.invariant] ?? 0) + 1;
    }
    if (neededIds.has(entry.sessionId)) {
      hitsBySession.set(entry.sessionId, {
        role: session.role,
        hits: new Set(violations.map(v => `${v.invariant}:${v.evidence}`)),
      });
    }
  }

  /** @type {typeof samples} */
  const verifiedSamples = [];
  /** @type {Array<{ invariant: string, sessionId: string, evidence: number }>} */
  const missingSessions = [];
  /** @type {Array<{ invariant: string, sessionId: string, expectedRole: string, actualRole: string | null }>} */
  const roleMismatches = [];
  /** @type {Array<{ invariant: string, sessionId: string, evidence: number }>} */
  const unmatched = [];
  for (const s of samples) {
    const rec = hitsBySession.get(s.sessionId);
    if (!rec) {
      missingSessions.push({ invariant: s.invariant, sessionId: s.sessionId, evidence: s.evidence });
    } else if (rec.role !== s.role) {
      roleMismatches.push({ invariant: s.invariant, sessionId: s.sessionId, expectedRole: s.role, actualRole: rec.role });
    } else if (!rec.hits.has(`${s.invariant}:${s.evidence}`)) {
      if (s.label === 'fp') {
        verifiedSamples.push(s);
      } else {
        unmatched.push({ invariant: s.invariant, sessionId: s.sessionId, evidence: s.evidence });
      }
    } else {
      verifiedSamples.push(s);
    }
  }

  const ok = missingSessions.length === 0 && roleMismatches.length === 0 && unmatched.length === 0;
  const summary = summarizeSamples(verifiedSamples);
  return {
    bar: PRECISION_BAR,
    summary,
    verification: {
      ok,
      total: samples.length,
      verified: verifiedSamples.length,
      missingSessions,
      roleMismatches,
      unmatched,
      liveTotals,
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const mIdx = args.indexOf('--manifest');
  const manifestPath = mIdx >= 0 && args[mIdx + 1] ? args[mIdx + 1] : undefined;
  const res = measurePrecision({ manifestPath, verify: args.includes('--verify') });
  if (args.includes('--json')) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    for (const [id, s] of Object.entries(res.summary)) {
      const pct = s.rate === null ? 'n/a' : `${(s.rate * 100).toFixed(1)}%`;
      console.log(`${id}: ${s.tp}/${s.n} (${pct}) meetsBar=${s.meetsBar}`);
    }
    if (res.verification) {
      console.log(`verified: ${res.verification.verified}/${res.verification.total} (unmatched=${res.verification.unmatched.length}, missing=${res.verification.missingSessions.length}, roleMismatches=${res.verification.roleMismatches.length})`);
    }
  }
  if (res.verification && !res.verification.ok) {
    console.error('Precision verification failed: unmatched or missing sample hits.');
    process.exitCode = 1;
  } else if (res.verification) {
    for (const id of new Set([...Object.keys(INVARIANT_PRECISION), ...Object.keys(res.summary)])) {
      const a = INVARIANT_PRECISION[id];
      const b = res.summary[id];
      if (!a || !b || a.tp !== b.tp || a.n !== b.n) {
        console.error(`INVARIANT_PRECISION mismatch for ${id}: code=${JSON.stringify(a)} manifest=${JSON.stringify(b)}`);
        process.exitCode = 1;
      }
    }
  }
}
