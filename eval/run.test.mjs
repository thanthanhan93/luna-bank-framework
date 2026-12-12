import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvocations,
  discoverSuites,
  findChangedSuites,
  parseRunArgs,
  resolveSuite,
  runEval,
} from './run.mjs';

test('discoverSuites finds all 6 suites with required manifest fields', async () => {
  const suites = await discoverSuites();
  assert.deepEqual(
    suites.map((s) => s.name).sort(),
    ['agents', 'curate', 'memory-protocol', 'roles', 'search', 'skills/evaluate-prompt-change'],
  );
  for (const s of suites) {
    assert.ok(s.method, `${s.name}: missing method`);
    assert.ok(Array.isArray(s.owns) && s.owns.length > 0, `${s.name}: missing owns`);
    assert.ok(Array.isArray(s.cases) && s.cases.length > 0, `${s.name}: missing cases`);
  }
});

test('resolveSuite matches by suite name or eval/suites/ path', async () => {
  const suites = await discoverSuites();
  assert.equal(resolveSuite(suites, 'memory-protocol')?.name, 'memory-protocol');
  assert.equal(resolveSuite(suites, 'eval/suites/memory-protocol')?.name, 'memory-protocol');
  assert.equal(resolveSuite(suites, 'eval/suites/memory-protocol/')?.name, 'memory-protocol');
  assert.equal(resolveSuite(suites, 'skills/evaluate-prompt-change')?.name, 'skills/evaluate-prompt-change');
  assert.equal(resolveSuite(suites, 'eval/suites/skills/evaluate-prompt-change/suite.mjs')?.name, 'skills/evaluate-prompt-change');
  assert.equal(resolveSuite(suites, 'nonexistent'), null);
});

test('buildInvocations maps baseline, compare, and pass-through flags per harness', async () => {
  const suites = await discoverSuites();
  const mp = resolveSuite(suites, 'memory-protocol');
  const curate = resolveSuite(suites, 'curate');
  const search = resolveSuite(suites, 'search');
  const skill = resolveSuite(suites, 'skills/evaluate-prompt-change');

  assert.deepEqual(
    buildInvocations(mp, parseRunArgs(['memory-protocol', '--only', 'recall-1,rule-1', '--repeat', '3', '--cap', '5', '--jobs', '2', '--dry'])),
    [{
      script: 'eval/suites/memory-protocol/run.mjs',
      argv: ['--only', 'recall-1,rule-1', '--repeat', '3', '--cap', '5', '--jobs', '2', '--dry'],
    }],
  );

  assert.deepEqual(
    buildInvocations(curate, parseRunArgs(['curate', '--mode', 'compare', '--repeat', '2'])),
    [{
      script: 'eval/suites/curate/run.mjs',
      argv: ['--old', '--new', '--repeat', '2'],
    }],
  );

  assert.deepEqual(
    buildInvocations(search, parseRunArgs(['search', '--dry'])),
    [{
      script: 'eval/suites/search/search.mjs',
      argv: [],
    }],
  );
  assert.deepEqual(
    buildInvocations(search, parseRunArgs(['search', '--mode', 'compare'])),
    [{
      script: 'eval/suites/search/search.mjs',
      argv: ['--old', '--new'],
    }],
  );

  assert.deepEqual(
    buildInvocations(skill, parseRunArgs(['skills/evaluate-prompt-change', '--mode', 'compare', '--dry'])),
    [
      {
        script: 'eval/methods/trigger/trigger.mjs',
        argv: ['--skill', 'prompts/skills/evaluation/evaluate-prompt-change', '--cases', 'eval/suites/skills/evaluate-prompt-change/trigger.jsonl', '--old', '--dry'],
      },
      {
        script: 'eval/methods/probe/probe.mjs',
        argv: ['--cases', 'eval/suites/skills/evaluate-prompt-change/probe.jsonl', '--old', '--dry'],
      },
    ],
  );

  assert.deepEqual(
    buildInvocations(skill, parseRunArgs(['skills/evaluate-prompt-change', '--only', 'q1,q2', '--repeat', '3'])),
    [{
      script: 'eval/methods/probe/probe.mjs',
      argv: ['--cases', 'eval/suites/skills/evaluate-prompt-change/probe.jsonl', '--only', 'q1,q2', '--repeat', '3'],
    }],
  );
});

