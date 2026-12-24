import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as registry from '../../bin/registry.mjs';
import { g, tmp } from '../../bin/testkit.mjs';
import {
  affectedCurateRoles,
  changedPromptFiles,
  checkCurateSliceValues,
  checkKeysInOwners,
  checkPrompts,
  compareBankCheckWarns,
  extractCitedKeys,
  extractPointers,
  findInvalid,
  findOldWording,
  resolvePointer,
} from './check-prompts.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = new URL('./check-prompts.mjs', import.meta.url).pathname;
const runCheck = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });

function initRepo(files = {}) {
  const dir = tmp('chk-prompts-');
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

function collectMarkdown(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectMarkdown(full, out);
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push({ path: full, text: readFileSync(full, 'utf8') });
  }
  return out;
}

test('extractCitedKeys extracts env/constant, config paths, and dotted config keys', () => {
  const text = 'Use MEMORY_BANK, config/defaults.json, and timeouts.git_ms with BANK_GIT_TIMEOUT_MS.';
  assert.deepEqual(
    extractCitedKeys(text),
    ['MEMORY_BANK', 'config/defaults.json', 'timeouts.git_ms', 'BANK_GIT_TIMEOUT_MS'],
  );
});

test('extractCitedKeys skips a config/ match inside a home path (~/.config/...)', () => {
  const text = 'Read `~/.config/luna-bank/framework/prompts/commands/lead/SKILL.md` and run its steps.';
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
    { repoRoot: ROOT, defaultsJson, ownerFiles: [] },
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

test('checkPrompts flags new bank check warnings vs old checkout and passes when unchanged', () => {
  const dir = initRepo({ 'prompts/a.md': '# A\n' });
  let removed = false;
  const makeOldCheckout = () => ({ path: '/fake/old', relPath: '', remove() { removed = true; } });
  const failRes = checkPrompts({
    repoRoot: dir,
    baseRef: 'main',
    runBankCheck: (p) => (p === dir ? 'warn: existing\nwarn: context session over limit\n' : 'warn: existing\n'),
    makeOldCheckout,
  });
  assert.equal(removed, true);
  assert.equal(failRes.ok, false);
  assert.deepEqual(failRes.findings, ['new bank check warning: warn: context session over limit']);

  const passRes = checkPrompts({
    repoRoot: dir,
    baseRef: 'main',
    runBankCheck: (p) => `warn: ~/.claude/CLAUDE.md: not a direct symlink to ${p}/prompts/global/CLAUDE.md\nwarn: existing\n`,
    makeOldCheckout,
  });
  assert.equal(passRes.ok, true);
  assert.deepEqual(passRes.findings, []);
});

test('extractPointers and resolvePointer validate real repo files and headings', () => {
  const ptrs = extractPointers('See `docs/policies/prompt-standards.md#Testing prompt changes` and `docs/policies/nope.md`.');
  assert.deepEqual(ptrs, ['docs/policies/prompt-standards.md#Testing prompt changes', 'docs/policies/nope.md']);
  assert.equal(resolvePointer(ptrs[0], { repoRoot: ROOT }).ok, true);
  assert.equal(resolvePointer(ptrs[1], { repoRoot: ROOT }).ok, false);
});

test('findOldWording finds remaining occurrences by file without line numbers', () => {
  const hits = findOldWording(['old phrase'], {
    'prompts/a.md': 'contains old phrase here',
    'prompts/b.md': 'clean text',
  });
  assert.deepEqual(hits, [{ file: 'prompts/a.md', term: 'old phrase' }]);
});

test('affectedCurateRoles maps changed curate files and curate-<role>.md agent files to roles', () => {
  assert.deepEqual(affectedCurateRoles(['prompts/commands/curate/references/log-sections.md']), ['extractor']);
  assert.deepEqual(
    affectedCurateRoles(['prompts/commands/curate/agents/curate-drafter.md']),
    ['drafter'],
  );
  assert.deepEqual(affectedCurateRoles(['prompts/commands/curate/agents/curate-writer.md']), [], 'writer role removed: its agent file maps to no role');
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

test('checkCurateSliceValues scopes protocol checks to changed lines inside sliced headings only', () => {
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
      [{ file: 'prompts/commands/curate/references/log-sections.md', content: protocolDoc, changedLines: new Set() }],
      sliceOut,
    ),
    [],
  );

  assert.deepEqual(
    checkCurateSliceValues(
      'extractor',
      [{ file: 'prompts/commands/curate/references/log-sections.md', content: protocolDoc, changedLines: new Set([3, 6]) }],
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

test('changedPromptFiles ignores non-markdown scripts and symlinks under prompts/', () => {
  const dir = initRepo({ 'README.md': 'base\n' });
  mkdirSync(join(dir, 'tools'), { recursive: true });
  writeFileSync(join(dir, 'tools', 'helper.mjs'), 'export const BUNDLE_ID = "x";\n');
  mkdirSync(join(dir, 'prompts', 'skills', 'demo', 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'prompts', 'skills', 'demo', 'SKILL.md'), '# Demo\n');
  symlinkSync('../../../../tools/helper.mjs', join(dir, 'prompts', 'skills', 'demo', 'scripts', 'helper.mjs'));
  g(dir, 'add', '.');
  g(dir, 'commit', '-q', '-m', 'add skill and script symlink');

  assert.deepEqual(changedPromptFiles(dir, 'main'), ['prompts/skills/demo/SKILL.md']);
});

test('findInvalid reports no invalid bank commands in prompts/', () => {
  const files = collectMarkdown(join(ROOT, 'prompts'));
  assert.ok(files.length > 0);
  assert.deepEqual(findInvalid(files, registry), []);
});

test('findInvalid flags unknown command and unknown subcommand in fixtures', () => {
  const findings = findInvalid([
    {
      path: 'fixture.md',
      text: 'Run node "${BANK_BIN}" frobnicate x\nAlso `bank backlog nosuchsub` here\n',
    },
  ], registry);
  assert.equal(findings.length, 2);
  assert.equal(findings[0].path, 'fixture.md');
  assert.equal(findings[0].line, 1);
  assert.match(findings[0].invocation, /frobnicate/);
  assert.equal(findings[1].path, 'fixture.md');
  assert.equal(findings[1].line, 2);
  assert.match(findings[1].invocation, /backlog nosuchsub/);
});

test('findInvalid accepts valid commands, descriptor-only subs, and non-subcommand args', () => {
  const findings = findInvalid([
    {
      path: 'valid.md',
      text: [
        'Use `bank curate drive` to run curate.',
        'Run node "${BANK_BIN}" backlog show <id>',
        'Search with `bank search foo` or `bank check`.',
        'Help: node "${BANK_BIN}" --help',
      ].join('\n'),
    },
  ], registry);
  assert.deepEqual(findings, []);
});

test('findInvalid ignores prose mentioning bank', () => {
  const findings = findInvalid([
    {
      path: 'prose.md',
      text: 'Read the bank rules and follow the bank and its conventions.\n',
    },
  ], registry);
  assert.deepEqual(findings, []);
});

test('check-prompts CLI: no arg or empty/origin-slash base ref is a no-op with exit 0', () => {
  const dir = initRepo();
  for (const args of [[], [''], ['origin/']]) {
    const r = runCheck(dir, ...args);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim().split('\n').length, 1);
  }
});

test('check-prompts CLI: --dry succeeds without failing on missing defaults.json', () => {
  const res = checkPrompts({ repoRoot: ROOT, baseRef: 'origin/main', dry: true });
  assert.equal(res.ok, true);
});

test('check-prompts CLI: fails on missing key, unresolved pointer, and invalid bank command in changed prompt', () => {
  const dir = initRepo({
    'config/defaults.json': JSON.stringify({ timeouts: { git_ms: { default: 2000, env: 'BANK_GIT_TIMEOUT_MS' } } }),
    'prompts/existing.md': '# Existing\n',
  });
  commitFiles(dir, {
    'prompts/existing.md': [
      '# Updated',
      'Bad key: timeouts.no_such_key',
      'Bad pointer: `docs/missing.md`',
      'Bad cmd: `bank frobnicate`',
      '',
    ].join('\n'),
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /timeouts\.no_such_key/);
  assert.match(r.stdout, /docs\/missing\.md/);
  assert.match(r.stdout, /frobnicate/);
});

test('check-prompts CLI: passes when changed prompt has valid key, pointer, and bank command', () => {
  const dir = initRepo({
    'config/defaults.json': JSON.stringify({ timeouts: { git_ms: { default: 2000, env: 'BANK_GIT_TIMEOUT_MS' } } }),
    'docs/real.md': '# Real\n## Section\n',
    'prompts/existing.md': '# Existing\n',
  });
  commitFiles(dir, {
    'prompts/existing.md': [
      '# Updated',
      'Good key: timeouts.git_ms and BANK_GIT_TIMEOUT_MS',
      'Good pointer: `docs/real.md#Section`',
      'Good cmd: `bank check`',
      '',
    ].join('\n'),
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('check-prompts CLI: ignores ellipsis placeholder pointers while real missing paths still fail', () => {
  const dir = initRepo({
    'config/defaults.json': JSON.stringify({ timeouts: { git_ms: { default: 2000, env: 'BANK_GIT_TIMEOUT_MS' } } }),
    'prompts/existing.md': '# Existing\n',
  });
  commitFiles(dir, {
    'prompts/existing.md': '# Updated\nPlaceholder: `prompts/...`\n',
  });
  const okRes = runCheck(dir, 'main');
  assert.equal(okRes.status, 0, `${okRes.stdout}\n${okRes.stderr}`);

  commitFiles(dir, {
    'prompts/existing.md': '# Updated\nPlaceholder: `prompts/...`\nMissing: `docs/missing.md`\n',
  });
  const failRes = runCheck(dir, 'main');
  assert.equal(failRes.status, 1);
  assert.match(failRes.stdout, /docs\/missing\.md/);
  assert.doesNotMatch(failRes.stdout, /prompts\/\.\.\./);
});

test('check-prompts CLI: flags a missing filename containing an ellipsis while ignoring an ellipsis path segment', () => {
  const dir = initRepo({ 'prompts/existing.md': '# Existing\n' });
  commitFiles(dir, {
    'prompts/existing.md': '# Updated\nPlaceholders: `prompts/...` and `docs/.../README.md`\nMissing: `docs/guide/orchestration...md`\n',
  });
  const r = runCheck(dir, 'main');
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.equal(r.stdout, 'prompts/existing.md: unresolved pointer docs/guide/orchestration...md (missing path)\n');
});

test('extractPointers covers tools/ and guards/ pointers', () => {
  assert.deepEqual(
    extractPointers('Run `tools/ask-gemini/ask-gemini.mjs`; see `guards/global/tool-cap-block/`.'),
    ['tools/ask-gemini/ask-gemini.mjs', 'guards/global/tool-cap-block/'],
  );
});

test('checkPrompts reports an old checkout bank check failure instead of swallowing it', () => {
  const dir = initRepo({ 'prompts/a.md': '# A\n' });
  const res = checkPrompts({
    repoRoot: dir,
    baseRef: 'main',
    runBankCheck: (p) => {
      if (p === dir) return 'warn: existing\n';
      throw new Error('old bin broke');
    },
    makeOldCheckout: () => ({ path: '/fake/old', relPath: '', remove() {} }),
  });
  assert.equal(res.ok, false);
  assert.ok(res.findings.some((f) => f.startsWith('old checkout bank check failed: old bin broke')));
});

test('checkPrompts reports an old checkout removal failure instead of swallowing it', () => {
  const dir = initRepo({ 'prompts/a.md': '# A\n' });
  const res = checkPrompts({
    repoRoot: dir,
    baseRef: 'main',
    runBankCheck: () => 'warn: existing\n',
    makeOldCheckout: () => ({
      path: '/fake/old',
      relPath: '.worktrees/fw-old-fake',
      remove() {
        throw new Error('worktree busy');
      },
    }),
  });
  assert.equal(res.ok, false);
  assert.ok(res.findings.some((f) => f === 'old checkout removal failed: worktree busy'));
});
