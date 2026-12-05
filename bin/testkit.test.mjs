import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { g, tmp } from './testkit.mjs';

test('g: disables background maintenance and gc during git commits', () => {
  const root = tmp('testkit-git-');
  const repo = join(root, 'repo');
  const trace = join(root, 'git-trace.log');
  mkdirSync(repo);
  const prevTrace = process.env.GIT_TRACE;
  process.env.GIT_TRACE = trace;
  try {
    g(repo, 'init', '-q');
    g(repo, 'commit', '-q', '--allow-empty', '-m', 'i');
  } finally {
    if (prevTrace === undefined) delete process.env.GIT_TRACE;
    else process.env.GIT_TRACE = prevTrace;
  }
  const log = readFileSync(trace, 'utf8');
  assert.doesNotMatch(log, /\bgit maintenance\b/);
  assert.doesNotMatch(log, /\bgit gc\b/);
});
