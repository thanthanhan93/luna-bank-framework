// Transcript evidence helpers for role invariants: check-message parsing, project inference, written-file tracking, shell loop/cwd expansion, git state. Used by: bin/feature/audit/role-invariants-lead-spawn.mjs.
import { readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { rolesDir } from '../../entity/role-map.mjs';
import { hasFlag, readFlag } from '../../infra/shell-parse.mjs';
import { CHECK_MSG_HEADER_RE, ROLE_CACHE_PATH_RE, WORK_PROJECT_RE, TEMP_PATH_RE, BANK_PATH_RE, SCRATCH_PATH_RE, cmdName, bashSegments } from './role-invariants-shared.mjs';
/** @typedef {import('./role-normalize.mjs').BashSegment} BashSegment */
/** @typedef {import('./role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {import('./role-normalize.mjs').NormalizedToolCall} NormalizedToolCall */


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
export function splitCheckMessages(output) {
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
export function extractAskBlocks(text) {
  const fromBlocks = (splitCheckMessages(text) ?? []).filter(m => m.type === 'question' || m.type === 'ask');
  if (fromBlocks.length) return fromBlocks;
  if (/^────\s*From:.*\((?:question|ask)\)/mi.test(text)) return [{ type: 'question', body: text }];
  return [];
}

/** @param {NormalizedSession} session @param {string} bank */
export function inferProject(session, bank) {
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
export function isRepoCodePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  if (TEMP_PATH_RE.test(filePath) || BANK_PATH_RE.test(filePath) || SCRATCH_PATH_RE.test(filePath)) return false;
  return true;
}

/** @param {string} p */
function tailWorktree(p) {
  const norm = p.replace(/\/+$/, '');
  const idx = norm.lastIndexOf('/.worktrees/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

const SHELL_EXPANSION_RE = /\$(?:\{[^}]*\}|\([^)]*\)?|\w+)/g;

/** @param {string} tail */
function tailPattern(tail) {
  return new RegExp(`^${tail.split(SHELL_EXPANSION_RE).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
}

/** @param {string} a @param {string} b */
function tailsMatch(a, b) {
  return a === b || tailPattern(a).test(b) || tailPattern(b).test(a);
}

/** @param {string} target @param {Set<string>} set */
export function matchesWorktreePath(target, set) {
  const clean = target.replace(/\/+$/, '');
  if (!clean) return false;
  const tail = tailWorktree(clean);
  for (const candidate of set) {
    const c = candidate.replace(/\/+$/, '');
    if (c === clean || tailsMatch(tailWorktree(c), tail) || c.endsWith(`/${clean}`) || clean.endsWith(`/${c}`)) return true;
  }
  return false;
}

/** @param {Map<string, string>} files @param {string} p */
export function lookupWrittenFile(files, p) {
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
export function trackWrittenFiles(tc, files) {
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
export function resolveWorkerSpec(seg, prevSeg, files) {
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
export function gitMergeState(argv) {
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

/** @param {string} name */
const varRefRe = name => new RegExp(`\\$(?:\\{${name}\\}|${name}(?![A-Za-z0-9_]))`, 'g');
const PWD_REF_RE = varRefRe('PWD');

/** @param {string[]} argv @param {RegExp} re @param {string} value */
function substituteRef(argv, re, value) {
  return argv.map(t => t.replace(re, () => value));
}

/** @param {string} tok */
function normalizeDotSegments(tok) {
  if (!/\/\.\.?(?:\/|$)/.test(tok)) return tok;
  const at = tok.indexOf('/');
  const prefix = tok.slice(0, at);
  if (prefix !== '' && !prefix.endsWith(':')) return tok;
  return prefix + posix.normalize(tok.slice(at));
}

/** @param {string | null} cwd @param {string[]} argv @returns {string | null} */
function cdTarget(cwd, argv) {
  if (cmdName(argv) !== 'cd') return cwd;
  const to = String(argv[1] ?? '');
  return to.startsWith('/') ? posix.normalize(to) : null;
}

/**
 * Bash segments of a session with each simple `for v in w...; do ...; done` body expanded once per word, `$PWD` replaced by the last absolute `cd` target (or the call's recorded cwd), and `..` segments of absolute paths resolved.
 *
 * @param {NormalizedToolCall[]} toolCalls
 * @returns {Generator<{ index: number, argv: string[] }>}
 */
export function* expandedBashSegments(toolCalls) {
  /** @type {string | null} */
  let cwd = null;
  for (let index = 0; index < toolCalls.length; index++) {
    const tc = toolCalls[index];
    if (typeof tc.cwd === 'string' && tc.cwd) cwd = tc.cwd;
    /** @type {{ re: RegExp, words: string[] } | null} */
    let loop = null;
    for (const seg of bashSegments(tc)) {
      const argv = seg.argv;
      if (cmdName(argv) === 'for' && argv[2] === 'in') {
        loop = { re: varRefRe(argv[1]), words: argv.slice(3) };
        continue;
      }
      if (argv[0] === 'done') {
        loop = null;
        continue;
      }
      const activeLoop = loop;
      const variants = activeLoop && argv.some(t => t.search(activeLoop.re) >= 0)
        ? activeLoop.words.map(w => substituteRef(argv, activeLoop.re, w))
        : [argv];
      for (const v of variants) {
        yield { index, argv: (cwd ? substituteRef(v, PWD_REF_RE, cwd) : v).map(normalizeDotSegments) };
      }
      cwd = cdTarget(cwd, argv);
    }
  }
}

/** @param {string[]} argv */
export function gitWorktreeAddPath(argv) {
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
