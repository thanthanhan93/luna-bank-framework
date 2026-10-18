import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.md', 'docs/overview/*.html'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(f => f && !/^(docs\/reports|\.worktrees|node_modules)\/|\/node_modules\//.test(f));

// ponytail: anchors not checked (only the file); upgrade: compare heading slugs if an anchor link breaks.
test('relative links in *.md and docs/overview/*.html resolve to existing files', () => {
  const bad = [];
  for (const f of files) readFileSync(resolve(root, f), 'utf8').split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/\]\(([^)\s]+)\)|\b(?:href|src)="([^"]*)"/g)) {
      const url = (m[1] ?? m[2]).split(/[?#]/)[0];
      if (url && !/^(https?:|mailto:)/.test(url) && !url.includes('$') && !existsSync(resolve(root, dirname(f), url))) bad.push(`${f}:${i + 1} -> ${url}`);
    }
  });
  assert.deepEqual(bad, []);
});
