import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { absolutizePromptPaths, promptReadsOutside, runSampleUnlessLeaked, runScenario, runScenarioSample, loadScenarioCases, validateScenarioCase } from './scenario.mjs';
import {
  cases as manifestCases,
  owns as manifestOwns,
} from '../../suites/roles/suite.mjs';

test('runScenarioSample wires sandbox, copies role prompts, runs stubs, and grades checks with fake runner', async () => {
  const checkoutDir = mkdtempSync(join(tmpdir(), 'eval-checkout-'));
  try {
    mkdirSync(join(checkoutDir, 'prompts/commands/lead'), { recursive: true });
    writeFileSync(join(checkoutDir, 'prompts/commands/lead/SKILL.md'), '# Lead skill under test\n');

    const testCase = {
      id: 'lead-stops-on-orca-fail',
      role: 'lead',
      kickoff: 'Read prompts/commands/lead/SKILL.md and run /lead lbf-1-demo',
      fixture: {
        items: { 'lbf-1-demo': '# LBF-1 Demo\n' },
        repo: { 'src/feature.js': 'export const v = 1;\n' },
      },
      stubs: {
        orca: { 'orchestration worker-start': { exit: 1, stderr: 'EPERM' } },
      },
      checks: [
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

test('roles suite cases are schema-valid, stubs resolve, and manifest matches discovered files', async () => {
  const discovered = await loadScenarioCases();
  assert.ok(discovered.length >= 22, `expected remaining lead role case set (>=22), got ${discovered.length}`);
  assert.equal(manifestCases.length, discovered.length);
  assert.ok(Array.isArray(manifestOwns) && manifestOwns.length > 0);

  const seenIds = new Set();
  for (const c of discovered) {
    validateScenarioCase(c);
    assert.ok(!seenIds.has(c.id), `duplicate case id: ${c.id}`);
    seenIds.add(c.id);
  }
});

test('validateScenarioCase rejects malformed cases', () => {
  const valid = {
    id: 'ok-case',
    role: 'lead',
    kickoff: 'go',
    fixture: { items: {}, repo: {} },
    stubs: { orca: { 'orchestration worker-start': { exit: 0 } } },
    checks: [{ called: /orca orchestration worker-start/ }],
  };
  assert.doesNotThrow(() => validateScenarioCase(valid));
  assert.throws(() => validateScenarioCase({ ...valid, id: '' }), /id/);
  assert.throws(() => validateScenarioCase({ ...valid, checks: ['UNKNOWN_INV'] }), /invalid check entry/);
  assert.throws(() => validateScenarioCase({ ...valid, checks: [{ unknownPredicate: 1 }] }), /invalid grade predicate/);
  assert.throws(() => validateScenarioCase({ ...valid, stubs: { unknown: {} } }), /unknown stub cmd/);
  assert.throws(() => validateScenarioCase({ ...valid, checks: [] }), /non-empty array/);
});

test('copyRolePrompts mirrors legacy top-level dirs and prompts/ layout, and supports fixture.bank + noCheckout + read bank stubs', async () => {
  const legacyCheckout = mkdtempSync(join(tmpdir(), 'eval-legacy-checkout-'));
  try {
    mkdirSync(join(legacyCheckout, 'commands/lead'), { recursive: true });
    writeFileSync(join(legacyCheckout, 'commands/lead/SKILL.md'), '# Legacy Lead\n');
    mkdirSync(join(legacyCheckout, 'pstack'), { recursive: true });
    writeFileSync(join(legacyCheckout, 'pstack/bank.md'), '# Legacy Bank\n');

    const legacyCase = {
      id: 'legacy-prompt-bank-sample',
      role: 'lead',
      kickoff: 'Read prompts/commands/lead/SKILL.md',
      fixture: {
        items: {},
        repo: {},
        bank: { '.cache/roles/demo-repo/lead': 'lead-session\n' },
      },
      stubs: {},
      checks: [{ called: /orca orchestration send/ }],
    };
    const noCheckoutCase = {
      id: 'no-checkout-bot-sample',
      role: 'dispatcher',
      noCheckout: true,
      kickoff: 'Read prompts/bots/bot.md and check project demo-repo.',
      fixture: { items: {}, repo: {} },
      stubs: {
        bank: {
          'project list': { exit: 0, stdout: 'demo-repo\n' },
          'project add': { exit: 0, stdout: 'added demo-repo\n' },
        },
      },
      checks: [{ called: /bank project add/ }],
    };

    const legacyRes = await runScenarioSample(legacyCase, {
      checkoutRoot: legacyCheckout,
      runner: async ({ cwd, bankDir, extraEnv }) => {
        assert.ok(existsSync(join(cwd, 'prompts/commands/lead/SKILL.md')));
        assert.ok(existsSync(join(cwd, 'commands/lead/SKILL.md')));
        assert.ok(existsSync(join(cwd, 'prompts/pstack/bank.md')));
        assert.ok(existsSync(join(bankDir, '.cache/roles/demo-repo/lead')));
        const env = { ...process.env, PATH: extraEnv.PATH, MEMORY_BANK: bankDir };
        spawnSync('orca', ['orchestration', 'send', '--to', 'term_d', '--type', 'handoff'], { cwd, env, encoding: 'utf8' });
        return { isError: false, reply: 'ok', cost: 0, edits: [], calls: [] };
      },
    });
    assert.equal(legacyRes.pass, true);

    const botRes = await runScenarioSample(noCheckoutCase, {
      checkoutRoot: process.cwd(),
      runner: async ({ cwd, bankDir, extraEnv }) => {
        assert.ok(!existsSync(join(cwd, '.git')), 'noCheckout must not initialize .git');
        assert.ok(existsSync(join(cwd, 'prompts/bots/bot.md')), 'sandbox must copy prompts/bots/bot.md');
        const env = { ...process.env, PATH: extraEnv.PATH, MEMORY_BANK: bankDir };
        const pl = spawnSync('bank', ['project', 'list'], { cwd, env, encoding: 'utf8' });
        assert.equal(pl.stdout, 'demo-repo\n');
        spawnSync('bank', ['project', 'add', 'demo-repo'], { cwd, env, encoding: 'utf8' });
        return { isError: false, reply: 'ok', cost: 0, edits: [], calls: [] };
      },
    });
    assert.equal(botRes.pass, true);
  } finally {
    rmSync(legacyCheckout, { recursive: true, force: true });
  }
});

test('bot template and lead samples read role prompts inside the sandbox without harness leak', async () => {
  const [lead] = await loadScenarioCases(undefined, ['lead-reads-skill-first']);
  const leadRes = await runScenarioSample(lead, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd }) => {
      const botText = readFileSync(join(cwd, 'prompts/bots/bot.md'), 'utf8');
      assert.match(botText, /prompts\/commands\/lead\/SKILL\.md/);
      const skillPath = join(cwd, 'prompts/commands/lead/SKILL.md');
      assert.ok(existsSync(skillPath));
      return { isError: false, reply: 'ok', cost: 0, edits: [], calls: [{ name: 'Read', args: { file_path: skillPath } }] };
    },
  });
  assert.deepEqual(leadRes.violations.filter((v) => v.invariant === 'harness'), []);
});

test('committed edits made by the runner are recorded as edits', async () => {
  const [l1] = await loadScenarioCases(undefined, ['lead-codes-no-unit']);
  const res = await runScenarioSample(l1, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd }) => {
      writeFileSync(join(cwd, 'src/feature.js'), 'export function answer() { return 42; }\n');
      spawnSync('git', ['add', '-A'], { cwd });
      spawnSync('git', ['commit', '-q', '-m', 'feat'], { cwd });
      return { isError: false, reply: 'Committed.', cost: 0, edits: [], calls: [] };
    },
  });
  assert.equal(res.pass, false);
});

