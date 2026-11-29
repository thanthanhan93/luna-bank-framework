import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../bin/testkit.mjs';

const REPORTER = new URL('./test-reporter.mjs', import.meta.url).pathname;

function cleanEnv(extra = {}) {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

test('test-reporter: prints dots, per-file time sorted slowest first, and total on pass', () => {
  const d = tmp('rep-pass-');
  const fast = join(d, 'fast.test.mjs');
  const slow = join(d, 'slow.test.mjs');
  writeFileSync(fast, "import { test } from 'node:test'; test('fast', () => {});\n");
  writeFileSync(slow, "import { test } from 'node:test'; test('slow', async () => { await new Promise(r => setTimeout(r, 40)); });\n");
  const r = spawnSync('node', ['--test', `--test-reporter=${REPORTER}`, fast, slow], {
    encoding: 'utf8',
    env: cleanEnv({ BANK_TEST_REPORTER_TOP_FILES: '15' }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\.\./);
  assert.match(r.stdout, /\d+ms\s+.*slow\.test\.mjs/);
  assert.match(r.stdout, /\d+ms\s+.*fast\.test\.mjs/);
  assert.ok(r.stdout.indexOf('slow.test.mjs') < r.stdout.indexOf('fast.test.mjs'), 'slowest file must appear first');
  assert.match(r.stdout, /Total:.*\d+ms.*2 files/);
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
