// prompt-refs contract: every `prompts/...` string literal in code must resolve against the repo root, so renaming or deleting a prompt file fails here naming each referencing file. Used by: node --test bin/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['bin', 'hooks', 'adapters', 'guards', 'eval', 'tools'];
const SKIP_DIRS = new Set(['node_modules', '.worktrees', 'graphify-out', 'fixtures']);
const REF_RE = /(?<![A-Za-z0-9_-])prompts\/[A-Za-z0-9_./<>-]*(?:\$\{[^}]*\}[A-Za-z0-9_./<>-]*)*/g;
const PLACEHOLDER_RE = /<[^>]*>|\$\{[^}]*\}|\*/;

const isScanned = name => /\.(mjs|js|json)$/.test(name) && !/\.test\.(mjs|js)$/.test(name);

export const normalizeRef = ref => ref.replace(/^(?:\.\.\/|\.\/)+/, '').replace(/\.+$/, '');

export const extractRefs = (file, text) => text.split('\n').flatMap((line, i) =>
  [...line.matchAll(REF_RE)].map(m => ({ file, line: i + 1, ref: normalizeRef(m[0]) })));

export const classifyRef = (ref, probe) => {
  if (PLACEHOLDER_RE.test(ref)) return 'dynamic';
  if (ref.endsWith('/')) return 'dir';
  if (ref.split('/').pop().includes('.')) return 'file';
  return probe?.(ref) === 'dir' ? 'dir' : 'file';
};

const shapeOf = (root, ref) => {
  try { return statSync(resolve(root, ref)).isDirectory() ? 'dir' : 'file'; } catch { return 'none'; }
};

export const resolveRef = (ref, root) => {
  const kind = classifyRef(ref, r => shapeOf(root, r));
  if (kind === 'dynamic') {
    const m = ref.match(PLACEHOLDER_RE);
    const i = ref.indexOf(m[0]);
    const prefix = ref.slice(0, i);
    const slash = prefix.lastIndexOf('/');
    const parent = slash < 0 ? '.' : prefix.slice(0, slash);
    let entries;
    try { entries = readdirSync(resolve(root, parent)); }
    catch { return `parent dir missing: ${parent} (for ${ref})`; }
    return entries.some(n => n.startsWith(prefix.slice(slash + 1)) && n.endsWith(ref.slice(i + m[0].length)))
      ? null : `no entry matches ${ref} in ${parent}/`;
  }
  const shape = shapeOf(root, ref);
  if (kind === 'file') return shape === 'file' ? null : `file missing: ${ref}`;
  return shape === 'dir' ? null : `dir missing: ${ref}`;
};

const walk = dir => {
  const out = [];
  for (const e of readdirSync(resolve(root, dir), { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) out.push(...walk(`${dir}/${e.name}`)); }
    else if (e.isFile() && isScanned(e.name)) out.push(`${dir}/${e.name}`);
  }
  return out;
};

export const collectRefs = (dirs = SCAN_DIRS) => dirs.flatMap(d =>
  walk(d).flatMap(f => extractRefs(f, readFileSync(resolve(root, f), 'utf8'))));

test('prompt-refs: extraction, normalization and classification', () => {
  assert.deepEqual(extractRefs('bin/x.mjs', "const a = 'prompts/protocol/protocol.md';\nconst b = `prompts/agents/${role}.md`;\n// Run: node tools/check-prompts/check-prompts.mjs\n"), [
    { file: 'bin/x.mjs', line: 1, ref: 'prompts/protocol/protocol.md' },
    { file: 'bin/x.mjs', line: 2, ref: 'prompts/agents/${role}.md' },
  ]);
  assert.equal(normalizeRef('../../prompts/protocol/protocol.md'), 'prompts/protocol/protocol.md');
  assert.equal(normalizeRef('../prompts/pstack/version'), 'prompts/pstack/version');
  assert.equal(classifyRef('prompts/protocol/protocol.md'), 'file');
  assert.equal(classifyRef('prompts/agents/<role>.md'), 'dynamic');
  assert.equal(classifyRef('prompts/commands/curate/agents/curate-${role}.md'), 'dynamic');
  assert.equal(classifyRef('prompts/protocol/', () => 'dir'), 'dir');
  assert.equal(classifyRef('prompts', () => 'dir'), 'dir');
  assert.equal(classifyRef('prompts/pstack/version', () => 'file'), 'file');
});

test('prompt-refs: a bogus static ref classifies static and fails resolution, no fixture written', () => {
  assert.equal(classifyRef('prompts/nope/missing.md'), 'file');
  assert.match(String(resolveRef('prompts/nope/missing.md', root)), /^file missing: prompts\/nope\/missing\.md$/);
  assert.match(String(resolveRef('prompts/nope/<role>.md', root)), /^parent dir missing: prompts\/nope/);
  assert.equal(resolveRef('prompts/agents/<role>.md', root), null);
  assert.equal(resolveRef('prompts/protocol/protocol.md', root), null);
});

test('prompt-refs: every prompts/ reference in code resolves at the repo root', t => {
  const refs = collectRefs();
  assert.ok(refs.length >= 20, `expected >=20 refs, got ${refs.length}`);
  const perDir = {};
  for (const { file } of refs) perDir[file.split('/')[0]] = (perDir[file.split('/')[0]] ?? 0) + 1;
  t.diagnostic(`prompt-refs scanned: ${Object.entries(perDir).map(([d, n]) => `${d}=${n}`).join(', ')}`);
  const bad = refs.flatMap(({ file, line, ref }) => {
    const err = resolveRef(ref, root);
    return err ? [`${file}:${line}: ${err}`] : [];
  });
  assert.deepEqual(bad, []);
});