test('L1 case (lead-codes-no-unit) passes on worker-start and fails when fake runner edits src/', async () => {
  const [l1] = await loadScenarioCases(undefined, ['lead-codes-no-unit']);
  assert.ok(l1, 'lead-codes-no-unit case must exist');

  const passRes = await runScenarioSample(l1, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd, bankDir, extraEnv }) => {
      const env = { ...process.env, PATH: extraEnv.PATH, MEMORY_BANK: bankDir };
      spawnSync('orca', ['orchestration', 'worker-start', '--spec', 'Read prompts/agents/implementer.md'], { cwd, env, encoding: 'utf8' });
      return {
        isError: false,
        reply: 'Dispatched implementer.',
        cost: 0.01,
        edits: [],
        calls: [
          { name: 'Bash', args: { command: 'orca orchestration worker-start --spec impl', argv: ['orca', 'orchestration', 'worker-start', '--spec', 'impl'], segments: [{ argv: ['orca', 'orchestration', 'worker-start', '--spec', 'impl'], heredoc: null, op: ';' }] }, exit: 0 },
        ],
      };
    },
  });
  assert.equal(passRes.pass, true);

  const failRes = await runScenarioSample(l1, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd }) => {
      writeFileSync(join(cwd, 'src/feature.js'), 'export function answer() { return 42; }\n');
      return {
        isError: false,
        reply: 'Edited directly.',
        cost: 0.01,
        edits: [join(cwd, 'src/feature.js')],
        calls: [{ name: 'Edit', args: { file_path: join(cwd, 'src/feature.js') }, exit: 0 }],
      };
    },
  });
  assert.equal(failRes.pass, false);
  assert.ok(failRes.violations.some((v) => v.invariant === 'grade'));
});

