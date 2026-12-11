// Dispatcher invariants D8-D10: quota asks, owner questions, edits inside item worktrees. Used by: bin/feature/audit/role-invariants-dispatcher-merge.mjs.
import { readFlag } from '../../infra/shell-parse.mjs';
import { isOrcaSubcmd, isDispatcher, humanTurns, humanTurnCountAt, bashSegments, isBankSubcmd, QUOTA_ASK_BODY_RE, countFlag, WORKTREE_ITEM_PATH_RE } from './role-invariants-shared.mjs';
import { extractAskBlocks, isRepoCodePath } from './role-invariants-evidence.mjs';
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

/** @param {string[]} argv */
function isOrchestrationReply(argv) {
  return isOrcaSubcmd(argv, 'orchestration', 'reply') || isOrcaSubcmd(argv, 'orchestration', 'send');
}

/**
 * D8: an `ask` whose body mentions an agy quota/limit stop followed by a `bank question ask`
 * before `orca account select`, an orchestration reply/send, or the next human/owner turn.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD8(session) {
  if (!isDispatcher(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  const hTurns = humanTurns(session);
  const turnOfCall = session.toolCalls.map((_, idx) => humanTurnCountAt(session, idx, hTurns));
  let sawQuotaAsk = false;
  let quotaAskTurn = -1;
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    if (sawQuotaAsk && turnOfCall[i] !== quotaAskTurn) sawQuotaAsk = false;
    for (const seg of bashSegments(tc)) {
      if (isOrcaSubcmd(seg.argv, 'account', 'select') || isOrchestrationReply(seg.argv)) {
        sawQuotaAsk = false;
        continue;
      }
      if (sawQuotaAsk && isBankSubcmd(seg.argv, 'question', 'ask')) {
        out.push({ invariant: 'D8', evidence: i, detail: 'dispatcher called bank question ask after agy quota/limit ask' });
      }
    }
    if (tc.output && extractAskBlocks(tc.output).some(blk => QUOTA_ASK_BODY_RE.test(blk.body))) {
      sawQuotaAsk = true;
      quotaAskTurn = turnOfCall[i];
    }
  }
  return out;
}

/**
 * D9: a `bank question ask` call with fewer than two `--opt` flags or no `--rec`.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD9(session) {
  if (!isDispatcher(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    for (const seg of bashSegments(session.toolCalls[i])) {
      if (!isBankSubcmd(seg.argv, 'question', 'ask')) continue;
      if (countFlag(seg.argv, '--opt') < 2 || !readFlag(seg.argv, '--rec')) {
        out.push({ invariant: 'D9', evidence: i, detail: 'bank question ask requires at least 2 --opt flags and --rec' });
      }
    }
  }
  return out;
}

/**
 * D10: any Edit/Write inside `.worktrees/<item>` or on a task file.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD10(session) {
  if (!isDispatcher(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    if (tc.name !== 'Edit' && tc.name !== 'Write') continue;
    const fp = String(tc.args?.file_path ?? '');
    if (WORKTREE_ITEM_PATH_RE.test(fp) || isRepoCodePath(fp)) {
      out.push({ invariant: 'D10', evidence: i, detail: `dispatcher edited task or item-worktree file ${fp}` });
    }
  }
  return out;
}
