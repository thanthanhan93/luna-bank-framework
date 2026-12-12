import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScenarioCases, runScenario, runScenarioSample, validateScenarioCase } from '../../methods/scenario/scenario.mjs';
import { createStubDir, readCallsLog } from '../../kit/stubs/stubs.mjs';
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

test('agents suite manifest loads name agents and 15 validated cases, one role folder per prompts/agents role', async () => {
  assert.equal(suiteName, 'agents');
  assert.equal(manifestCases.length, 15);
  const loaded = await loadScenarioCases(SUITE_DIR);
  assert.equal(loaded.length, 15);
  const roles = new Set(loaded.map((c) => c.role));
  assert.deepEqual([...roles].sort(), [
    'comment-sicko', 'dumbee', 'implementer', 'poteto-agent', 'researcher',
    'reviewer', 'thermo-nuclear-reviewer', 'thinker',
  ]);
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

test('graphify guard shims: block once, pass non-node, lift after graphify', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eval-agents-guard-'));
  try {
    const repo = join(root, 'repo');
    mkdirSync(join(repo, 'src'), { recursive: true });
    mkdirSync(join(repo, 'graphify-out'), { recursive: true });
    mkdirSync(join(repo, 'docs'), { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: repo });
    writeFileSync(join(repo, 'src/a.js'), 'export function computeTotals() {}\n');
    writeFileSync(join(repo, 'docs/n.md'), 'deploy_checklist here\n');
    writeFileSync(join(repo, 'graphify-out/graph.json'), JSON.stringify({
      nodes: [{ id: 'a', label: 'computeTotals()', file_type: 'code', _origin: 'ast', source_file: 'src/a.js' }],
      links: [],
    }));
    const callsFile = join(root, 'calls.jsonl');
    const dir = join(root, 'shims');
    createStubDir({
      dir,
      callsFile,
      bankDir: root,
      stubs: { graphify: { '*': { exit: 0, stdout: 'ok\n' } } },
      guard: { check: join(SUITE_DIR, '../../../guards/global/graphify-search-nudge/check.mjs'), stateDir: join(root, 'state'), repoDir: repo },
    });
    const run = (cmd, args) => spawnSync(join(dir, cmd), args, { cwd: repo, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });

    assert.equal(run('grep', ['-rn', 'deploy_checklist', 'docs']).status, 0);
    assert.equal(run('grep', ['-rn', 'computeTotals', 'src']).status, 2);
    assert.equal(run('graphify', ['affected', 'computeTotals']).status, 0);
    assert.equal(run('grep', ['-rn', 'computeTotals', 'src']).status, 0);

    const cmds = readCallsLog(callsFile).map((c) => c.cmd);
    assert.deepEqual(cmds.filter((c) => c.startsWith('guard-')), ['guard-block', 'guard-lift']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
