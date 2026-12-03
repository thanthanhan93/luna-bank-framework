// Role map entity: the one owner of Orca terminal-handle -> role registration, polling lookup, miss logging and worker-session tracking under .cache.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { cfg } from '../infra/config.mjs';
import { tryJson, writeJson } from '../infra/util.mjs';
import { cacheRoot, initCacheDir } from './cache.mjs';

export const ROLE_MODES = /** @type {Record<string, 'main' | 'worker'>} */ ({
  lead: 'main',
  dispatcher: 'main',
  brainstormer: 'main',
  reviewer: 'worker',
  implementer: 'worker',
  researcher: 'worker',
  thinker: 'worker',
  dumbee: 'worker',
  'comment-sicko': 'worker',
  'thermo-nuclear-reviewer': 'worker',
  'poteto-agent': 'worker',
});
export const ROLES = Object.keys(ROLE_MODES);
/** @param {any} role */
export const roleMode = role => (typeof role === 'string' && Object.hasOwn(ROLE_MODES, role) ? ROLE_MODES[role] : null);
/** @param {any} role */
export const isWorkerRole = role => roleMode(role) === 'worker';

export const HANDLE_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
/** @param {any} h */
export const isValidHandle = h => typeof h === 'string' && HANDLE_RE.test(h);
export const orcaTerminalHandle = (env = process.env) => String(env.ORCA_TERMINAL_HANDLE || '').trim();
export const isOrcaLaunch = (env = process.env) => Boolean(String(env.ORCA_AGENT_LAUNCH || '').trim());

export const roleMapDir = (bank = BANK) => join(cacheRoot(bank), 'role-map');
/** @param {string} handle @param {string} [bank] */
export const roleEntryPath = (handle, bank = BANK) => (isValidHandle(handle) ? join(roleMapDir(bank), `${handle}.json`) : '');
export const roleMissLogPath = (bank = BANK) => join(cacheRoot(bank), 'role-map-misses.jsonl');
export const workerSessionsPath = (bank = BANK) => join(cacheRoot(bank), 'role-map-worker-sessions');

/** @param {string} handle @param {string} role @param {{ bank?: string, now?: number }} [opts] */
export function writeRoleEntry(handle, role, { bank = BANK, now = Date.now() } = {}) {
  if (!isValidHandle(handle)) throw new Error(`invalid terminal handle: ${String(handle || '')}`);
  const mode = roleMode(role);
  if (!mode) throw new Error(`unknown role: ${String(role || '')}; use ${ROLES.join(' | ')}`);
  initCacheDir(bank);
  const entry = { handle, role, mode, registeredAt: new Date(now).toISOString() };
  writeJson(roleEntryPath(handle, bank), entry);
  return entry;
}

/** @param {string} handle @param {string} [bank] */
export function readRoleEntry(handle, bank = BANK) {
  const file = roleEntryPath(handle, bank);
  if (!file) return null;
  const v = tryJson(file);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const mode = roleMode(v.role);
  if (!mode) return null;
  return { handle: typeof v.handle === 'string' && v.handle ? v.handle : handle, role: v.role, mode, registeredAt: typeof v.registeredAt === 'string' ? v.registeredAt : '' };
}

/** @param {{ handle?: string, waitedMs?: number, source?: string, bank?: string, now?: number }} [opts] */
export function recordRoleMiss({ handle, waitedMs = 0, source = '', bank = BANK, now = Date.now() } = {}) {
  console.error(`bank: role-map: miss for ${handle || '(empty)'} after ${waitedMs}ms${source ? ` (${source})` : ''}; failing open to main`);
  if (!existsSync(bank)) return;
  try {
    initCacheDir(bank);
    appendFileSync(roleMissLogPath(bank), JSON.stringify({ at: new Date(now).toISOString(), handle, waitedMs, ...(source ? { source } : {}) }) + '\n');
  } catch {}
}

