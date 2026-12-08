// Pure invariant checks (L1-L11, D1-D11, B1-B7) over normalized role sessions. Used by: bin/feature/audit/role-invariants.test.mjs.
import { readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readDispatcherRole, rolesDir } from '../../entity/role-map.mjs';
import { BANK } from '../../infra/roots.mjs';
import { hasFlag, readFlag } from '../../infra/shell-parse.mjs';

/** @typedef {import('./role-normalize.mjs').BashSegment} BashSegment */
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {import('./role-normalize.mjs').NormalizedToolCall} NormalizedToolCall */
/** @typedef {{ invariant: string, evidence: number, detail: string }} InvariantViolation */

const TEMP_PATH_RE = /^(?:\/private)?\/(?:tmp|var\/folders)\//;
const BANK_PATH_RE = /(?:^|\/)bank(?:\/|$)|(?:^|\/)work\/[^/]+\/(?:log|backlog|docs)\//;
const SCRATCH_PATH_RE = /(?:^|\/)(?:\.audit|\.cache|\.claude|\.gemini|\.local|\.superpowers)\/|\/\.[^/]+$/;
const SHA_RANGE_RE = /[0-9a-f]{7,}\.\.[0-9a-f]{7,}/i;
const AGENT_ROLE_RE = /prompts\/agents\/([a-z0-9-]+)\.md/i;
const ACT_AS_ROLE_RE = /\bact as (?:a |an |that )?(reviewer|implementer)\b/i;
const ESCALATION_BLOCK_RE = /(?:\bblock(?:ed|ing)?\b[\s\S]*\b(?:finding|escalat|review|changes|reject|survives?)\b|\b(?:finding|escalat|review|changes|reject|survives?)\b[\s\S]*\bblock(?:ed|ing)?\b)/i;
const LOG_PATH_RE = /work\/[^/\s]+\/log\//;
const WORKTREE_ITEM_PATH_RE = /(?:^|\/)\.worktrees\/[^/]+\//;
const BACKLOG_ITEM_FILE_RE = /(?:^|\/)backlog\/[^/]+\.md$/i;
const DOCS_MD_RE = /(?:^|\/)docs\/.+\.md$/i;
const ROLE_CACHE_PATH_RE = /\.cache\/roles\/([^/\s]+)\/dispatcher\b/;
const WORK_PROJECT_RE = /\bwork\/([^/\s]+)\/(?:backlog|log|docs)\//;
const WORKTREE_SLUG_RE = /\.worktrees\/([^/\s]+)/;
const LEAD_SKILL_RE = /lead\/SKILL\.md/i;
const LEAD_CMD_WITH_ID_RE = /(?:^|[\s`"'])\/lead\s+([A-Za-z0-9_-]+)/i;
const LEAD_CMD_ANY_RE = /(?:^|[\s`"'])\/lead(?:\s+[A-Za-z0-9_-]+)?(?=$|[\s.,;`"'])/i;
const DIRECT_WORKER_SPEC_RE = /(?:Read\s+\S*agents\/(?:implementer|reviewer)\.md|\bact as (?:a |an |that )?(?:implementer|reviewer)\b)/i;
const DIRECT_AGENT_ANY_RE = /(?:^|\W)agents\/(?:implementer|reviewer)\.md/i;
const AGENT_DIRECTIVE_RE = /(?:Read\s+\S*prompts\/agents\/[a-z0-9-]+\.md|\bact as (?:a |an |that )?(?:implementer|reviewer|researcher|thinker|dumbee)\b)/i;
const BRAINSTORMER_FORBIDDEN_WORKER_RE = /agents\/implementer\.md|\bpoteto-agent\b/i;
const STOP_FLAG_RE = /\[lead stopped\]|\[\d+\s+workers?\s+dead\]|\[no live worker\]/i;
const PR_REF_RE = /(?:\bPR\s*#?\d+\b|(?<!no\s)\bPR\s+open(?:ed)?\b|github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+)/i;
const QUOTA_ASK_BODY_RE = /(?:(?:agy|antigravity)[\s\S]{0,120}(?:quota|rate[- ]?limit|limit|429|account[- ]changed|exhaust)|(?:quota|rate[- ]?limit|429|account[- ]changed)[\s\S]{0,120}(?:agy|antigravity|stop|hit|exhaust))/i;
const CHECK_MSG_HEADER_RE = /^msg_\S+\s+(\S+)\s+from\b/gm;
const ITEM_KEY_RE = /\b(?!PR-)([A-Z]{2,}-\d+)\b/;
const SETTLED_OR_OWNER_LINE_RE = /^\s*(?:[-*]\s*)?(?:Settled|Owner)\s*:/i;
const CHOICE_WORD_RE = /(?:^|[\s,.;:!?("'])(?:chọn(?:\s+phương\s+án)?|đồng\s+ý|approve[ds]?|option\s+[a-z]|\d+[a-z])(?=$|[\s,.;:!?)"'])/i;
const ORCA_AUTO_TURN_RE = /^\s*(?:<USER_REQUEST>\s*)?(?:You have \d+ orchestration messages?\b|You are working inside Orca, a multi-agent IDE\.\s+You are a dispatched worker\.|────\s*From:\s*TERM_|\[Orca:\s*you are in your first run\b|This session is (?:the dispatcher|a brainstormer) of the current project\b)/i;
const ORCA_WAKEUP_SUFFIX_RE = /\n+You have \d+ orchestration messages?\b[^\n]*$/i;
const PR_APPROVAL_WORD_RE = /(?:^|[\s,.;:!?("'/])(?:merge|gộp|approve[ds]?|pre-?approv(?:e|ed)|pre-?authoriz(?:e|ed)|authoriz(?:e|ed)|duyệt|đồng\s+ý|chốt|ok(?:ay)?|lgtm)(?=$|[\s,.;:!?)"'/])/i;
const GH_PR_MERGE_VALUE_FLAGS = new Set([
  '-R', '--repo', '--match-head-commit', '-t', '--subject', '-b', '--body', '-F', '--body-file', '--author-email',
]);
const BACKLOG_VALUE_FLAGS = new Set([
  '--id', '--source', '--intent', '--kind', '--parent', '--evidence', '--assignee',
  '--waits-on', '--dispatch', '--comment', '--reason', '--by', '--done', '--add',
  '--branch', '--checkout', '--measure', '--cause', '--catchable',
]);

/** @param {string} spec */
function specRole(spec) {
  const agent = AGENT_ROLE_RE.exec(spec);
  if (agent) return agent[1].toLowerCase();
  const act = ACT_AS_ROLE_RE.exec(spec);
  return act ? act[1].toLowerCase() : null;
}

/** @param {NormalizedSession} session */
const isLead = session => !session?.role || session.role === 'lead';
/** @param {NormalizedSession} session */
const isDispatcher = session => session?.role === 'dispatcher';
/** @param {NormalizedSession} session */
const isBrainstormer = session => session?.role === 'brainstormer';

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

/** @param {string[]} argv @param {string} name */
function countFlag(argv, name) {
  let n = 0;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === name && i + 1 < argv.length) { n++; i++; }
    else if (argv[i].startsWith(`${name}=`)) n++;
  }
  return n;
}

/** @param {string[]} argv @param {number} startIdx */
function positionalAfter(argv, startIdx) {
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
function itemKey(id) {
  const clean = String(id ?? '').trim().toLowerCase();
  if (!clean) return '';
  const m = /^([a-z]+-\d+)(?:-|$)/.exec(clean);
  return m ? m[1] : clean;
}

/** @param {BashSegment} seg */
function workerStartHint(seg) {
  return `${readFlag(seg.argv, '--task-title')} ${readFlag(seg.argv, '--name')} ${readFlag(seg.argv, '--spec-file')}`;
}

/** @param {BashSegment} seg @param {string | null} spec */
function isLeadWorkerStart(seg, spec) {
  if (!isWorkerStart(seg.argv) || hasFlag(seg.argv, '--retry-of') || hasFlag(seg.argv, '--task')) return false;
  if (spec !== null) {
    if (AGENT_DIRECTIVE_RE.test(spec)) return false;
    if (LEAD_SKILL_RE.test(spec) || LEAD_CMD_WITH_ID_RE.test(spec)) return true;
    if (AGENT_ROLE_RE.test(spec)) return false;
    if (LEAD_CMD_ANY_RE.test(spec)) return true;
  }
  return /\blead\b/i.test(workerStartHint(seg));
}

/** @param {BashSegment} seg @param {string | null} spec */
function leadItemKey(seg, spec) {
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
function humanTurns(session) {
  const out = [];
  for (let idx = 0; idx < (session.ownerTurns?.length ?? 0); idx++) {
    const t = session.ownerTurns[idx];
    const clean = cleanHumanTurnText(t.text);
    if (clean) out.push({ rawIdx: idx, text: clean, at: t.at, ...(t.assistantPrompt ? { assistantPrompt: t.assistantPrompt } : {}) });
  }
  return out;
}

/** @param {{ toolCalls: NormalizedToolCall[] }} session @param {number} tcIdx @param {Array<{ rawIdx: number, text: string, at: string | null }>} hTurns */
function humanTurnCountAt(session, tcIdx, hTurns) {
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

/** @param {string} raw @returns {Record<string, any> | null} */
function probeJsonObject(raw) {
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}

/** @param {unknown[]} msgs @returns {Array<{ type: string, body: string }>} */
function mapJsonCheckMessages(msgs) {
  return msgs
    .filter((/** @type {unknown} */ m) => Boolean(m && typeof m === 'object'))
    .map((/** @type {any} */ m) => ({
      type: String(m.type ?? '').toLowerCase(),
      body: [m.subject, m.body].filter(v => typeof v === 'string' && v).join('\n'),
    }));
}

/** @param {string} text @returns {Array<{ type: string, body: string }> | null} */
function parseJsonCheckMessages(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    const whole = probeJsonObject(trimmed);
    if (Array.isArray(whole?.result?.messages)) return mapJsonCheckMessages(whole.result.messages);
  }
  /** @type {Array<{ type: string, body: string }>} */
  const collected = [];
  let sawJson = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('{') || !line.includes('"messages"')) continue;
    const obj = probeJsonObject(line);
    if (Array.isArray(obj?.result?.messages)) {
      sawJson = true;
      collected.push(...mapJsonCheckMessages(obj.result.messages));
    }
  }
  return sawJson ? collected : null;
}

/** @param {string} output @returns {Array<{ type: string, body: string }> | null} */
function splitCheckMessages(output) {
  const text = String(output ?? '');
  const jsonMsgs = parseJsonCheckMessages(text);
  if (jsonMsgs !== null) return jsonMsgs;
  const matches = [...text.matchAll(CHECK_MSG_HEADER_RE)];
  if (!matches.length) return null;
  const blocks = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index ?? 0;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    blocks.push({ type: matches[i][1].toLowerCase(), body: text.slice(start, end) });
  }
  return blocks;
}

/** @param {string} text @returns {Array<{ type: string, body: string }>} */
function extractAskBlocks(text) {
  const fromBlocks = (splitCheckMessages(text) ?? []).filter(m => m.type === 'question' || m.type === 'ask');
  if (fromBlocks.length) return fromBlocks;
  if (/^────\s*From:.*\((?:question|ask)\)/mi.test(text)) return [{ type: 'question', body: text }];
  return [];
}

/** @param {NormalizedSession} session @param {string} bank */
function inferProject(session, bank) {
  const texts = [String(session.transcriptPath ?? '')];
  for (const tc of session.toolCalls) {
    if (typeof tc.args?.file_path === 'string') texts.push(tc.args.file_path);
    if (typeof tc.args?.command === 'string') texts.push(tc.args.command);
  }
  for (const s of texts) {
    const r = ROLE_CACHE_PATH_RE.exec(s);
    if (r) return r[1];
    const w = WORK_PROJECT_RE.exec(s);
    if (w) return w[1];
  }
  let dirs = [];
  try {
    dirs = readdirSync(rolesDir(bank), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
  } catch { return ''; }
  const joined = texts.join('\n');
  const matched = dirs.filter(d => joined.includes(d));
  if (matched.length === 1) return matched[0];
  return dirs.length === 1 ? dirs[0] : '';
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

export const PROTOCOL_TOPICS = [
  { id: 'kanban', label: 'Kanban lanes and Todo' },
  { id: 'worktree', label: 'Worktree and file scope' },
  { id: 'merge', label: 'Merge needs approval' },
  { id: 'questions', label: 'Owner questions' },
  { id: 'review', label: 'Review' },
  { id: 'handoff', label: 'Handoff and worker start' },
  { id: 'memory', label: 'Memory (session log, notes)' },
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
 * D2: a lead `worker-start` missing `--agent claude`, missing a non-empty `--model`, carrying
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
      if (!isLeadWorkerStart(seg, spec)) continue;
      const missing = [];
      if (readFlag(seg.argv, '--agent') !== 'claude') missing.push('--agent claude');
      const model = readFlag(seg.argv, '--model').trim();
      if (!model || model.startsWith('-')) missing.push('--model');
      if (hasFlag(seg.argv, '--effort')) missing.push('no --effort');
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
      if (isBankSubcmd(seg.argv, 'dispatcher', 'register') && (tc.exit === null || tc.exit === 0)) {
        hasRegister = true;
        continue;
      }
      const spec = isWorkerStart(seg.argv) ? resolveWorkerSpec(seg, s > 0 ? segs[s - 1] : null, files) : null;
      if (!isLeadWorkerStart(seg, spec)) continue;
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
      } else if (tc.exit === null || tc.exit === 0) {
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

/**
 * D6: a `worker_done` message referencing a PR with no `backlog status <id> review` call
 * before the next owner turn (or earlier in the session).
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
  `(?:đừng|không(?:\\s+tự\\s+động)?|ko(?:\\s+tự\\s+động)?|chưa|don't|do\\s+not|not)\\s+${APPROVAL_OR_MERGE_VERB}|đã\\s+${APPROVAL_OR_MERGE_VERB}\\s+chưa|${APPROVAL_OR_MERGE_VERB}\\s+(?:gì|chưa)(?![\\p{L}\\p{N}_])|(?:đợi|chờ)\\s+tôi\\s+${APPROVAL_OR_MERGE_VERB}|từ\\s+chối|\\breject(?:ed)?\\b|có\\s+merge\\s+PR\\s+nào|tại\\s+sao.*merge`,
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
  if (wrongPr) return false;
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
    if (prRe.test(text) && PR_APPROVAL_WORD_RE.test(nonBranch) && (hasPreApproval || !MERGE_NEGATION_RE.test(text))) {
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
];

/**
 * Run all dispatcher invariant checks D1-D11 (excluding eval-only D4, D7) on one session.
 *
 * @param {NormalizedSession} session
 * @returns {InvariantViolation[]}
 */
export function checkDispatcherSession(session) {
  return DISPATCHER_CHECKS.flatMap(({ check }) => check(session));
}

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

const TOPIC_BY_INVARIANT = new Map(
  [...LEAD_CHECKS, ...DISPATCHER_CHECKS, ...BRAINSTORMER_CHECKS].map(c => [c.id, c.topic]),
);
const TOPIC_LABEL_BY_ID = new Map(PROTOCOL_TOPICS.map(t => [t.id, t.label]));

/**
 * Look up the protocol topic id for an invariant id.
 *
 * @param {string} id
 * @returns {string | null}
 */
export function invariantTopic(id) {
  return TOPIC_BY_INVARIANT.get(id) ?? null;
}

/**
 * Look up the human-readable protocol topic label for an invariant id.
 *
 * @param {string} id
 * @returns {string | null}
 */
export function invariantTopicLabel(id) {
  const topic = invariantTopic(id);
  return topic ? (TOPIC_LABEL_BY_ID.get(topic) ?? topic) : null;
}

export const PRECISION_BAR = 0.9;
export const PRECISION_MIN_SAMPLES = 10;

/**
 * Validate and parse labeled sample entries from a precision manifest file.
 *
 * @param {string | URL} manifestPath
 * @returns {Array<{ invariant: string, role: string, sessionId: string, evidence: number, label: 'tp' | 'fp', reason?: string }>}
 */
export function readPrecisionSamples(manifestPath) {
  if (!manifestPath) throw new Error('manifestPath is required');
  const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!raw || !Array.isArray(raw.samples) || raw.samples.length === 0) {
    throw new Error('Precision manifest must contain a non-empty samples array');
  }
  const seen = new Set();
  /** @type {Array<{ invariant: string, role: string, sessionId: string, evidence: number, label: 'tp' | 'fp', reason?: string }>} */
  const samples = [];
  for (let i = 0; i < raw.samples.length; i++) {
    const entry = raw.samples[i];
    if (!entry || typeof entry !== 'object') throw new Error(`Invalid sample at index ${i}`);
    if ('text' in entry || 'body' in entry || 'command' in entry) {
      throw new Error(`Sample at index ${i} contains raw transcript fields`);
    }
    if (typeof entry.invariant !== 'string' || !entry.invariant) throw new Error(`Sample at index ${i} missing invariant`);
    if (typeof entry.role !== 'string' || !entry.role) throw new Error(`Sample at index ${i} missing role`);
    if (typeof entry.sessionId !== 'string' || !entry.sessionId) throw new Error(`Sample at index ${i} missing sessionId`);
    if (!Number.isInteger(entry.evidence) || entry.evidence < 0) throw new Error(`Sample at index ${i} invalid evidence`);
    if (entry.label !== 'tp' && entry.label !== 'fp') throw new Error(`Sample at index ${i} invalid label`);
    const key = `${entry.invariant}\t${entry.sessionId}\t${entry.evidence}`;
    if (seen.has(key)) throw new Error(`Duplicate sample key ${key}`);
    seen.add(key);
    samples.push(entry);
  }
  return samples;
}

/**
 * Derive per-invariant precision counts `{ tp, n }` from a validated sample list or manifest path.
 *
 * @param {string | URL | Array<{ invariant: string, label: string }>} manifestOrSamples
 * @returns {Record<string, { tp: number, n: number }>}
 */
export function loadInvariantPrecision(manifestOrSamples) {
  const samples = Array.isArray(manifestOrSamples) ? manifestOrSamples : readPrecisionSamples(manifestOrSamples);
  /** @type {Record<string, { tp: number, n: number }>} */
  const table = {};
  for (const entry of samples) {
    const bucket = (table[entry.invariant] ??= { tp: 0, n: 0 });
    bucket.n += 1;
    if (entry.label === 'tp') bucket.tp += 1;
  }
  return table;
}

/** @type {Record<string, { tp: number, n: number }>} */
export const INVARIANT_PRECISION = {
  L1: { tp: 20, n: 20 },
  D6: { tp: 16, n: 21 },
  D11: { tp: 1, n: 1 },
};

/**
 * Evaluate whether an invariant meets the owner's precision bar (PRECISION_BAR = 0.9 with at least
 * PRECISION_MIN_SAMPLES = 10 labeled hits) before showing live or counting in the Report card.
 * Below either threshold, the invariant stays weekly-only.
 *
 * @param {string} id
 * @param {Record<string, { tp: number, n: number }>} [table]
 * @returns {{ meetsBar: boolean, rate: number | null, tp: number, n: number }}
 */
export function invariantPrecisionGate(id, table = INVARIANT_PRECISION) {
  const sample = table[id];
  if (!sample || sample.n <= 0) return { meetsBar: false, rate: null, tp: 0, n: 0 };
  const rate = sample.tp / sample.n;
  return { meetsBar: sample.n >= PRECISION_MIN_SAMPLES && rate >= PRECISION_BAR, rate, tp: sample.tp, n: sample.n };
}

/**
 * Run all brainstormer invariant checks B1-B7 (excluding eval-only B4) on one session.
 *
 * @param {NormalizedSession} session
 * @param {{ bank?: string, project?: string }} [opts]
 * @returns {InvariantViolation[]}
 */
export function checkBrainstormerSession(session, opts = {}) {
  return BRAINSTORMER_CHECKS.flatMap(({ check }) => check(session, opts));
}

/**
 * Run the role-appropriate invariant checks on one normalized session.
 *
 * @param {NormalizedSession} session
 * @param {{ bank?: string, project?: string }} [opts]
 * @returns {InvariantViolation[]}
 */
export function checkRoleSession(session, opts = {}) {
  if (isDispatcher(session)) return checkDispatcherSession(session);
  if (isBrainstormer(session)) return checkBrainstormerSession(session, opts);
  if (isLead(session)) return checkLeadSession(session);
  return [];
}
