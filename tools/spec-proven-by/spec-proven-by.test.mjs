import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSpecCitations } from './spec-proven-by.mjs';

function fixture(spec) {
  const root = mkdtempSync(join(tmpdir(), 'spec-proven-by-'));
  mkdirSync(join(root, 'docs/spec'), { recursive: true });
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin/a.test.mjs'), "test('alpha works', () => {});\ntest(`beta ${x} runs`, () => {});\nT('gamma it\\'s ok', () => {});\n");
  writeFileSync(join(root, 'docs/spec/s.md'), spec);
  return root;
}

test('valid citations pass: plain, template-title wildcard, escaped quote and markdown escapes', () => {
  const root = fixture('| a | test: bin/a.test.mjs "alpha works", "beta one runs", "gamma it\'s ok" |\n');
  try { assert.deepEqual(checkSpecCitations(join(root, 'docs/spec'), root), []); } finally { rmSync(root, { recursive: true }); }
});

test('reports a missing file and a missing title, each with spec file:line', () => {
  const root = fixture('x\n| a | test: bin/gone.test.mjs "alpha works" |\n| b | test: bin/a.test.mjs "alpha works"; bin/a.test.mjs "nope" |\n');
  try {
    const out = checkSpecCitations(join(root, 'docs/spec'), root);
    assert.equal(out.length, 2);
    assert.match(out[0], /^docs\/spec\/s\.md:2 missing file bin\/gone\.test\.mjs$/);
    assert.match(out[1], /^docs\/spec\/s\.md:3 title not in bin\/a\.test\.mjs: "nope"$/);
  } finally { rmSync(root, { recursive: true }); }
});
