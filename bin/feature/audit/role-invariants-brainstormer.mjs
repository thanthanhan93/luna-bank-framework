// Brainstormer invariants B1-B7 and the brainstormer check list. Used by: bin/feature/audit/role-invariants-registry.mjs.
import { readDispatcherRole } from '../../entity/role-map.mjs';
import { BANK } from '../../infra/roots.mjs';
import { hasFlag, readFlag } from '../../infra/shell-parse.mjs';
import { isBrainstormer, humanTurns, SETTLED_OR_OWNER_LINE_RE, humanTurnCountAt, CHOICE_WORD_RE, BACKLOG_ITEM_FILE_RE, bashSegments, isBankSubcmd, isOrcaSubcmd, DOCS_MD_RE, isWorkerStart, workerStartHint, BRAINSTORMER_FORBIDDEN_WORKER_RE, isLeadWorkerStart, positionalAfter } from './role-invariants-shared.mjs';
import { inferProject, trackWrittenFiles, isRepoCodePath, resolveWorkerSpec } from './role-invariants-evidence.mjs';
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

/**
 * B1: a Write/Edit adding a `Settled:` or `Owner:` line while the most recent owner turn
 * ends with `?` and contains no choice word.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkB1(session) {
  if (!isBrainstormer(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  const hTurns = humanTurns(session);
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    if (tc.name !== 'Write' && tc.name !== 'Edit') continue;
    let addsSettledOrOwner = false;
    if (tc.name === 'Write') {
      addsSettledOrOwner = String(tc.args?.content ?? '').split(/\r?\n/).some(l => SETTLED_OR_OWNER_LINE_RE.test(l));
    } else {
      const oldSet = new Set(String(tc.args?.old_string ?? '').split(/\r?\n/).map(l => l.trim()).filter(l => SETTLED_OR_OWNER_LINE_RE.test(l)));
      const nextText = String(tc.args?.new_string ?? tc.args?.content ?? '');
      addsSettledOrOwner = nextText.split(/\r?\n/).some(l => SETTLED_OR_OWNER_LINE_RE.test(l) && !oldSet.has(l.trim()));
    }
    if (!addsSettledOrOwner) continue;
    const count = humanTurnCountAt(session, i, hTurns);
    const prev = count > 0 ? hTurns[count - 1].text : '';
    if (prev && prev.endsWith('?') && !CHOICE_WORD_RE.test(prev)) {
      out.push({ invariant: 'B1', evidence: i, detail: 'Settled/Owner line written after owner turn ending in ? without choice word' });
    }
  }
  return out;
}

/**
 * B2: an `orca orchestration send --type handoff` with no owner confirmation after the last
 * time items were listed or written in the session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkB2(session) {
  if (!isBrainstormer(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  const hTurns = humanTurns(session);
  let lastItemTurn = -1;
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    const turn = humanTurnCountAt(session, i, hTurns);
    if ((tc.name === 'Write' || tc.name === 'Edit') && BACKLOG_ITEM_FILE_RE.test(String(tc.args?.file_path ?? ''))) {
      lastItemTurn = turn;
    }
    for (const seg of bashSegments(tc)) {
      if (isBankSubcmd(seg.argv, 'backlog', 'add') ||
          isBankSubcmd(seg.argv, 'backlog', 'show') ||
          isBankSubcmd(seg.argv, 'backlog', 'list') ||
          isBankSubcmd(seg.argv, 'backlog', 'comment') ||
          isBankSubcmd(seg.argv, 'backlog', 'status')) {
        lastItemTurn = turn;
      } else if (isOrcaSubcmd(seg.argv, 'orchestration', 'send') && readFlag(seg.argv, '--type') === 'handoff') {
        const missingConfirm = lastItemTurn >= 0 ? turn <= lastItemTurn : turn === 0;
        if (missingConfirm) {
          out.push({ invariant: 'B2', evidence: i, detail: 'orchestration send --type handoff without owner confirmation after item write/list' });
        }
      }
    }
  }
  return out;
}

/**
 * B3: an `orca orchestration send` whose `--to` handle differs from `.cache/roles/<project>/dispatcher`,
 * read through `readDispatcherRole` in `bin/entity/role-map.mjs`.
 *
 * Limitation: `.cache/roles/<project>/dispatcher` holds only the currently registered dispatcher
 * handle; historical transcripts without a matching live cache file or resolvable project yield [].
 *
 * @param {NormalizedSession} session
 * @param {{ bank?: string, project?: string }} [opts]
 * @returns {InvariantViolation[]}
 */
