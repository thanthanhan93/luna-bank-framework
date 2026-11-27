import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_ROOTS, parseImports, buildImportGraph, selectTests } from './test-select.mjs';

test('parseImports extracts relative static and dynamic ESM specifiers', () => {
  const src = [
    "import { x } from './a.mjs';",
    "import './b.mjs';",
    "const m = await import('../sub/c.mjs');",
    "import fs from 'node:fs';",
  ].join('\n');
  assert.deepEqual(parseImports(src), ['./a.mjs', './b.mjs', '../sub/c.mjs']);
});

test('selectTests: changed test file maps to itself', () => {
  const graph = buildImportGraph(new Map([
    ['bin/a.test.mjs', "import { x } from './a.mjs';\n"],
    ['bin/a.mjs', 'export const x = 1;\n'],
  ]));
  const res = selectTests(['bin/a.test.mjs'], graph, ['bin/a.test.mjs']);
  assert.equal(res.full, false);
  assert.deepEqual(res.files, ['bin/a.test.mjs']);
});

test('selectTests: changed .mjs maps to every test file whose transitive import graph reaches it', () => {
  const graph = buildImportGraph(new Map([
    ['bin/a.test.mjs', "import { x } from './a.mjs';\n"],
    ['bin/b.test.mjs', "import { y } from './b.mjs';\n"],
    ['bin/a.mjs', "import { c } from './c.mjs';\n"],
    ['bin/b.mjs', 'export const y = 1;\n'],
    ['bin/c.mjs', 'export const c = 1;\n'],
  ]));
  const res = selectTests(['bin/c.mjs'], graph, ['bin/a.test.mjs', 'bin/b.test.mjs']);
  assert.equal(res.full, false);
  assert.deepEqual(res.files, ['bin/a.test.mjs']);
});

test('selectTests: changed non-code file triggers full suite fallback', () => {
  const graph = buildImportGraph(new Map([['bin/a.test.mjs', '']]));
  const res = selectTests(['config/defaults.json'], graph, ['bin/a.test.mjs']);
  assert.equal(res.full, true);
  assert.match(res.fullReason, /config\/defaults\.json/);
});

test('selectTests: docs-only changes select nothing and do not trigger full suite', () => {
  const files = new Map([['bin/a.test.mjs', '']]);
  const graph = buildImportGraph(files);
  const res = selectTests(['README.md', 'docs/notes.md'], graph, ['bin/a.test.mjs'], files);
  assert.equal(res.full, false);
  assert.equal(res.docsOnly, true);
  assert.deepEqual(res.files, []);
});

test('selectTests: changed .md mentioned by a test selects that test; non-doc non-code falls back to full', () => {
  const files = new Map([
    ['bin/map.test.mjs', "const p = 'docs/map.md';\n"],
    ['bin/a.test.mjs', "const cfg = 'config/defaults.json';\n"],
    ['bin/other.test.mjs', ''],
  ]);
  const graph = buildImportGraph(files);
  const testFiles = ['bin/a.test.mjs', 'bin/map.test.mjs', 'bin/other.test.mjs'];

  const docRes = selectTests(['docs/map.md'], graph, testFiles, files);
  assert.equal(docRes.full, false);
  assert.equal(docRes.docsOnly, false);
  assert.deepEqual(docRes.files, ['bin/map.test.mjs']);

  const jsonRes = selectTests(['config/defaults.json'], graph, testFiles, files);
  assert.equal(jsonRes.full, true);
  assert.equal(jsonRes.docsOnly, false);
  assert.match(jsonRes.fullReason, /config\/defaults\.json/);
});

test('TEST_ROOTS includes guards and selectTests maps guard check changes to guard tests', () => {
  assert.ok(TEST_ROOTS.includes('guards'));
  const files = new Map([
    ['guards/global/demo/demo.test.mjs', "import check from './check.mjs';\n"],
    ['guards/global/demo/check.mjs', 'export default () => ({ fire: false });\n'],
  ]);
  const res = selectTests(['guards/global/demo/check.mjs'], buildImportGraph(files), ['guards/global/demo/demo.test.mjs'], files);
  assert.equal(res.full, false);
  assert.deepEqual(res.files, ['guards/global/demo/demo.test.mjs']);
});
