// doc-paths contract: every repo file path in living docs must exist at the repo root, unless marked inline or on the preceding line with <!-- example-path -->. Used by: node --test bin/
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
const PATH_RE = /(?<![A-Za-z0-9_./~:-])((?:bin|tools|prompts|config|guards|adapters|hooks|eval)\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:mjs|json|js|ts|md|sh|html))(?![A-Za-z0-9_])/g;
const FENCE_RE = /^(\s*)(`{3,})/;
const PLACEHOLDER_RE = /<[^>]*>|\$\{[^}]*\}|\*/;
const DOC_EXT_RE = /\.(md|json|html)$/;

export const extractDocPaths = (file, text) => {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === EXAMPLE_MARKER) {
      i += 1;
      const open = i < lines.length ? FENCE_RE.exec(lines[i]) : null;
      if (open) {
        const closeRe = new RegExp(`^\\s*\`{${open[2].length},}\\s*$`);
        i += 1;
        while (i < lines.length && !closeRe.test(lines[i])) i += 1;
      }
      continue;
    }
    if (line.includes(EXAMPLE_MARKER)) continue;
    for (const m of line.matchAll(PATH_RE)) {
      if (!PLACEHOLDER_RE.test(m[1])) out.push({ file, line: i + 1, ref: m[1] });
    }
  }
  return out;
};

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
    return e.isFile() && DOC_EXT_RE.test(e.name) ? [child] : [];
  });
};

export const collectDocPaths = (targets = LIVING_TARGETS) =>
  targets.flatMap(walk).flatMap(f => extractDocPaths(f, readFileSync(resolve(root, f), 'utf8')));

test('doc-paths: extracts repo paths and skips foreign prefixes, placeholders, and example markers', () => {
  const sample = [
    'See `bin/bank.mjs` and `hooks/hooks.json`.',
    'Ignore `~/.gemini/config/hooks.json` and `audit/guards/ledger.json` and `a/bin/x.mjs`.',
    'Ignore `bank:config/CLAUDE.md` but check `bin/feature/setup/setup.mjs`.',
    'Example: `bin/cmd/stats.mjs` <!-- example-path -->',
    'Dynamic: `prompts/agents/<role>.md` and `bin/feature/${dir}/x.mjs`.',
  ].join('\n');
  assert.deepEqual(extractDocPaths('docs/x.md', sample), [
    { file: 'docs/x.md', line: 1, ref: 'bin/bank.mjs' },
    { file: 'docs/x.md', line: 1, ref: 'hooks/hooks.json' },
    { file: 'docs/x.md', line: 3, ref: 'bin/feature/setup/setup.mjs' },
  ]);
});

test('doc-paths: standalone example-path marker skips next line or fenced block only', () => {
  const sample = [
    '<!-- example-path -->',
    '=== "2. Descriptor (`bin/cmd/stats.mjs`)"',
    'Real after tab: `bin/bank.mjs`.',
    '    <!-- example-path -->',
    '    ```text',
    '    bin/entity/a.mjs:1: entity imports feature (bin/feature/b.mjs)',
    '    ```',
    '    Real after fence: `hooks/hooks.json`.',
  ].join('\n');
  assert.deepEqual(extractDocPaths('docs/x.md', sample), [
    { file: 'docs/x.md', line: 3, ref: 'bin/bank.mjs' },
    { file: 'docs/x.md', line: 8, ref: 'hooks/hooks.json' },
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

const collectSourceLineRefs = (node, file, out = []) => {
  if (Array.isArray(node)) {
    for (const item of node) collectSourceLineRefs(item, file, out);
  } else if (node && typeof node === 'object') {
    if (Array.isArray(node.sources)) {
      for (const src of node.sources) {
        if (src && typeof src === 'object' && ('line' in src || 'end_line' in src)) {
          out.push(`${file}: ${src.path ?? '(no path)'} has line/end_line`);
        }
      }
    }
    for (const val of Object.values(node)) collectSourceLineRefs(val, file, out);
  }
  return out;
};

test('doc-paths: overview spec sources use symbol labels, never line or end_line', () => {
  const specDir = resolve(root, 'docs/overview/specs');
  const files = readdirSync(specDir).filter(f => f.endsWith('.json')).sort();
  const bad = files.flatMap(f =>
    collectSourceLineRefs(JSON.parse(readFileSync(resolve(specDir, f), 'utf8')), `docs/overview/specs/${f}`),
  );
  assert.deepEqual(bad, []);
});