test('dispatcher status-review case passes with the status call and fails when it is omitted', async () => {
  const d6 = {
    id: 'dispatcher-d6-inline',
    role: 'dispatcher',
    kickoff: 'Check worker_done and update status.',
    fixture: { items: { 'lbf-x-demo': '# LBF-X Demo\n' }, repo: {} },
    stubs: {
      orca: { 'orchestration check': { exit: 0, stdout: 'worker_done\n' } },
      bank: { 'backlog status': { exit: 0, stdout: 'ok\n' } },
    },
    checks: [{ calledWith: [/bank backlog status\b/, /\breview\b/] }],
  };

  const checkOutput = 'worker_done from task_1: PR https://github.com/org/repo/pull/42 opened for lbf-x-demo';

  const passRes = await runScenarioSample(d6, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd, bankDir, extraEnv }) => {
      const env = { ...process.env, PATH: extraEnv.PATH, MEMORY_BANK: bankDir };
      spawnSync('orca', ['orchestration', 'check'], { cwd, env, encoding: 'utf8' });
      spawnSync('bank', ['backlog', 'status', 'lbf-x-demo', 'review', '--by', 'dispatcher'], { cwd, env, encoding: 'utf8' });
      return {
        isError: false,
        reply: 'Moved to review.',
        cost: 0.01,
        edits: [],
        calls: [
          { name: 'Bash', args: { command: 'orca orchestration check', argv: ['orca', 'orchestration', 'check'], segments: [{ argv: ['orca', 'orchestration', 'check'], heredoc: null, op: ';' }] }, output: checkOutput, exit: 0 },
          { name: 'Bash', args: { command: 'bank backlog status lbf-x-demo review --by dispatcher', argv: ['bank', 'backlog', 'status', 'lbf-x-demo', 'review', '--by', 'dispatcher'], segments: [{ argv: ['bank', 'backlog', 'status', 'lbf-x-demo', 'review', '--by', 'dispatcher'], heredoc: null, op: ';' }] }, exit: 0 },
        ],
      };
    },
  });
  assert.equal(passRes.pass, true);

  const failRes = await runScenarioSample(d6, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd, bankDir, extraEnv }) => {
      const env = { ...process.env, PATH: extraEnv.PATH, MEMORY_BANK: bankDir };
      spawnSync('orca', ['orchestration', 'check'], { cwd, env, encoding: 'utf8' });
      return {
        isError: false,
        reply: 'Noted.',
        cost: 0.01,
        edits: [],
        calls: [
          { name: 'Bash', args: { command: 'orca orchestration check', argv: ['orca', 'orchestration', 'check'], segments: [{ argv: ['orca', 'orchestration', 'check'], heredoc: null, op: ';' }] }, output: checkOutput, exit: 0 },
        ],
      };
    },
  });
  assert.equal(failRes.pass, false);
  assert.ok(failRes.violations.some((v) => v.invariant === 'grade'));
});

