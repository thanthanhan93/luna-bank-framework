import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../bin/testkit.mjs';
import testReporter from './test-reporter.mjs';

const REPORTER = new URL('./test-reporter.mjs', import.meta.url).pathname;

function cleanEnv(extra = {}) {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

test('test-reporter: prints dots, per-file time sorted slowest first, and total on pass', () => {
  const d = tmp('rep-pass-');
  const first = join(d, 'first.test.mjs');
  const second = join(d, 'second.test.mjs');
  writeFileSync(first, "import { test } from 'node:test'; test('first', () => {});\n");
  writeFileSync(second, "import { test } from 'node:test'; test('second', () => {});\n");
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, first, second], {
    encoding: 'utf8',
    env: cleanEnv({ BANK_TEST_REPORTER_TOP_FILES: '15' }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\.\./);
  assert.match(r.stdout, /\d+ms\s+.*first\.test\.mjs/);
  assert.match(r.stdout, /\d+ms\s+.*second\.test\.mjs/);
  const timings = [...r.stdout.matchAll(/^\s+(\d+)ms\s+.*\.test\.mjs/gm)].map(m => Number(m[1]));
  assert.equal(timings.length, 2);
  assert.ok(timings[0] >= timings[1], 'file timings must be sorted slowest first');
  assert.match(r.stdout, /Total:.*\d+ms.*2 files/);
});

test('test-reporter: sorts per-file timings slowest first deterministically', async () => {
  const events = [
    { type: 'test:pass', data: { nesting: 1, name: 'fast', file: '/tmp/fast.test.mjs', details: { duration_ms: 12 } } },
    { type: 'test:complete', data: { nesting: 0, name: '/tmp/fast.test.mjs', file: '/tmp/fast.test.mjs', details: { duration_ms: 12 } } },
    { type: 'test:pass', data: { nesting: 1, name: 'mid', file: '/tmp/mid.test.mjs', details: { duration_ms: 80 } } },
    { type: 'test:complete', data: { nesting: 0, name: '/tmp/mid.test.mjs', file: '/tmp/mid.test.mjs', details: { duration_ms: 80 } } },
    { type: 'test:pass', data: { nesting: 1, name: 'slow', file: '/tmp/slow.test.mjs', details: { duration_ms: 250 } } },
    { type: 'test:complete', data: { nesting: 0, name: '/tmp/slow.test.mjs', file: '/tmp/slow.test.mjs', details: { duration_ms: 250 } } },
  ];
  async function* stream() {
    for (const ev of events) yield ev;
  }
  let out = '';
  for await (const chunk of testReporter(stream())) out += chunk;
  assert.match(out, /\.\.\./);
  assert.ok(out.indexOf('slow.test.mjs') < out.indexOf('mid.test.mjs'), 'slowest file must appear before mid');
  assert.ok(out.indexOf('mid.test.mjs') < out.indexOf('fast.test.mjs'), 'mid file must appear before fast');
  assert.match(out, /250ms\s+.*slow\.test\.mjs/);
  assert.match(out, /80ms\s+.*mid\.test\.mjs/);
  assert.match(out, /12ms\s+.*fast\.test\.mjs/);
  assert.match(out, /Total: 342ms \(3 files\)/);
});

test('test-reporter: prints Failed tests with name + assertion error and exits 1 on fail', () => {
  const d = tmp('rep-fail-');
  const bad = join(d, 'bad.test.mjs');
  writeFileSync(bad, "import { test } from 'node:test'; import assert from 'node:assert/strict'; test('boom test', () => assert.equal(1, 2));\n");
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, bad], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Failed tests:/);
  assert.match(r.stdout, /boom test/);
  assert.match(r.stdout, /1.*2|strictEqual/);
  assert.match(r.stdout, /\d+ms\s+.*bad\.test\.mjs/);
});

test('test-reporter: respects BANK_TEST_REPORTER_TOP_FILES cap', () => {
  const d = tmp('rep-cap-');
  const files = ['a.test.mjs', 'b.test.mjs', 'c.test.mjs'].map(n => {
    const p = join(d, n);
    writeFileSync(p, `import { test } from 'node:test'; test('${n}', () => {});\n`);
    return p;
  });
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, ...files], {
    encoding: 'utf8',
    env: cleanEnv({ BANK_TEST_REPORTER_TOP_FILES: '2' }),
  });
  assert.equal(r.status, 0, r.stderr);
  const fileLines = r.stdout.split('\n').filter(l => /\.test\.mjs\b/.test(l));
  assert.equal(fileLines.length, 2);
  assert.match(r.stdout, /Total:.*\d+ms.*3 files/);
});

test('test-reporter: reports file-level module-load crash under Failed tests with file path and error', () => {
  const d = tmp('rep-crash-');
  const crash = join(d, 'crash.test.mjs');
  writeFileSync(crash, "throw new Error('import boom');\n");
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, crash], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Failed tests:/);
  assert.match(r.stdout, /crash\.test\.mjs/);
  assert.match(r.stdout, /import boom/);
});

test('test-reporter: does not print duplicate subtest failed lines for suite whose children already failed', () => {
  const d = tmp('rep-suite-');
  const suite = join(d, 'suite.test.mjs');
  writeFileSync(suite, "import { describe, it } from 'node:test'; import assert from 'node:assert/strict'; describe('outer suite', () => { it('inner fail', () => assert.equal(1, 2)); });\n");
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, suite], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /inner fail/);
  assert.doesNotMatch(r.stdout, /subtest failed/);
});

test('test-reporter: prints diagnostic cause for post-run async failure', () => {
  const d = tmp('rep-async-');
  const asyncFail = join(d, 'async-fail.test.mjs');
  writeFileSync(asyncFail, "import { test } from 'node:test'; test('passes then throws async', () => { setTimeout(() => { throw new Error('post-run timer boom'); }, 10); });\n");
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, asyncFail], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Failed tests:/);
  assert.match(r.stdout, /async-fail\.test\.mjs/);
  assert.match(r.stdout, /post-run timer boom/);
});

test('test-reporter: a crashing file does not hide the timings of passing files', () => {
  const d = tmp('rep-crash-timing-');
  const crash = join(d, 'crash.test.mjs');
  const ok = join(d, 'ok.test.mjs');
  writeFileSync(crash, "throw new Error('boom');\n");
  writeFileSync(ok, "import { test } from 'node:test'; test('ok', () => {});\n");
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, crash, ok], {
    encoding: 'utf8',
    env: cleanEnv({ BANK_TEST_REPORTER_TOP_FILES: '15' }),
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\d+ms\s+.*crash\.test\.mjs/);
  assert.match(r.stdout, /\d+ms\s+.*ok\.test\.mjs/);
  assert.match(r.stdout, /Total:.*2 files/);
});

test('test-reporter: dots count leaf tests only, not a parent that has subtests', () => {
  const d = tmp('rep-nested-');
  const nest = join(d, 'nest.test.mjs');
  writeFileSync(nest, "import test from 'node:test'; test('parent', async (t) => { await t.test('c1', () => {}); await t.test('c2', () => {}); });\n");
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, nest], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^\.\.\n/);
});
