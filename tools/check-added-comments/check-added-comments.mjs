// Tool: diff-only check for added comments outside coding-standards allowlist. Run: node tools/check-added-comments/check-added-comments.mjs <base-ref>. Used by: CI.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gitMs } from '../../bin/infra/git.mjs';

const SCOPES = ['bin', 'adapters', 'hooks', 'tools', 'eval', 'guards'];
const JS_EXTS = new Set(['.mjs', '.js', '.cjs', '.mts', '.ts', '.tsx', '.jsx']);
const HASH_EXTS = new Set(['.sh', '.bash', '.zsh', '.py', '.rb', '.yml', '.yaml', '']);
const REGEX_PREV_KEYWORDS = new Set(['return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete', 'else', 'yield', 'await']);

function shouldSkipBaseRef(baseRef) {
  return !baseRef || baseRef.endsWith('/');
}

function parseDiff(diffText) {
  const added = [];
  const deletedCounts = new Map();
  let currentFile = null;
  let newLine = 0;

  for (const line of diffText.split('\n')) {
    if (line.startsWith('diff --git ')) {
      currentFile = null;
      newLine = 0;
      continue;
    }
    if (line === '--- /dev/null') continue;
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6);
      continue;
    }
    if (line === '+++ /dev/null') {
      currentFile = null;
      continue;
    }
    if (line.startsWith('@@ ')) {
      const m = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) newLine = Number(m[1]);
      continue;
    }
    if (!currentFile) continue;
    if (line.startsWith('+') && !line.startsWith('+++')) {
      added.push({ path: currentFile, line: newLine, text: line.slice(1) });
      newLine += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      const trimmed = line.slice(1).trim();
      if (trimmed) deletedCounts.set(trimmed, (deletedCounts.get(trimmed) ?? 0) + 1);
    }
  }
  return { added, deletedCounts };
}

function canStartRegex(line, slashIdx) {
  let j = slashIdx - 1;
  while (j >= 0 && /\s/.test(line[j])) j -= 1;
  if (j < 0) return true;
  const ch = line[j];
  if ('=([{,;:!&|?~+-*%^<>'.includes(ch)) return true;
  if (/[a-zA-Z_$]/.test(ch)) {
    let start = j;
    while (start > 0 && /[a-zA-Z0-9_$]/.test(line[start - 1])) start -= 1;
    return REGEX_PREV_KEYWORDS.has(line.slice(start, j + 1));
  }
  return false;
}

function skipRegex(line, start) {
  let inClass = false;
  for (let i = start + 1; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '[') inClass = true;
    else if (ch === ']' && inClass) inClass = false;
    else if (ch === '/' && !inClass) {
      let end = i;
      while (end + 1 < line.length && /[a-z]/i.test(line[end + 1])) end += 1;
      return end;
    }
  }
  return start;
}

function scanJsComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch !== '/') continue;
    const next = line[i + 1];
    if (next === '/') {
      if (i >= 2 && line[i - 1] === ':' && /[a-zA-Z]/.test(line[i - 2])) continue;
      return { kind: '//', fullLine: line.slice(0, i).trim() === '', commentText: line.slice(i) };
    }
    if (next === '*') {
      return { kind: '/*', fullLine: line.slice(0, i).trim() === '', commentText: line.slice(i) };
    }
    if (canStartRegex(line, i)) {
      i = skipRegex(line, i);
    }
  }
  return null;
}

function scanHashComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && quote !== "'") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return { kind: '#', fullLine: line.slice(0, i).trim() === '', commentText: line.slice(i) };
    }
  }
  return null;
}

function hasShebang(cwd, relPath) {
  try {
    return readFileSync(join(cwd, relPath), 'utf8').startsWith('#!');
  } catch {
    return false;
  }
}

/** Allowlist owner: docs/policies/coding-standards.md "## Comments". */
function isAllowedComment(entry, comment, isJs, cwd) {
  if (isJs && comment.fullLine && (entry.line === 1 || (entry.line === 2 && hasShebang(cwd, entry.path)))) return true;
  const t = comment.commentText;
  if (/\bprettier-ignore\b/.test(t)) return true;
  if (/\beslint-disable(?:-next-line|-line)?\b/.test(t)) return true;
  if (/https?:\/\/\S+/.test(t)) return true;
  if (/\bsource:\s*\S+/i.test(t)) return true;
  if (/\bRFC[- ]?\d+\b/i.test(t)) return true;
  if (/(?:^|[\s(])#\d+\b/.test(t)) return true;
  return false;
}

export function checkAddedComments(baseRef, cwd = process.cwd()) {
  const diffText = execFileSync(
    'git',
    ['diff', '-U0', `${baseRef}...HEAD`, '--', ...SCOPES],
    { cwd, encoding: 'utf8', timeout: gitMs(), maxBuffer: 1 << 26 }
  );
  const { added, deletedCounts } = parseDiff(diffText);
  const violations = [];
  let jsDocFile = null;
  let inJSDoc = false;
  let lastLine = 0;

  for (const entry of added) {
    if (entry.path !== jsDocFile || entry.line !== lastLine + 1) {
      jsDocFile = entry.path;
      inJSDoc = false;
    }
    lastLine = entry.line;

    const ext = extname(entry.path);
    if (JS_EXTS.has(ext)) {
      if (inJSDoc) {
        if (entry.text.includes('*/')) inJSDoc = false;
        continue;
      }
      if (entry.line === 1 && entry.text.startsWith('#!')) continue;
      const comment = scanJsComment(entry.text);
      if (!comment) continue;
      if (comment.kind === '/*' && comment.commentText.startsWith('/**')) {
        if (!comment.commentText.slice(2).includes('*/')) inJSDoc = true;
        continue;
      }
      if (isAllowedComment(entry, comment, true, cwd)) continue;
    } else if (HASH_EXTS.has(ext)) {
      if (entry.line === 1 && entry.text.startsWith('#!')) continue;
      const comment = scanHashComment(entry.text);
      if (!comment) continue;
      if (isAllowedComment(entry, comment, false, cwd)) continue;
    } else {
      continue;
    }

    const trimmed = entry.text.trim();
    const moved = deletedCounts.get(trimmed) ?? 0;
    if (moved > 0) {
      deletedCounts.set(trimmed, moved - 1);
      continue;
    }
    violations.push({ path: entry.path, line: entry.line, text: trimmed });
  }
  return violations;
}

const isEntry = () => {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href;
  } catch {
    return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
  }
};

if (isEntry()) {
  const baseRef = process.argv[2];
  if (shouldSkipBaseRef(baseRef)) {
    process.stdout.write('check-added-comments: skipped (no base ref)\n');
    process.exit(0);
  }
  const violations = checkAddedComments(baseRef, process.cwd());
  for (const v of violations) {
    process.stdout.write(`${v.path}:${v.line}: ${v.text}\n`);
  }
  process.exit(violations.length > 0 ? 1 : 0);
}