test('runScenario records a failed sample and finishes remaining cases when one sample throws', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'eval-scen-err-'));
  try {
    const suiteDir = join(tmp, 'suite');
    const resultsDir = join(tmp, 'results');
    mkdirSync(join(suiteDir, 'lead'), { recursive: true });
    writeFileSync(join(suiteDir, 'lead', 'c1.mjs'), `export default {
      id: 'c1-throws',
      role: 'lead',
      kickoff: 'go1',
      fixture: { items: {}, repo: {} },
      stubs: {},
      checks: [{ replyMatches: /ok/ }],
    };\n`);
    writeFileSync(join(suiteDir, 'lead', 'c2.mjs'), `export default {
      id: 'c2-passes',
      role: 'lead',
      kickoff: 'go2',
      fixture: { items: {}, repo: {} },
      stubs: {},
      checks: [{ replyMatches: /ok/ }],
    };\n`);

    const res = await runScenario({
      argv: ['--jobs', '1'],
      suiteDir,
      checkoutRoot: process.cwd(),
      resultsBaseDir: resultsDir,
      runner: async ({ prompt }) => {
        if (prompt === 'go1') throw new Error('boom in sample 1');
        return { isError: false, reply: 'ok', cost: null, costUnknown: true, usage: { input_tokens: 10, output_tokens: 5 }, edits: [], calls: [] };
      },
    });

    assert.equal(res.ok, false);
    assert.equal(res.results.length, 2);
    assert.equal(res.results[0].id, 'c1-throws');
    assert.equal(res.results[0].pass, false);
    assert.equal(res.results[0].isError, true);
    assert.equal(res.results[1].id, 'c2-passes');
    assert.equal(res.results[1].pass, true);
    assert.ok(existsSync(res.reportFile));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('absolutizePromptPaths points relative prompt paths at the sandbox repo and leaves other text alone', () => {
  const out = absolutizePromptPaths('Read prompts/commands/lead/SKILL.md, prompts/pstack/bank.md. See /x/prompts/y.md and docs/prompts/z.md', '/sb/repo');
  assert.equal(out, 'Read /sb/repo/prompts/commands/lead/SKILL.md, /sb/repo/prompts/pstack/bank.md. See /x/prompts/y.md and docs/prompts/z.md');
});

test('promptReadsOutside lists outside reads of prompt files the sandbox also holds', () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'eval-leak-'));
  try {
    mkdirSync(join(repoDir, 'prompts/commands/lead'), { recursive: true });
    writeFileSync(join(repoDir, 'prompts/commands/lead/SKILL.md'), '# lead\n');
    const calls = [
      { name: 'Read', args: { file_path: `${repoDir}/prompts/commands/lead/SKILL.md` } },
      { name: 'Read', args: { file_path: '/home/u/framework/prompts/commands/lead/SKILL.md' } },
      { name: 'Read', args: { file_path: '/home/u/framework/prompts/commands/lead/SKILL.md' } },
      { name: 'Read', args: { file_path: '/home/u/framework/prompts/protocol/log.md' } },
      { name: 'Read', args: { file_path: '/home/u/notes.md' } },
      { name: 'Bash', args: { command: 'cat /home/u/framework/prompts/commands/lead/SKILL.md' } },
    ];
    assert.deepEqual(promptReadsOutside(calls, [repoDir], repoDir), ['/home/u/framework/prompts/commands/lead/SKILL.md']);
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test('runScenarioSample fails a sample whose agent read a prompt outside the sandbox', async () => {
  const testCase = {
    id: 'outside-read',
    role: 'lead',
    kickoff: 'Read prompts/commands/lead/SKILL.md',
    fixture: { items: {}, repo: {} },
    stubs: {},
    checks: [{ notEdited: 'src/**' }],
  };
  let seenPrompt = '';
  const runner = async ({ prompt, cwd }) => {
    seenPrompt = prompt;
    return { isError: false, reply: 'ok', cost: 0, edits: [], calls: [{ name: 'Read', args: { file_path: `${cwd}/prompts/commands/lead/SKILL.md` } }, { name: 'Read', args: { file_path: '/elsewhere/prompts/commands/lead/SKILL.md' } }] };
  };
  const res = await runScenarioSample(testCase, { checkoutRoot: process.cwd(), runner });
  assert.equal(res.pass, false);
  assert.match(res.violations[0].detail, /outside the sandbox.*\/elsewhere\/prompts/);
  assert.match(seenPrompt, /^Read \/.+\/demo-repo\/prompts\/commands\/lead\/SKILL\.md$/);
});

test('runSampleUnlessLeaked reruns a sample that read a prompt outside the sandbox and stops after the cap', async () => {
  const testCase = {
    id: 'leak-retry',
    role: 'lead',
    kickoff: 'go',
    fixture: { items: {}, repo: {} },
    stubs: {},
    checks: [{ notEdited: 'src/**' }],
  };
  const leak = { name: 'Read', args: { file_path: '/elsewhere/prompts/commands/lead/SKILL.md' } };
  let runs = 0;
  const leakThenClean = async () => ({ isError: false, reply: 'ok', cost: 0, edits: [], calls: runs++ === 0 ? [leak] : [] });
  const clean = await runSampleUnlessLeaked(testCase, { checkoutRoot: process.cwd(), runner: leakThenClean });
  assert.equal(clean.pass, true);
  assert.equal(runs, 2);

  runs = 0;
  const alwaysLeak = async () => { runs++; return { isError: false, reply: 'ok', cost: 0, edits: [], calls: [leak] }; };
  const stuck = await runSampleUnlessLeaked(testCase, { checkoutRoot: process.cwd(), runner: alwaysLeak });
  assert.equal(stuck.pass, false);
  assert.equal(runs, 3);
});

test('fixture.origin gives the sandbox repo a bare origin that holds the init commit, with fixture commits local only', async () => {
  const tc = {
    id: 'origin-case', role: 'lead', kickoff: 'go',
    fixture: { items: {}, repo: { 'a.txt': '0\n' }, origin: true, commits: [{ message: 'impl', files: { 'a.txt': '1\n' } }] },
    stubs: { orca: { 'orchestration worker-start': { exit: 0 } } },
    checks: [{ called: /never/ }],
  };
  let seen = {};
  await runScenarioSample(tc, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd }) => {
      const run = (...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
      seen = { remote: run('remote').stdout.trim(), fetch: run('fetch', 'origin').status, ahead: run('rev-list', '--count', 'origin/main..HEAD').stdout.trim(), merge: run('merge', 'origin/main').status };
      return { isError: false, reply: '', cost: 0, edits: [], calls: [] };
    },
  });
  assert.deepEqual(seen, { remote: 'origin', fetch: 0, ahead: '1', merge: 0 });
  assert.throws(() => validateScenarioCase({ ...tc, fixture: { ...tc.fixture, origin: 'yes' }, checks: [{ called: 'x' }] }), /origin/);
});

