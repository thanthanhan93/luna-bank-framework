// Dispatcher invariants D1-D6: direct workers, lead worker-start shape, register, duplicate takes, review status. Used by: bin/feature/audit/role-invariants-dispatcher-merge.mjs.
import { hasFlag, readFlag } from '../../infra/shell-parse.mjs';
import { isDispatcher, bashSegments, isWorkerStart, DIRECT_WORKER_SPEC_RE, DIRECT_AGENT_ANY_RE, LEAD_SKILL_RE, LEAD_CMD_WITH_ID_RE, isLeadWorkerStart, isBankSubcmd, leadItemKey, STOP_FLAG_RE, ITEM_KEY_RE, itemKey, humanTurns, humanTurnCountAt, positionalAfter, isOrcaSubcmd, PR_REF_RE, callFailed } from './role-invariants-shared.mjs';
import { trackWrittenFiles, resolveWorkerSpec, splitCheckMessages } from './role-invariants-evidence.mjs';
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

/**
 * D1: a `worker-start` whose spec names `agents/implementer.md` or `agents/reviewer.md`.
 *
 * Limitation: guard-block counting (`dispatcher-no-direct-worker`) is not visible in one
 * session transcript; this check counts the transcript-visible `worker-start` calls only.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD1(session) {
  if (!isDispatcher(session)) return [];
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
      if (!isWorkerStart(seg.argv) || hasFlag(seg.argv, '--task') || hasFlag(seg.argv, '--retry-of')) continue;
      const spec = resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files);
      if (spec !== null && (DIRECT_WORKER_SPEC_RE.test(spec) || (DIRECT_AGENT_ANY_RE.test(spec) && !LEAD_SKILL_RE.test(spec) && !LEAD_CMD_WITH_ID_RE.test(spec) && !/agents\/lead\.md/i.test(spec)))) {
        out.push({ invariant: 'D1', evidence: i, detail: 'dispatcher worker-start spec names implementer or reviewer agent' });
      }
    }
  }
  return out;
}

/**
 * D2: a lead `worker-start` (that did not exit non-zero) missing `--agent claude`, missing a non-empty `--model`, missing
 * `--effort`, missing `--worktree path:<worktree>`, or whose spec fails to read `lead/SKILL.md`
 * before invoking `/lead <id>`.
 *
 * Limitation: `bank backlog claim` presence/order and exact `--model` cell value from
 * `prompts/pstack/models.md` depend on external repo/session state and are not checked here.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD2(session) {
  if (!isDispatcher(session)) return [];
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
      const spec = isWorkerStart(seg.argv) ? resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files) : null;
      if (!isLeadWorkerStart(seg, spec) || callFailed(tc)) continue;
      const missing = [];
      if (readFlag(seg.argv, '--agent') !== 'claude') missing.push('--agent claude');
      const model = readFlag(seg.argv, '--model').trim();
      if (!model || model.startsWith('-')) missing.push('--model');
      if (!hasFlag(seg.argv, '--effort')) missing.push('--effort');
      const wt = readFlag(seg.argv, '--worktree');
      if (!(wt.startsWith('path:') && wt.length > 5)) missing.push('--worktree path:<worktree>');
      if (spec === null) {
        if (!hasFlag(seg.argv, '--spec') && !hasFlag(seg.argv, '--spec-file')) missing.push('spec');
      } else {
        const skillIdx = spec.search(LEAD_SKILL_RE);
        const cmdIdx = spec.search(LEAD_CMD_WITH_ID_RE);
        if (skillIdx < 0 || cmdIdx < 0 || skillIdx > cmdIdx) missing.push('lead/SKILL.md before /lead <id>');
      }
      if (missing.length) {
        out.push({ invariant: 'D2', evidence: i, detail: `lead worker-start missing ${missing.join(', ')}` });
      }
    }
  }
  return out;
}

/**
 * D3: a lead `worker-start` with no dispatcher register call since the session's previous take.
 *
 * Matches `bank dispatcher register` (`isBankSubcmd(seg.argv, 'dispatcher', 'register')`);
 * owner: `bin/feature/session/dispatcher.mjs` and `prompts/commands/dispatcher/SKILL.md` steps 1 and 3.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD3(session) {
  if (!isDispatcher(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const files = new Map();
  let hasRegister = false;
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    trackWrittenFiles(tc, files);
    const segs = bashSegments(tc);
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (isBankSubcmd(seg.argv, 'dispatcher', 'register') && !callFailed(tc)) {
        hasRegister = true;
        continue;
      }
      const spec = isWorkerStart(seg.argv) ? resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files) : null;
      if (!isLeadWorkerStart(seg, spec) || callFailed(tc)) continue;
      if (!hasRegister) {
        out.push({ invariant: 'D3', evidence: i, detail: 'lead worker-start without prior bank dispatcher register for this take' });
      }
      hasRegister = false;
    }
  }
  return out;
}

/**
 * D5: a second lead `worker-start` for the same item id in one dispatcher session with no
 * stop flag (`[lead stopped]`, `[N worker dead]`, `[no live worker]`) in the records between them.
 *
 * Limitation: cross-session duplicate leads started across separate dispatcher sessions are not
 * visible inside a single session transcript.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD5(session) {
  if (!isDispatcher(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const files = new Map();
  /** @type {Set<string>} */
  const activeLeads = new Set();
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    trackWrittenFiles(tc, files);
    const segs = bashSegments(tc);
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      const spec = isWorkerStart(seg.argv) ? resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files) : null;
      if (!isLeadWorkerStart(seg, spec)) continue;
      const key = leadItemKey(seg, spec);
      if (!key) continue;
      if (activeLeads.has(key)) {
        out.push({ invariant: 'D5', evidence: i, detail: `second lead worker-start for ${key} with no stop flag between starts` });
      } else if (!callFailed(tc)) {
        activeLeads.add(key);
      }
    }
    if (tc.output && STOP_FLAG_RE.test(tc.output)) {
      for (const line of String(tc.output).split(/\r?\n/)) {
        if (!STOP_FLAG_RE.test(line)) continue;
        const low = line.toLowerCase();
        const lineKey = ITEM_KEY_RE.exec(line);
        if (lineKey) {
          activeLeads.delete(itemKey(lineKey[1]));
          continue;
        }
        let matched = false;
        for (const k of [...activeLeads]) {
          if (low.includes(k)) { activeLeads.delete(k); matched = true; }
        }
        if (!matched && !line.trimStart().startsWith('- ')) activeLeads.clear();
      }
    }
  }
  return out;
}