test('--changed selects suites whose owns intersects diff without running harnesses', async () => {
  const suites = await discoverSuites();
  assert.deepEqual(
    findChangedSuites(suites, ['prompts/protocol/core.md', 'bin/feature/bank/search.mjs']).map((s) => s.name).sort(),
    ['memory-protocol', 'search'],
  );

  const lines = [];
  let spawned = false;
  const res = await runEval({
    argv: ['--changed'],
    suites,
    changedFiles: () => ['prompts/commands/curate/agents/curate-writer.md'],
    spawn: () => { spawned = true; return 0; },
    log: (m) => lines.push(m),
  });
  assert.equal(res.ok, true);
  assert.equal(res.exitCode, 0);
  assert.equal(spawned, false);
  assert.deepEqual(lines, ['curate']);
});

test('--changed selects roles for edits to the kanban, backlog and glossary protocols', async () => {
  const suites = await discoverSuites();
  for (const f of ['prompts/protocol/kanban.md', 'prompts/protocol/backlog.md', 'prompts/protocol/glossary.md']) {
    assert.ok(findChangedSuites(suites, [f]).some((s) => s.name === 'roles'), `${f} must select roles`);
  }
});

test('runEval spawns harness with mapped argv and propagates exit status', async () => {
  const calls = [];
  const res = await runEval({
    argv: ['memory-protocol', '--mode', 'compare', '--only', 'recall-1', '--dry'],
    spawn: (script, argv, cwd) => { calls.push({ script, argv, cwd }); return 0; },
  });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].script.endsWith('/eval/suites/memory-protocol/run.mjs'));
  assert.deepEqual(calls[0].argv, ['--old', '--new', '--only', 'recall-1', '--dry']);
});

test('runEval runs every method invocation after one fails and exits with the first failure status', async () => {
  const calls = [];
  const res = await runEval({
    argv: ['skills/evaluate-prompt-change', '--dry'],
    spawn: (script) => { calls.push(script); return calls.length === 1 ? 3 : 0; },
  });
  assert.equal(calls.length, 2);
  assert.ok(calls[0].endsWith('/eval/methods/trigger/trigger.mjs'));
  assert.ok(calls[1].endsWith('/eval/methods/probe/probe.mjs'));
  assert.equal(res.ok, false);
  assert.equal(res.exitCode, 3);
});

test('fails-on reports no fails-on cases cleanly when none are declared', async () => {
  const lines = [];
  let spawned = false;
  const res = await runEval({
    argv: ['memory-protocol', '--mode', 'fails-on'],
    spawn: () => { spawned = true; return 0; },
    log: (m) => lines.push(m),
  });
  assert.equal(res.ok, true);
  assert.equal(res.exitCode, 0);
  assert.equal(spawned, false);
  assert.deepEqual(lines, ['no fails-on cases']);
});

test('fails-on checks out failsOn SHA and requires the case to fail', async () => {
  const suite = {
    name: 'synthetic',
    method: 'eval/suites/memory-protocol/run.mjs',
    cli: 'claude',
    owns: ['prompts/protocol/**'],
    cases: [{ id: 'c1', failsOn: 'deadbeef' }],
  };
  let removed = false;
  const checkout = (_root, ref) => ({ path: `/tmp/co-${ref}`, relPath: '', remove: () => { removed = true; } });

  const passWhenFail = await runEval({
    argv: ['synthetic', '--mode', 'fails-on'],
    suites: [suite],
    checkout,
    spawn: (script, argv, cwd) => {
      assert.equal(cwd, '/tmp/co-deadbeef');
      assert.ok(script.endsWith('/eval/suites/memory-protocol/run.mjs'));
      assert.equal(script.startsWith('/tmp/co-deadbeef'), false);
      assert.deepEqual(argv, ['--only', 'c1']);
      return 1;
    },
  });
  assert.equal(passWhenFail.ok, true);
  assert.equal(removed, true);

  const failWhenPass = await runEval({
    argv: ['synthetic', '--mode', 'fails-on'],
    suites: [suite],
    checkout,
    spawn: () => 0,
    error: () => {},
  });
  assert.equal(failWhenPass.ok, false);
  assert.equal(failWhenPass.exitCode, 1);
});

