import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  affectedCurateRoles,
  changedPromptFiles,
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

test('extractCitedKeys skips a config/ match inside a home path (~/.config/...)', () => {
  const text = 'Read `~/.config/luna-bank/framework/prompts/commands/dispatcher/SKILL.md` and run its steps.';
  assert.deepEqual(extractCitedKeys(text), []);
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

test('affectedCurateRoles maps changed curate files and curate-<role>.md agent files to roles', () => {
  assert.deepEqual(affectedCurateRoles(['prompts/protocol/log.md']), ['extractor']);
  assert.deepEqual(
    affectedCurateRoles(['prompts/commands/curate/agents/curate-writer.md']),
    ['writer'],
  );
});

test('checkCurateSliceValues fails when cited number or key in changed sliced lines is absent from sliceOut', () => {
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

test('step 5 scopes protocol checks to changed lines inside sliced headings only', () => {
  const protocolDoc = [
    '# Sample protocol',
    '## Unsliced heading',
    'Limit unsliced section to 999 items.',
    '## Failures',
    'Existing sliced line with 12 items.',
    'Added sliced line with 77 items.',
  ].join('\n');
  const sliceOut = '## Failures\nExisting sliced line with 12 items.';

  assert.deepEqual(
    checkCurateSliceValues(
      'extractor',
      [{ file: 'prompts/protocol/log.md', content: protocolDoc, changedLines: new Set() }],
      sliceOut,
    ),
    [],
  );

  assert.deepEqual(
    checkCurateSliceValues(
      'extractor',
      [{ file: 'prompts/protocol/log.md', content: protocolDoc, changedLines: new Set([3, 6]) }],
      sliceOut,
    ),
    ['context agent extractor slice missing cited value: 77'],
  );

  assert.deepEqual(
    checkCurateSliceValues(
      'drafter',
      [{
        file: 'prompts/commands/curate/agents/curate-drafter.md',
        content: 'Last 90 days of decisions.\nCap summary at 80 chars.',
        changedLines: new Set([1]),
      }],
      sliceOut,
    ),
    [],
  );
});

test('runStatic --dry succeeds without running checks or claude', () => {
  const res = runStatic({ dry: true });
  assert.equal(res.ok, true);
});

test('changedPromptFiles ignores non-markdown scripts and symlinks under prompts/', () => {
  const repo = mkdtempSync(join(tmpdir(), 'static-prompts-test-'));
  try {
    const git = (args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
    git(['init', '-b', 'main']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Test']);
    writeFileSync(join(repo, 'README.md'), 'base\n');
    git(['add', 'README.md']);
    git(['commit', '-m', 'base']);
    git(['branch', 'origin/main']);

    mkdirSync(join(repo, 'tools'), { recursive: true });
    writeFileSync(join(repo, 'tools', 'helper.mjs'), 'export const BUNDLE_ID = "x";\n');
    mkdirSync(join(repo, 'prompts', 'skills', 'demo', 'scripts'), { recursive: true });
    writeFileSync(join(repo, 'prompts', 'skills', 'demo', 'SKILL.md'), '# Demo\n');
    symlinkSync('../../../../tools/helper.mjs', join(repo, 'prompts', 'skills', 'demo', 'scripts', 'helper.mjs'));
    git(['add', '.']);
    git(['commit', '-m', 'add skill and script symlink']);

    assert.deepEqual(changedPromptFiles(repo, 'origin/main'), ['prompts/skills/demo/SKILL.md']);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
