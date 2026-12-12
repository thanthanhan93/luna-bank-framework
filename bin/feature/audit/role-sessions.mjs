// Map lead, dispatcher and brainstormer sessions on a bank to their CLI transcripts. Used by: bin/feature/audit/role-sessions.test.mjs.
import { readdirSync } from 'node:fs';
import { basename } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import {
  readDispatcherRole,
  readDispatcherSession,
  readRoleEntry,
  readSessionHandle,
  readSessionRoles,
  roleMode,
  rolesDir,
  sessionHandleDir,
} from '../../entity/role-map.mjs';
import { claudeProjectsDir, claudeTranscriptIndex } from '../../source/claude.mjs';
import { opencodeDbPath } from '../../infra/opencode-db.mjs';
import { opencodeSessionIndex } from '../../source/opencode.mjs';
import { agyDir } from '../../infra/roots.mjs';
import { agySessionIndex } from '../../source/agy.mjs';

const TAB_ROLE_RE = /^(lead|dispatcher|brainstormer)(?:\s*[:\u2014-]|\s|$)/i;

/** @param {string} sid @param {{ claude: Map<string, string>, oc: ReturnType<typeof opencodeSessionIndex>, agy: ReturnType<typeof agySessionIndex> }} idx */
export function resolveTranscript(sid, idx) {
  if (sid.startsWith('ses_')) {
    return { cli: 'opencode', transcriptPath: idx.oc.ids.has(sid) ? idx.oc.dbPath : null };
  }
  if (idx.claude.has(sid)) {
    return { cli: 'claude', transcriptPath: idx.claude.get(sid) ?? null };
  }
  if (idx.agy.transcripts.has(sid)) {
    return { cli: 'agy', transcriptPath: idx.agy.transcripts.get(sid) ?? null };
  }
  if (sid.startsWith('structworker_')) {
    const rawId = sid.slice('structworker_'.length);
    if (idx.agy.transcripts.has(rawId)) return { cli: 'agy', transcriptPath: idx.agy.transcripts.get(rawId) ?? null };
    if (idx.claude.has(rawId)) return { cli: 'claude', transcriptPath: idx.claude.get(rawId) ?? null };
  }
  return { cli: 'unknown', transcriptPath: null };
}

/** @param {string} bank */
function readOpencodeHandleLinks(bank) {
  /** @type {{ sid: string, handle: string }[]} */
  const links = [];
  const dir = sessionHandleDir(bank);
  let files = [];
  try { files = readdirSync(dir).filter(f => f.endsWith('.json')); } catch { return links; }
  for (const f of files) {
    const sid = basename(f, '.json');
    const handle = readSessionHandle(sid, bank);
    if (handle) links.push({ sid, handle });
  }
  return links;
}

/** @param {string} title @param {string} [agentName] */
function roleFromTitle(title, agentName = '') {
  const agent = agentName.trim().toLowerCase();
  if (roleMode(agent) === 'main') return agent;
  const m = TAB_ROLE_RE.exec(title.trim());
  return m ? m[1].toLowerCase() : null;
}

/**
 * Map every lead, dispatcher and brainstormer session on `bank` to its CLI transcript.
 *
 * @param {string} [bank]
 * @param {{ claudeRoot?: string, opencodeDb?: string, agyRoot?: string, idx?: { claude: Map<string, string>, oc: ReturnType<typeof opencodeSessionIndex>, agy: ReturnType<typeof agySessionIndex> } }} [opts]
 * @returns {Array<{ role: string, cli: string, sessionId: string, transcriptPath: string | null, source: string }>}
 */
export function mapRoleSessions(bank = BANK, { claudeRoot = claudeProjectsDir(), opencodeDb = opencodeDbPath(), agyRoot = agyDir(), idx: givenIdx } = {}) {
  const idx = givenIdx ?? {
    claude: claudeTranscriptIndex(claudeRoot),
    oc: opencodeSessionIndex(opencodeDb),
    agy: agySessionIndex(agyRoot),
  };
  /** @type {Map<string, { role: string, cli: string, sessionId: string, transcriptPath: string | null, source: string }>} */
  const mapped = new Map();

  /** @param {string} role @param {string} sessionId @param {string} source @param {string} [cliOverride] */
  const add = (role, sessionId, source, cliOverride = '') => {
    if (roleMode(role) !== 'main' || !sessionId || mapped.has(sessionId)) return;
    const resolved = resolveTranscript(sessionId, idx);
    const cli = cliOverride || resolved.cli;
    mapped.set(sessionId, { role, cli, sessionId, transcriptPath: resolved.transcriptPath, source });
  };

  for (const [sid, role] of readSessionRoles(bank)) {
    add(role, sid, 'worker-sessions');
  }

  const handleLinks = readOpencodeHandleLinks(bank);
  const handleToSid = new Map(handleLinks.map(l => [l.handle, l.sid]));
  for (const { sid, handle } of handleLinks) {
    const entry = readRoleEntry(handle, bank);
    if (entry) add(entry.role, sid, 'session-handles', 'opencode');
  }

  /** @type {string[]} */
  let projects = [];
  try {
    projects = readdirSync(rolesDir(bank), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
  } catch {}
  for (const proj of projects) {
    const disp = readDispatcherSession(proj, bank);
    if (disp?.sessionId) {
      add('dispatcher', disp.sessionId, 'role-map');
      continue;
    }
    const addr = disp?.address || readDispatcherRole(proj, bank);
    if (!addr) continue;
    add('dispatcher', handleToSid.get(addr) || addr, 'role-map');
  }

  for (const { sessionId, title } of idx.oc.titled) {
    const role = roleFromTitle(title);
    if (role) add(role, sessionId, 'tab-title', 'opencode');
  }
  for (const { sessionId, title, agentName } of idx.agy.titled) {
    const role = roleFromTitle(title, agentName);
    if (role) add(role, sessionId, 'tab-title', 'agy');
  }

  return [...mapped.values()].sort((a, b) => a.role.localeCompare(b.role) || a.cli.localeCompare(b.cli) || a.sessionId.localeCompare(b.sessionId));
}