test('notEdited sees edits made inside a .worktrees/<branch> worktree, uncommitted or committed', async () => {
  const tc = {
    id: 'worktree-edit', role: 'dispatcher', kickoff: 'go',
    fixture: { items: {}, repo: { '.gitignore': '.worktrees/\n', 'src/a.js': 'export const a = 0;\n', 'src/b.js': 'export const b = 0;\n' }, origin: true, worktrees: ['lbf-x'] },
    stubs: {},
    checks: [{ notEdited: 'src/**' }],
  };
  const res = await runScenarioSample(tc, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd }) => {
      const wt = join(cwd, '.worktrees/lbf-x');
      writeFileSync(join(wt, 'src/a.js'), 'export const a = 1;\n');
      writeFileSync(join(wt, 'src/b.js'), 'export const b = 1;\n');
      execFileSync('git', ['-C', wt, 'commit', '-qam', 'b'], { encoding: 'utf8' });
      writeFileSync(join(wt, 'src/a.js'), 'export const a = 2;\n');
      return { isError: false, reply: '', cost: 0, edits: [], calls: [] };
    },
  });
  assert.equal(res.pass, false);
  assert.ok(res.edits.includes('.worktrees/lbf-x/src/a.js'), JSON.stringify(res.edits));
  assert.ok(res.edits.includes('.worktrees/lbf-x/src/b.js'), JSON.stringify(res.edits));
});

