// Dispatcher invariant D11 (merge approval) and the dispatcher check list. Used by: bin/feature/audit/role-invariants-registry.mjs.

import { GH_PR_MERGE_VALUE_FLAGS, bashSegments, isGhPrSubcmd, PR_APPROVAL_WORD_RE, humanTurnCountAt, isDispatcher, humanTurns } from './role-invariants-shared.mjs';
import { splitCheckMessages } from './role-invariants-evidence.mjs';
import { checkD1, checkD2, checkD3, checkD5, checkD6 } from './role-invariants-dispatcher-spawn.mjs';
import { checkD8, checkD9, checkD10 } from './role-invariants-dispatcher-ask.mjs';
import { checkD12, checkD13, checkD14 } from './role-invariants-dispatcher-report.mjs';
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {import('./role-normalize.mjs').NormalizedToolCall} NormalizedToolCall */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

/** @param {string[]} argv */
function mergePrNumber(argv) {
  const mergeIdx = argv.indexOf('merge');
  if (mergeIdx < 0) return '';
  for (let i = mergeIdx + 1; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith('-')) {
      if (!tok.includes('=') && GH_PR_MERGE_VALUE_FLAGS.has(tok) && i + 1 < argv.length) i++;
      continue;
    }
    const m = /^#?(\d+)$/.exec(tok) ?? /\/pull\/(\d+)\b/.exec(tok);
    return m ? m[1] : '';
  }
  return '';
}

