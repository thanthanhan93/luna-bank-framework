import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_KINDS, testKindOf } from './test-kind.mjs';

test('testKindOf: a missing file is removed, process signals beat folder signals, folder beats unit', () => {
  assert.deepEqual(TEST_KINDS, ['process', 'folder', 'unit', 'removed']);
  assert.equal(testKindOf(null), 'removed');
  assert.equal(testKindOf("const p = spawnSync(process.execPath, ['bin/bank.mjs']);"), 'process');
  assert.equal(testKindOf("run(['ui', '--bg']);"), 'process', 'a whole --bg argument starts a detached child');
  assert.equal(testKindOf("const fx = 'spawn(x) --bg';"), 'unit', '--bg inside a longer literal is fixture text');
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

test('testKindOf: harness entry points spawn real processes', () => {
  assert.equal(testKindOf("const h = createHarness({ tmp, mkrepo, mkput, spawnBank });"), 'process');
  assert.equal(testKindOf("await withMode('real', async () => {});"), 'process');
  assert.equal(testKindOf("const r = spawnReal(bank, cwd, ['x']);"), 'process');
});

test('testKindOf: signals inside string literals and comments are ignored, real calls beside them still count', () => {
  assert.equal(testKindOf("const fx = 'spawn(x) --bg';\nconst t = `spawn(\n)`;\n// spawn(y)\n/* fork(z) */\nexecFileSync('git', ['status']);"), 'unit');
  assert.equal(testKindOf("const url = 'http://x';\nspawn(cmd, ['--bg']);"), 'process');
});