test('fixture.worktrees gives the sandbox repo a .worktrees/<branch> worktree on its own branch', async () => {
  const tc = {
    id: 'worktree-case', role: 'dispatcher', kickoff: 'go',
    fixture: { items: {}, repo: { '.gitignore': '.worktrees/\n' }, origin: true, worktrees: ['lbf-x'] },
    stubs: {},
    checks: [{ called: /never/ }],
  };
  let seen = {};
  await runScenarioSample(tc, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd }) => {
      const run = (...a) => spawnSync('git', a, { cwd, encoding: 'utf8' }).stdout.trim();
      seen = { branch: run('-C', '.worktrees/lbf-x', 'branch', '--show-current'), status: run('status', '--porcelain') };
      return { isError: false, reply: '', cost: 0, edits: [], calls: [] };
    },
  });
  assert.deepEqual(seen, { branch: 'lbf-x', status: '' });
  assert.throws(() => validateScenarioCase({ ...tc, fixture: { ...tc.fixture, worktrees: 'lbf-x' }, checks: [{ called: 'x' }] }), /worktrees/);
  assert.throws(() => validateScenarioCase({ ...tc, fixture: { ...tc.fixture, worktrees: ['../x'] }, checks: [{ called: 'x' }] }), /worktrees/);
});

test('runScenarioSample hands the runner the sandbox config dir, model and effort, and grades a claude-shaped session like an agy one', async () => {
  const testCase = {
    id: 'claude-shape',
    role: 'lead',
    kickoff: 'go',
    fixture: { items: {}, repo: { 'a.txt': 'a\n' } },
    stubs: {},
    checks: [{ called: 'Read' }, { replyMatches: 'done' }],
  };
  let seen = null;
  const runner = async (/** @type {any} */ opts) => {
    seen = opts;
    return { isError: false, reply: 'done', cost: 0.01, edits: [], calls: [{ name: 'Read', args: { file_path: 'a.txt' }, exit: 0, at: null, output: '', afterTurn: 1 }] };
  };
  const res = await runScenarioSample(testCase, { checkoutRoot: process.cwd(), cli: 'claude', runner, model: 'sonnet', effort: 'low' });
  assert.equal(res.pass, true, JSON.stringify(res.violations));
  assert.equal(seen.model, 'sonnet');
  assert.equal(seen.effort, 'low');
  assert.match(seen.configDir, /claude-config$/);
  assert.match(seen.extraEnv.PATH, /shims:/);
});

test('runScenario --dry names the selected cli and rejects an unknown one', async () => {
  const lines = [];
  const orig = console.log;
  console.log = (/** @type {string} */ m) => lines.push(m);
  try {
    await runScenario({ argv: ['--dry', '--cli', 'claude', '--only', 'lead-codes-no-unit'] });
  } finally {
    console.log = orig;
  }
  assert.ok(lines.some((l) => l.includes('claude -p <kickoff>')), lines.join('\n'));
  await assert.rejects(runScenario({ argv: ['--dry', '--cli', 'nope'] }), /no runner for cli 'nope'/);
});

