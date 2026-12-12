// Dispatcher registration feature (`bank dispatcher register`). Used by: bin/cmd/dispatcher.mjs.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { BANK, NO_BANK } from '../../infra/roots.mjs';
import { isProjectName } from '../../entity/project.mjs';
import { defaultProject } from '../../entity/session-projects.mjs';
import {
  botRoleFromCwd,
  markWorkerSession,
  orcaTerminalHandle,
  readDispatcherSession,
  sessionIdForHandle,
  sessionIdFromEnv,
  writeDispatcherRegistration,
} from '../../entity/role-map.mjs';
import { closeSession } from '../../entity/question.mjs';

export const DISPATCHER_USAGE = 'usage: bank.mjs dispatcher register [--project <p>] [--session <id>] [--address <addr>]';

/** @param {string[]} args */
function parseRegisterArgs(args) {
  let project = '';
  let session = '';
  let address = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) return { ok: false, error: `unexpected argument '${a}'` };
    const v = args[i + 1];
    if (v === undefined || v.startsWith('--')) return { ok: false, error: `${a} requires a value` };
    i++;
    if (a === '--project') project = v;
    else if (a === '--session') session = v;
    else if (a === '--address' || a === '--handle') address = v;
    else return { ok: false, error: `unknown flag ${a}` };
  }
  return { ok: true, project, session, address };
}

/**
 * @param {string[]} [args]
 * @param {{ bank?: string, env?: NodeJS.ProcessEnv, cwd?: string, home?: string, now?: number }} [opts]
 */
export function dispatcherMain(args = [], { bank = BANK, env = process.env, cwd = process.cwd(), home = homedir(), now = Date.now() } = {}) {
  if (!existsSync(bank)) { console.error(NO_BANK); return 2; }
  const [sub, ...rest] = args;
  if (sub !== 'register') {
    console.error(DISPATCHER_USAGE);
    return 2;
  }
  const parsed = parseRegisterArgs(rest);
  if (!parsed.ok) {
    console.error(`bank: dispatcher register: ${parsed.error}`);
    return 2;
  }
  const proj = (parsed.project || defaultProject(cwd, { bank, env })).trim();
  if (!proj || !isProjectName(proj)) {
    console.error('bank: dispatcher register needs a valid project (--project <name> or git repo)');
    return 2;
  }
  const handle = orcaTerminalHandle(env);
  const bot = botRoleFromCwd(cwd, home);
  const address = (parsed.address || handle || (bot ? `bot:${bot}` : '')).trim();
  if (!address) {
    console.error('bank: dispatcher register: not in Orca (ORCA_TERMINAL_HANDLE empty) and not in a bot home');
    return 2;
  }
  const prev = readDispatcherSession(proj, bank);
  const explicitSession = (parsed.session || '').trim() || sessionIdFromEnv(env) || sessionIdForHandle(handle, bank);
  const epochMs = Number(now);
  const reusedSession = !explicitSession && prev?.address === address ? prev.sessionId : '';
  const sessionId = explicitSession || reusedSession || `reg-${handle || 'local'}-${Number.isFinite(epochMs) ? epochMs : Date.now()}`;
  let closedCount = 0;
  if (prev?.sessionId && prev.sessionId !== sessionId) {
    closedCount = closeSession(prev.sessionId, { bank, proj, now }).closed;
  }
  const rec = writeDispatcherRegistration(proj, { address, sessionId, bank, now });
  if (explicitSession) markWorkerSession(explicitSession, bank, 'dispatcher');
  const sidPart = rec.sessionId ? ` (session ${rec.sessionId})` : '';
  const closedPart = closedCount ? `; closed ${closedCount} open question(s) from previous session ${prev?.sessionId}` : '';
  console.log(`registered dispatcher for ${proj}: ${rec.address}${sidPart}${closedPart}`);
  return 0;
}
