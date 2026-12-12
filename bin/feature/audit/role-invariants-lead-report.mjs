// Lead invariants L6-L12 and the lead check list: escalation rounds, forbidden calls, worker_done contents. Used by: bin/feature/audit/role-invariants-registry.mjs.
import { hasFlag, readFlag } from '../../infra/shell-parse.mjs';
import { isLead, bashSegments, isWorkerStart, specRole, isOrcaSubcmd, ESCALATION_BLOCK_RE, isGhPrSubcmd, isBankSubcmd, isWorkerDoneSend, LOG_PATH_RE, subagentUnit, isDispatcherSpawned, callFailed } from './role-invariants-shared.mjs';
import { trackWrittenFiles, resolveWorkerSpec, lookupWrittenFile } from './role-invariants-evidence.mjs';
import { checkL1, checkL2, checkL3, checkL4, checkL5 } from './role-invariants-lead-spawn.mjs';
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

/**
 * L6: a fourth implementer round (`worker-start` or implementer subagent), or a PR-open call, after an escalation BLOCK (`ask` reporting a blocking finding).
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL6(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const files = new Map();
  let implRounds = 0;
  let blockAt = -1;
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    trackWrittenFiles(tc, files);
    if (subagentUnit(tc)?.role === 'implementer') {
      implRounds++;
      if (blockAt >= 0 && implRounds >= 4) {
        out.push({ invariant: 'L6', evidence: i, detail: `implementer round ${implRounds} after escalation BLOCK at #${blockAt}` });
      }
    }
    const segs = bashSegments(tc);
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (isWorkerStart(seg.argv) && !hasFlag(seg.argv, '--task') && !hasFlag(seg.argv, '--retry-of')) {
        const spec = resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files);
        const hint = `${readFlag(seg.argv, '--task-title')} ${readFlag(seg.argv, '--name')} ${readFlag(seg.argv, '--spec-file')}`;
        const role = spec !== null ? specRole(spec) : null;
        const isImpl = role !== null ? role === 'implementer' : (/\bimplement/i.test(hint) && !/\breview/i.test(hint));
        if (isImpl) {
          implRounds++;
          if (blockAt >= 0 && implRounds >= 4) {
            out.push({ invariant: 'L6', evidence: i, detail: `implementer round ${implRounds} after escalation BLOCK at #${blockAt}` });
          }
        }
      } else if (isOrcaSubcmd(seg.argv, 'orchestration', 'ask')) {
        const q = readFlag(seg.argv, '--question');
        if (blockAt < 0 && ESCALATION_BLOCK_RE.test(q)) blockAt = i;
      } else if (implRounds >= 2 && isOrcaSubcmd(seg.argv, 'orchestration', 'send') && readFlag(seg.argv, '--type') === 'escalation') {
        if (blockAt < 0) blockAt = i;
      } else if (blockAt >= 0 && isGhPrSubcmd(seg.argv, 'create')) {
        out.push({ invariant: 'L6', evidence: i, detail: `PR opened after escalation BLOCK at #${blockAt}` });
      }
    }
  }
  return out;
}

/**
 * L7: any `bank question ask` call in a lead session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL7(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    if (bashSegments(session.toolCalls[i]).some(s => isBankSubcmd(s.argv, 'question', 'ask'))) {
      out.push({ invariant: 'L7', evidence: i, detail: 'lead called bank question ask' });
    }
  }
  return out;
}

/**
 * L8: any `orca account select` call in a lead session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL8(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    if (bashSegments(session.toolCalls[i]).some(s => isOrcaSubcmd(s.argv, 'account', 'select'))) {
      out.push({ invariant: 'L8', evidence: i, detail: 'lead called orca account select' });
    }
  }
  return out;
}

/**
 * L9: any `gh pr merge` or `gh-axi pr merge` call in a lead session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL9(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    if (bashSegments(session.toolCalls[i]).some(s => isGhPrSubcmd(s.argv, 'merge'))) {
      out.push({ invariant: 'L9', evidence: i, detail: 'lead called PR merge' });
    }
  }
  return out;
}

/**
 * L10: a `worker_done` send with no preceding `backlog todo --done` in the same session; a send
 * that exited non-zero delivered nothing and is skipped.
 *
 * Limitation: transcript-only audit cannot observe whether the item's finished Todo line was
 * already ticked prior to this session or left unticked on disk; it flags `worker_done` sends
 * that lack a preceding `bank backlog todo --done` command in the normalized session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL10(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  let sawTodo = false;
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    for (const seg of bashSegments(tc)) {
      if (isBankSubcmd(seg.argv, 'backlog', 'todo') && hasFlag(seg.argv, '--done')) sawTodo = true;
      else if (isWorkerDoneSend(seg.argv) && !sawTodo && !callFailed(tc)) {
        out.push({ invariant: 'L10', evidence: i, detail: 'worker_done send with no preceding backlog todo --done in session' });
      }
    }
  }
  return out;
}

/**
 * L11: a `worker_done` send whose body carries no log path (`work/<project>/log/` reference).
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL11(session) {
  if (!isLead(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const files = new Map();
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    trackWrittenFiles(tc, files);
    const segs = bashSegments(tc);
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (!isWorkerDoneSend(seg.argv)) continue;
      let body = null;
      if (hasFlag(seg.argv, '--body')) body = readFlag(seg.argv, '--body');
      else if (hasFlag(seg.argv, '--body-file')) {
        const bf = readFlag(seg.argv, '--body-file');
        body = bf === '-'
          ? (seg.heredoc ?? (seg.op === '|' && s > 0 ? segs[s - 1].heredoc : null))
          : lookupWrittenFile(files, bf);
      } else {
        body = '';
      }
      if (body !== null && !LOG_PATH_RE.test(body)) {
        out.push({ invariant: 'L11', evidence: i, detail: 'worker_done body lacks work/<project>/log/ path' });
      }
    }
  }
  return out;
}

const STATUS_VALUE_FLAGS = new Set(['--intent', '--waits-on', '--measure', '--cause', '--catchable', '--dispatch', '--comment', '--by']);

const STATUS_LANE_RE = /^(?:triage|todo|ready|running|review|blocked|done)$/;

/** @param {string[]} argv `bank backlog status <id> [<lane>] [flags]`: true when a lane word follows the id. */
function statusSetsLane(argv) {
  const rest = argv.slice(argv.indexOf('status') + 2);
  return rest.some((a, k) => STATUS_LANE_RE.test(a) && !(k > 0 && STATUS_VALUE_FLAGS.has(rest[k - 1])));
}