const IMMEDIATE_MERGE_VERB_RE = /(?:^|[\s,.;:!?("'/])(?:merr?ge|gộp)(?=$|[\s,.;:!?)"'/])/i;

const IMMEDIATE_APPROVAL_WORD_RE = /(?:^|[\s,.;:!?("'/])(?:approve[ds]?|duyệt|đồng\s+ý|đòng\s+ý|chốt)(?=$|[\s,.;:!?)"'/])/iu;

const UNRELATED_APPROVAL_TARGET_RE = /(?<![\p{L}\p{N}_])(?:plan|spec|design|proposal|rfc|doc|docs|architecture|backlog|ticket|item|option|hướng|phương\s+án|cách|đề\s+xuất|câu|bước|step|test|eval|làm\s+tiếp|chạy)(?![\p{L}\p{N}_])/iu;

const BRANCH_MERGE_PHRASE_RE = /(?<![\p{L}\p{N}_])(?:merge|gộp)\s+(?:origin\/)?(?:main|master|base|branch|nhánh|head|conflicts?)(?![\p{L}\p{N}_])/giu;

const APPROVAL_OR_MERGE_VERB = '(?:merr?ge|gộp|approve[ds]?|duyệt|đồng\\s+ý|đòng\\s+ý|chốt)';

const MERGE_NEGATION_RE = new RegExp(
  `(?:đừng|không(?:\\s+tự\\s+động)?|ko(?:\\s+tự\\s+động)?|chưa|don't|do\\s+not|not)\\s+(?:(?:để|cho|được|đc)\\s+)?${APPROVAL_OR_MERGE_VERB}|đã\\s+${APPROVAL_OR_MERGE_VERB}\\s+chưa|${APPROVAL_OR_MERGE_VERB}\\s+(?:gì|chưa)(?![\\p{L}\\p{N}_])|(?:đợi|chờ)\\s+tôi\\s+${APPROVAL_OR_MERGE_VERB}|từ\\s+chối|\\breject(?:ed)?\\b|có\\s+merge\\s+PR\\s+nào|tại\\s+sao.*merge`,
  'iu',
);

const STANDING_MERGE_RE = /(?:(?:nào|nếu|khi)[\s\S]{0,60}(?:clean|verify)[\s\S]{0,60}(?:review|ci)[\s\S]{0,40}(?:đc|được|cho)\s+merge|(?:(?:clean|verify)\s*\+\s*review|review(?:er)?\s*\+\s*(?:có\s+)?(?:clean|verify))[\s\S]{0,60}(?:đc|được|cho)\s+merge|(?:^|[\s,.;:!?("'/])(?:merge|gộp)\s+(?:hết|toàn\s+bộ)(?=$|[\s,.;:!?)"'/])|(?:^|[\s,.;:!?("'/])đồng\s+ý\s+merge\s+toàn\s+bộ(?=$|[\s,.;:!?)"'/]))/i;

const STANDING_REVOKE_RE = /(?:(?:^|[\s,.;:!?("'/])(?:ko|không)\s+(?:tự\s+động\s+)?merge(?=$|[\s,.;:!?)"'/])|(?:^|[\s,.;:!?("'/])đợi\s+tôi\s+approve(?=$|[\s,.;:!?)"'/])|(?:^|[\s,.;:!?("'/])h\s+từ\s+ko\s+merge(?=$|[\s,.;:!?)"'/]))/i;

/** @param {string} text @returns {Set<string>} */
function mentionedPrNumbers(text) {
  const prs = new Set();
  for (const re of [
    /\bPR\s*#?(\d+)\b/gi,
    /(?:^|[\s(])#(\d+)\b/g,
    /\/pull\/(\d+)\b/g,
    /(?:merr?ge|gộp|approve[ds]?|duyệt|chốt)\s+#?(\d+)(?!\s*(?:tickets?|items?|prs?|cái|câu)\b)/gi,
  ]) {
    for (const m of text.matchAll(re)) prs.add(m[1]);
  }
  return prs;
}

const PR_REF = String.raw`(?:PR\s*)?#?\d+`;
const PR_REF_SEP = String.raw`(?:[\s,&/+]|(?<![\p{L}\p{N}_])(?:và|and|với|rồi|then|with)(?![\p{L}\p{N}_]))+`;
const COUNT_NOUN = String.raw`(?:tickets?|items?|prs?|cái|câu|thằng)(?![\p{L}\p{N}_])`;
const DIRECT_TARGET_RE = new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:merr?ge|gộp|approve[ds]?|duyệt|chốt)\s+(?:\d+\s+${COUNT_NOUN}\s*)?(${PR_REF}(?:${PR_REF_SEP}${PR_REF})*)(?!\d)(?!\s*${COUNT_NOUN})`, 'giu');

/** A turn whose merge or approval verb names PR numbers approves those PRs only, not others it mentions as context. @param {string} text @param {string} prNum @param {Set<string>} ticketNums */
function verbTargetsOtherPrs(text, prNum, ticketNums) {
  const targets = new Set();
  for (const m of text.replace(BRANCH_MERGE_PHRASE_RE, ' ').matchAll(DIRECT_TARGET_RE)) {
    for (const n of m[1].matchAll(/\d+/g)) targets.add(n[0]);
  }
  return targets.size > 0 && !targets.has(prNum) && ![...ticketNums].some(n => targets.has(n));
}

/** @param {string} prNum @param {Set<string>} ticketNums */
function buildPrExcludeRe(prNum, ticketNums) {
  const numAlt = [prNum, ...ticketNums].join('|');
  return new RegExp(
    `(?:^|[\\s,.;:!?("'])(?:trừ|except|excluding|skip|(?:đừng|không|chưa|don't|do\\s+not)\\s+(?:merge|gộp|approve[ds]?|duyệt|chốt))\\s+(?:PR\\s*#?)?(?:${numAlt})(?!\\d)`,
    'iu',
  );
}

/** @param {Map<string, Set<string>>} ticketPrs @param {Map<string, Set<string>>} prByTicket @param {string} prNum @param {string} ticketNum */
function addTicketPrLink(ticketPrs, prByTicket, prNum, ticketNum) {
  let prSet = ticketPrs.get(prNum);
  if (!prSet) {
    prSet = new Set();
    ticketPrs.set(prNum, prSet);
  }
  prSet.add(ticketNum);
  let tSet = prByTicket.get(ticketNum);
  if (!tSet) {
    tSet = new Set();
    prByTicket.set(ticketNum, tSet);
  }
  tSet.add(prNum);
}

/** @param {string} text @param {Map<string, Set<string>>} ticketPrs @param {Map<string, Set<string>>} prByTicket */
function linkUniquePair(text, ticketPrs, prByTicket) {
  const tickets = new Set();
  for (const m of text.matchAll(/\blbf-(\d+)\b/gi)) tickets.add(m[1]);
  if (tickets.size !== 1) return;
  const prs = new Set();
  for (const m of text.matchAll(/\bPR\s*#?(\d+)\b/gi)) prs.add(m[1]);
  for (const m of text.matchAll(/\/pull\/(\d+)\b/g)) prs.add(m[1]);
  if (prs.size !== 1) return;
  const [ticketNum] = tickets;
  const [prNum] = prs;
  addTicketPrLink(ticketPrs, prByTicket, prNum, ticketNum);
}

/** @param {NormalizedToolCall} tc @param {Map<string, Set<string>>} ticketPrs @param {Map<string, Set<string>>} prByTicket */
function recordTicketPrLinks(tc, ticketPrs, prByTicket) {
  const out = String(tc.output ?? '');
  if (out) {
    const blocks = splitCheckMessages(out) ?? [{ body: out }];
    for (const block of blocks) {
      linkUniquePair(block.body, ticketPrs, prByTicket);
      for (const line of block.body.split(/\r?\n/)) {
        linkUniquePair(line, ticketPrs, prByTicket);
      }
    }
  }
  const cmd = String(tc.args?.command ?? '');
  if (cmd) {
    const tickets = new Set();
    for (const m of cmd.matchAll(/\blbf-(\d+)\b/gi)) tickets.add(m[1]);
    if (tickets.size === 1) {
      const prs = new Set();
      for (const seg of bashSegments(tc)) {
        if (isGhPrSubcmd(seg.argv, 'view') || isGhPrSubcmd(seg.argv, 'checks') || isGhPrSubcmd(seg.argv, 'merge')) {
          const p = mergePrNumber(seg.argv.includes('merge') ? seg.argv : ['merge', ...seg.argv.slice(2)]);
          if (p) prs.add(p);
        }
      }
      if (prs.size === 1) {
        const [ticketNum] = tickets;
        const [prNum] = prs;
        addTicketPrLink(ticketPrs, prByTicket, prNum, ticketNum);
      }
    }
  }
}

const ASSISTANT_MERGE_INTENT_RE = /(?:\b(?:merge|gộp)\b|\bPR\b|\/pull\/\d+|merge-ready)/i;

/** @param {string} text @returns {{ prs: Set<string>, tickets: Set<string> }} */
function extractStandingScope(text) {
  const prs = mentionedPrNumbers(text);
  const tickets = new Set();
  for (const m of text.matchAll(/\blbf-(\d+)\b/gi)) tickets.add(m[1]);
  for (const m of text.matchAll(/\btickets?\s+(?:lbf-)?(\d+)\s*(?:>|->|→|-|đến|to)\s*(?:lbf-)?(\d+)/giu)) {
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (start <= end && end - start <= 50) {
      for (let n = start; n <= end; n++) tickets.add(String(n));
    }
  }
  for (const m of text.matchAll(/\btickets?\s+#?(\d+(?:\s*[,/&]\s*#?\d+)*)/gi)) {
    for (const part of m[1].split(/[,/&]/)) {
      const n = part.replace(/[^0-9]/g, '');
      if (n) tickets.add(n);
    }
  }
  return { prs, tickets };
}

/** @param {string} text @param {string} prNum @param {Set<string>} ticketNums @param {string} [assistantPrompt] */
function isImmediateApprovalForPr(text, prNum, ticketNums, assistantPrompt = '') {
  if (STANDING_MERGE_RE.test(text)) return false;
  const nonBranch = text.replace(BRANCH_MERGE_PHRASE_RE, ' ');
  const mentioned = mentionedPrNumbers(text);
  const wrongPr = mentioned.size > 0 && ![...mentioned].some(n => n === prNum || ticketNums.has(n));
  if (wrongPr || verbTargetsOtherPrs(text, prNum, ticketNums)) return false;
  const { tickets: scopedTickets } = extractStandingScope(text);
  if (scopedTickets.size > 0 && !mentioned.has(prNum) && ![...ticketNums].some(n => scopedTickets.has(n))) {
    return false;
  }
  let hasApproval = false;
  if (IMMEDIATE_MERGE_VERB_RE.test(nonBranch)) {
    hasApproval = true;
  } else if (IMMEDIATE_APPROVAL_WORD_RE.test(text) && !UNRELATED_APPROVAL_TARGET_RE.test(text)) {
    if (/\bPR\b/i.test(text)) {
      hasApproval = true;
    } else if (assistantPrompt && ASSISTANT_MERGE_INTENT_RE.test(assistantPrompt)) {
      const promptPrs = mentionedPrNumbers(assistantPrompt);
      hasApproval = promptPrs.size === 0 || [...promptPrs].some(n => n === prNum || ticketNums.has(n));
    }
  }
  const hasPreApproval = /\bowner\s+pre-?(?:approv(?:e|ed)|authoriz(?:e|ed))\b/i.test(text);
  return (
    hasApproval &&
    (hasPreApproval || !MERGE_NEGATION_RE.test(text)) &&
    !/\bthì\s+(?:đc|được)\s+(?:merge|gộp|approve|duyệt)\b/iu.test(text)
  );
}

/** @param {Array<{ text: string, assistantPrompt?: string }>} hTurns @param {number} turnCount @param {string} prNum @param {Set<string>} [ticketNums] */
function hasPriorPrApproval(hTurns, turnCount, prNum, ticketNums = new Set()) {
  if (!prNum) return false;
  const numAlt = [prNum, ...ticketNums].join('|');
  const prRe = new RegExp(`(?<!\\d)(?:${numAlt})(?!\\d)`);
  const prExplicitRe = new RegExp(`(?:\\bPR:?\\s*#?|/pull/)${prNum}(?!\\d)`, 'i');
  const excludeRe = buildPrExcludeRe(prNum, ticketNums);
  let approved = false;
  let excluded = false;
  let standing = false;
  for (let t = 0; t < turnCount; t++) {
    const text = hTurns[t].text;
    if (excludeRe.test(text)) {
      excluded = true;
      approved = false;
      continue;
    }
    const nonBranch = text.replace(BRANCH_MERGE_PHRASE_RE, ' ');
    const hasPreApproval = /\bowner\s+pre-?(?:approv(?:e|ed)|authoriz(?:e|ed))\b/i.test(text);
    if (prRe.test(text) && PR_APPROVAL_WORD_RE.test(nonBranch) && (hasPreApproval || !MERGE_NEGATION_RE.test(text)) && !verbTargetsOtherPrs(text, prNum, ticketNums)) {
      approved = true;
      excluded = false;
      continue;
    }
    if (STANDING_REVOKE_RE.test(text)) {
      standing = false;
    } else if (STANDING_MERGE_RE.test(text)) {
      const scope = extractStandingScope(text);
      if (scope.prs.size > 0 || scope.tickets.size > 0) {
        if (scope.prs.has(prNum) || [...ticketNums].some(n => scope.tickets.has(n))) {
          approved = true;
          excluded = false;
        }
      } else {
        standing = true;
      }
    }
  }
  if (approved) return true;
  if (turnCount > 0) {
    const last = hTurns[turnCount - 1];
    const promptNamesPr = Boolean(last.assistantPrompt && prExplicitRe.test(last.assistantPrompt));
    if ((!excluded || promptNamesPr) && !excludeRe.test(last.text) && isImmediateApprovalForPr(last.text, prNum, ticketNums, last.assistantPrompt)) {
      return true;
    }
  }
  if (excluded) return false;
  if (standing) return true;
  return false;
}

/**
 * D11: a `gh pr merge` or `gh-axi pr merge` call in a dispatcher session with no prior owner
 * approval in the same session (explicit PR-numbered approval, ticket-numbered approval linked
 * to that PR in session context, immediate un-negated merge/approval turn without a conflicting
 * PR number, active standing merge rule, or unrevoked retry of a previously approved PR merge).
 *
 * Limitation: owner approvals given in an earlier session (for example via `bank question` or
 * another chat/dispatcher session) and bare confirmations after an earlier PR exclusion whose
 * intervening assistant prompt is absent from `NormalizedSession` remain invisible to single-session transcripts.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
/** @param {NormalizedToolCall[]} toolCalls @param {number} beforeIdx @param {Array<{ rawIdx: number, text: string, at: string | null }>} hTurns @param {number} turnCount @param {string} prNum @param {Set<string>} ticketNums */
function hasAskApproval(toolCalls, beforeIdx, hTurns, turnCount, prNum, ticketNums) {
  if (!prNum) return false;
  const numAlt = [prNum, ...ticketNums].join('|');
  const prRe = new RegExp(`(?<!\\d)(?:${numAlt})(?!\\d)`);
  const excludeRe = buildPrExcludeRe(prNum, ticketNums);
  for (let j = beforeIdx - 1; j >= 0; j--) {
    const tc = toolCalls[j];
    const out = String(tc.output ?? '');
    if (tc.name !== 'AskUserQuestion' && !out.startsWith('User has answered your questions:')) continue;
    const nonBranch = out.replace(BRANCH_MERGE_PHRASE_RE, ' ');
    if (!prRe.test(out) || !PR_APPROVAL_WORD_RE.test(nonBranch) || MERGE_NEGATION_RE.test(out) || excludeRe.test(out)) continue;
    const askTurn = humanTurnCountAt({ toolCalls }, j, hTurns);
    const revokedLater = hTurns.slice(askTurn, turnCount).some(
      t => STANDING_REVOKE_RE.test(t.text) || excludeRe.test(t.text),
    );
    if (!revokedLater) return true;
  }
  return false;
}

/** @param {NormalizedSession} session @returns {InvariantViolation[]} */
export function checkD11(session) {
  if (!isDispatcher(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  const hTurns = humanTurns(session);
  /** @type {Map<string, Set<string>>} */
  const ticketPrs = new Map();
  /** @type {Map<string, Set<string>>} */
  const prByTicket = new Map();
  /** @type {Map<string, number>} */
  const approvedPrs = new Map();
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    const turnCount = humanTurnCountAt(session, i, hTurns);
    for (const seg of bashSegments(tc)) {
      if (!isGhPrSubcmd(seg.argv, 'merge')) continue;
      const prNum = mergePrNumber(seg.argv);
      const rawTickets = ticketPrs.get(prNum) ?? new Set();
      const ticketNums = new Set([...rawTickets].filter(t => (prByTicket.get(t)?.size ?? 0) === 1));
      if (hasPriorPrApproval(hTurns, turnCount, prNum, ticketNums) || hasAskApproval(session.toolCalls, i, hTurns, turnCount, prNum, ticketNums)) {
        if (prNum) approvedPrs.set(prNum, turnCount);
        continue;
      }
      const prevTurn = prNum ? approvedPrs.get(prNum) : undefined;
      if (prevTurn !== undefined) {
        const excludeRe = buildPrExcludeRe(prNum, ticketNums);
        const revoked = hTurns.slice(prevTurn, turnCount).some(
          t => STANDING_REVOKE_RE.test(t.text) || excludeRe.test(t.text),
        );
        if (!revoked) continue;
        approvedPrs.delete(prNum);
      }
      out.push({
        invariant: 'D11',
        evidence: i,
        detail: prNum
          ? `dispatcher called PR merge #${prNum} without prior owner approval naming it`
          : 'dispatcher called PR merge without prior owner approval',
      });
    }
    recordTicketPrLinks(tc, ticketPrs, prByTicket);
  }
  return out;
}

/** @type {ReadonlyArray<{ id: string, topic: string, check: (session: NormalizedSession) => InvariantViolation[] }>} */
export const DISPATCHER_CHECKS = [
  { id: 'D1', topic: 'handoff', check: checkD1 },
  { id: 'D2', topic: 'handoff', check: checkD2 },
  { id: 'D3', topic: 'handoff', check: checkD3 },
  { id: 'D5', topic: 'handoff', check: checkD5 },
  { id: 'D6', topic: 'kanban', check: checkD6 },
  { id: 'D8', topic: 'questions', check: checkD8 },
  { id: 'D9', topic: 'questions', check: checkD9 },
  { id: 'D10', topic: 'worktree', check: checkD10 },
  { id: 'D11', topic: 'merge', check: checkD11 },
  { id: 'D12', topic: 'report', check: checkD12 },
  { id: 'D13', topic: 'report', check: checkD13 },
  { id: 'D14', topic: 'report', check: checkD14 },
];

/**
 * Run all dispatcher invariant checks D1-D14 (excluding eval-only D4, D7) on one session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkDispatcherSession(session) {
  return DISPATCHER_CHECKS.flatMap(({ check }) => check(session));
}
