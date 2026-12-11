import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { g, tmp } from './testkit.mjs';

test('testkit: clears ambient CLAUDE_CONFIG_DIR on import so tests do not read the host profile', () => {
  const url = new URL('./testkit.mjs', import.meta.url).href;
  const out = join(tmp('testkit-env-'), 'val.json');
  const code = `import { writeFileSync } from 'node:fs'; await import(${JSON.stringify(url)}); writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.env.CLAUDE_CONFIG_DIR ?? null));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, CLAUDE_CONFIG_DIR: '/sentinel/claude-config' },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')), null);
});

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
