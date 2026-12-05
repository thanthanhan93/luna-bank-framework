import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
  writeFileSync(join(repo, 'good.md'), 'Read prompts/agents/researcher.md\nDo work.\n');
  writeFileSync(join(repo, 'bad.md'), 'Do work without role.\n');
  writeFileSync(join(repo, 'ghost.md'), 'Read prompts/agents/phantom.md\nDo work.\n');

  const cases = [
    ['orca orchestration worker-start --spec "Read prompts/agents/researcher.md and act."', false],
    ['orca orchestration worker-start --spec="Read /abs/prompts/agents/researcher.md"', false],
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
    ["cat <<'EOF' | orca orchestration worker-start --agent claude --spec-file -\nRead prompts/agents/researcher.md\nEOF", false],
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
  const repo = mkAgentsRepo(['researcher']);
  const sub = join(repo, 'nested', 'dir');
  mkdirSync(sub, { recursive: true });
  assert.equal(check(bashEv('orca orchestration worker-start --spec "no role"', sub)).fire, true);
  assert.equal(check(bashEv('orca orchestration worker-start --spec "Read prompts/agents/researcher.md"', sub)).fire, false);

  const other = tmp();
  const emptyFw = tmp();
  const prevFw = process.env.BANK_FRAMEWORK;
  try {
    process.env.BANK_FRAMEWORK = repo;
    assert.equal(check(bashEv(`cd ${repo} && orca orchestration worker-start --spec "no role"`, other)).fire, true);
    assert.equal(check(bashEv('orca orchestration worker-start --spec "no role"', other)).fire, true);
    assert.equal(check(bashEv('orca orchestration worker-start --spec "Read ~/.config/luna-bank/framework/prompts/agents/researcher.md"', other)).fire, false);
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

test('blocks implementer/reviewer worker-start unless --worktree path:<p> is an Orca child of caller', () => {
  const caller = mkAgentsRepo(['implementer', 'reviewer', 'researcher']);
  execFileSync('git', ['init', '-q'], { cwd: caller });
  const child = tmp();
  const sibling = tmp();
  const orphan = tmp();

  const worktrees = new Map([
    [caller, { id: 'repo::caller', parentWorktreeId: null }],
    [child, { id: 'repo::child', parentWorktreeId: 'repo::caller' }],
    [sibling, { id: 'repo::sibling', parentWorktreeId: 'repo::other' }],
    [orphan, { id: 'repo::orphan', parentWorktreeId: null }],
  ]);
  const lookupWorktree = dir => worktrees.get(dir) ?? { notFound: true };

  const callerBlockCases = [
    ['p == caller', `orca orchestration worker-start --worktree path:${caller} --spec "Read prompts/agents/implementer.md"`],
    ['p == . (caller)', 'orca orchestration worker-start --worktree path:. --spec "Read prompts/agents/reviewer.md"'],
  ];

  for (const [label, cmd] of callerBlockCases) {
    const r = check(bashEv(cmd, caller), { lookupWorktree });
    assert.equal(r.fire, true, `expected block for ${label}`);
    assert.ok(r.detail.length < 200, `expected detail < 200 chars for ${label}, got ${r.detail.length}`);
    assert.match(r.detail, /child worktree/i, `expected child worktree instruction in detail for ${label}`);
    assert.doesNotMatch(r.detail, /orca worktree set/, `did not expect orca worktree set on caller path for ${label}`);
  }

  const blockCases = [
    ['no --worktree (implementer)', 'orca orchestration worker-start --spec "Read prompts/agents/implementer.md"'],
    ['--worktree current (implementer)', 'orca orchestration worker-start --worktree current --spec "Read prompts/agents/implementer.md"'],
    ['--worktree current (reviewer)', 'orca orchestration worker-start --worktree current --spec "Read prompts/agents/reviewer.md"'],
    ['wrong parent', `orca orchestration worker-start --worktree path:${sibling} --spec "Read prompts/agents/implementer.md"`],
    ['no parent', `orca orchestration worker-start --worktree path:${orphan} --spec "Read prompts/agents/reviewer.md"`],
  ];

  for (const [label, cmd] of blockCases) {
    const r = check(bashEv(cmd, caller), { lookupWorktree });
    assert.equal(r.fire, true, `expected block for ${label}`);
    assert.ok(r.detail.length < 200, `expected detail < 200 chars for ${label}, got ${r.detail.length}`);
    assert.match(r.detail, /orca worktree set --worktree path:<p> --parent-worktree current/, `expected fix command in detail for ${label}`);
  }

  const longSegment = 'a'.repeat(80);
  const longSibling = join(tmp(), longSegment, 'nested', longSegment, 'child-wt');
  const longBlock = check(
    bashEv(`orca orchestration worker-start --worktree path:${longSibling} --spec "Read prompts/agents/reviewer.md"`, caller),
    { lookupWorktree },
  );
  assert.equal(longBlock.fire, true, 'expected block for realistic long non-child path');
  assert.ok(longBlock.detail.length < 200, `expected detail < 200 chars for long path, got ${longBlock.detail.length}`);
  assert.match(longBlock.detail, /orca worktree set --worktree path:<p> --parent-worktree current/);

  const passChildImpl = check(
    bashEv(`orca orchestration worker-start --worktree path:${child} --spec "Read prompts/agents/implementer.md"`, caller),
    { lookupWorktree },
  );
  assert.equal(passChildImpl.fire, false, 'child worktree implementer should pass');

  const passChildRev = check(
    bashEv(`orca orchestration worker-start --worktree path:${child} --spec "Read prompts/agents/reviewer.md"`, caller),
    { lookupWorktree },
  );
  assert.equal(passChildRev.fire, false, 'child worktree reviewer should pass');

  const passOtherRole = check(
    bashEv('orca orchestration worker-start --worktree current --spec "Read prompts/agents/researcher.md"', caller),
    { lookupWorktree },
  );
  assert.equal(passOtherRole.fire, false, 'researcher with --worktree current should pass');

  const passLead = check(
    bashEv('orca orchestration worker-start --worktree current --spec "/lead lbf-93"', caller),
    { lookupWorktree },
  );
  assert.equal(passLead.fire, false, 'lead spawn with --worktree current should pass');

  const passLeadSkill = check(
    bashEv('orca orchestration worker-start --worktree current --spec "Read prompts/commands/lead/SKILL.md and act as item lead."', caller),
    { lookupWorktree },
  );
  assert.equal(passLeadSkill.fire, false, 'pure lead SKILL.md spawn with --worktree current should pass');

  const blockRevWithLead = check(
    bashEv('orca orchestration worker-start --worktree current --spec "Read prompts/agents/reviewer.md and prompts/commands/lead/SKILL.md"', caller),
    { lookupWorktree },
  );
  assert.equal(blockRevWithLead.fire, true, 'reviewer + lead SKILL.md with --worktree current must block');

  const blockImplWithLeadSlash = check(
    bashEv('orca orchestration worker-start --worktree current --spec "Read prompts/agents/implementer.md\n/lead lbf-93"', caller),
    { lookupWorktree },
  );
  assert.equal(blockImplWithLeadSlash.fire, true, 'implementer + /lead with --worktree current must block');

  const passRevWithLeadChild = check(
    bashEv(`orca orchestration worker-start --worktree path:${child} --spec "Read prompts/agents/reviewer.md and prompts/commands/lead/SKILL.md"`, caller),
    { lookupWorktree },
  );
  assert.equal(passRevWithLeadChild.fire, false, 'reviewer + lead SKILL.md with child worktree should pass');
});
