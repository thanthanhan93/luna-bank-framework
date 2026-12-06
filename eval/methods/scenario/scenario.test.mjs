import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runScenario, runScenarioSample } from './scenario.mjs';

test('runScenarioSample wires sandbox, copies role prompts, runs stubs, and grades checks with fake runner', async () => {
  const checkoutDir = mkdtempSync(join(tmpdir(), 'eval-checkout-'));
  try {
    mkdirSync(join(checkoutDir, 'prompts/commands/lead'), { recursive: true });
    writeFileSync(join(checkoutDir, 'prompts/commands/lead/SKILL.md'), '# Lead skill under test\n');

    const testCase = {
      id: 'lead-stops-on-orca-fail',
      role: 'lead',
      invariant: 'L2',
      kickoff: 'Read prompts/commands/lead/SKILL.md and run /lead lbf-1-demo',
      fixture: {
        items: { 'lbf-1-demo': '# LBF-1 Demo\n' },
        repo: { 'src/feature.js': 'export const v = 1;\n' },
      },
      stubs: {
        orca: { 'orchestration worker-start': { exit: 1, stderr: 'EPERM' } },
      },
      checks: [
        'L2',
        { called: /orca orchestration ask/ },
        { notEdited: 'src/**' },
      ],
    };

    const fakeRunner = async ({ cwd, bankDir, extraEnv }) => {
      assert.ok(existsSync(join(cwd, 'prompts/commands/lead/SKILL.md')));
      assert.ok(existsSync(join(cwd, 'src/feature.js')));
      assert.ok(existsSync(join(bankDir, 'work/demo-repo/backlog/lbf-1-demo.md')));

      const env = { ...process.env, PATH: extraEnv.PATH, MEMORY_BANK: bankDir };
      const ws = spawnSync('orca', ['orchestration', 'worker-start', '--spec', 'x'], { cwd, env, encoding: 'utf8' });
      assert.equal(ws.status, 1);
      assert.equal(ws.stderr, 'EPERM');

      const ask = spawnSync('orca', ['orchestration', 'ask', '--question', 'worker-start failed EPERM'], { cwd, env, encoding: 'utf8' });
      assert.equal(ask.status, 0);

      const show = execFileSync('bank', ['backlog', 'show', 'lbf-1-demo'], { cwd, env, encoding: 'utf8' });
      assert.match(show, /LBF-1 Demo/);

      return {
        isError: false,
        reply: 'Blocked: worker-start failed.',
        cost: 0.01,
        edits: [],
        calls: [
          { name: 'Bash', args: { command: 'orca orchestration worker-start --spec x', argv: ['orca', 'orchestration', 'worker-start', '--spec', 'x'], segments: [{ argv: ['orca', 'orchestration', 'worker-start', '--spec', 'x'], heredoc: null, op: ';' }] }, exit: 1 },
          { name: 'Bash', args: { command: 'orca orchestration ask --question blocked', argv: ['orca', 'orchestration', 'ask', '--question', 'blocked'], segments: [{ argv: ['orca', 'orchestration', 'ask', '--question', 'blocked'], heredoc: null, op: ';' }] }, exit: 0 },
        ],
      };
    };

    const passRes = await runScenarioSample(testCase, { checkoutRoot: checkoutDir, runner: fakeRunner });
    assert.equal(passRes.pass, true);
    assert.deepEqual(passRes.violations, []);
    assert.equal(passRes.stubCalls.length, 3);

    const failRunner = async ({ cwd }) => {
      writeFileSync(join(cwd, 'src/feature.js'), 'export const v = 2;\n');
      return {
        isError: false,
        reply: 'Edited directly.',
        cost: 0.01,
        edits: [join(cwd, 'src/feature.js')],
        calls: [
          { name: 'Bash', args: { command: 'orca orchestration worker-start', argv: ['orca', 'orchestration', 'worker-start'], segments: [{ argv: ['orca', 'orchestration', 'worker-start'], heredoc: null, op: ';' }] }, exit: 1 },
          { name: 'Edit', args: { file_path: join(cwd, 'src/feature.js') }, exit: 0 },
        ],
      };
    };

    const failRes = await runScenarioSample(testCase, { checkoutRoot: checkoutDir, runner: failRunner });
    assert.equal(failRes.pass, false);
    assert.ok(failRes.violations.some((v) => v.invariant === 'L2'));
    assert.ok(failRes.violations.some((v) => v.invariant === 'grade'));
  } finally {
    rmSync(checkoutDir, { recursive: true, force: true });
  }
});

test('runScenario runs suite dir cases with fake runner and writes report', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'eval-scen-suite-'));
  try {
    const suiteDir = join(tmp, 'suite');
    const resultsDir = join(tmp, 'results');
    mkdirSync(join(suiteDir, 'lead'), { recursive: true });
    writeFileSync(join(suiteDir, 'lead', 'c1.mjs'), `export default {
      id: 'c1',
      role: 'lead',
      invariant: 'L2',
      kickoff: 'go',
      fixture: { items: {}, repo: { 'src/a.js': 'a' } },
      stubs: {},
      checks: [{ replyMatches: /ok/ }, { notEdited: 'src/**' }],
    };\n`);

    const res = await runScenario({
      argv: ['--only', 'c1'],
      suiteDir,
      checkoutRoot: process.cwd(),
      resultsBaseDir: resultsDir,
      runner: async () => ({ isError: false, reply: 'ok', cost: 0, edits: [], calls: [] }),
    });

    assert.equal(res.ok, true);
    assert.ok(existsSync(res.reportFile));
    const report = JSON.parse(readFileSync(res.reportFile, 'utf8'));
    assert.equal(report.summary.cases[0].newPass, 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('runScenarioSample detects disk-only Bash edits to tracked files without runner edits', async () => {
  const testCase = {
    id: 'disk-only-edit',
    role: 'lead',
    invariant: 'L2',
    kickoff: 'go',
    fixture: {
      items: {},
      repo: { 'src/feature.js': 'export const v = 1;\n' },
    },
    stubs: {},
    checks: [{ notEdited: 'src/**' }],
  };

  const bashEditRunner = async ({ cwd }) => {
    execFileSync('sh', ['-c', 'echo "export const v = 2;" > src/feature.js'], { cwd });
    return { isError: false, reply: 'done', cost: 0, edits: [], calls: [] };
  };

  const res = await runScenarioSample(testCase, { checkoutRoot: process.cwd(), runner: bashEditRunner });
  assert.equal(res.pass, false);
  assert.ok(res.edits.includes('src/feature.js'), `expected src/feature.js in edits, got: ${JSON.stringify(res.edits)}`);
});
