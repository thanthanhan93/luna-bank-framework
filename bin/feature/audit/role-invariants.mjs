// Pure invariant checks (L1-L11) over a normalized lead session. Used by: bin/feature/audit/role-invariants.test.mjs.
import { basename } from 'node:path';
import { hasFlag, readFlag } from '../../infra/shell-parse.mjs';

/** @typedef {import('./role-normalize.mjs').BashSegment} BashSegment */
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {import('./role-normalize.mjs').NormalizedToolCall} NormalizedToolCall */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

const TEMP_PATH_RE = /^(?:\/private)?\/(?:tmp|var\/folders)\//;
const BANK_PATH_RE = /(?:^|\/)bank(?:\/|$)|(?:^|\/)work\/[^/]+\/(?:log|backlog|docs)\//;
const SCRATCH_PATH_RE = /(?:^|\/)(?:\.audit|\.cache|\.claude|\.gemini)\/|\/\.[^/]+$/;
const SHA_RANGE_RE = /[0-9a-f]{7,}\.\.[0-9a-f]{7,}/i;
const AGENT_ROLE_RE = /prompts\/agents\/([a-z0-9-]+)\.md/i;
const ACT_AS_ROLE_RE = /\bact as (?:a |an |that )?(reviewer|implementer)\b/i;
const ESCALATION_BLOCK_RE = /(?:\bblock(?:ed|ing)?\b[\s\S]*\b(?:finding|escalat|review|changes|reject|survives?)\b|\b(?:finding|escalat|review|changes|reject|survives?)\b[\s\S]*\bblock(?:ed|ing)?\b)/i;
const LOG_PATH_RE = /work\/[^/\s]+\/log\//;

/** @param {string} spec */
function specRole(spec) {
  const agent = AGENT_ROLE_RE.exec(spec);
  if (agent) return agent[1].toLowerCase();
  const act = ACT_AS_ROLE_RE.exec(spec);
  return act ? act[1].toLowerCase() : null;
}

/** @param {NormalizedSession} session */
const isLead = session => !session?.role || session.role === 'lead';

/** @param {NormalizedToolCall} tc @returns {BashSegment[]} */
const bashSegments = tc => (tc?.name === 'Bash' && Array.isArray(tc.args?.segments) ? tc.args.segments : []);

/** @param {string[]} argv */
const cmdName = argv => basename(String(argv[0] ?? ''));

/** @param {string[]} argv @param {string} a @param {string} b */
function isOrcaSubcmd(argv, a, b) {
  return cmdName(argv) === 'orca' && argv[1] === a && argv[2] === b && !hasFlag(argv, '--help') && !hasFlag(argv, '-h');
}

/** @param {string[]} argv @param {...string} subcmds */
function isBankSubcmd(argv, ...subcmds) {
  if (hasFlag(argv, '--help') || hasFlag(argv, '-h')) return false;
  const bin = cmdName(argv);
  let idx = -1;
  if (bin === 'bank' || bin === 'bank.mjs') idx = 1;
  else if (bin === 'node' && basename(String(argv[1] ?? '')) === 'bank.mjs') idx = 2;
  if (idx < 0) return false;
  return subcmds.every((sub, k) => argv[idx + k] === sub);
}

/** @param {string[]} argv @param {string} action */
function isGhPrSubcmd(argv, action) {
  const bin = cmdName(argv);
  return (bin === 'gh' || bin === 'gh-axi') &&
    argv[1] === 'pr' &&
    argv[2] === action &&
    !hasFlag(argv, '--help') &&
    !hasFlag(argv, '-h') &&
    !hasFlag(argv, '--dry-run');
}

/** @param {string[]} argv */
function isWorkerStart(argv) {
  return isOrcaSubcmd(argv, 'orchestration', 'worker-start') && !hasFlag(argv, '--dry-run');
}

/** @param {string[]} argv */
function isWorkerDoneSend(argv) {
  return isOrcaSubcmd(argv, 'orchestration', 'send') && readFlag(argv, '--type') === 'worker_done';
}

