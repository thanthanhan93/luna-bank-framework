import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../bin/testkit.mjs';

const REPORTER = new URL('./test-results-reporter.mjs', import.meta.url).pathname;

function cleanEnv() {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function runReporter(files, cwd) {
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, ...files], {
    cwd,
    encoding: 'utf8',
    env: cleanEnv(),
  });
  const lines = r.stdout.trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  return { status: r.status, lines, stderr: r.stderr };
}

test('test-results-reporter: emits one JSON line per leaf test for pass, fail, and nested suites', () => {
  const d = tmp('trr-basic-');
  const f1 = join(d, 'sample.test.mjs');
  writeFileSync(f1, `
import { test, describe, it } from 'node:test';
import assert from 'node:assert/strict';
test('leaf pass', () => {});
test('leaf fail', () => { assert.equal(1, 2); });
describe('outer suite', () => {
  it('nested pass', () => {});
  it('nested fail', () => { assert.equal(3, 4); });
});
`);
  const { status, lines } = runReporter([f1], d);
  assert.equal(status, 1);
  assert.equal(lines.length, 4);
  assert.deepEqual(lines.map(l => ({ file: l.file, name: l.name, ok: l.ok })), [
    { file: 'sample.test.mjs', name: 'leaf pass', ok: true },
    { file: 'sample.test.mjs', name: 'leaf fail', ok: false },
    { file: 'sample.test.mjs', name: 'nested pass', ok: true },
    { file: 'sample.test.mjs', name: 'nested fail', ok: false },
  ]);
  for (const l of lines) assert.equal(typeof l.ms, 'number');
});

test('test-results-reporter: skips parent test wrapper when t.test subtests are used', () => {
  const d = tmp('trr-sub-');
  const f1 = join(d, 'sub.test.mjs');
  writeFileSync(f1, `
import { test } from 'node:test';
test('parent', async (t) => {
  await t.test('child one', () => {});
  await t.test('child two', () => {});
});
`);
  const { status, lines } = runReporter([f1], d);
  assert.equal(status, 0);
  assert.deepEqual(lines.map(l => ({ name: l.name, ok: l.ok })), [
    { name: 'child one', ok: true },
    { name: 'child two', ok: true },
  ]);
});

test('test-results-reporter: emits one failed entry named by file on file-level crash', () => {
  const d = tmp('trr-crash-');
  const crash = join(d, 'crash.test.mjs');
  writeFileSync(crash, "throw new Error('top level boom');\n");
  const { status, lines } = runReporter([crash], d);
  assert.equal(status, 1);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].file, 'crash.test.mjs');
  assert.equal(lines[0].name, 'crash.test.mjs');
  assert.equal(lines[0].ok, false);
  assert.equal(typeof lines[0].ms, 'number');
});