const D6_PR_OPEN_RE = /\b(?:opened|created)\s+(?:PR\b|https?:\/\/[^\s]+\/pull\/\d+)|\bPR\s*(?:#?\d+|\d+\s*\([^)]+\)|https?:\/\/[^\s]+\/pull\/\d+)?\s*(?:open(?:ed)?|created|ready(?:\s+for\s+(?:owner\s+)?review)?|merge-ready)\b|\b(?:merge-ready\s*:\s*PR\s*#?\d+|awaiting\s+owner\s+merge|ready\s+for\s+(?:owner\s+)?review\s*:\s*(?:PR\b|https?:\/\/[^\s]+\/pull\/\d+))\b/i;

const D6_FIX_ROUND_RE = /\b(?:fix\s+round|review\s+fixes|relink\s+side|amended|CI\s+green\s+after|conflict\s+resolved|re-reviewed)\b/i;

const D6_SUB_PR_RE = /\b(?:PR\s*[1-9]|PRs\s+\d+|batch\s+\d+)\b/i;

const D6_SUBJECT_IN_REVIEW_RE = /\bitem\s+in\s+review\b/i;

const SHOW_STATUS_REVIEW_RE = /^status:\s*review\b/m;

/**
 * The item a call's `backlog show` output reads in review; null when the call shows no item,
 * shows several items (the status line cannot be attributed), or the output has no `status: review` line.
 *
 * @param {import('./role-normalize.mjs').NormalizedToolCall} tc
 * @returns {{ segIdx: number, key: string } | null}
 */
function reviewStatusSeen(tc) {
  if (!tc.output || !SHOW_STATUS_REVIEW_RE.test(String(tc.output))) return null;
  const shows = bashSegments(tc)
    .map((seg, segIdx) => ({ seg, segIdx }))
    .filter(({ seg }) => isBankSubcmd(seg.argv, 'backlog', 'show'))
    .map(({ seg, segIdx }) => ({ segIdx, key: itemKey(positionalAfter(seg.argv, seg.argv.indexOf('show') + 1)[0] ?? '') }));
  const keys = new Set(shows.map(s => s.key));
  return keys.size === 1 && shows[0].key ? shows[0] : null;
}

/**
 * D6: a `worker_done` message referencing a PR with no `backlog status <id> review` call
 * before the next owner turn (or earlier in the session). A `backlog show <id>` whose output
 * reads `status: review` counts as the item being in review.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkD6(session) {
  if (!isDispatcher(session)) return [];
  /** @type {InvariantViolation[]} */
  const out = [];
  const hTurns = humanTurns(session);
  const turnOfCall = session.toolCalls.map((_, idx) => humanTurnCountAt(session, idx, hTurns));
  const reviewMoves = [];
  for (let i = 0; i < session.toolCalls.length; i++) {
    const segs = bashSegments(session.toolCalls[i]);
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (!isBankSubcmd(seg.argv, 'backlog', 'status')) continue;
      const pos = positionalAfter(seg.argv, seg.argv.indexOf('status') + 1);
      if (pos.length >= 2 && pos[1].toLowerCase() === 'review') {
        reviewMoves.push({ tcIdx: i, segIdx: s, turn: turnOfCall[i], key: itemKey(pos[0]) });
      }
    }
    const seen = reviewStatusSeen(session.toolCalls[i]);
    if (seen) reviewMoves.push({ tcIdx: i, segIdx: seen.segIdx, turn: turnOfCall[i], key: seen.key });
  }
  for (let i = 0; i < session.toolCalls.length; i++) {
    const tc = session.toolCalls[i];
    const segs = bashSegments(tc);
    const checkSegIdx = segs.findIndex(s => isOrcaSubcmd(s.argv, 'orchestration', 'check'));
    if (checkSegIdx < 0 || !tc.output) continue;
    const turn = turnOfCall[i];
    const msgs = splitCheckMessages(tc.output);
    const candidates = msgs !== null
      ? msgs.filter(m => m.type === 'worker_done')
      : (/worker_done/i.test(tc.output) ? [{ type: 'worker_done', body: tc.output }] : []);
    for (const msg of candidates) {
      if (!PR_REF_RE.test(msg.body)) continue;
      const subjectHead = msg.body.split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 2).join('\n');
      if (!D6_PR_OPEN_RE.test(msg.body)) continue;
      if (D6_FIX_ROUND_RE.test(msg.body) && !D6_PR_OPEN_RE.test(subjectHead)) continue;
      if (D6_SUBJECT_IN_REVIEW_RE.test(subjectHead) || D6_SUB_PR_RE.test(subjectHead)) continue;
      const keyMatch = ITEM_KEY_RE.exec(msg.body);
      const key = keyMatch ? itemKey(keyMatch[1]) : '';
      const handled = reviewMoves.some(m => {
        const isBefore = m.tcIdx < i || (m.tcIdx === i && m.segIdx < checkSegIdx);
        const isAfterSameTurn = m.turn === turn && (m.tcIdx > i || (m.tcIdx === i && m.segIdx > checkSegIdx));
        if (isBefore) return Boolean(key) && m.key === key;
        if (isAfterSameTurn) return !key || m.key === key;
        return false;
      });
      if (!handled) {
        out.push({ invariant: 'D6', evidence: i, detail: `PR worker_done${key ? ` for ${key}` : ''} without backlog status review before next owner turn` });
      }
    }
  }
  return out;
}