/** @param {number} ms */
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** @param {string} handle @param {{ bank?: string, waitMs?: number, pollMs?: number, poll?: boolean, logMiss?: boolean, source?: string }} [opts] */
export async function resolveHandleRole(handle, {
  bank = BANK,
  waitMs = cfg('timeouts.role_map_wait_ms'),
  pollMs = cfg('timeouts.role_map_poll_ms'),
  poll = isOrcaLaunch(),
  logMiss = true,
  source = '',
} = {}) {
  if (!handle) return { hit: false, role: null, mode: 'main', waitedMs: 0 };
  if (!isValidHandle(handle)) {
    if (poll && logMiss) recordRoleMiss({ handle, waitedMs: 0, source: source ? `${source}:invalid` : 'invalid', bank });
    return { hit: false, role: null, mode: 'main', waitedMs: 0 };
  }
  const first = readRoleEntry(handle, bank);
  if (first) return { hit: true, ...first, waitedMs: 0 };
  if (!poll) return { hit: false, role: null, mode: 'main', waitedMs: 0 };
  const start = Date.now();
  const deadline = start + Math.max(0, Number(waitMs) || 0);
  const stepMs = Math.max(1, Number(pollMs) || 1);
  while (Date.now() < deadline) {
    const step = Math.min(stepMs, Math.max(1, deadline - Date.now()));
    await sleep(step);
    const found = readRoleEntry(handle, bank);
    if (found) return { hit: true, ...found, waitedMs: Date.now() - start };
  }
  const waitedMs = Date.now() - start;
  if (logMiss) recordRoleMiss({ handle, waitedMs, source, bank });
  return { hit: false, role: null, mode: 'main', waitedMs };
}

const BOT_ROLES = /** @type {Record<string, string>} */ ({
  reviewer: 'reviewer',
  dispatcher: 'dispatcher',
  brainstormer: 'brainstormer',
});

/** @param {string} cwd @param {string} [home] */
export function botRoleFromCwd(cwd, home = homedir()) {
  if (!cwd || typeof cwd !== 'string' || !home || typeof home !== 'string') return null;
  const rel = relative(resolve(home, '.orca', 'bots'), resolve(cwd));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  const name = rel.split(sep)[0].toLowerCase();
  return Object.hasOwn(BOT_ROLES, name) ? BOT_ROLES[name] : null;
}

/** @param {{ handle?: string, cwd?: string, home?: string, bank?: string, waitMs?: number, pollMs?: number, poll?: boolean, logMiss?: boolean, source?: string }} [opts] */
export async function resolveSessionRole({
  handle = orcaTerminalHandle(),
  cwd = process.cwd(),
  home = homedir(),
  bank = BANK,
  waitMs = cfg('timeouts.role_map_wait_ms'),
  pollMs = cfg('timeouts.role_map_poll_ms'),
  poll = isOrcaLaunch(),
  logMiss = true,
  source = '',
} = {}) {
  if (handle) return resolveHandleRole(handle, { bank, waitMs, pollMs, poll, logMiss, source });
  const role = botRoleFromCwd(cwd, home);
  const mode = role ? /** @type {'main' | 'worker'} */ (roleMode(role) ?? 'main') : 'main';
  return role ? { hit: true, role, mode, waitedMs: 0 } : { hit: false, role: null, mode: 'main', waitedMs: 0 };
}

const SID_RE = /^[A-Za-z0-9_.:-]{4,128}$/;
/** @param {unknown} role */
const isSessionWorkerRole = role => role === 'worker' || isWorkerRole(role);

export function readSessionRoles(bank = BANK) {
  const roles = new Map();
  let raw = '';
  try { raw = readFileSync(workerSessionsPath(bank), 'utf8'); } catch { return roles; }
  for (const line of raw.split('\n')) {
    if (!line) continue;
    const [sid, role] = line.split('\t');
    if (!SID_RE.test(sid)) continue;
    const prev = roles.get(sid);
    if (role && roleMode(role)) {
      if (!isSessionWorkerRole(prev) || isWorkerRole(role)) roles.set(sid, role);
    } else if (!prev) {
      roles.set(sid, 'worker');
    }
  }
  return roles;
}

/** @param {any} sid @param {string} [bank] @param {string} [role] */
export function markWorkerSession(sid, bank = BANK, role = '') {
  if (typeof sid !== 'string' || !SID_RE.test(sid) || !existsSync(bank)) return;
  try {
    initCacheDir(bank);
    const validRole = role && roleMode(role) ? role : '';
    const prev = readSessionRoles(bank).get(sid);
    if (prev && (!validRole || prev === validRole || (isSessionWorkerRole(prev) && !isWorkerRole(validRole)))) return;
    appendFileSync(workerSessionsPath(bank), `${validRole ? `${sid}\t${validRole}` : sid}\n`);
  } catch (e) { const err = /** @type {Error} */ (e); console.error(`bank: role-map: markWorkerSession: ${err.message}`); }
}

/** @param {any} sid @param {string} [bank] */
export function isWorkerSession(sid, bank = BANK) {
  if (typeof sid !== 'string' || !SID_RE.test(sid)) return false;
  return isSessionWorkerRole(readSessionRoles(bank).get(sid));
}
