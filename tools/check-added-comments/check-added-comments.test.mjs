import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, g } from '../../bin/testkit.mjs';

const SCRIPT = new URL('./check-added-comments.mjs', import.meta.url).pathname;
const runCheck = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });

function initRepo(files = {}) {
  const dir = tmp('chk-comments-');
  g(dir, 'init', '-q', '-b', 'main');
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  g(dir, 'add', '-A');
  g(dir, 'commit', '-q', '--allow-empty', '-m', 'base');
  g(dir, 'checkout', '-q', '-b', 'feat');
  return dir;
}

function commitFiles(dir, files, msg = 'feat') {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  g(dir, 'add', '-A');
  g(dir, 'commit', '-q', '-m', msg);
}

test('check-added-comments: no arg or empty/origin-slash base ref is a no-op with exit 0', () => {
  const dir = initRepo();
  for (const args of [[], [''], ['origin/']]) {
    const r = runCheck(dir, ...args);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim().split('\n').length, 1);
  }
});

test('check-added-comments: allowlist forms pass', () => {
  const dir = initRepo({
    'bin/existing.mjs': 'export const a = 1;\n',
  });
  commitFiles(dir, {
    'bin/new-mod.mjs': [
      '// Role: new module. Used by: tests.',
      '/** Doc summary.',
      ' * Continuation line.',
      ' */',
      'export function ok() {',
      '  // https://example.com/spec',
      '  // issue #123',
      '  // source: docs/policies/coding-standards.md',
      '  // prettier-ignore',
      '  // eslint-disable-next-line no-unused-vars',
      '  const x = 1;',
      '  return x;',
      '}',
      '',
    ].join('\n'),
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('check-added-comments: narration, trailing, block, and commented-out code fail with path:line:', () => {
  const dir = initRepo({
    'bin/a.mjs': 'export const a = 1;\n',
  });
  commitFiles(dir, {
    'bin/a.mjs': [
      'export const a = 1;',
      '// narration comment',
      'export const b = 2; // trailing comment',
      '// const dead = 3;',
      '/* block narration */',
      '',
    ].join('\n'),
    'tools/run.sh': [
      '#!/usr/bin/env bash',
      '# shell narration',
      'echo ok',
      '',
    ].join('\n'),
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^bin\/a\.mjs:2: \/\/ narration comment$/m);
  assert.match(r.stdout, /^bin\/a\.mjs:3: export const b = 2; \/\/ trailing comment$/m);
  assert.match(r.stdout, /^bin\/a\.mjs:4: \/\/ const dead = 3;$/m);
  assert.match(r.stdout, /^bin\/a\.mjs:5: \/\* block narration \*\/$/m);
  assert.match(r.stdout, /^tools\/run\.sh:2: # shell narration$/m);
});

test('check-added-comments: shebangs, strings, URLs, regex literals, and markdown pass', () => {
  const dir = initRepo();
  commitFiles(dir, {
    'tools/cli.mjs': [
      '#!/usr/bin/env node',
      '// Tool: cli. Used by: tests.',
      'export const url = "https://example.com/a//b";',
      'export const hash = "# not a comment";',
      'export const re = /https?:\\/\\/[^/]+/;',
      '',
    ].join('\n'),
    'tools/script.sh': [
      '#!/usr/bin/env bash',
      'echo "# not a comment"',
      'x="a # b"',
      '',
    ].join('\n'),
    'guards/global/g/GUARD.md': [
      '# Markdown heading',
      '',
    ].join('\n'),
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('check-added-comments: deleted, moved, and existing comments never fail', () => {
  const dir = initRepo({
    'bin/a.mjs': [
      '// existing narration',
      '// deleted narration',
      '// moved narration',
      'export const x = 1;',
      '',
    ].join('\n'),
    'bin/b.mjs': 'export const y = 2;\n',
  });
  commitFiles(dir, {
    'bin/a.mjs': [
      '// existing narration',
      'export const x = 10;',
      '',
    ].join('\n'),
    'bin/b.mjs': [
      '// moved narration',
      'export const y = 2;',
      '',
    ].join('\n'),
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('check-added-comments: ignores files outside scoped directories', () => {
  const dir = initRepo();
  commitFiles(dir, {
    'other/unscoped.mjs': '// narration outside scope\n',
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('check-added-comments: edited line-1 and shebang line-2 role comments on existing files pass', () => {
  const dir = initRepo({
    'bin/mod.mjs': '// Role: old. Used by: tests.\nexport const a = 1;\n',
    'tools/bin.mjs': '#!/usr/bin/env node\n// Tool: old. Used by: tests.\nexport const b = 1;\n',
  });
  commitFiles(dir, {
    'bin/mod.mjs': '// Role: updated. Used by: tests.\nexport const a = 1;\n',
    'tools/bin.mjs': '#!/usr/bin/env node\n// Tool: updated. Used by: tests.\nexport const b = 1;\n',
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('check-added-comments: empty /**/ does not suppress the next added line', () => {
  const dir = initRepo({
    'bin/a.mjs': 'export const a = 1;\n',
  });
  commitFiles(dir, {
    'bin/a.mjs': '/**/\n// narration after empty doc\nexport const a = 1;\n',
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^bin\/a\.mjs:2: \/\/ narration after empty doc$/m);
});
