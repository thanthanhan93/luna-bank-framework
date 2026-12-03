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

const mkAgentsRepo = (roles = ['implementer', 'reviewer', 'researcher']) => {
  const dir = tmp();
  mkdirSync(join(dir, 'prompts', 'agents'), { recursive: true });
  for (const r of roles) writeFileSync(join(dir, 'prompts', 'agents', `${r}.md`), `# ${r}\n`);
  return dir;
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
  assert.deepEqual(guardProblems('guards/global/orca-worker-role', fm, body, true), { bad: [], warn: [] });
  assert.equal(fm.event, 'before-tool');
  assert.equal(fm.effect, 'block');
  assert.equal(fm['match-tool'], 'Bash');
  assert.match(body, /prompts\/agents\/<role>\.md/);
});

test('fixtures pass via runFixtures', async () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const r = await runFixtures({ id: 'orca-worker-role', scope: 'global', dir: HERE, fm });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('blocks worker-start with missing or unlisted role across --spec, --spec-file, and heredoc', () => {
  const repo = mkAgentsRepo();
  writeFileSync(join(repo, 'good.md'), 'Read prompts/agents/implementer.md\nDo work.\n');
  writeFileSync(join(repo, 'bad.md'), 'Do work without role.\n');
  writeFileSync(join(repo, 'ghost.md'), 'Read prompts/agents/phantom.md\nDo work.\n');

  const cases = [
    ['orca orchestration worker-start --spec "Read prompts/agents/implementer.md and act."', false],
    ['orca orchestration worker-start --spec="Read /abs/prompts/agents/reviewer.md"', false],
    ['orca orchestration worker-start --spec "No role line here"', true],
    ['orca orchestration worker-start --spec "Read prompts/agents/phantom.md"', true],
    ['orca orchestration worker-start --spec-file good.md', false],
    ['orca orchestration worker-start --spec-file=good.md', false],
    ['orca orchestration worker-start --spec-file bad.md', true],
    ['orca orchestration worker-start --spec-file ghost.md', true],
    ['orca orchestration worker-start --spec "Read prompts/commands/lead/SKILL.md and act as item lead."', false],
    ['orca orchestration worker-start --spec "Read /abs/worker.md before anything else.\n/lead lead-as-command"', false],
    ['orca orchestration worker-start --spec "/lead lead-as-command"', false],
    ["orca orchestration worker-start --agent claude --spec-file - <<'EOF'\nRead /abs/worker.md before anything else.\n/lead my-item-123\nEOF", false],
    ['orca orchestration worker-start --spec "/lead"', true],
    ['orca orchestration worker-start --spec "See /lead foo in middle"', true],
    ['orca orchestration worker-start --spec "Read prompts/commands/other/SKILL.md"', true],
    ["orca orchestration worker-start --agent claude --spec-file - <<'EOF'\nRead prompts/agents/researcher.md\nEOF", false],
    ["orca orchestration worker-start --agent claude --spec-file - <<-EOF\n\tRead prompts/commands/lead/SKILL.md\nEOF", false],
    ["orca orchestration worker-start --agent claude --spec-file - <<-EOF\n\tRead prompts/agents/lead.md\nEOF", true],
    ["orca orchestration worker-start \\\n  --agent claude \\\n  --spec-file - <<'EOF'\nNo role here\nEOF", true],
    ["cat <<'EOF' | orca orchestration worker-start --agent claude --spec-file -\nRead prompts/agents/implementer.md\nEOF", false],
    ["cat <<'EOF' | orca orchestration worker-start --agent claude --spec-file -\nNo role in piped heredoc\nEOF", true],
    ['orca orchestration worker-start --task task_abc123 --agent claude', false],
    ['orca orchestration worker-start --retry-of ctx_abc123 --agent claude', false],
    ['orca orchestration worker-start --retry-of=ctx_abc123', false],
    ['orca orchestration worker-start --agent claude --worktree current', true],
    ['orca orchestration worker-start --help', false],
    ['echo "orca orchestration worker-start --spec foo"', false],
    ["cat <<'EOF'\norca orchestration worker-start --spec foo\nEOF", false],
  ];

  for (const [cmd, expectFire] of /** @type {Array<[string, boolean]>} */ (cases)) {
    const r = check(bashEv(cmd, repo));
    assert.equal(r.fire, expectFire, cmd);
    if (expectFire && r.detail) {
      assert.ok(r.detail.length <= 200);
      assert.doesNotMatch(r.detail, /phantom|No role/);
    }
  }
});

test('resolves prompts/agents from nested cwd, cd prefix, and BANK_FRAMEWORK fallback; fails open when none exist', () => {
  const repo = mkAgentsRepo(['implementer']);
  const sub = join(repo, 'nested', 'dir');
  mkdirSync(sub, { recursive: true });
  assert.equal(check(bashEv('orca orchestration worker-start --spec "no role"', sub)).fire, true);
  assert.equal(check(bashEv('orca orchestration worker-start --spec "Read prompts/agents/implementer.md"', sub)).fire, false);

  const other = tmp();
  const emptyFw = tmp();
  const prevFw = process.env.BANK_FRAMEWORK;
  try {
    process.env.BANK_FRAMEWORK = repo;
    assert.equal(check(bashEv(`cd ${repo} && orca orchestration worker-start --spec "no role"`, other)).fire, true);
    assert.equal(check(bashEv('orca orchestration worker-start --spec "no role"', other)).fire, true);
    assert.equal(check(bashEv('orca orchestration worker-start --spec "Read ~/.config/luna-bank/framework/prompts/agents/implementer.md"', other)).fire, false);
    assert.equal(check(bashEv('orca orchestration worker-start --spec "Read ~/.config/luna-bank/framework/prompts/agents/phantom.md"', other)).fire, true);

    process.env.BANK_FRAMEWORK = emptyFw;
    assert.equal(check(bashEv('orca orchestration worker-start --spec "no role"', other)).fire, false);
  } finally {
    if (prevFw === undefined) delete process.env.BANK_FRAMEWORK;
    else process.env.BANK_FRAMEWORK = prevFw;
  }
});

test('fails open on malformed events', () => {
  for (const e of [null, undefined, {}, 'x', 7, { tool_name: 'Read', tool_input: {} }]) {
    assert.equal(check(e).fire, false);
  }
});

test('accepts bank agent start and node /x/bank.mjs agent start with same verdicts as orca form', () => {
  const repo = mkAgentsRepo();
  const cases = [
    ['bank agent start --spec "No role line here"', true],
    ['bank agent start --spec "Read prompts/agents/implementer.md and act."', false],
    ['FOO=1 bank agent start --agent claude --spec "No role"', true],
    ['if true; then bank agent start --spec "Read prompts/agents/reviewer.md"; fi', false],
    ['node /x/bank.mjs agent start --spec "No role line here"', true],
    ['node /x/bank.mjs agent start --spec "Read prompts/agents/implementer.md and act."', false],
    ['FOO=1 node /x/bank.mjs agent start --spec "No role"', true],
    ['bank agent start --task task_abc123 --agent claude', false],
    ['echo "bank agent start --spec foo"', false],
  ];
  for (const [cmd, expectFire] of /** @type {Array<[string, boolean]>} */ (cases)) {
    assert.equal(check(bashEv(cmd, repo)).fire, expectFire, cmd);
  }
});

test('GUARD.md match-command matches orca, bank, unquoted and quoted bank.mjs paths', () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const repo = mkAgentsRepo();
  const shouldMatch = [
    'orca orchestration worker-start --spec "x"',
    'bank agent start --spec "x"',
    'node /x/bank.mjs agent start --spec "x"',
    'node "/x/bank.mjs" agent start --spec "x"',
    "node '/x/bank.mjs' agent start --spec 'x'",
  ];
  for (const cmd of shouldMatch) {
    assert.equal(matchGuard(fm, bashEv(cmd, repo)), true, `expected match-command to match: ${cmd}`);
  }
  assert.equal(matchGuard(fm, bashEv('echo "node /x/bank.mjs agent start"', repo)), false);
});
