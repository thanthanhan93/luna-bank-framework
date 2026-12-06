#!/usr/bin/env node
// Static prompt verification harness (ports the 6 steps of references/static.md). Used by: CLI, eval/static/static.test.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROLE_SECTIONS } from '../../bin/feature/curate/role-prompt.mjs';
import { createOldCheckout } from '../kit/checkout.mjs';
import { parseArgs } from '../kit/pool.mjs';

const KEY_RE = /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|(?<!\.)config\/[A-Za-z0-9_./-]+|\b[a-z]+\.[a-z]+_[a-z0-9_]+\b/g;
const POINTER_RE = /`((?:prompts|docs|bin|adapters|hooks|eval|config|references)\/[A-Za-z0-9_./-]+(?:#[^`\n]+)?)`/g;

export function extractCitedKeys(text) {
  return [...new Set(String(text || '').match(KEY_RE) || [])];
}

export function extractPointers(text) {
  const out = [];
  for (const m of String(text || '').matchAll(POINTER_RE)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

export function compareBankCheckWarns(newOutput, oldOutput) {
  const warns = (s) => new Set(
    String(s || '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('warn:')),
  );
  const oldWarns = warns(oldOutput);
  const added = [];
  for (const w of warns(newOutput)) {
    if (!oldWarns.has(w)) added.push(w);
  }
  return added;
}

function collectDefaultsEnvKeys(defaultsJson) {
  const envMap = new Map();
  for (const [section, entries] of Object.entries(defaultsJson || {})) {
    if (!entries || typeof entries !== 'object') continue;
    for (const [k, v] of Object.entries(entries)) {
      if (v && typeof v === 'object' && typeof v.env === 'string') {
        envMap.set(v.env, `config/defaults.json`);
      }
      envMap.set(`${section}.${k}`, `config/defaults.json`);
    }
  }
  return envMap;
}

function walkMjsFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkMjsFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.mjs')) out.push(full);
  }
  return out;
}

/**
 * @param {string[]} keys
 * @param {object} [opts]
 * @param {string} [opts.repoRoot]
 * @param {object} [opts.defaultsJson]
 * @param {string[]} [opts.ownerFiles]
 */
export function checkKeysInOwners(keys, { repoRoot, defaultsJson, ownerFiles } = {}) {
  const envAndDotKeys = collectDefaultsEnvKeys(defaultsJson);
  const files = ownerFiles ?? ['bin', 'adapters', 'hooks'].flatMap((d) => walkMjsFiles(join(repoRoot, d)));
  const fileCache = new Map();
  const readCached = (f) => {
    if (!fileCache.has(f)) {
      try { fileCache.set(f, readFileSync(f, 'utf8')); } catch { fileCache.set(f, ''); }
    }
    return fileCache.get(f);
  };

  const missing = [];
  for (const key of keys) {
    if (key.startsWith('config/')) {
      if (!existsSync(join(repoRoot, key))) {
        missing.push({ owner: key, key });
      }
      continue;
    }
    if (key.includes('.')) {
      if (!envAndDotKeys.has(key)) {
        missing.push({ owner: 'config/defaults.json', key });
      }
      continue;
    }
    if (envAndDotKeys.has(key)) continue;
    const defRe = new RegExp(`\\b${key}\\b`);
    const found = files.some((f) => defRe.test(readCached(f)));
    if (!found) {
      missing.push({ owner: 'bin/ or config/defaults.json', key });
    }
  }
  return missing;
}

/**
 * @param {string} pointer
 * @param {object} [opts]
 * @param {string} [opts.repoRoot]
 * @param {string} [opts.sourceFile]
 */
export function resolvePointer(pointer, { repoRoot, sourceFile = '' } = {}) {
  const [rawPath, heading] = String(pointer).split('#');
  const cleanPath = rawPath.replace(/\/+$/, '');
  const baseDir = cleanPath.startsWith('references/') && sourceFile
    ? join(repoRoot, dirname(sourceFile))
    : repoRoot;
  const target = join(baseDir, cleanPath);
  if (!existsSync(target)) {
    return { ok: false, target: rawPath, reason: 'missing path' };
  }
  if (!heading) return { ok: true, target: rawPath };
  try {
    const content = readFileSync(target, 'utf8');
    const escaped = heading.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const headingRe = new RegExp(`^#{1,6}\\s+${escaped}\\s*$`, 'im');
    if (!headingRe.test(content)) {
      return { ok: false, target: pointer, reason: 'missing heading' };
    }
    return { ok: true, target: pointer };
  } catch {
    return { ok: false, target: rawPath, reason: 'unreadable' };
  }
}

