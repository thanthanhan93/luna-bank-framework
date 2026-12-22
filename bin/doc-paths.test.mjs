// doc-paths contract: every repo file path in living docs must exist at the repo root, unless the line is marked inline with <!-- example-path -->. Used by: node --test bin/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LIVING_TARGETS = [
  'README.md',
  'CLAUDE.md',
  'docs/goals.md',
  'docs/map.md',
  'docs/project-index.md',
  'docs/map',
  'docs/guide',
  'docs/overview',
  'docs/policies',
  'docs/spec',
  'docs/reference',
];
const EXAMPLE_MARKER = '<!-- example-path -->';
const SKIP_FILES = new Set([
  'docs/overview/09-module-catalog.html',
]);
const PATH_RE = /(?<![A-Za-z0-9_./~-])((?:bin|tools|prompts|config|guards|adapters|hooks|eval)\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:mjs|json|js|ts|md|sh|html))(?![A-Za-z0-9_])/g;
const PLACEHOLDER_RE = /<[^>]*>|\$\{[^}]*\}|\*/;
const DOC_EXT_RE = /\.(md|json|html)$/;

export const extractDocPaths = (file, text) => text.split('\n').flatMap((line, i) => {
  if (line.includes(EXAMPLE_MARKER)) return [];
  return [...line.matchAll(PATH_RE)]
    .map(m => m[1])
    .filter(ref => !PLACEHOLDER_RE.test(ref))
    .map(ref => ({ file, line: i + 1, ref }));
});

export const resolveDocPath = (ref, repoRoot = root) =>
  existsSync(resolve(repoRoot, ref)) ? null : `file missing: ${ref}`;

const walk = target => {
  const full = resolve(root, target);
  if (!existsSync(full)) return [];
  const st = statSync(full);
  if (st.isFile()) return [target];
  return readdirSync(full, { withFileTypes: true }).flatMap(e => {
    const child = join(target, e.name);
    if (e.isDirectory()) return walk(child);
    return e.isFile() && DOC_EXT_RE.test(e.name) && !SKIP_FILES.has(child) ? [child] : [];
  });
};

export const collectDocPaths = (targets = LIVING_TARGETS) =>
  targets.flatMap(walk).flatMap(f => extractDocPaths(f, readFileSync(resolve(root, f), 'utf8')));

test('doc-paths: extracts repo paths and skips foreign prefixes, placeholders, and example markers', () => {
  const sample = [
    'See `bin/bank.mjs` and `hooks/hooks.json`.',
    'Ignore `~/.gemini/config/hooks.json` and `audit/guards/ledger.json` and `a/bin/x.mjs`.',
    'Example: `bin/cmd/stats.mjs` <!-- example-path -->',
    'Dynamic: `prompts/agents/<role>.md` and `bin/feature/${dir}/x.mjs`.',
  ].join('\n');
  assert.deepEqual(extractDocPaths('docs/x.md', sample), [
    { file: 'docs/x.md', line: 1, ref: 'bin/bank.mjs' },
    { file: 'docs/x.md', line: 1, ref: 'hooks/hooks.json' },
  ]);
});

test('doc-paths: missing static path fails resolution', () => {
  assert.equal(resolveDocPath('bin/bank.mjs', root), null);
  assert.equal(resolveDocPath('bin/feature/does-not-exist.mjs', root), 'file missing: bin/feature/does-not-exist.mjs');
});

test('doc-paths: every repo file path in living docs resolves at the repo root', t => {
  const refs = collectDocPaths();
  assert.ok(refs.length >= 100, `expected >=100 refs, got ${refs.length}`);
  t.diagnostic(`doc-paths scanned: ${refs.length} refs`);
  const bad = refs.flatMap(({ file, line, ref }) => {
    const err = resolveDocPath(ref, root);
    return err ? [`${file}:${line}: ${err}`] : [];
  });
  assert.deepEqual(bad, []);
});
