// Test support: the one load-tolerant deadline profile; raises product subprocess deadlines for test children. Used by: tools/test-run/test-run.mjs, bin/testkit.mjs.
export const TEST_DEADLINE_MS = '60000';

export const DEADLINE_ENV_KEYS = [
  'BANK_GIT_TIMEOUT_MS',
  'BANK_GH_TIMEOUT_MS',
  'BANK_ORCA_TIMEOUT_MS',
  'BANK_ADAPTER_TIMEOUT_MS',
  'BANK_GUARD_CHECK_TIMEOUT_MS',
  'BANK_GUARD_DISPATCH_TIMEOUT_MS',
];

/** Fills each deadline key the caller has not set; an explicit value wins. @param {Record<string, string | undefined>} env @returns {Record<string, string | undefined>} */
export function applyDeadlineProfile(env) {
  for (const key of DEADLINE_ENV_KEYS) env[key] ??= TEST_DEADLINE_MS;
  return env;
}

/** The profile as an object, for a child spawned with a scrubbed env. */
export const deadlineEnv = () => applyDeadlineProfile({});
