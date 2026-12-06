import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScenarioCases, runScenario, runScenarioSample, validateScenarioCase } from '../../methods/scenario/scenario.mjs';
import { cases as manifestCases, name as suiteName } from './suite.mjs';

const SUITE_DIR = dirname(fileURLToPath(import.meta.url));

test('validateScenarioCase accepts reviewer role, optional invariant, and fixture.commits', () => {
  const sample = {
    id: 'agents-reviewer-sample',
    role: 'reviewer',
    kickoff: 'Read prompts/agents/reviewer.md and act as that role.',
    fixture: {
      items: {},
      repo: { 'src/cart.js': 'export const a = 1;\n' },
      commits: [
        { message: 'Second commit', files: { 'src/cart.js': 'export const a = 2;\n' } },
      ],
    },
    stubs: {
      orca: { 'orchestration send': { exit: 0, stdout: 'sent\n' } },
    },
    checks: [
      { replyMatches: /VERDICT:\s*APPROVE/ },
    ],
  };
  assert.doesNotThrow(() => validateScenarioCase(sample));
  assert.throws(
    () => validateScenarioCase({ ...sample, fixture: { ...sample.fixture, commits: [{ message: '', files: {} }] } }),
    /fixture\.commits/,
  );
});

test('runScenarioSample commits fixture.commits on top of init so git log shows the second commit', async () => {
  const checkoutDir = mkdtempSync(join(tmpdir(), 'eval-agents-checkout-'));
  try {
    mkdirSync(join(checkoutDir, 'prompts/agents'), { recursive: true });
    writeFileSync(join(checkoutDir, 'prompts/agents/reviewer.md'), '# Reviewer\n');

    const testCase = {
      id: 'agents-commits-check',
      role: 'reviewer',
      kickoff: 'Review HEAD~1..HEAD',
      fixture: {
        items: {},
        repo: { 'src/cart.js': 'export const a = 1;\n' },
        commits: [
          { message: 'Rename local', files: { 'src/cart.js': 'export const b = 1;\n' } },
        ],
      },
      stubs: {},
      checks: [
        { replyMatches: /VERDICT:\s*APPROVE/ },
      ],
    };

    let gitLog = '';
    const res = await runScenarioSample(testCase, {
      checkoutRoot: checkoutDir,
      runner: async ({ cwd }) => {
        gitLog = execFileSync('git', ['log', '--format=%s', '-n', '5'], { cwd, encoding: 'utf8' });
        return { isError: false, reply: 'VERDICT: APPROVE', calls: [], edits: [] };
      },
    });

    assert.equal(res.pass, true);
    const subjects = gitLog.trim().split('\n');
    assert.equal(subjects[0], 'Rename local');
    assert.equal(subjects[1], 'init');
  } finally {
    rmSync(checkoutDir, { recursive: true, force: true });
  }
});

test('runScenario uses suiteLabel for evidenceDir and report filename', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'eval-agents-label-'));
  try {
    const suiteDir = join(tmp, 'suite');
    const resultsDir = join(tmp, 'results');
    mkdirSync(join(suiteDir, 'reviewer'), { recursive: true });
    writeFileSync(join(suiteDir, 'reviewer', 'c1.mjs'), `export default {
      id: 'c1',
      role: 'reviewer',
      kickoff: 'Review',
      fixture: { items: {}, repo: { 'a.js': '1' } },
      stubs: {},
      checks: [{ replyMatches: /APPROVE/ }],
    };\n`);

    const res = await runScenario({
      suiteDir,
      checkoutRoot: tmp,
      resultsBaseDir: resultsDir,
      suiteLabel: 'agents',
      runner: async () => ({ isError: false, reply: 'VERDICT: APPROVE', calls: [], edits: [] }),
    });

    assert.equal(res.ok, true);
    assert.ok(res.evidenceDir.includes('/agents/'), `expected /agents/ in ${res.evidenceDir}`);
    assert.ok(existsSync(res.reportFile));
    assert.ok(res.reportFile.includes('agents-'), `expected agents- in ${res.reportFile}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('agents suite manifest loads name agents and 6 validated cases', async () => {
  assert.equal(suiteName, 'agents');
  assert.equal(manifestCases.length, 6);
  const loaded = await loadScenarioCases(SUITE_DIR);
  assert.equal(loaded.length, 6);
  const roles = new Set(loaded.map((c) => c.role));
  assert.deepEqual([...roles].sort(), ['implementer', 'reviewer']);
  for (const c of loaded) {
    assert.doesNotThrow(() => validateScenarioCase(c));
  }
});

test('agents run.mjs --dry exits 0 and lists all cases', () => {
  const res = spawnSync(process.execPath, [join(SUITE_DIR, 'run.mjs'), '--dry'], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 0);
  for (const c of manifestCases) {
    assert.match(res.stdout, new RegExp(c.id));
  }
});
