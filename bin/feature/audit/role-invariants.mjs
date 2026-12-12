// Pure invariant checks over normalized role sessions. Used by: bin/feature/audit/role-invariants.test.mjs.
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */
export { checkL1, checkL2, checkL3, checkL4, checkL5 } from './role-invariants-lead-spawn.mjs';
export { checkL6, checkL7, checkL8, checkL9, checkL10, checkL11, checkL12, PROTOCOL_TOPICS, LEAD_CHECKS, checkLeadSession } from './role-invariants-lead-report.mjs';
export { checkD1, checkD2, checkD3, checkD5, checkD6 } from './role-invariants-dispatcher-spawn.mjs';
export { checkD8, checkD9, checkD10 } from './role-invariants-dispatcher-ask.mjs';
export { checkD12, checkD13, checkD14 } from './role-invariants-dispatcher-report.mjs';
export { checkD11, DISPATCHER_CHECKS, checkDispatcherSession } from './role-invariants-dispatcher-merge.mjs';
export { checkB1, checkB2, checkB3, checkB5, checkB6, checkB7, BRAINSTORMER_CHECKS } from './role-invariants-brainstormer.mjs';
export { invariantTopic, invariantTopicLabel, PRECISION_BAR, PRECISION_MIN_SAMPLES, readPrecisionSamples, loadInvariantPrecision, INVARIANT_PRECISION, invariantPrecisionGate, checkBrainstormerSession, checkRoleSession } from './role-invariants-registry.mjs';
