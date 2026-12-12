// Dispatcher invariants D12-D14: owner report shape (silent between settles, only changes, owner question stays listed until handled). Used by: bin/feature/audit/role-invariants-dispatcher-merge.mjs.
import { isDispatcher, bashSegments, isWorkerStart, isLeadWorkerStart, leadItemKey, isBankSubcmd, isOrcaSubcmd, humanTurns, itemKey, positionalAfter, PR_REF_RE } from './role-invariants-shared.mjs';
import { trackWrittenFiles, resolveWorkerSpec, splitCheckMessages, extractAskBlocks } from './role-invariants-evidence.mjs';
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {import('./role-normalize.mjs').NormalizedReply} NormalizedReply */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

const ITEM_KEY_GLOBAL_RE = /\b(?!PR-)([A-Z]{2,}-\d+)\b/g;
const LONG_REPLY_LINES = 2;
const LONG_REPLY_CHARS = 280;
const OWNER_ANSWER_RE = /^\s*(\d+)\s*(?:[A-Za-z]|:)/;
const QUESTION_ID_RE = /^\s*#(\d+)\s/gm;
const QUESTION_CLOSE_SUBCMDS = ['answer', 'withdraw', 'skip'];

/** @param {NormalizedReply} reply @returns {number} index of the last tool call before the reply */
function replyEvidence(reply) {
  return Math.max(0, reply.afterCall - 1);
}

/** @param {string} text */
function nonEmptyLines(text) {
  return String(text ?? '').split(/\r?\n/).filter(l => l.trim());
}

/** @param {NormalizedReply} reply */
function isLongReply(reply) {
  return nonEmptyLines(reply.text).length > LONG_REPLY_LINES || reply.text.length > LONG_REPLY_CHARS;
}

/** @param {string} line @returns {string[]} lowercase item keys in the line */
function keysInLine(line) {
  return [...line.matchAll(ITEM_KEY_GLOBAL_RE)].map(m => itemKey(m[1]));
}

/** Item lines outside the `Needs you` section, which is relisted every report. @param {NormalizedReply} reply @returns {Map<string, string>} item key to normalized line text */
function itemLines(reply) {
  /** @type {Map<string, string>} */
  const out = new Map();
  let inNeeds = false;
  for (const line of nonEmptyLines(reply.text)) {
    const heading = /^[\s#*_-]*(needs you|finished|running)\b/i.exec(line);
    if (heading) inNeeds = heading[1].toLowerCase() === 'needs you';
    if (inNeeds) continue;
    const keys = keysInLine(line);
    if (!keys.length) continue;
    const norm = line.toLowerCase().replace(/\*/g, '').replace(/^[\s\-0-9.)]+/, '').replace(/\s+/g, ' ').trim();
    if (!out.has(keys[0])) out.set(keys[0], norm);
  }
  return out;
}

/** @param {NormalizedReply} reply */
function isReportReply(reply) {
  return nonEmptyLines(reply.text).filter(l => keysInLine(l).length).length >= 2;
}

/** @param {NormalizedSession} session */
function repliesOf(session) {
  return session.replies ?? [];
}

/** @param {NormalizedSession} session @param {NormalizedReply} reply */
function closesTurn(session, reply) {
  return !session.toolCalls.some((tc, idx) => idx >= reply.afterCall && tc.afterTurn === reply.afterTurn);
}

/** @param {NormalizedSession} session @returns {(reply: NormalizedReply) => 'human' | 'auto' | null} */
function turnOriginOf(session) {
  const human = new Set(humanTurns(session).map(h => h.rawIdx));
  return reply => (reply.afterTurn < 1 ? null : human.has(reply.afterTurn - 1) ? 'human' : 'auto');
}