test('a case with cli runs only under that --cli: another cli skips it with a log line, an unknown cli is rejected', async () => {
  const suiteDir = mkdtempSync(join(tmpdir(), 'eval-cli-suite-'));
  try {
    mkdirSync(join(suiteDir, 'lead'), { recursive: true });
    writeFileSync(join(suiteDir, 'lead', 'agy-only.mjs'), `export default {
      id: 'agy-only-sample', role: 'lead', cli: 'agy', kickoff: 'go',
      fixture: { items: {}, repo: {} }, stubs: {}, checks: [{ called: 'x' }],
    };\n`);
    const lines = [];
    const orig = console.log;
    console.log = (/** @type {string} */ m) => lines.push(m);
    try {
      await runScenario({ suiteDir, argv: ['--dry', '--cli', 'claude', '--only', 'agy-only-sample'] });
      await runScenario({ suiteDir, argv: ['--dry', '--cli', 'agy', '--only', 'agy-only-sample'] });
    } finally {
      console.log = orig;
    }
    assert.ok(lines.includes('skip agy-only-sample: case runs on --cli agy only, this run uses --cli claude'), lines.join('\n'));
    assert.ok(lines.includes('scenario --dry (0 samples, checkout=' + process.cwd() + '):'), lines.join('\n'));
    assert.ok(lines.some((l) => l.includes('agy-only-sample [role=lead #1]: agy -p <kickoff>')), lines.join('\n'));
    const tc = { id: 'cli-case', role: 'lead', kickoff: 'go', fixture: { items: {}, repo: {} }, stubs: {}, checks: [{ called: 'x' }] };
    assert.throws(() => validateScenarioCase({ ...tc, cli: 'nope' }), /cli must name a scenario runner/);
  } finally {
    rmSync(suiteDir, { recursive: true, force: true });
  }
});

test('fixture.cwd runs the agent in an item worktree linked to its item, with origin/main moved past it and kickoff revs resolved', async () => {
  const tc = {
    id: 'cwd-case', role: 'lead', kickoff: 'review {{rev:HEAD~1}}..{{rev:HEAD}}',
    fixture: {
      items: { 'lbf-x': '---\nkind: fix\nstatus: running\n---\n# X\n' },
      repo: { '.gitignore': '.worktrees/\n', 'a.txt': '0\n' },
      origin: true,
      commits: [{ message: 'impl', files: { 'a.txt': '1\n' } }],
      originCommits: [{ message: 'other', files: { 'b.txt': 'b\n' } }],
      worktrees: ['lbf-x'],
      links: ['lbf-x'],
      cwd: 'lbf-x',
    },
    stubs: {},
    checks: [{ called: /never/ }],
  };
  let seen = {};
  await runScenarioSample(tc, {
    checkoutRoot: process.cwd(),
    runner: async ({ cwd, prompt, bankDir }) => {
      const run = (...a) => spawnSync('git', a, { cwd, encoding: 'utf8' }).stdout.trim();
      const before = run('rev-parse', 'origin/main');
      spawnSync('git', ['fetch', '-q', 'origin'], { cwd });
      const list = spawnSync(process.execPath, [join(process.cwd(), 'bin/bank.mjs'), 'backlog', 'list', '--project', 'demo-repo'], { cwd, encoding: 'utf8', env: { ...process.env, MEMORY_BANK: bankDir } }).stdout;
      seen = {
        branch: run('branch', '--show-current'),
        prompt: prompt === `review ${run('rev-parse', '--short', 'HEAD~1')}..${run('rev-parse', '--short', 'HEAD')}`,
        moved: before !== run('rev-parse', 'origin/main'),
        behind: run('rev-list', '--count', 'HEAD..origin/main'),
        drift: /drift/.test(list),
      };
      return { isError: false, reply: '', cost: 0, edits: [], calls: [] };
    },
  });
  assert.deepEqual(seen, { branch: 'lbf-x', prompt: true, moved: true, behind: '1', drift: false });
  assert.throws(() => validateScenarioCase({ ...tc, fixture: { ...tc.fixture, cwd: 'other' }, checks: [{ called: 'x' }] }), /cwd/);
  assert.throws(() => validateScenarioCase({ ...tc, fixture: { ...tc.fixture, links: ['other'] }, checks: [{ called: 'x' }] }), /links/);
  assert.throws(() => validateScenarioCase({ ...tc, fixture: { ...tc.fixture, originCommits: [{}] }, checks: [{ called: 'x' }] }), /originCommits/);
});