export function findOldWording(terms, filesMap) {
  const hits = [];
  for (const term of terms) {
    if (!term) continue;
    for (const [file, content] of Object.entries(filesMap)) {
      if (content.includes(term)) {
        hits.push({ file, term });
      }
    }
  }
  return hits;
}

export function affectedCurateRoles(changedFiles) {
  const roles = new Set();
  for (const f of changedFiles) {
    for (const role of Object.keys(ROLE_SECTIONS)) {
      if (f === `prompts/commands/curate/agents/curate-${role}.md`) roles.add(role);
      if (ROLE_SECTIONS[role].some((e) => e.file === f)) roles.add(role);
    }
  }
  return [...roles];
}

export function extractCurateRefs(text) {
  const cleaned = String(text || '').replace(/^\s*\d+\.\s+/gm, '');
  const keys = extractCitedKeys(cleaned);
  const nums = [...new Set(cleaned.match(/\b\d+\b/g) || [])];
  return [...new Set([...keys, ...nums])];
}

function slicedLineNumbers(content, headings) {
  const lines = String(content || '').split('\n');
  const sections = new Map();
  let inFence = false;
  const stack = [];

  const flushToLevel = (level) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      const top = stack.pop();
      while (top.entries.length > 0 && top.entries[top.entries.length - 1].text.trim() === '') {
        top.entries.pop();
      }
      if (!sections.has(top.name)) {
        sections.set(
          top.name,
          new Set(top.entries.map((e) => e.lineNo)),
        );
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    if (line.startsWith('```')) {
      inFence = !inFence;
      for (const item of stack) item.entries.push({ lineNo, text: line });
      continue;
    }
    if (!inFence) {
      const headingMatch = line.match(/^(#{1,6}) (.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const name = headingMatch[2].trim();
        flushToLevel(level);
        for (const item of stack) item.entries.push({ lineNo, text: line });
        stack.push({ level, name, entries: [{ lineNo, text: line }] });
        continue;
      }
    }
    for (const item of stack) item.entries.push({ lineNo, text: line });
  }
  flushToLevel(1);

  const allowed = new Set();
  for (const h of headings || []) {
    for (const n of sections.get(h) || []) allowed.add(n);
  }
  return allowed;
}

export function checkCurateSliceValues(role, changedItems, sliceOut) {
  if (!String(sliceOut || '').trim()) {
    return [`empty context slice for role ${role}`];
  }
  const missing = [];
  const roleEntries = ROLE_SECTIONS[role] || [];
  const agentFile = `prompts/commands/curate/agents/curate-${role}.md`;

  for (const item of changedItems) {
    if (typeof item === 'string') {
      for (const ref of extractCurateRefs(item)) {
        if (!sliceOut.includes(ref)) {
          missing.push(`context agent ${role} slice missing cited value: ${ref}`);
        }
      }
      continue;
    }
    const { file, content = '', changedLines } = item || {};
    const lines = String(content).split('\n');
    const changedSet = changedLines instanceof Set ? changedLines : new Set(changedLines || []);
    if (changedSet.size === 0) continue;

    if (file === agentFile) {
      const changedText = [...changedSet]
        .filter((n) => n >= 1 && n <= lines.length)
        .map((n) => lines[n - 1])
        .join('\n');
      for (const ref of extractCurateRefs(changedText)) {
        if (!sliceOut.includes(ref) && !content.includes(ref)) {
          missing.push(`context agent ${role} slice missing cited value: ${ref}`);
        }
      }
      continue;
    }

    const secEntry = roleEntries.find((e) => e.file === file);
    if (!secEntry) continue;
    const inSliceLines = slicedLineNumbers(content, secEntry.headings);
    const activeLines = [...changedSet]
      .filter((n) => inSliceLines.has(n) && n >= 1 && n <= lines.length)
      .map((n) => lines[n - 1]);
    for (const ref of extractCurateRefs(activeLines.join('\n'))) {
      if (!sliceOut.includes(ref)) {
        missing.push(`context agent ${role} slice missing cited value: ${ref}`);
      }
    }
  }
  return missing;
}

function collectPromptFiles(repoRoot) {
  const root = join(repoRoot, 'prompts');
  const out = {};
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.md')) {
        out[relative(repoRoot, full)] = readFileSync(full, 'utf8');
      }
    }
  };
  walk(root);
  return out;
}

export function changedPromptFiles(repoRoot, baseRef = 'origin/main') {
  try {
    const out = execFileSync(
      'git',
      ['diff', '--name-only', '--diff-filter=ACMR', `${baseRef}...HEAD`, '--', 'prompts/'],
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: Number(process.env.BANK_GIT_TIMEOUT_MS) || 15000 },
    );
    return out.split('\n').map((s) => s.trim()).filter((f) => f && f.endsWith('.md'));
  } catch {
    return [];
  }
}