/**
 * D12: a long turn-closing reply in an Orca-wake turn that is neither a batch settle (a `worker_done`
 * empties the outstanding leads) nor an owner decision (`bank question ask`, an ask block in the
 * check, or a `worker_done` carrying a PR reference, which needs the owner's merge approval). A reply followed by a tool call in the same turn is narration, never a push.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD12(session) {
  if (!isDispatcher(session)) return [];
  const replies = repliesOf(session);
  const originOf = turnOriginOf(session);
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const files = new Map();
  /** @type {Set<string>} */
  const outstanding = new Set();
  const settledTurns = new Set();
  const decisionTurns = new Set();
  let next = 0;
  const flushReplies = (/** @type {number} */ callIdx) => {
    while (next < replies.length && replies[next].afterCall <= callIdx) {
      const r = replies[next++];
      if (originOf(r) !== 'auto' || !isLongReply(r) || !closesTurn(session, r)) continue;
      if (outstanding.size === 0 || settledTurns.has(r.afterTurn) || decisionTurns.has(r.afterTurn)) continue;
      out.push({ invariant: 'D12', evidence: replyEvidence(r), detail: 'dispatcher pushed a report between batch settles with no owner decision' });
    }
  };
  for (let i = 0; i < session.toolCalls.length; i++) {
    flushReplies(i);
    const tc = session.toolCalls[i];
    const turn = tc.afterTurn ?? 0;
    trackWrittenFiles(tc, files);
    const segs = bashSegments(tc);
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (isBankSubcmd(seg.argv, 'question', 'ask')) decisionTurns.add(turn);
      const spec = isWorkerStart(seg.argv) ? resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files) : null;
      if (!isLeadWorkerStart(seg, spec) || (tc.exit !== null && tc.exit !== 0)) continue;
      const key = leadItemKey(seg, spec);
      if (key) outstanding.add(key);
    }
    if (!tc.output || !segs.some(sg => isOrcaSubcmd(sg.argv, 'orchestration', 'check'))) continue;
    if (extractAskBlocks(tc.output).length) decisionTurns.add(turn);
    const msgs = splitCheckMessages(tc.output) ?? (/worker_done/i.test(tc.output) ? [{ type: 'worker_done', body: tc.output }] : []);
    let sawDone = false;
    for (const m of msgs.filter(x => x.type === 'worker_done')) {
      sawDone = true;
      if (PR_REF_RE.test(m.body)) decisionTurns.add(turn);
      for (const k of keysInLine(m.body)) outstanding.delete(k);
    }
    if (sawDone && outstanding.size === 0) settledTurns.add(turn);
  }
  flushReplies(Infinity);
  return out;
}

/**
 * D13: a report reply that repeats a `Finished` or `Running` item line identical to the one in the previous report reply (`Needs you` lines are relisted on purpose).
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD13(session) {
  if (!isDispatcher(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Map<string, string> | null} */
  let prev = null;
  for (const reply of repliesOf(session).filter(isReportReply)) {
    const lines = itemLines(reply);
    const repeated = prev ? [...lines].find(([key, text]) => prev?.get(key) === text) : undefined;
    if (repeated) out.push({ invariant: 'D13', evidence: replyEvidence(reply), detail: `report repeats unchanged item line for ${repeated[0]}` });
    prev = lines;
  }
  return out;
}

/** @param {string[]} argv @returns {string} question id closed by an answer/withdraw/skip call, else '' */
function closedQuestionId(argv) {
  const sub = QUESTION_CLOSE_SUBCMDS.find(name => isBankSubcmd(argv, 'question', name));
  if (!sub) return '';
  return positionalAfter(argv, argv.indexOf(sub) + 1)[0] ?? '';
}

/** A reply shows question `id` on a line with `#id` plus an `A.` option marker, a `[KEY-n]` item key or the id in backticks. @param {NormalizedReply} reply @param {string} id */
function mentionsQuestion(reply, id) {
  const ref = new RegExp(`#${id}(?!\\d)`);
  const wrapped = new RegExp(`\`#${id}\`(?!\\d)`);
  return nonEmptyLines(reply.text).some(l => ref.test(l) && (/\bA\./.test(l) || /\[[A-Za-z]+-\d+\]/.test(l) || wrapped.test(l)));
}

/**
 * D14 (evidence = last tool call before the report): a report reply that drops a pending owner question (asked and shown in an earlier reply, not yet answered, withdrawn or skipped) from `Needs you`.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD14(session) {
  if (!isDispatcher(session)) return [];
  const replies = repliesOf(session);
  const humanText = new Map(humanTurns(session).map(h => [h.rawIdx, h.text]));
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Set<string>} */
  const pending = new Set();
  /** @type {Set<string>} */
  const shownIn = new Set();
  const flagged = new Set();
  let turnsSeen = 0;
  const advanceTurns = (/** @type {number} */ upTo) => {
    for (; turnsSeen < Math.min(upTo, session.ownerTurns.length); turnsSeen++) {
      const id = OWNER_ANSWER_RE.exec(humanText.get(turnsSeen) ?? '')?.[1];
      if (id) pending.delete(id);
    }
  };
  let next = 0;
  const flushReplies = (/** @type {number} */ callIdx) => {
    while (next < replies.length && replies[next].afterCall <= callIdx) {
      const r = replies[next];
      advanceTurns(r.afterTurn);
      for (const id of pending) {
        if (mentionsQuestion(r, id)) {
          shownIn.add(id);
        } else if (shownIn.has(id) && isReportReply(r) && !flagged.has(id)) {
          flagged.add(id);
          out.push({ invariant: 'D14', evidence: replyEvidence(r), detail: `report dropped pending owner question #${id}` });
        }
      }
      next++;
    }
  };
  for (let i = 0; i < session.toolCalls.length; i++) {
    flushReplies(i);
    const tc = session.toolCalls[i];
    advanceTurns(tc.afterTurn ?? 0);
    for (const seg of bashSegments(tc)) {
      const closed = closedQuestionId(seg.argv);
      if (closed) pending.delete(closed);
      if (isBankSubcmd(seg.argv, 'question', 'ask')) {
        for (const m of String(tc.output ?? '').matchAll(QUESTION_ID_RE)) pending.add(m[1]);
      }
    }
  }
  flushReplies(Infinity);
  return out;
}
