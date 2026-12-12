import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_KINDS, testKindOf } from './test-kind.mjs';

test('testKindOf: a missing file is removed, process signals beat folder signals, folder beats unit', () => {
  assert.deepEqual(TEST_KINDS, ['process', 'folder', 'unit', 'removed']);
  assert.equal(testKindOf(null), 'removed');
  assert.equal(testKindOf("const p = spawnSync(process.execPath, ['bin/bank.mjs']);"), 'process');
  assert.equal(testKindOf("run(['ui', '--bg']);"), 'process');
  assert.equal(testKindOf("const b = mkbank();\nconst c = spawn('x');"), 'process', 'process wins over folder');
  assert.equal(testKindOf("const dir = mkdtempSync(join(tmpdir(), 'x-'));"), 'folder');
  assert.equal(testKindOf("const b = prepBank();"), 'folder');
  assert.equal(testKindOf("const d = tmp('x-');"), 'folder');
  assert.equal(testKindOf("assert.equal(add(1, 2), 3);"), 'unit');
});

test('testKindOf: a testkit or child_process import alone does not make a process or folder test', () => {
  assert.equal(testKindOf("import { mkbank } from './testkit.mjs';\nassert.ok(true);"), 'unit');
  assert.equal(testKindOf("import { execFileSync } from 'node:child_process';\nassert.ok(true);"), 'unit');
});
