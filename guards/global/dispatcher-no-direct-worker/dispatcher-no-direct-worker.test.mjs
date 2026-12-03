import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import check from './check.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const repoFW = resolve(HERE, '../../..');
const FW = process.env.BANK_FRAMEWORK || (existsSync(join(repoFW, 'bin/bank.mjs')) ? repoFW : join(homedir(), '.config/luna-bank/framework'));
const load = rel => import(pathToFileURL(join(FW, rel)).href);

const { tmp } = await load('bin/testkit.mjs');
const { parse } = await load('bin/infra/frontmatter.mjs');
const { guardProblems } = await load('bin/entity/guard-lint.mjs');
const { matchGuard } = await load('bin/entity/guard-match.mjs');
const { runFixtures } = await load('bin/feature/guard-check.mjs');

const mkBankWithDispatcher = (project, handle) => {
  const bank = tmp();
  mkdirSync(join(bank, '.cache', 'roles', project), { recursive: true });
  writeFileSync(join(bank, '.cache', 'roles', project, 'dispatcher'), `${handle}\n`);
  return bank;
};

const withEnv = (vars, fn) => {
  const prev = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
};

const bashEv = (command, cwd) => ({
  hook_event_name: 'PreToolUse',
  session_id: 's1',
  cwd,
  tool_name: 'Bash',
  tool_input: { command },
});

test('GUARD.md passes guardProblems lint with zero errors and warnings', () => {
  const raw = readFileSync(join(HERE, 'GUARD.md'), 'utf8');
  const { fm, body } = parse(raw);
  assert.deepEqual(guardProblems('guards/global/dispatcher-no-direct-worker', fm, body, true), { bad: [], warn: [] });
  assert.equal(fm.event, 'before-tool');
  assert.equal(fm.effect, 'block');
  assert.equal(fm['match-tool'], 'Bash');
});

test('fixtures pass via runFixtures', async () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const r = await runFixtures({ id: 'dispatcher-no-direct-worker', scope: 'global', dir: HERE, fm });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('blocks registered dispatcher starting implementer or reviewer worker directly', () => {
  const handle = 'term_disp_123';
  const bank = mkBankWithDispatcher('proj-a', handle);
  const workDir = tmp();
  writeFileSync(join(workDir, 'impl.md'), 'Read prompts/agents/implementer.md\nDo work.\n');
  writeFileSync(join(workDir, 'lead.md'), '/lead LBF-34\n');

  withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: handle }, () => {
    const rImpl = check(bashEv('orca orchestration worker-start --spec "Read prompts/agents/implementer.md and act."', workDir));
    assert.equal(rImpl.fire, true);
    if (rImpl.detail) {
      assert.ok(rImpl.detail.length <= 200);
      assert.doesNotMatch(rImpl.detail, /term_disp_123/);
    }

    assert.equal(check(bashEv('orca orchestration worker-start --spec="Read /abs/prompts/agents/reviewer.md"', workDir)).fire, true);
    assert.equal(check(bashEv('orca orchestration worker-start --spec-file impl.md', workDir)).fire, true);
    assert.equal(check(bashEv("orca orchestration worker-start --spec-file - <<'EOF'\nRead prompts/agents/implementer.md\nEOF", workDir)).fire, true);

    assert.equal(check(bashEv('orca orchestration worker-start --spec "/lead LBF-34"', workDir)).fire, false);
    assert.equal(check(bashEv('orca orchestration worker-start --spec "Read prompts/commands/lead/SKILL.md"', workDir)).fire, false);
    assert.equal(check(bashEv('orca orchestration worker-start --spec-file lead.md', workDir)).fire, false);
    assert.equal(check(bashEv('orca orchestration worker-start --spec "Read prompts/agents/researcher.md"', workDir)).fire, false);
    assert.equal(check(bashEv('orca orchestration worker-start --task task_abc123 --agent claude', workDir)).fire, false);
    assert.equal(check(bashEv('orca orchestration worker-start --retry-of ctx_abc123 --agent claude', workDir)).fire, false);
    assert.equal(check(bashEv('orca orchestration worker-start --help', workDir)).fire, false);
  });
});

