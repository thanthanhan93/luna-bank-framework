import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Structure tests for docs/proposals/2026-10-31-code-architecture.md (migration step 1).
// WARN mode: violations print as diagnostics; rules in FAIL_MODE (or BANK_STRUCTURE_STRICT) fail.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const resolveSpec = (from, spec) => { // 'bin/cmd/x.mjs' + '../paths.mjs' -> 'bin/paths.mjs'
  const parts = from.split('/').slice(0, -1);
  for (const s of spec.split('/')) { if (s === '.') continue; if (s === '..') parts.pop(); else parts.push(s); }
  return parts.join('/');
};
const buildGraph = files => { // Map<path, [{t, at, dynamic}]> of relative imports (static `from`, bare `import`, dynamic `import()`) to known files
  const g = new Map([...files.keys()].map(f => [f, []]));
  for (const [f, text] of files) for (const [i, line] of text.split('\n').entries())
    for (const m of line.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g)) {
      const t = resolveSpec(f, m[1]);
      if (g.has(t) && t !== f) g.get(f).push({ t, at: `${f}:${i + 1}`, dynamic: /^import\s*\(/.test(m[0]) });
    }
  return g;
};
const LAYER_DIRS = ['cmd', 'feature', 'entity', 'infra', 'source'];
const layerOf = path => {
  const m = path.match(/^bin\/([^/]+)(\/|$)/);
  if (!m) return null;
  if (m[2] === '/') return LAYER_DIRS.includes(m[1]) ? m[1] : null;
  if (path === 'bin/bank.mjs' || path === 'bin/registry.mjs') return 'entry';
  return path.endsWith('.mjs') && !path.endsWith('.test.mjs') && path !== 'bin/testkit.mjs' ? 'unplaced' : null;
};
const loadBinFiles = () => { // all non-test .mjs under bin/, keyed by repo-relative path
  const files = new Map();
  const walk = dir => {
    for (const e of readdirSync(resolve(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith('.mjs') && !e.name.endsWith('.test.mjs') && e.name !== 'testkit.mjs') files.set(rel, readFileSync(resolve(root, rel), 'utf8'));
    }
  };
  walk('bin');
  return files;
};
const STRICT = new Set((process.env.BANK_STRUCTURE_STRICT || '').split(',').filter(Boolean));
const FAIL_MODE = new Set([]); // rules failing now; later calls add to it
const isStrict = rule => STRICT.has('1') || STRICT.has(rule) || FAIL_MODE.has(rule);
const report = (t, rule, violations, strict = isStrict(rule)) => {
  if (!violations.length) return;
  const msg = `structure[${rule}]: ${violations.length} violation(s) - migration checklist\n${violations.join('\n')}`;
  if (strict) assert.fail(msg);
  t.diagnostic(msg);
};

test('buildGraph: static, dynamic and external specifiers', () => {
  const files = new Map([
    ['bin/a.mjs', "import { x } from './b.mjs';\nconst m = await import('./sub/c.mjs');\nimport fs from 'node:fs';\nimport '../outside.mjs';\n"],
    ['bin/b.mjs', 'export const x = 1;\n'],
    ['bin/sub/c.mjs', "import { x } from '../b.mjs';\n"],
  ]);
  const g = buildGraph(files);
  assert.deepEqual([...g.keys()], ['bin/a.mjs', 'bin/b.mjs', 'bin/sub/c.mjs']);
  assert.deepEqual(g.get('bin/a.mjs'), [
    { t: 'bin/b.mjs', at: 'bin/a.mjs:1', dynamic: false },
    { t: 'bin/sub/c.mjs', at: 'bin/a.mjs:2', dynamic: true },
  ]);
  assert.deepEqual(g.get('bin/b.mjs'), []);
  assert.deepEqual(g.get('bin/sub/c.mjs'), [{ t: 'bin/b.mjs', at: 'bin/sub/c.mjs:1', dynamic: false }]);
});

test('layerOf: folder -> layer', () => {
  const table = [
    ['bin/cmd/x.mjs', 'cmd'], ['bin/feature/x.mjs', 'feature'], ['bin/entity/x.mjs', 'entity'],
    ['bin/infra/x.mjs', 'infra'], ['bin/source/x.mjs', 'source'],
    ['bin/bank.mjs', 'entry'], ['bin/registry.mjs', 'entry'],
    ['bin/paths.mjs', 'unplaced'], ['bin/testkit.mjs', null], ['bin/x.test.mjs', null],
    ['adapters/pi/bank.ts', null], ['docs/map.md', null],
  ];
  for (const [p, layer] of table) assert.equal(layerOf(p), layer, p);
});

test('report: non-strict warns, strict throws, empty is silent', () => {
  const msgs = [], t = { diagnostic: m => msgs.push(m) };
  report(t, 'demo', [], true);
  assert.equal(msgs.length, 0);
  assert.doesNotThrow(() => report(t, 'demo', ['bin/a.mjs:1: bad'], false));
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /^structure\[demo\]: 1 violation\(s\) - migration checklist\nbin\/a\.mjs:1: bad$/);
  assert.throws(() => report(t, 'demo', ['bin/a.mjs:1: bad'], true), /structure\[demo\]: 1 violation\(s\)/);
});

test('loadBinFiles: real repo bin/ sources', () => {
  const files = loadBinFiles();
  assert.ok(files.size > 10, `expected >10 files, got ${files.size}`);
  assert.ok(files.has('bin/bank.mjs'));
  assert.ok(![...files.keys()].some(p => p.endsWith('.test.mjs') || p.endsWith('testkit.mjs')));
});
