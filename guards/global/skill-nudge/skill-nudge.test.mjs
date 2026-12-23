import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import check from './check.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const repoFW = resolve(HERE, '../../..');
const FW = process.env.BANK_FRAMEWORK || (existsSync(join(repoFW, 'bin/bank.mjs')) ? repoFW : join(homedir(), '.config/luna-bank/framework'));
const load = rel => import(pathToFileURL(join(FW, rel)).href);

const { tmp, mkrepo } = await load('bin/testkit.mjs');
const { parse } = await load('bin/infra/frontmatter.mjs');
const { matchCommand, runsCommand } = await load('bin/entity/skill.mjs');
const { project } = await load('bin/infra/git.mjs');
const { guardProblems } = await load('bin/entity/guard-lint.mjs');
const { runFixtures } = await load('bin/feature/guard/guard-check.mjs');

const runWithBank = (event, dir, bank) => {
  const old = process.env.MEMORY_BANK;
  process.env.MEMORY_BANK = bank;
  try {
    return check(event, { state: { dir } });
  } finally {
    if (old === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = old;
  }
};

const runWithHome = (event, dir, bank, home) => {
  const old = process.env.MEMORY_BANK, oldHome = process.env.HOME;
  process.env.MEMORY_BANK = bank;
  process.env.HOME = home;
  try {
    return check(event, { state: { dir } });
  } finally {
    if (old === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = old;
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  }
};

const writeSkill = (bank, scope, name, trigger) => {
  const d = join(bank, 'skills', scope, name);
  mkdirSync(d, { recursive: true });
  const trigLine = trigger ? `match-command: ${trigger}\n` : '';
  writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: "Test skill."\nsource: user order 2026-11-27\ncreated: 2026-11-27\n${trigLine}---\nBody.\n`);
};

const bashEv = (command, extra = {}) => ({
  hook_event_name: 'PostToolUse', session_id: 's1', cwd: '/tmp', tool_name: 'Bash', tool_input: { command }, ...extra,
});

test('GUARD.md passes guardProblems lint with zero errors and warnings, and never blocks', () => {
  const raw = readFileSync(join(HERE, 'GUARD.md'), 'utf8');
  const { fm, body } = parse(raw);
  assert.deepEqual(guardProblems('guards/global/skill-nudge', fm, body, true), { bad: [], warn: [] });
  assert.equal(fm.event, 'after-tool');
  assert.equal(fm.effect, 'inject');
});

test('fixtures pass via runFixtures', async () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const r = await runFixtures({ id: 'skill-nudge', scope: 'global', dir: HERE, fm });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('parity: check.mjs agrees with framework matchCommand/runsCommand on a probe table', () => {
  const probes = [
    ['\\bbacklog add\\b', 'node bin/bank.mjs backlog add feat-x'],
    ['\\bbacklog add\\b', 'echo "backlog add feat-x"'],
    ['\\bbacklog add\\b', "echo 'backlog add feat-x'"],
    ['\\bbacklog add\\b', "cat <<'EOF'\nbacklog add feat-x\nEOF"],
    ['\\bbacklog add\\b', 'cat <<-EOF\n\tbacklog add feat-x\n\tEOF'],
    ['\\bbacklog add\\b', 'echo "say \\"backlog add\\"" && git status'],
    ['\\bbacklog add\\b', 'echo "ok" && backlog add item'],
    ['\\bpi -p\\b', 'pi -p "hello"'],
    ['\\bpi -p\\b', 'git commit -m "run pi -p"'],
    ['\\bopencode run\\b', 'cd /tmp && opencode run --standalone'],
    ['\\bclaude -p\\b', 'claude -p "hi"'],
    ['gh(-axi)? pr (create|edit)', 'gh-axi pr create --title "x"'],
    ['gh(-axi)? pr (create|edit)', 'gh pr edit 42'],
    ['gh(-axi)? pr (create|edit)', 'echo "gh pr create"'],
    ['(^|[;&|]\\s*)git worktree add\\b', 'cd /r && git worktree add .worktrees/a -b a'],
    ['(^|[;&|]\\s*)git worktree add\\b', 'echo foo\ngit worktree add .worktrees/a -b a'],
  ];

  for (const [pattern, cmd] of probes) {
    const bank = tmp(), state = tmp();
    writeSkill(bank, 'global', 'probe-skill', `"${pattern}"`);
    const fwRe = matchCommand({ 'match-command': pattern });
    const expected = runsCommand(fwRe, cmd);
    const actual = runWithBank(bashEv(cmd, { session_id: 'p1' }), state, bank);
    assert.equal(actual.fire, expected, `pattern=${pattern} cmd=${JSON.stringify(cmd)}`);
    if (expected) {
      assert.match(actual.detail, /probe-skill/);
      assert.ok(!actual.detail.includes(cmd), 'detail must not leak the raw command');
    }
  }
});

test('loaded-skill detection mirrors skill-use.mjs: Skill, Read SKILL.md, and Bash SKILL.md suppress fire; quoted/heredoc mention does not', () => {
  const bank = tmp();
  writeSkill(bank, 'global', 'wt-skill', '"\\bgit worktree add\\b"');

  // 1. Skill tool (with namespace prefix)
  const d1 = tmp();
  assert.equal(runWithBank({ hook_event_name: 'PostToolUse', session_id: 's-skill', cwd: '/tmp', tool_name: 'Skill', tool_input: { skill: 'luna:wt-skill' } }, d1, bank).fire, false);
  assert.equal(runWithBank(bashEv('git worktree add .worktrees/a -b a', { session_id: 's-skill' }), d1, bank).fire, false);

  // 2. Read SKILL.md
  const d2 = tmp();
  assert.equal(runWithBank({ hook_event_name: 'PostToolUse', session_id: 's-read', cwd: '/tmp', tool_name: 'Read', tool_input: { file_path: '/bank/skills/global/wt-skill/SKILL.md' } }, d2, bank).fire, false);
  assert.equal(runWithBank(bashEv('git worktree add .worktrees/b -b b', { session_id: 's-read' }), d2, bank).fire, false);

  // 3. Bash reading <name>/SKILL.md
  const d3 = tmp();
  assert.equal(runWithBank(bashEv('cat ~/bank/skills/global/wt-skill/SKILL.md', { session_id: 's-cat' }), d3, bank).fire, false);
  assert.equal(runWithBank(bashEv('git worktree add .worktrees/c -b c', { session_id: 's-cat' }), d3, bank).fire, false);

  // 4. Heredoc mention of SKILL.md does NOT count as loaded
  const d4 = tmp();
  assert.equal(runWithBank(bashEv("cat > n.md <<'EOF'\nsee skills/global/wt-skill/SKILL.md\nEOF", { session_id: 's-hdoc' }), d4, bank).fire, false);
  assert.equal(runWithBank(bashEv('git worktree add .worktrees/d -b d', { session_id: 's-hdoc' }), d4, bank).fire, true);
});

test('scope: project skill fires only in its own project (including worktrees), global fires everywhere; parity with project(cwd)', () => {
  const bank = tmp(), state = tmp();
  const repoA = mkrepo('alpha'), repoB = mkrepo('beta');
  const wtA = join(tmp(), 'wt-alpha');
  execFileSync('git', ['worktree', 'add', '-b', 'feat-x', wtA], { cwd: repoA, stdio: 'ignore' });

  const projA = project(repoA), projB = project(repoB), projWt = project(wtA);
  assert.equal(projWt, projA);
  writeSkill(bank, projA, 'alpha-tool', '"\\balpha-cli\\b"');
  writeSkill(bank, projB, 'beta-tool', '"\\bbeta-cli\\b"');
  writeSkill(bank, 'global', 'global-tool', '"\\bglobal-cli\\b"');

  assert.equal(runWithBank(bashEv('alpha-cli run', { cwd: repoA }), state, bank).fire, true);
  assert.equal(runWithBank(bashEv('alpha-cli run', { cwd: wtA }), state, bank).fire, true);
  assert.equal(runWithBank(bashEv('alpha-cli run', { cwd: repoB }), state, bank).fire, false);
  assert.equal(runWithBank(bashEv('beta-cli run', { cwd: repoA }), state, bank).fire, false);
  assert.equal(runWithBank(bashEv('global-cli run', { cwd: repoB }), state, bank).fire, true);
});

test('subagent isolation: main loading a skill does not suppress fire for a subagent with distinct agent_id', () => {
  const bank = tmp(), state = tmp();
  writeSkill(bank, 'global', 'op-skill', '"\\bopencode run\\b"');

  assert.equal(runWithBank({ hook_event_name: 'PostToolUse', session_id: 's1', cwd: '/tmp', tool_name: 'Skill', tool_input: { skill: 'op-skill' } }, state, bank).fire, false);
  assert.equal(runWithBank(bashEv('opencode run --standalone', { session_id: 's1' }), state, bank).fire, false);
  assert.equal(runWithBank(bashEv('opencode run --standalone', { session_id: 's1', agent_id: 'sub1' }), state, bank).fire, true);
  assert.equal(runWithBank({ hook_event_name: 'PostToolUse', session_id: 's1', agent_id: 'sub1', cwd: '/tmp', tool_name: 'Skill', tool_input: { skill: 'op-skill' } }, state, bank).fire, false);
  assert.equal(runWithBank(bashEv('opencode run --standalone', { session_id: 's1', agent_id: 'sub1' }), state, bank).fire, false);
});

test('silent while group memory is on and nudges again when state is off, absent or unreadable', () => {
  const bank = tmp(), state = tmp(), home = tmp();
  writeSkill(bank, 'global', 'group-skill', '"\\bgroup-cli\\b"');
  const stateDir = join(home, '.config', 'luna-bank', 'group-memory');
  mkdirSync(stateDir, { recursive: true });
  const statePath = join(stateDir, 'state.json');

  writeFileSync(statePath, JSON.stringify({ on: true }));
  assert.deepEqual(runWithHome(bashEv('group-cli run', { session_id: 'g1' }), state, bank, home), { fire: false });

  writeFileSync(statePath, JSON.stringify({ on: false }));
  const off = runWithHome(bashEv('group-cli run', { session_id: 'g1' }), state, bank, home);
  assert.equal(off.fire, true);
  assert.match(off.detail, /group-skill/);

  writeFileSync(statePath, '{not json');
  const bad = runWithHome(bashEv('group-cli run', { session_id: 'g1' }), state, bank, home);
  assert.equal(bad.fire, true);
  assert.match(bad.detail, /group-skill/);

  unlinkSync(statePath);
  const absent = runWithHome(bashEv('group-cli run', { session_id: 'g1' }), state, bank, home);
  assert.equal(absent.fire, true);
  assert.match(absent.detail, /group-skill/);
});

test('writes nothing to ctx.state.dir when session does not load a skill; fails open without state dir', () => {
  const bank = tmp(), state = tmp();
  writeSkill(bank, 'global', 'op-skill', '"\\bopencode run\\b"');

  assert.equal(runWithBank({ hook_event_name: 'PostToolUse', session_id: 's1', cwd: '/tmp', tool_name: 'Read', tool_input: { file_path: '/repo/bin/bank.mjs' } }, state, bank).fire, false);
  assert.equal(runWithBank(bashEv('git status', { session_id: 's1' }), state, bank).fire, false);
  assert.equal(runWithBank(bashEv('opencode run', { session_id: 's1' }), state, bank).fire, true);
  assert.deepEqual(readdirSync(state), []);

  assert.equal(runWithBank(bashEv('opencode run', { session_id: 's1' }), '', bank).fire, true);
  assert.equal(runWithBank({ hook_event_name: 'PostToolUse', session_id: 's1', cwd: '/tmp', tool_name: 'Skill', tool_input: { skill: 'op-skill' } }, '', bank).fire, false);
});