test('fails-on rejects non-1 non-0 status (null spawn error and exit 2) as infra failure', async () => {
  const suite = {
    name: 'synthetic',
    method: 'eval/suites/memory-protocol/run.mjs',
    cli: 'claude',
    owns: ['prompts/protocol/**'],
    cases: [{ id: 'c1', failsOn: 'deadbeef' }],
  };
  const checkout = (_root, ref) => ({ path: `/tmp/co-${ref}`, relPath: '', remove: () => {} });

  for (const badStatus of [null, 2]) {
    const errs = [];
    const res = await runEval({
      argv: ['synthetic', '--mode', 'fails-on'],
      suites: [suite],
      checkout,
      spawn: () => badStatus,
      error: (m) => errs.push(m),
    });
    assert.equal(res.ok, false);
    assert.equal(res.exitCode, 1);
    assert.match(errs[0], /c1/);
    assert.match(errs[0], /deadbeef/);
    assert.match(errs[0], new RegExp(String(badStatus)));
    assert.match(errs[0], /infra failure/i);
  }
});

test('runEval rejects unsupported --cli for model-based suites', async () => {
  const errs = [];
  const res = await runEval({
    argv: ['memory-protocol', '--cli', 'agy'],
    error: (m) => errs.push(m),
  });
  assert.equal(res.ok, false);
  assert.equal(res.exitCode, 2);
  assert.match(errs[0], /not implemented yet/);
});

test('fails-on reports infra failure when harness script does not exist', async () => {
  const suite = {
    name: 'synthetic',
    method: 'eval/does-not-exist.mjs',
    cli: 'agy',
    owns: ['prompts/**'],
    cases: [{ id: 'c1', failsOn: 'deadbeef' }],
  };
  const errs = [];
  let spawned = false;
  const res = await runEval({
    argv: ['synthetic', '--mode', 'fails-on'],
    suites: [suite],
    checkout: (_root, ref) => ({ path: `/tmp/co-${ref}`, relPath: '', remove: () => {} }),
    spawn: () => { spawned = true; return 1; },
    error: (m) => errs.push(m),
  });
  assert.equal(res.ok, false);
  assert.equal(res.exitCode, 1);
  assert.equal(spawned, false);
  assert.match(errs[0], /missing script/i);
});

test('runEval accepts roles suite on agy and claude, passes --cli, --model and --effort, rejects other CLIs', async () => {
  const calls = [];
  const spawn = (script, argv) => { calls.push({ script, argv }); return 0; };
  const okRes = await runEval({ argv: ['roles', '--dry'], spawn });
  assert.equal(okRes.ok, true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].script.endsWith('/eval/methods/scenario/scenario.mjs'));
  assert.deepEqual(calls[0].argv.slice(0, 2), ['--cli', 'agy']);

  const claudeRes = await runEval({ argv: ['roles', '--cli', 'claude', '--model', 'sonnet', '--effort', 'low', '--dry'], spawn });
  assert.equal(claudeRes.ok, true);
  assert.deepEqual(calls[1].argv, ['--cli', 'claude', '--model', 'sonnet', '--effort', 'low', '--dry']);

  const errs = [];
  const badRes = await runEval({
    argv: ['roles', '--cli', 'opencode'],
    error: (m) => errs.push(m),
  });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.exitCode, 2);
  assert.match(errs[0], /not implemented yet/);
});

test('runEval rejects --model and --effort for agy and an invalid effort level', async () => {
  const errs = [];
  const agyRes = await runEval({ argv: ['roles', '--model', 'sonnet', '--dry'], spawn: () => 0, error: (m) => errs.push(m) });
  assert.equal(agyRes.ok, false);
  assert.equal(agyRes.exitCode, 2);
  assert.match(errs[0], /--model and --effort apply to cli 'claude' only/);

  const badEffort = await runEval({ argv: ['roles', '--cli', 'claude', '--effort', 'huge'], error: (m) => errs.push(m) });
  assert.equal(badEffort.exitCode, 2);
  assert.match(errs[1], /invalid --effort: huge/);
});

test('runEval rejects --model and --effort for suites that do not accept them, roles accepts', async () => {
  for (const name of ['memory-protocol', 'curate']) {
    const errs = [];
    const res = await runEval({ argv: [name, '--model', 'opus', '--effort', 'max', '--dry'], spawn: () => 0, error: (m) => errs.push(m) });
    assert.equal(res.ok, false, name);
    assert.equal(res.exitCode, 2, name);
    assert.match(errs[0], /does not accept --model or --effort/);
  }
  const ok = await runEval({ argv: ['roles', '--cli', 'claude', '--model', 'opus', '--effort', 'max', '--dry'], spawn: () => 0 });
  assert.equal(ok.ok, true);
});
