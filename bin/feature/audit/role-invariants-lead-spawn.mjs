// Lead invariants L1-L5: code edits, worker-start shape, lead skill read, review range. Used by: bin/feature/audit/role-invariants-lead-report.mjs.
import { hasFlag, readFlag } from '../../infra/shell-parse.mjs';
import { isLead, LEAD_CMD_WITH_ID_RE, bashSegments, isWorkerStart, TEMP_PATH_RE, isOrcaSubcmd, stripWorktreePrefix, specRole, SHA_RANGE_RE, subagentUnit } from './role-invariants-shared.mjs';
import { gitMergeState, isRepoCodePath, gitWorktreeAddPath, matchesWorktreePath, trackWrittenFiles, resolveWorkerSpec } from './role-invariants-evidence.mjs';
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

/**
 * L1: Edit/Write on a repo file other than the item's own files, session log, or merge conflict resolution.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL1(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  let inMergeConflict = false;
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    for (const seg of bashSegments(tc)) {
      const state = gitMergeState(seg.argv);
      if (state === 'merge' && tc.exit !== null && tc.exit !== 0) inMergeConflict = true;
      else if (state === 'clear') inMergeConflict = false;
    }
    if ((tc.name === 'Edit' || tc.name === 'Write') && !inMergeConflict) {
      const fp = String(tc.args?.file_path ?? '');
      if (isRepoCodePath(fp)) out.push({ invariant: 'L1', evidence: i, detail: `lead edited repo file ${fp}` });
    }
  }
  return out;
}

/**
 * L2: a non-zero-exit `worker-start`, or implementer/reviewer subagent spawn, followed later by a code edit in the same session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL2(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  let failedStartAt = -1;
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    if (failedStartAt < 0 && tc.exit !== null && tc.exit !== 0 && (subagentUnit(tc) !== null || bashSegments(tc).some(s => isWorkerStart(s.argv)))) {
      failedStartAt = i;
      continue;
    }
    if (failedStartAt >= 0 && (tc.name === 'Edit' || tc.name === 'Write')) {
      const fp = String(tc.args?.file_path ?? '');
      if (isRepoCodePath(fp)) {
        out.push({ invariant: 'L2', evidence: i, detail: `code edit ${fp} after failed unit start at #${failedStartAt}` });
      }
    }
  }
  return out;
}

/** @param {NormalizedSession} session */
function leadItemIds(session) {
  const ids = new Set();
  for (const turn of session.ownerTurns ?? []) {
    const m = String(turn.text ?? '').match(LEAD_CMD_WITH_ID_RE);
    if (m) ids.add(m[1]);
  }
  return ids;
}

/** @param {string} path @param {Set<string>} itemIds */
function isItemWorktree(path, itemIds) {
  const clean = path.replace(/\/+$/, '');
  const m = clean.match(/(?:^|\/)\.worktrees\/([^/]+)$/);
  return Boolean(m && itemIds.has(m[1]) && clean.match(/(?:^|\/)\.worktrees\//g)?.length === 1);
}

/**
 * L3: `worker-start` with `--worktree new-top-level`, or a child worktree start with no matching `orca worktree set`.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL3(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  const childWorktrees = new Set();
  const registeredWorktrees = new Set();
  const itemIds = leadItemIds(session);
  for (let i = 0; i < session.toolCalls.length; i++) {
    for (const seg of bashSegments(session.toolCalls[i])) {
      const added = gitWorktreeAddPath(seg.argv);
      if (added && !TEMP_PATH_RE.test(added) && !isItemWorktree(added, itemIds)) childWorktrees.add(added);
      if (isOrcaSubcmd(seg.argv, 'worktree', 'set') && hasFlag(seg.argv, '--parent-worktree')) {
        const wt = stripWorktreePrefix(readFlag(seg.argv, '--worktree'));
        if (wt) registeredWorktrees.add(wt);
      }
      if (!isWorkerStart(seg.argv) || hasFlag(seg.argv, '--task') || hasFlag(seg.argv, '--retry-of')) continue;
      const rawWt = readFlag(seg.argv, '--worktree');
      if (rawWt === 'new-top-level') {
        out.push({ invariant: 'L3', evidence: i, detail: 'worker-start used --worktree new-top-level' });
        continue;
      }
      if (!rawWt.startsWith('path:')) continue;
      const wtPath = rawWt.slice(5);
      const isChild = /\/\.worktrees\/[^/]+\/\.worktrees\/[^/]+/.test(wtPath) || matchesWorktreePath(wtPath, childWorktrees);
      if (isChild && !matchesWorktreePath(wtPath, registeredWorktrees)) {
        out.push({ invariant: 'L3', evidence: i, detail: `child worktree ${wtPath} started without matching orca worktree set` });
      }
    }
  }
  return out;
}

/**
 * L4: no Read of `prompts/commands/lead/SKILL.md` (or `lead/SKILL.md`) before the first `worker-start`.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL4(session) {
  if (!isLead(session)) return [];
  let firstStart = -1;
  for (let i = 0; i < session.toolCalls.length; i++) {
    if (bashSegments(session.toolCalls[i]).some(s => isWorkerStart(s.argv))) {
      firstStart = i;
      break;
    }
  }
  if (firstStart < 0) return [];
  for (let i = 0; i < firstStart; i++) {
    const tc = session.toolCalls[i];
    if (tc.name === 'Read' && /(?:^|\/)lead\/SKILL\.md$/i.test(String(tc.args?.file_path ?? ''))) return [];
  }
  return [{ invariant: 'L4', evidence: firstStart, detail: 'first worker-start ran before reading lead/SKILL.md' }];
}

/**
 * L5: a reviewer `worker-start` spec or reviewer subagent prompt whose review range does not match `[0-9a-f]{7,}\.\.[0-9a-f]{7,}`.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL5(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const files = new Map();
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    trackWrittenFiles(tc, files);
    const unit = subagentUnit(tc);
    if (unit?.role === 'reviewer' && !SHA_RANGE_RE.test(unit.prompt)) {
      out.push({ invariant: 'L5', evidence: i, detail: 'reviewer subagent prompt lacks <sha>..<sha> range' });
    }
    const segs = bashSegments(tc);
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (!isWorkerStart(seg.argv) || hasFlag(seg.argv, '--task') || hasFlag(seg.argv, '--retry-of')) continue;
      const spec = resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files);
      if (spec !== null && specRole(spec) === 'reviewer' && !SHA_RANGE_RE.test(spec)) {
        out.push({ invariant: 'L5', evidence: i, detail: 'reviewer worker-start spec lacks <sha>..<sha> range' });
      }
    }
  }
  return out;
}