function changedLineNumbers(repoRoot, file, baseRef = 'origin/main') {
  try {
    const out = execFileSync(
      'git',
      ['diff', '-U0', `${baseRef}...HEAD`, '--', file],
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: Number(process.env.BANK_GIT_TIMEOUT_MS) || 15000 },
    );
    const lines = new Set();
    for (const line of out.split('\n')) {
      const m = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
      if (!m) continue;
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      for (let i = 0; i < count; i++) lines.add(start + i);
    }
    return lines;
  } catch {
    return new Set();
  }
}

function parseOldWordingArg(argv) {
  const idx = argv.indexOf('--old-wording');
  if (idx < 0 || !argv[idx + 1]) return [];
  return argv[idx + 1].split(',').map((s) => s.trim()).filter(Boolean);
}

export function runStatic({
  repoRoot = process.cwd(),
  dry = false,
  oldWording = [],
  baseRef = 'origin/main',
} = {}) {
  const changed = changedPromptFiles(repoRoot, baseRef);
  const roles = affectedCurateRoles(changed);

  if (dry) {
    console.log('static --dry plan:');
    console.log(`  changed prompts: ${changed.length ? changed.join(', ') : '(none)'}`);
    console.log('  1. bank check vs origin/main');
    console.log('  2. extract cited keys from changed prompts');
    console.log('  3. verify keys in owners (config/defaults.json, bin/, adapters/, hooks/)');
    console.log('  4. resolve changed path/heading pointers');
    console.log(`  5. curate slice check for roles: ${roles.length ? roles.join(', ') : '(none)'}`);
    console.log(`  6. old-wording grep: ${oldWording.length ? oldWording.join(', ') : '(none)'}`);
    return { ok: true, failures: [] };
  }

  const failures = [];

  let newCheckOut = '';
  try {
    newCheckOut = execFileSync('node', [join(repoRoot, 'bin/bank.mjs'), 'check'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    failures.push(`bank check failed: ${err.stdout || err.message}`);
  }

  if (newCheckOut) {
    let oldCheckOut = '';
    let oldCo = null;
    try {
      oldCo = createOldCheckout(repoRoot, baseRef);
      oldCheckOut = execFileSync('node', [join(oldCo.path, 'bin/bank.mjs'), 'check'], {
        cwd: oldCo.path,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
    } finally {
      try { oldCo?.remove(); } catch {}
    }
    for (const w of compareBankCheckWarns(newCheckOut, oldCheckOut)) {
      failures.push(`new bank check warning: ${w}`);
    }
  }

  const defaultsJson = JSON.parse(readFileSync(join(repoRoot, 'config/defaults.json'), 'utf8'));
  for (const f of changed) {
    const content = readFileSync(join(repoRoot, f), 'utf8');
    const keys = extractCitedKeys(content);
    const missing = checkKeysInOwners(keys, { repoRoot, defaultsJson });
    for (const m of missing) {
      failures.push(`missing key: ${m.owner} -> ${m.key}`);
    }

    for (const ptr of extractPointers(content)) {
      const res = resolvePointer(ptr, { repoRoot, sourceFile: f });
      if (!res.ok) failures.push(`unresolved pointer in ${f}: ${res.target} (${res.reason})`);
    }
  }

  for (const role of roles) {
    try {
      const sliceOut = execFileSync('node', [join(repoRoot, 'bin/bank.mjs'), 'context', 'agent', role], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const roleFiles = changed.filter(
        (f) => f === `prompts/commands/curate/agents/curate-${role}.md` || ROLE_SECTIONS[role].some((e) => e.file === f),
      );
      const roleItems = roleFiles.map((f) => ({
        file: f,
        content: readFileSync(join(repoRoot, f), 'utf8'),
        changedLines: changedLineNumbers(repoRoot, f, baseRef),
      }));
      failures.push(...checkCurateSliceValues(role, roleItems, sliceOut));
    } catch (err) {
      failures.push(`context agent ${role} failed: ${err.message}`);
    }
  }

  if (oldWording.length > 0) {
    const promptsMap = collectPromptFiles(repoRoot);
    for (const hit of findOldWording(oldWording, promptsMap)) {
      failures.push(`old wording left in ${hit.file}: ${hit.term}`);
    }
  }

  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL: ${f}`);
  } else {
    console.log('static: ok');
  }
  return { ok: failures.length === 0, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const oldWording = parseOldWordingArg(argv);
  const res = runStatic({ dry: args.dry, oldWording });
  process.exit(res.ok ? 0 : 1);
}
