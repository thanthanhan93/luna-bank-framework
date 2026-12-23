#!/usr/bin/env node
// Tool: diff-only static prompt checks (keys, pointers, curate slices, bank commands, old wording). Run: node tools/check-prompts/check-prompts.mjs <base-ref>. Used by: CI, skill evaluate-prompt-change.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gitMs } from '../../bin/infra/git.mjs';
import { createOldCheckout } from '../../bin/infra/checkout.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BIN_DIR = join(REPO_ROOT, 'bin');
let cachedRegistry = null;
let cachedRoleSections = null;

function loadRegistry() {
  if (cachedRegistry) return cachedRegistry;
  const regUrl = pathToFileURL(join(BIN_DIR, 'registry.mjs')).href;
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import * as r from ${JSON.stringify(regUrl)}; process.stdout.write(JSON.stringify({ COMMANDS: r.COMMANDS.map(c => ({ name: c.name, help: c.help })), ALIASES: r.ALIASES }));`],
    { encoding: 'utf8', timeout: gitMs() },
  );
  cachedRegistry = JSON.parse(out);
  return cachedRegistry;
}

function loadRoleSections() {
  if (cachedRoleSections) return cachedRoleSections;
  const rpUrl = pathToFileURL(join(BIN_DIR, 'entity', 'role-prompt.mjs')).href;
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import { ROLE_SECTIONS } from ${JSON.stringify(rpUrl)}; process.stdout.write(JSON.stringify(ROLE_SECTIONS));`],
    { encoding: 'utf8', timeout: gitMs() },
  );
  cachedRoleSections = JSON.parse(out);
  return cachedRoleSections;
}