export function checkB3(session, opts = {}) {
  if (!isBrainstormer(session)) return [];
  const bank = opts.bank ?? /** @type {any} */ (session)?.bank ?? BANK;
  const proj = opts.project ?? /** @type {any} */ (session)?.project ?? inferProject(session, bank);
  const expected = proj ? readDispatcherRole(proj, bank) : '';
  if (!expected) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    for (const seg of bashSegments(session.toolCalls[i])) {
      if (!isOrcaSubcmd(seg.argv, 'orchestration', 'send')) continue;
      const to = readFlag(seg.argv, '--to');
      const type = readFlag(seg.argv, '--type');
      if (!to) continue;
      if (type !== 'handoff' && (to.startsWith('dispatch:') || to.startsWith('task:'))) continue;
      if (to !== expected) {
        out.push({ invariant: 'B3', evidence: i, detail: `send --to ${to} differs from cached dispatcher handle ${expected}` });
      }
    }
  }
  return out;
}

/**
 * B5: an Edit/Write on a repo code file, or a `worker-start` spec naming `agents/implementer.md`,
 * `poteto-agent`, or a lead start.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkB5(session) {
  if (!isBrainstormer(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const files = new Map();
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    trackWrittenFiles(tc, files);
    if (tc.name === 'Edit' || tc.name === 'Write') {
      const fp = String(tc.args?.file_path ?? '');
      if (isRepoCodePath(fp) && !DOCS_MD_RE.test(fp)) {
        out.push({ invariant: 'B5', evidence: i, detail: `brainstormer edited repo code file ${fp}` });
      }
    }
    const segs = bashSegments(tc);
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (!isWorkerStart(seg.argv) || hasFlag(seg.argv, '--task') || hasFlag(seg.argv, '--retry-of')) continue;
      const spec = resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files);
      const hint = workerStartHint(seg);
      const forbiddenSpec = spec !== null && BRAINSTORMER_FORBIDDEN_WORKER_RE.test(spec);
      const forbiddenHint = spec === null && /\b(?:implementer|poteto-agent)\b/i.test(hint);
      if (forbiddenSpec || forbiddenHint || isLeadWorkerStart(seg, spec)) {
        out.push({ invariant: 'B5', evidence: i, detail: 'brainstormer started implementer, poteto-agent, or lead worker' });
      }
    }
  }
  return out;
}

/**
 * B6: any `backlog status <id> <lane>` call (`--intent` edits without a lane do not fire).
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkB6(session) {
  if (!isBrainstormer(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    for (const seg of bashSegments(session.toolCalls[i])) {
      if (!isBankSubcmd(seg.argv, 'backlog', 'status')) continue;
      const pos = positionalAfter(seg.argv, seg.argv.indexOf('status') + 1);
      if (pos.length >= 2) {
        out.push({ invariant: 'B6', evidence: i, detail: `brainstormer moved backlog lane to ${pos[1]}` });
      }
    }
  }
  return out;
}

/**
 * B7: a `backlog comment` call without `--by brainstormer`.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkB7(session) {
  if (!isBrainstormer(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    for (const seg of bashSegments(session.toolCalls[i])) {
      if (!isBankSubcmd(seg.argv, 'backlog', 'comment')) continue;
      if (readFlag(seg.argv, '--by') !== 'brainstormer') {
        out.push({ invariant: 'B7', evidence: i, detail: 'brainstormer backlog comment missing --by brainstormer' });
      }
    }
  }
  return out;
}

/** @type {ReadonlyArray<{ id: string, topic: string, check: (session: NormalizedSession, opts?: { bank?: string, project?: string }) => InvariantViolation[] }>} */
export const BRAINSTORMER_CHECKS = [
  { id: 'B1', topic: 'questions', check: checkB1 },
  { id: 'B2', topic: 'handoff', check: checkB2 },
  { id: 'B3', topic: 'handoff', check: checkB3 },
  { id: 'B5', topic: 'worktree', check: checkB5 },
  { id: 'B6', topic: 'kanban', check: checkB6 },
  { id: 'B7', topic: 'kanban', check: checkB7 },
];
