// Shared patterns, role predicates, command parsing and owner-turn helpers for role invariant checks. Used by: bin/feature/audit/role-invariants-evidence.mjs.
import { basename } from 'node:path';
import { hasFlag, readFlag } from '../../infra/shell-parse.mjs';

/** @typedef {import('./role-normalize.mjs').BashSegment} BashSegment */
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {import('./role-normalize.mjs').NormalizedToolCall} NormalizedToolCall */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

export const TEMP_PATH_RE = /^(?:\/private)?\/(?:tmp|var\/folders)\//;

export const BANK_PATH_RE = /(?:^|\/)bank(?:\/|$)|(?:^|\/)work\/[^/]+\/(?:log|backlog|docs)\//;

export const SCRATCH_PATH_RE = /(?:^|\/)(?:\.audit|\.cache|\.claude|\.gemini|\.local|\.superpowers)\/|\/\.[^/]+$/;

export const SHA_RANGE_RE = /[0-9a-f]{7,}\.\.[0-9a-f]{7,}/i;

const AGENT_ROLE_RE = /prompts\/agents\/([a-z0-9-]+)\.md/i;

const ACT_AS_ROLE_RE = /\bact as (?:a |an |that )?(reviewer|implementer)\b/i;

export const ESCALATION_BLOCK_RE = /(?:\bblock(?:ed|ing)?\b[\s\S]*\b(?:finding|escalat|review|changes|reject|survives?)\b|\b(?:finding|escalat|review|changes|reject|survives?)\b[\s\S]*\bblock(?:ed|ing)?\b)/i;

export const LOG_PATH_RE = /work\/[^/\s]+\/log\//;

export const WORKTREE_ITEM_PATH_RE = /(?:^|\/)\.worktrees\/[^/]+\//;

export const BACKLOG_ITEM_FILE_RE = /(?:^|\/)backlog\/[^/]+\.md$/i;

export const DOCS_MD_RE = /(?:^|\/)docs\/.+\.md$/i;

export const ROLE_CACHE_PATH_RE = /\.cache\/roles\/([^/\s]+)\/dispatcher\b/;

export const WORK_PROJECT_RE = /\bwork\/([^/\s]+)\/(?:backlog|log|docs)\//;

const WORKTREE_SLUG_RE = /\.worktrees\/([^/\s]+)/;

export const LEAD_SKILL_RE = /lead\/SKILL\.md/i;