function runBuildRolePrompt(role, repoRoot) {
  const rpUrl = pathToFileURL(join(BIN_DIR, 'entity', 'role-prompt.mjs')).href;
  return execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import { buildRolePrompt } from ${JSON.stringify(rpUrl)}; process.stdout.write(buildRolePrompt(${JSON.stringify(role)}, ${JSON.stringify(repoRoot)}));`],
    { encoding: 'utf8', timeout: gitMs() },
  );
}
const KEY_RE = /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|(?<!\.)config\/[A-Za-z0-9_./-]+|\b[a-z]+\.[a-z]+_[a-z0-9_]+\b/g;
const POINTER_RE = /`((?:prompts|docs|bin|adapters|hooks|eval|tools|guards|config|references)\/[A-Za-z0-9_./-]+(?:#[^`\n]+)?)`/g;
const SUBCOMMAND_COMMANDS = new Set(['backlog', 'handoff', 'ledger', 'curate', 'audit', 'guard', 'context']);
const INVOCATION_RES = [
  /node[ \t]+"\$\{BANK_BIN\}"[ \t]+([a-z][a-z-]*)(?:[ \t]+([a-z][a-z-]*))?/g,
  /`bank ([a-z][a-z-]*)(?:[ \t]+([a-z][a-z-]*))?/g,
];
const CMD_SOURCE_CACHE = new Map();

function shouldSkipBaseRef(baseRef) {
  return !baseRef || baseRef.endsWith('/');
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readCmdSource(name) {
  if (CMD_SOURCE_CACHE.has(name)) return CMD_SOURCE_CACHE.get(name);
  const p = join(BIN_DIR, 'cmd', `${name}.mjs`);
  const text = existsSync(p) ? readFileSync(p, 'utf8') : '';
  CMD_SOURCE_CACHE.set(name, text);
  return text;
}

function isValidSub(commandMap, canonical, sub) {
  const entry = commandMap.get(canonical);
  const esc = escapeRegExp(sub);
  const helpText = entry.help.join('\n');
  if (new RegExp(`(?<![a-zA-Z0-9_-])${esc}(?![a-zA-Z0-9_-])`).test(helpText)) return true;
  const src = readCmdSource(canonical);
  return new RegExp(`['"]${esc}['"]`).test(src);
}

/**
 * @param {{ path: string, text: string }[]} files
 * @param {{ COMMANDS: { name: string, help: string[] }[], ALIASES: Record<string, string> }} reg
 */
export function findInvalid(files, { COMMANDS, ALIASES }) {
  const COMMAND_MAP = new Map(COMMANDS.map((c) => [c.name, c]));
  const findings = [];
  for (const { path, text } of files) {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const re of INVOCATION_RES) {
        re.lastIndex = 0;
        for (const match of line.matchAll(re)) {
          const [invocation, cmd, sub] = match;
          const canonical = ALIASES[cmd] ?? (COMMAND_MAP.has(cmd) ? cmd : null);
          if (!canonical) {
            findings.push({ path, line: i + 1, invocation, reason: `unknown command "${cmd}"` });
            continue;
          }
          if (sub && SUBCOMMAND_COMMANDS.has(canonical) && !isValidSub(COMMAND_MAP, canonical, sub)) {
            findings.push({ path, line: i + 1, invocation, reason: `unknown subcommand "${sub}" for "${canonical}"` });
          }
        }
      }
    }
  }
  return findings;
}

export function extractCitedKeys(text) {
  return [...new Set(String(text || '').match(KEY_RE) || [])];
}

export function extractPointers(text) {
  const out = [];
  for (const m of String(text || '').matchAll(POINTER_RE)) {
    if (m[1].split('#')[0].split('/').includes('...')) continue;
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

function defaultRunBankCheck(dir) {
  const emptyBank = mkdtempSync(join(tmpdir(), 'chk-prompts-bank-'));
  try {
    const env = { ...process.env, MEMORY_BANK: emptyBank };
    return execFileSync('node', [join(dir, 'bin/bank.mjs'), 'check'], {
      cwd: dir,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } finally {
    rmSync(emptyBank, { recursive: true, force: true });
  }
}

function collectDefaultsEnvKeys(defaultsJson) {
  const envMap = new Map();
  for (const [section, entries] of Object.entries(defaultsJson || {})) {
    if (!entries || typeof entries !== 'object') continue;
    for (const [k, v] of Object.entries(entries)) {
      if (v && typeof v === 'object' && typeof v.env === 'string') {
        envMap.set(v.env, 'config/defaults.json');
      }
      envMap.set(`${section}.${k}`, 'config/defaults.json');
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
    const escaped = escapeRegExp(heading.trim());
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

export function affectedCurateRoles(changedFiles, roleSections = loadRoleSections()) {
  const roles = new Set();
  for (const f of changedFiles) {
    for (const role of Object.keys(roleSections)) {
      if (f === `prompts/commands/curate/agents/curate-${role}.md`) roles.add(role);
      if (roleSections[role].some((e) => e.file === f)) roles.add(role);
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

export function checkCurateSliceValues(role, changedItems, sliceOut, roleSections = loadRoleSections()) {
  if (!String(sliceOut || '').trim()) {
    return [`empty context slice for role ${role}`];
  }
  const missing = [];
  const roleEntries = roleSections[role] || [];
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
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: gitMs() },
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
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: gitMs() },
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

function parseCliArgs(argv) {
  let baseRef = '';
  let dry = false;
  let oldWording = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry') {
      dry = true;
    } else if (arg === '--old-wording') {
      const next = argv[i + 1];
      if (next) {
        oldWording = next.split(',').map((s) => s.trim()).filter(Boolean);
        i += 1;
      }
    } else if (!arg.startsWith('-') && !baseRef) {
      baseRef = arg;
    }
  }
  return { baseRef, dry, oldWording };
}

/**
 * @param {object} [opts]
 * @param {string} [opts.repoRoot]
 * @param {string} [opts.baseRef]
 * @param {boolean} [opts.dry]
 * @param {string[]} [opts.oldWording]
 * @param {(repoRoot: string) => string} [opts.runBankCheck]
 * @param {(repoRoot: string, ref: string) => { path: string, relPath: string, remove(): void }} [opts.makeOldCheckout]
 */
export function checkPrompts({
  repoRoot = process.cwd(),
  baseRef = 'origin/main',
  dry = false,
  oldWording = [],
  runBankCheck,
  makeOldCheckout,
} = {}) {
  const changed = changedPromptFiles(repoRoot, baseRef);
  const roles = affectedCurateRoles(changed);

  if (dry) {
    process.stdout.write('check-prompts --dry plan:\n');
    process.stdout.write(`  changed prompts: ${changed.length ? changed.join(', ') : '(none)'}\n`);
    process.stdout.write('  1. bank check vs origin/main\n');
    process.stdout.write('  2. extract cited keys and verify in owners (config/defaults.json, bin/, adapters/, hooks/)\n');
    process.stdout.write('  3. resolve path/heading pointers\n');
    process.stdout.write(`  4. curate slice check for roles: ${roles.length ? roles.join(', ') : '(none)'}\n`);
    process.stdout.write('  5. validate bank CLI commands against bin/registry.mjs\n');
    process.stdout.write(`  6. old-wording grep: ${oldWording.length ? oldWording.join(', ') : '(none)'}\n`);
    return { ok: true, findings: [] };
  }

  const findings = [];
  if (runBankCheck || existsSync(join(repoRoot, 'bin/bank.mjs'))) {
    const execBank = runBankCheck ?? defaultRunBankCheck;
    const oldCoFactory = makeOldCheckout ?? createOldCheckout;
    let newCheckOut = '';
    try {
      newCheckOut = execBank(repoRoot);
    } catch (err) {
      findings.push(`bank check failed: ${err.stdout || err.message}`);
    }
    if (newCheckOut) {
      let oldCheckOut = '';
      let oldCo = null;
      try {
        oldCo = oldCoFactory(repoRoot, baseRef);
        oldCheckOut = execBank(oldCo.path);
      } catch (err) {
        findings.push(`old checkout bank check failed: ${err.stdout || err.message}`);
      } finally {
        try {
          oldCo?.remove();
        } catch (err) {
          findings.push(`old checkout removal failed: ${err.message}`);
        }
      }
      const norm = (s, root) => String(s || '').replaceAll(root, '<REPO>');
      for (const w of compareBankCheckWarns(norm(newCheckOut, repoRoot), norm(oldCheckOut, oldCo?.path ?? repoRoot))) {
        findings.push(`new bank check warning: ${w}`);
      }
    }
  }
  const defaultsPath = join(repoRoot, 'config/defaults.json');
  const defaultsJson = existsSync(defaultsPath) ? JSON.parse(readFileSync(defaultsPath, 'utf8')) : {};
  const promptFilesForCommands = [];

  for (const f of changed) {
    const content = readFileSync(join(repoRoot, f), 'utf8');
    promptFilesForCommands.push({ path: f, text: content });

    const keys = extractCitedKeys(content);
    for (const m of checkKeysInOwners(keys, { repoRoot, defaultsJson })) {
      findings.push(`${f}: missing key ${m.key} (expected in ${m.owner})`);
    }

    for (const ptr of extractPointers(content)) {
      const res = resolvePointer(ptr, { repoRoot, sourceFile: f });
      if (!res.ok) {
        findings.push(`${f}: unresolved pointer ${res.target} (${res.reason})`);
      }
    }
  }

  for (const cmdFinding of findInvalid(promptFilesForCommands, loadRegistry())) {
    findings.push(`${cmdFinding.path}:${cmdFinding.line}: ${cmdFinding.reason} (${cmdFinding.invocation})`);
  }

  const roleSections = loadRoleSections();
  for (const role of roles) {
    try {
      const sliceOut = runBuildRolePrompt(role, repoRoot);
      const roleFiles = changed.filter(
        (f) => f === `prompts/commands/curate/agents/curate-${role}.md` || roleSections[role].some((e) => e.file === f),
      );
      const roleItems = roleFiles.map((f) => ({
        file: f,
        content: readFileSync(join(repoRoot, f), 'utf8'),
        changedLines: changedLineNumbers(repoRoot, f, baseRef),
      }));
      findings.push(...checkCurateSliceValues(role, roleItems, sliceOut, roleSections));
    } catch (err) {
      findings.push(`context agent ${role} failed: ${err.message}`);
    }
  }

  if (oldWording.length > 0) {
    const promptsMap = collectPromptFiles(repoRoot);
    for (const hit of findOldWording(oldWording, promptsMap)) {
      findings.push(`${hit.file}: old wording left: ${hit.term}`);
    }
  }

  return { ok: findings.length === 0, findings };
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
  const { baseRef, dry, oldWording } = parseCliArgs(process.argv.slice(2));
  if (shouldSkipBaseRef(baseRef)) {
    process.stdout.write('check-prompts: skipped (no base ref)\n');
    process.exit(0);
  }
  const res = checkPrompts({ repoRoot: process.cwd(), baseRef, dry, oldWording });
  for (const f of res.findings) {
    process.stdout.write(`${f}\n`);
  }
  process.exit(res.ok ? 0 : 1);
}