test('allows worker-start when ORCA_TERMINAL_HANDLE is unset or does not match any dispatcher file', () => {
  const bank = mkBankWithDispatcher('proj-a', 'term_disp_123');
  const workDir = tmp();
  const cmd = 'orca orchestration worker-start --spec "Read prompts/agents/implementer.md and act."';

  withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: undefined }, () => {
    assert.equal(check(bashEv(cmd, workDir)).fire, false);
  });

  withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: '' }, () => {
    assert.equal(check(bashEv(cmd, workDir)).fire, false);
  });

  withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_other_999' }, () => {
    assert.equal(check(bashEv(cmd, workDir)).fire, false);
  });

  withEnv({ MEMORY_BANK: tmp(), ORCA_TERMINAL_HANDLE: 'term_disp_123' }, () => {
    assert.equal(check(bashEv(cmd, workDir)).fire, false);
  });
});

test('blocks clause-prefixed worker-start and allows non-worker-start clause-prefixed commands', () => {
  const handle = 'term_disp_123';
  const bank = mkBankWithDispatcher('proj-a', handle);
  const workDir = tmp();
  const workerArgs = '--spec "Read prompts/agents/implementer.md and act."';

  withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: handle }, () => {
    assert.equal(check(bashEv(`if true; then orca orchestration worker-start ${workerArgs}; fi`, workDir)).fire, true);
    assert.equal(check(bashEv(`for x in 1; do orca orchestration worker-start ${workerArgs}; done`, workDir)).fire, true);
    assert.equal(check(bashEv(`if false; then echo ok; else orca orchestration worker-start ${workerArgs}; fi`, workDir)).fire, true);
    assert.equal(check(bashEv(`if true; then FOO=1 orca orchestration worker-start ${workerArgs}; fi`, workDir)).fire, true);
    assert.equal(check(bashEv('if true; then echo "Read prompts/agents/implementer.md"; fi', workDir)).fire, false);
    assert.equal(check(bashEv('for x in 1; do orca orchestration status; done', workDir)).fire, false);
  });
});

test('fails open on malformed events', () => {
  for (const e of [null, undefined, {}, 'x', 7, { tool_name: 'Read', tool_input: {} }]) {
    assert.equal(check(e).fire, false);
  }
});

test('blocks bank agent start and node /x/bank.mjs agent start for direct implementer/reviewer', () => {
  const handle = 'term_disp_123';
  const bank = mkBankWithDispatcher('proj-a', handle);
  const workDir = tmp();
  withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: handle }, () => {
    assert.equal(check(bashEv('bank agent start --spec "Read prompts/agents/implementer.md and act."', workDir)).fire, true);
    assert.equal(check(bashEv('node /x/bank.mjs agent start --spec "Read prompts/agents/reviewer.md and act."', workDir)).fire, true);
    assert.equal(check(bashEv('if true; then FOO=1 bank agent start --spec "Read prompts/agents/implementer.md"; fi', workDir)).fire, true);
    assert.equal(check(bashEv('bank agent start --spec "/lead LBF-34"', workDir)).fire, false);
    assert.equal(check(bashEv('node /x/bank.mjs agent start --spec "Read prompts/agents/researcher.md"', workDir)).fire, false);
  });
});

test('GUARD.md match-command matches orca, bank, unquoted and quoted bank.mjs paths', () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const workDir = tmp();
  const shouldMatch = [
    'orca orchestration worker-start --spec "x"',
    'bank agent start --spec "x"',
    'node /x/bank.mjs agent start --spec "x"',
    'node "/x/bank.mjs" agent start --spec "x"',
    "node '/x/bank.mjs' agent start --spec 'x'",
  ];
  for (const cmd of shouldMatch) {
    assert.equal(matchGuard(fm, bashEv(cmd, workDir)), true, `expected match-command to match: ${cmd}`);
  }
  assert.equal(matchGuard(fm, bashEv('echo "node /x/bank.mjs agent start"', workDir)), false);
});