export const LEAD_CMD_WITH_ID_RE = /(?:^|[\s`"'])\/lead\s+([A-Za-z0-9_-]+)/i;

const LEAD_CMD_ANY_RE = /(?:^|[\s`"'])\/lead(?:\s+[A-Za-z0-9_-]+)?(?=$|[\s.,;`"'])/i;

export const DIRECT_WORKER_SPEC_RE = /(?:Read\s+\S*agents\/(?:implementer|reviewer)\.md|\bact as (?:a |an |that )?(?:implementer|reviewer)\b)/i;

export const DIRECT_AGENT_ANY_RE = /(?:^|\W)agents\/(?:implementer|reviewer)\.md/i;

const AGENT_DIRECTIVE_RE = /(?:Read\s+\S*prompts\/agents\/[a-z0-9-]+\.md|\bact as (?:a |an |that )?(?:implementer|reviewer|researcher|thinker|dumbee)\b)/i;

export const BRAINSTORMER_FORBIDDEN_WORKER_RE = /\bpoteto-agent\b/i;

export const STOP_FLAG_RE = /\[lead stopped\]|\[\d+\s+workers?\s+dead\]|\[no live worker\]/i;

export const PR_REF_RE = /(?:\bPR\s*#?\d+\b|(?<!no\s)\bPR\s+open(?:ed)?\b|github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+)/i;

export const QUOTA_ASK_BODY_RE = /(?:(?:agy|antigravity)[\s\S]{0,120}(?:quota|rate[- ]?limit|limit|429|account[- ]changed|exhaust)|(?:quota|rate[- ]?limit|429|account[- ]changed)[\s\S]{0,120}(?:agy|antigravity|stop|hit|exhaust))/i;

export const CHECK_MSG_HEADER_RE = /^msg_\S+\s+(\S+)\s+from\b/gm;

export const ITEM_KEY_RE = /\b(?!PR-)([A-Z]{2,}-\d+)\b/;

export const SETTLED_OR_OWNER_LINE_RE = /^\s*(?:[-*]\s*)?(?:Settled|Owner)\s*:/i;

export const CHOICE_WORD_RE = /(?:^|[\s,.;:!?("'])(?:chọn(?:\s+phương\s+án)?|đồng\s+ý|approve[ds]?|option\s+[a-z]|\d+[a-z])(?=$|[\s,.;:!?)"'])/i;

const ORCA_AUTO_TURN_RE = /^\s*(?:<USER_REQUEST>\s*)?(?:You have \d+ orchestration messages?\b|You are working inside Orca, a multi-agent IDE\.\s+You are a dispatched worker\.|────\s*From:\s*TERM_|\[Orca:\s*you are in your first run\b|This session is (?:the dispatcher|a brainstormer) of the current project\b)/i;

const ORCA_WAKEUP_SUFFIX_RE = /\n+You have \d+ orchestration messages?\b[^\n]*$/i;

export const PR_APPROVAL_WORD_RE = /(?:^|[\s,.;:!?("'/])(?:merge|gộp|approve[ds]?|pre-?approv(?:e|ed)|pre-?authoriz(?:e|ed)|authoriz(?:e|ed)|duyệt|đồng\s+ý|chốt|ok(?:ay)?|lgtm)(?=$|[\s,.;:!?)"'/])/i;

export const GH_PR_MERGE_VALUE_FLAGS = new Set([
  '-R', '--repo', '--match-head-commit', '-t', '--subject', '-b', '--body', '-F', '--body-file', '--author-email',
]);

const BACKLOG_VALUE_FLAGS = new Set([
  '--id', '--source', '--intent', '--kind', '--parent', '--evidence', '--assignee',
  '--waits-on', '--dispatch', '--comment', '--reason', '--by', '--done', '--add',
  '--branch', '--checkout', '--measure', '--cause', '--catchable',
]);

/** @param {string} spec */
export function specRole(spec) {
  const agent = AGENT_ROLE_RE.exec(spec);
  if (agent) return agent[1].toLowerCase();
  const act = ACT_AS_ROLE_RE.exec(spec);
  return act ? act[1].toLowerCase() : null;
}

const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);

/**
 * An in-session `Agent` unit running the implementer or reviewer role: the role comes from a named `subagent_type` (`implementer`, `luna-bank:reviewer`); a missing or `general-purpose` type takes it from the prompt's `prompts/agents/<role>.md` read or `act as` line.
 *
 * @param {NormalizedToolCall} tc
 * @returns {{ role: 'implementer' | 'reviewer', prompt: string } | null}
 */
export function subagentUnit(tc) {
  if (!SUBAGENT_TOOLS.has(tc?.name)) return null;
  const prompt = String(tc.args?.prompt ?? '');
  const type = String(tc.args?.subagent_type ?? '').split(':').pop();
  const role = type === '' || type === 'general-purpose' ? specRole(prompt) : type;
  return role === 'implementer' || role === 'reviewer' ? { role, prompt } : null;
}

/** @param {NormalizedSession} session */
export const isLead = session => !session?.role || session.role === 'lead';

const DISPATCHED_KICKOFF_RE = /You are a dispatched worker\.[\s\S]*?Your task ID is:\s*task_/i;

/** A lead the dispatcher spawned: its kickoff is the Orca dispatched-worker preamble carrying a Task ID; a user-invoked `/lead` has none. @param {NormalizedSession} session */
export const isDispatcherSpawned = session => (session?.ownerTurns ?? []).some(t => DISPATCHED_KICKOFF_RE.test(String(t.text ?? '')));

/** @param {NormalizedSession} session */
export const isDispatcher = session => session?.role === 'dispatcher';

/** @param {NormalizedSession} session */
export const isBrainstormer = session => session?.role === 'brainstormer';

/** @param {NormalizedToolCall} tc @returns {BashSegment[]} */
export const bashSegments = tc => (tc?.name === 'Bash' && Array.isArray(tc.args?.segments) ? tc.args.segments : []);

/** @param {string[]} argv */
export const cmdName = argv => basename(String(argv[0] ?? ''));

/** @param {string[]} argv @param {string} a @param {string} b */
export function isOrcaSubcmd(argv, a, b) {
  return cmdName(argv) === 'orca' && argv[1] === a && argv[2] === b && !hasFlag(argv, '--help') && !hasFlag(argv, '-h');
}

/** @param {string[]} argv @param {...string} subcmds */
export function isBankSubcmd(argv, ...subcmds) {
  if (hasFlag(argv, '--help') || hasFlag(argv, '-h')) return false;
  const bin = cmdName(argv);
  let idx = -1;
  if (bin === 'bank' || bin === 'bank.mjs') idx = 1;
  else if (bin === 'node' && basename(String(argv[1] ?? '')) === 'bank.mjs') idx = 2;
  if (idx < 0) return false;
  return subcmds.every((sub, k) => argv[idx + k] === sub);
}

/** @param {string[]} argv @param {string} action */
export function isGhPrSubcmd(argv, action) {
  const bin = cmdName(argv);
  return (bin === 'gh' || bin === 'gh-axi') &&
    argv[1] === 'pr' &&
    argv[2] === action &&
    !hasFlag(argv, '--help') &&
    !hasFlag(argv, '-h') &&
    !hasFlag(argv, '--dry-run');
}

/** A call that exited non-zero had no effect (no worker started, no message sent); `exit === null` (unknown) counts as run. @param {NormalizedToolCall} tc */
export const callFailed = tc => typeof tc?.exit === 'number' && tc.exit !== 0;

/** @param {string[]} argv */
export function isWorkerStart(argv) {
  return isOrcaSubcmd(argv, 'orchestration', 'worker-start') && !hasFlag(argv, '--dry-run');
}

/** @param {string[]} argv */
export function isWorkerDoneSend(argv) {
  return isOrcaSubcmd(argv, 'orchestration', 'send') && readFlag(argv, '--type') === 'worker_done';
}

/** @param {string[]} argv @param {string} name */
export function countFlag(argv, name) {
  let n = 0;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === name && i + 1 < argv.length) { n++; i++; }
    else if (argv[i].startsWith(`${name}=`)) n++;
  }
  return n;
}

/** @param {string[]} argv @param {number} startIdx */
export function positionalAfter(argv, startIdx) {
  /** @type {string[]} */
  const pos = [];
  for (let i = startIdx; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith('--')) {
      if (!tok.includes('=') && BACKLOG_VALUE_FLAGS.has(tok) && i + 1 < argv.length) i++;
      continue;
    }
    pos.push(tok);
  }
  return pos;
}

/** @param {string} id */
export function itemKey(id) {
  const clean = String(id ?? '').trim().toLowerCase();
  if (!clean) return '';
  const m = /^([a-z]+-\d+)(?:-|$)/.exec(clean);
  return m ? m[1] : clean;
}

/** @param {BashSegment} seg */
export function workerStartHint(seg) {
  return `${readFlag(seg.argv, '--task-title')} ${readFlag(seg.argv, '--name')} ${readFlag(seg.argv, '--spec-file')}`;
}

/** @param {BashSegment} seg @param {string | null} spec */
export function isLeadWorkerStart(seg, spec) {
  if (!isWorkerStart(seg.argv) || hasFlag(seg.argv, '--retry-of') || hasFlag(seg.argv, '--task')) return false;
  if (spec !== null) {
    if (AGENT_DIRECTIVE_RE.test(spec)) return false;
    if (LEAD_SKILL_RE.test(spec) || LEAD_CMD_WITH_ID_RE.test(spec)) return true;
    if (AGENT_ROLE_RE.test(spec)) return false;
    return LEAD_CMD_ANY_RE.test(spec);
  }
  return /\blead\b/i.test(workerStartHint(seg));
}

/** @param {BashSegment} seg @param {string | null} spec */
export function leadItemKey(seg, spec) {
  const wt = stripWorktreePrefix(readFlag(seg.argv, '--worktree'));
  const wtMatch = WORKTREE_SLUG_RE.exec(wt);
  if (wtMatch) return itemKey(wtMatch[1]);
  if (spec) {
    const cmdMatch = LEAD_CMD_WITH_ID_RE.exec(spec);
    if (cmdMatch) return itemKey(cmdMatch[1]);
  }
  const titleMatch = ITEM_KEY_RE.exec(readFlag(seg.argv, '--task-title'));
  return titleMatch ? itemKey(titleMatch[1]) : '';
}

/** @param {string} raw */
function cleanHumanTurnText(raw) {
  const s = String(raw ?? '').trim();
  if (!s || ORCA_AUTO_TURN_RE.test(s)) return '';
  return s.replace(ORCA_WAKEUP_SUFFIX_RE, '').trim();
}

/** @param {NormalizedSession} session */
export function humanTurns(session) {
  const out = [];
  for (let idx = 0; idx < (session.ownerTurns?.length ?? 0); idx++) {
    const t = session.ownerTurns[idx];
    const clean = cleanHumanTurnText(t.text);
    if (clean) out.push({ rawIdx: idx, text: clean, at: t.at, ...(t.assistantPrompt ? { assistantPrompt: t.assistantPrompt } : {}) });
  }
  return out;
}

/** @param {{ toolCalls: NormalizedToolCall[] }} session @param {number} tcIdx @param {Array<{ rawIdx: number, text: string, at: string | null }>} hTurns */
export function humanTurnCountAt(session, tcIdx, hTurns) {
  const tc = session.toolCalls[tcIdx];
  if (!tc) return hTurns.length;
  if (typeof tc.afterTurn === 'number') {
    let n = 0;
    for (const h of hTurns) {
      if (h.rawIdx < tc.afterTurn) n++;
      else break;
    }
    return n;
  }
  if (tc.at && hTurns.some(h => h.at)) {
    const tcMs = Date.parse(tc.at);
    if (Number.isFinite(tcMs)) {
      let n = 0;
      for (const h of hTurns) {
        if (h.at && Date.parse(h.at) <= tcMs) n++;
      }
      return n;
    }
  }
  return hTurns.length;
}

/** @param {string} p */
export function stripWorktreePrefix(p) {
  const clean = String(p ?? '').trim();
  if (clean.startsWith('path:')) return clean.slice(5);
  const sep = clean.indexOf('::');
  return sep >= 0 ? clean.slice(sep + 2) : clean;
}
