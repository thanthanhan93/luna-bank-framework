import test from 'node:test';
import assert from 'node:assert/strict';
import {
  affectedCurateRoles,
  checkCurateSliceValues,
  checkKeysInOwners,
  compareBankCheckWarns,
  extractCitedKeys,
  extractPointers,
  findOldWording,
  resolvePointer,
  runStatic,
} from './static.mjs';

test('extractCitedKeys extracts env/constant, config paths, and dotted config keys', () => {
  const text = 'Use MEMORY_BANK, config/defaults.json, and timeouts.git_ms with BANK_GIT_TIMEOUT_MS.';
  assert.deepEqual(
    extractCitedKeys(text),
    ['MEMORY_BANK', 'config/defaults.json', 'timeouts.git_ms', 'BANK_GIT_TIMEOUT_MS'],
  );
});

test('checkKeysInOwners reports missing keys with owner + key and no line numbers', () => {
  const defaultsJson = {
    timeouts: {
      git_ms: { default: 2000, env: 'BANK_GIT_TIMEOUT_MS' },
    },
  };
  const missing = checkKeysInOwners(
    ['timeouts.git_ms', 'BANK_GIT_TIMEOUT_MS', 'timeouts.missing_ms', 'config/nonexistent.json'],
    { repoRoot: process.cwd(), defaultsJson, ownerFiles: [] },
  );
  assert.deepEqual(missing, [
    { owner: 'config/defaults.json', key: 'timeouts.missing_ms' },
    { owner: 'config/nonexistent.json', key: 'config/nonexistent.json' },
  ]);
});

test('compareBankCheckWarns detects newly introduced warn lines', () => {
  const oldOut = 'warn: existing\nok';
  const newOut = 'warn: existing\nwarn: brand new\nok';
  assert.deepEqual(compareBankCheckWarns(newOut, oldOut), ['warn: brand new']);
});

test('extractPointers and resolvePointer validate real repo files and headings', () => {
  const ptrs = extractPointers('See `docs/policies/prompt-standards.md#Testing prompt changes` and `docs/policies/nope.md`.');
  assert.deepEqual(ptrs, ['docs/policies/prompt-standards.md#Testing prompt changes', 'docs/policies/nope.md']);
  assert.equal(resolvePointer(ptrs[0], { repoRoot: process.cwd() }).ok, true);
  assert.equal(resolvePointer(ptrs[1], { repoRoot: process.cwd() }).ok, false);
});

test('findOldWording finds remaining occurrences by file without line numbers', () => {
  const hits = findOldWording(['old phrase'], {
    'prompts/a.md': 'contains old phrase here',
    'prompts/b.md': 'clean text',
  });
  assert.deepEqual(hits, [{ file: 'prompts/a.md', term: 'old phrase' }]);
});

test('affectedCurateRoles maps changed curate files to roles', () => {
  assert.deepEqual(affectedCurateRoles(['prompts/protocol/log.md']), ['extractor']);
});

test('checkCurateSliceValues fails when cited number or key is absent from sliceOut', () => {
  const changed = ['1. Keep at most 42 items and check BANK_CTX_WARN_TOKENS.'];
  assert.deepEqual(checkCurateSliceValues('extractor', changed, 'Keep at most 42 items and check BANK_CTX_WARN_TOKENS.'), []);
  assert.deepEqual(
    checkCurateSliceValues('extractor', changed, 'Keep at most 42 items.'),
    ['context agent extractor slice missing cited value: BANK_CTX_WARN_TOKENS'],
  );
  assert.deepEqual(
    checkCurateSliceValues('extractor', changed, 'check BANK_CTX_WARN_TOKENS'),
    ['context agent extractor slice missing cited value: 42'],
  );
});

test('runStatic --dry succeeds without running checks or claude', () => {
  const res = runStatic({ dry: true });
  assert.equal(res.ok, true);
});