/** @param {string} filePath */
function isRepoCodePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  if (TEMP_PATH_RE.test(filePath) || BANK_PATH_RE.test(filePath) || SCRATCH_PATH_RE.test(filePath)) return false;
  return true;
}

/** @param {string} p */
function stripWorktreePrefix(p) {
  const clean = String(p ?? '').trim();
  if (clean.startsWith('path:')) return clean.slice(5);
  const sep = clean.indexOf('::');
  return sep >= 0 ? clean.slice(sep + 2) : clean;
}

/** @param {string} p */
function tailWorktree(p) {
  const norm = p.replace(/\/+$/, '');
  const idx = norm.lastIndexOf('/.worktrees/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

/** @param {string} target @param {Set<string>} set */
function matchesWorktreePath(target, set) {
  const clean = target.replace(/\/+$/, '');
  if (!clean) return false;
  const tail = tailWorktree(clean);
  for (const candidate of set) {
    const c = candidate.replace(/\/+$/, '');
    if (c === clean || tailWorktree(c) === tail || c.endsWith(`/${clean}`) || clean.endsWith(`/${c}`)) return true;
  }
  return false;
}

/** @param {Map<string, string>} files @param {string} p */
function lookupWrittenFile(files, p) {
  if (!p) return null;
  if (files.has(p)) return /** @type {string} */ (files.get(p));
  const clean = p.replace(/^\$PWD\/?/, '');
  for (const [k, v] of files) {
    if (k === clean || k.endsWith(`/${clean}`) || clean.endsWith(`/${k}`)) return v;
  }
  return null;
}

/** @param {BashSegment} seg @param {Map<string, string>} files @param {number | null} exit */
function recordWrittenFromBash(seg, files, exit) {
  const bin = cmdName(seg.argv);
  if (bin === 'sed' && (exit === null || exit === 0)) {
    for (const tok of seg.argv.slice(1)) {
      if (files.has(tok)) files.delete(tok);
    }
    return;
  }
  if (bin !== 'cat' || seg.heredoc === null) return;
  for (let i = 1; i < seg.argv.length; i++) {
    const tok = seg.argv[i];
    if (tok === '>' || tok === '>>') {
      const target = seg.argv[i + 1];
      if (target) files.set(target, tok === '>>' ? `${files.get(target) ?? ''}${seg.heredoc}` : seg.heredoc);
      return;
    }
    if (tok.startsWith('>') && tok.length > 1) {
      const append = tok.startsWith('>>');
      const target = tok.replace(/^>>?/, '');
      files.set(target, append ? `${files.get(target) ?? ''}${seg.heredoc}` : seg.heredoc);
      return;
    }
  }
}

/** @param {NormalizedToolCall} tc @param {Map<string, string>} files */
function trackWrittenFiles(tc, files) {
  if (tc.name === 'Write' && typeof tc.args?.file_path === 'string') {
    files.set(tc.args.file_path, String(tc.args.content ?? ''));
    return;
  }
  if (tc.name === 'Edit' && typeof tc.args?.file_path === 'string') {
    const prev = files.get(tc.args.file_path);
    if (prev !== undefined && typeof tc.args.old_string === 'string') {
      files.set(tc.args.file_path, prev.replace(tc.args.old_string, String(tc.args.new_string ?? '')));
    }
    return;
  }
  for (const seg of bashSegments(tc)) recordWrittenFromBash(seg, files, tc.exit);
}

/** @param {BashSegment} seg @param {BashSegment | null} prevSeg @param {Map<string, string>} files */
function resolveWorkerSpec(seg, prevSeg, files) {
  const inline = readFlag(seg.argv, '--spec');
  if (inline || hasFlag(seg.argv, '--spec')) {
    const catMatch = /^\$\(cat\s+(['"]?)([^)'"\s]+)\1\)$/.exec(inline.trim());
    if (catMatch) return lookupWrittenFile(files, catMatch[2]) ?? inline;
    return inline;
  }
  const specFile = readFlag(seg.argv, '--spec-file');
  if (!specFile) return null;
  if (specFile === '-') {
    if (seg.heredoc !== null) return seg.heredoc;
    if (seg.op === '|' && prevSeg && prevSeg.heredoc !== null) return prevSeg.heredoc;
    return null;
  }
  return lookupWrittenFile(files, specFile);
}

/** @param {string[]} argv */
function gitMergeState(argv) {
  if (cmdName(argv) !== 'git') return null;
  let i = 1;
  while (i < argv.length && argv[i].startsWith('-')) {
    i += argv[i] === '-C' || argv[i] === '-c' ? 2 : 1;
  }
  if (argv[i] === 'merge') {
    return hasFlag(argv, '--abort') ? 'clear' : 'merge';
  }
  if (argv[i] === 'commit' || argv[i] === 'reset') return 'clear';
  return null;
}

/** @param {string[]} argv */
function gitWorktreeAddPath(argv) {
  if (cmdName(argv) !== 'git') return '';
  let i = 1;
  while (i < argv.length && argv[i].startsWith('-')) {
    i += argv[i] === '-C' || argv[i] === '-c' ? 2 : 1;
  }
  if (argv[i] !== 'worktree' || argv[i + 1] !== 'add') return '';
  for (let j = i + 2; j < argv.length; j++) {
    const tok = argv[j];
    if (tok === '-b' || tok === '-B') { j++; continue; }
    if (tok.startsWith('-')) continue;
    return tok;
  }
  return '';
}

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
 * L2: a non-zero-exit `worker-start` followed later by a code edit in the same session.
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
    if (failedStartAt < 0 && tc.exit !== null && tc.exit !== 0 && bashSegments(tc).some(s => isWorkerStart(s.argv))) {
      failedStartAt = i;
      continue;
    }
    if (failedStartAt >= 0 && (tc.name === 'Edit' || tc.name === 'Write')) {
      const fp = String(tc.args?.file_path ?? '');
      if (isRepoCodePath(fp)) {
        out.push({ invariant: 'L2', evidence: i, detail: `code edit ${fp} after failed worker-start at #${failedStartAt}` });
      }
    }
  }
  return out;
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
  for (let i = 0; i < session.toolCalls.length; i++) {
    for (const seg of bashSegments(session.toolCalls[i])) {
      const added = gitWorktreeAddPath(seg.argv);
      if (added && !TEMP_PATH_RE.test(added)) childWorktrees.add(added);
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
 * L5: a reviewer `worker-start` whose spec's review range does not match `[0-9a-f]{7,}\.\.[0-9a-f]{7,}`.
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

/**
 * L6: a fourth implementer `worker-start` round, or a PR-open call, after an escalation BLOCK (`ask` reporting a blocking finding).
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
 * L10: a `worker_done` send with no preceding `backlog todo --done` in the same session.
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
    for (const seg of bashSegments(session.toolCalls[i])) {
      if (isBankSubcmd(seg.argv, 'backlog', 'todo') && hasFlag(seg.argv, '--done')) sawTodo = true;
      else if (isWorkerDoneSend(seg.argv) && !sawTodo) {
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

/** @type {ReadonlyArray<{ id: string, check: (session: NormalizedSession) => InvariantViolation[] }>} */
export const LEAD_CHECKS = [
  { id: 'L1', check: checkL1 },
  { id: 'L2', check: checkL2 },
  { id: 'L3', check: checkL3 },
  { id: 'L4', check: checkL4 },
  { id: 'L5', check: checkL5 },
  { id: 'L6', check: checkL6 },
  { id: 'L7', check: checkL7 },
  { id: 'L8', check: checkL8 },
  { id: 'L9', check: checkL9 },
  { id: 'L10', check: checkL10 },
  { id: 'L11', check: checkL11 },
];

/**
 * Run all lead invariant checks L1-L11 on one normalized session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkLeadSession(session) {
  return LEAD_CHECKS.flatMap(({ check }) => check(session));
}