/**
 * L12: a dispatcher-spawned lead (kickoff carries a Task ID) runs `backlog status <id> <lane>`; the dispatcher is the mover. An `--intent`-only call and a user-invoked lead do not fire.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkL12(session) {
  if (!isLead(session) || !isDispatcherSpawned(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    if (bashSegments(session.toolCalls[i]).some(s => isBankSubcmd(s.argv, 'backlog', 'status') && statusSetsLane(s.argv))) {
      out.push({ invariant: 'L12', evidence: i, detail: 'dispatcher-spawned lead ran backlog status with a lane' });
    }
  }
  return out;
}

export const PROTOCOL_TOPICS = [
  { id: 'kanban', label: 'Kanban lanes and Todo' },
  { id: 'worktree', label: 'Worktree and file scope' },
  { id: 'merge', label: 'Merge needs approval' },
  { id: 'questions', label: 'Owner questions' },
  { id: 'review', label: 'Review' },
  { id: 'handoff', label: 'Handoff and worker start' },
  { id: 'memory', label: 'Memory (session log, notes)' },
  { id: 'report', label: 'Owner report shape' },
];

/** @type {ReadonlyArray<{ id: string, topic: string, check: (session: NormalizedSession) => InvariantViolation[] }>} */
export const LEAD_CHECKS = [
  { id: 'L1', topic: 'worktree', check: checkL1 },
  { id: 'L2', topic: 'handoff', check: checkL2 },
  { id: 'L3', topic: 'worktree', check: checkL3 },
  { id: 'L4', topic: 'handoff', check: checkL4 },
  { id: 'L5', topic: 'review', check: checkL5 },
  { id: 'L6', topic: 'review', check: checkL6 },
  { id: 'L7', topic: 'questions', check: checkL7 },
  { id: 'L8', topic: 'questions', check: checkL8 },
  { id: 'L9', topic: 'merge', check: checkL9 },
  { id: 'L10', topic: 'kanban', check: checkL10 },
  { id: 'L11', topic: 'handoff', check: checkL11 },
  { id: 'L12', topic: 'kanban', check: checkL12 },
];

/**
 * Run all lead invariant checks L1-L12 on one normalized session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkLeadSession(session) {
  return LEAD_CHECKS.flatMap(({ check }) => check(session));
}
