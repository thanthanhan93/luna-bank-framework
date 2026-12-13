// Scenario runner for claude -p: one sandboxed session, transcript normalized with role-normalize. Used by: eval/methods/scenario/scenario.mjs.
import { normalizeRecords } from '../../../bin/feature/audit/role-normalize.mjs';
import { runClaude } from '../claude.mjs';
import { envAllowlist } from '../sandbox.mjs';

/**
 * Env for a scenario claude session: sandboxed config dir and bank, BANK_BG=1, no ORCA_* vars.
 *
 * @param {object} [opts]
 * @param {NodeJS.ProcessEnv} [opts.baseEnv]
 * @param {string} [opts.configDir]
 * @param {string} [opts.bankDir]
 * @param {Record<string, string | undefined>} [opts.extra]
 */
export function claudeScenarioEnv({ baseEnv = process.env, configDir, bankDir, extra = {} } = {}) {
  const env = envAllowlist({ baseEnv, configDir, bankDir, extra: { BANK_BG: '1', ...extra } });
  for (const k of Object.keys(env)) {
    if (k.startsWith('ORCA_')) delete env[k];
  }
  return env;
}

/**
 * Parse claude stream-json events into the scenario runner result (same shape as parseAgyStream).
 *
 * @param {Array<Record<string, any>>} events
 */
export function parseClaudeSession(events) {
  const records = events.map((ev) => (ev?.parent_tool_use_id ? { ...ev, _sub: true } : ev));
  const initEv = events.find((ev) => ev?.type === 'system' && ev.subtype === 'init');
  const resultEv = [...events].reverse().find((ev) => ev?.type === 'result') ?? null;
  const conversationId = resultEv?.session_id ?? initEv?.session_id ?? null;
  const session = normalizeRecords({ cli: 'claude', sessionId: String(conversationId ?? '') }, records);
  // stream-json omits the -p prompt, which is owner turn 0: every call follows it (agy sets afterTurn 1 the same way).
  const toolCalls = session.toolCalls.map((tc) => ({ ...tc, afterTurn: (tc.afterTurn ?? 0) + 1 }));
  const edits = [];
  for (const tc of toolCalls) {
    if ((tc.name === 'Edit' || tc.name === 'Write') && typeof tc.args?.file_path === 'string' && !edits.includes(tc.args.file_path)) {
      edits.push(tc.args.file_path);
    }
  }
  const cost = typeof resultEv?.total_cost_usd === 'number' ? resultEv.total_cost_usd : null;
  return {
    calls: toolCalls,
    toolCalls,
    edits,
    cost,
    costUnknown: cost === null,
    usage: resultEv?.usage && typeof resultEv.usage === 'object' ? resultEv.usage : null,
    conversationId: conversationId ? String(conversationId) : null,
  };
}

/**
 * Run one scenario sample as `claude -p` (same contract as runAgy).
 *
 * @param {object} [opts]
 * @param {string | null} [opts.prompt]
 * @param {string} [opts.cwd]
 * @param {string | null} [opts.model]
 * @param {string | null} [opts.effort]
 * @param {string[]} [opts.addDirs]
 * @param {string} [opts.configDir]
 * @param {string} [opts.bankDir]
 * @param {Record<string, string | undefined>} [opts.extraEnv]
 * @param {string | null} [opts.sandboxProfile]
 * @param {number} [opts.timeoutMs]
 * @param {typeof import('node:child_process').spawn} [opts.spawn]
 */
export async function runClaudeScenario({
  prompt,
  cwd = process.cwd(),
  model = null,
  effort = null,
  addDirs = [],
  configDir,
  bankDir,
  extraEnv = {},
  sandboxProfile = null,
  timeoutMs,
  spawn,
} = {}) {
  if (sandboxProfile) throw new Error('the claude scenario runner has no sandbox-exec profile support');
  const res = await runClaude({
    prompt,
    cwd,
    ...(model ? { model } : {}),
    effort,
    addDirs,
    sandboxed: true,
    noSessionPersistence: true,
    env: claudeScenarioEnv({ configDir, bankDir, extra: extraEnv }),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(spawn ? { spawn } : {}),
  });
  return {
    ...res,
    ...parseClaudeSession(res.events),
    reply: res.text,
    toolUses: res.toolUses,
  };
}
