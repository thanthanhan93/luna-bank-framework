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
const { runFixtures } = await load('bin/feature/guard/guard-check.mjs');

const MODELS_MD = cell => [
  '| pstack role | claude | opencode | agy |',
  '| --- | --- | --- | --- |',
  '| reviewer | opus | jet-executor/glm-5p3 | gemini-4-neon |',
  `| lead | ${cell} | jet-planner/glm-5p3-flash | - |`,
  '',
].join('\n');

const mkAgentsRepo = (roles = ['implementer', 'reviewer', 'researcher'], leadCell = 'role-lead') => {
  const dir = tmp();
  mkdirSync(join(dir, 'prompts', 'agents'), { recursive: true });
  for (const r of roles) writeFileSync(join(dir, 'prompts', 'agents', `${r}.md`), `# ${r}\n`);
  if (leadCell) {
    mkdirSync(join(dir, 'prompts', 'pstack'), { recursive: true });
    writeFileSync(join(dir, 'prompts', 'pstack', 'models.md'), MODELS_MD(leadCell));
  }
  return dir;
};

const LEAD_FLAGS = '--agent claude --model role-lead --effort high';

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
    [`orca orchestration worker-start ${LEAD_FLAGS} --spec "Read prompts/commands/lead/SKILL.md and act as item lead."`, false],
    [`orca orchestration worker-start ${LEAD_FLAGS} --spec "Read /abs/worker.md before anything else.\n/lead lead-as-command"`, false],
    [`orca orchestration worker-start ${LEAD_FLAGS} --spec "/lead lead-as-command"`, false],
    [`orca orchestration worker-start ${LEAD_FLAGS} --spec-file - <<'EOF'\nRead /abs/worker.md before anything else.\n/lead my-item-123\nEOF`, false],
    ['orca orchestration worker-start --spec "/lead"', true],
    ['orca orchestration worker-start --spec "See /lead foo in middle"', true],
    ['orca orchestration worker-start --spec "Read prompts/commands/other/SKILL.md"', true],
    ["orca orchestration worker-start --agent claude --spec-file - <<'EOF'\nRead prompts/agents/researcher.md\nEOF", false],
    [`orca orchestration worker-start ${LEAD_FLAGS} --spec-file - <<-EOF\n\tRead prompts/commands/lead/SKILL.md\nEOF`, false],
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

test('allows shared lead worktree for implementer and parallel reviewers, isolated child worktrees for parallel implementations, and blocks invalid worktrees', () => {
  const caller = mkAgentsRepo(['implementer', 'reviewer', 'researcher']);
  execFileSync('git', ['init', '-q'], { cwd: caller });
  const childA = tmp();
  const childB = tmp();
  const sibling = tmp();
  const orphan = tmp();

  const worktrees = new Map([
    [caller, { id: 'repo::caller', parentWorktreeId: null }],
    [childA, { id: 'repo::child-a', parentWorktreeId: 'repo::caller' }],
    [childB, { id: 'repo::child-b', parentWorktreeId: 'repo::caller' }],
    [sibling, { id: 'repo::sibling', parentWorktreeId: 'repo::other' }],
    [orphan, { id: 'repo::orphan', parentWorktreeId: null }],
  ]);
  const lookupWorktree = dir => worktrees.get(dir) ?? { notFound: true };

  const sharedPassCases = [
    ['--worktree current (implementer)', 'orca orchestration worker-start --worktree current --spec "Read prompts/agents/implementer.md"'],
    ['--worktree path:<caller> (implementer)', `orca orchestration worker-start --worktree path:${caller} --spec "Read prompts/agents/implementer.md"`],
    ['--worktree path:. (implementer)', 'orca orchestration worker-start --worktree path:. --spec "Read prompts/agents/implementer.md"'],
    ['--worktree current (reviewer 1)', 'orca orchestration worker-start --worktree current --spec "Read prompts/agents/reviewer.md\nReview spec."'],
    ['--worktree path:<caller> (parallel reviewer 2)', `orca orchestration worker-start --worktree path:${caller} --spec "Read prompts/agents/reviewer.md\nReview standards."`],
    ['--worktree path:. (parallel reviewer 3)', 'orca orchestration worker-start --worktree path:. --spec "Read prompts/agents/reviewer.md\nReview security."'],
  ];

  for (const [label, cmd] of sharedPassCases) {
    const r = check(bashEv(cmd, caller), { lookupWorktree });
    assert.equal(r.fire, false, `expected pass on shared lead worktree for ${label}`);
  }

  const parallelImplPassCases = [
    ['isolated parallel implementer A', `orca orchestration worker-start --worktree path:${childA} --spec "Read prompts/agents/implementer.md\nSlice A"`],
    ['isolated parallel implementer B', `orca orchestration worker-start --worktree path:${childB} --spec "Read prompts/agents/implementer.md\nSlice B"`],
    ['reviewer on child worktree', `orca orchestration worker-start --worktree path:${childA} --spec "Read prompts/agents/reviewer.md"`],
  ];

  for (const [label, cmd] of parallelImplPassCases) {
    const r = check(bashEv(cmd, caller), { lookupWorktree });
    assert.equal(r.fire, false, `expected pass for ${label}`);
  }

  const missingOrBadSelectorCases = [
    ['no --worktree (implementer)', 'orca orchestration worker-start --spec "Read prompts/agents/implementer.md"'],
    ['no --worktree (reviewer)', 'orca orchestration worker-start --spec "Read prompts/agents/reviewer.md"'],
    ['--worktree new-top-level (implementer)', 'orca orchestration worker-start --worktree new-top-level --spec "Read prompts/agents/implementer.md"'],
    ['--worktree new-child (implementer)', 'orca orchestration worker-start --worktree new-child --spec "Read prompts/agents/implementer.md"'],
    ['--worktree branch:foo (reviewer)', 'orca orchestration worker-start --worktree branch:foo --spec "Read prompts/agents/reviewer.md"'],
  ];

  for (const [label, cmd] of missingOrBadSelectorCases) {
    const r = check(bashEv(cmd, caller), { lookupWorktree });
    assert.equal(r.fire, true, `expected block for ${label}`);
    assert.ok(r.detail.length < 200, `expected detail < 200 chars for ${label}, got ${r.detail.length}`);
    assert.match(r.detail, /--worktree current/, `expected --worktree current guidance in detail for ${label}`);
  }

  const nonChildBlockCases = [
    ['wrong parent (implementer)', `orca orchestration worker-start --worktree path:${sibling} --spec "Read prompts/agents/implementer.md"`],
    ['no parent (reviewer)', `orca orchestration worker-start --worktree path:${orphan} --spec "Read prompts/agents/reviewer.md"`],
  ];

  for (const [label, cmd] of nonChildBlockCases) {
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

  const passOtherRole = check(
    bashEv('orca orchestration worker-start --worktree current --spec "Read prompts/agents/researcher.md"', caller),
    { lookupWorktree },
  );
  assert.equal(passOtherRole.fire, false, 'researcher with --worktree current should pass');

  const passLead = check(
    bashEv(`orca orchestration worker-start ${LEAD_FLAGS} --worktree current --spec "/lead lbf-93"`, caller),
    { lookupWorktree },
  );
  assert.equal(passLead.fire, false, 'lead spawn with --worktree current should pass');

  const passLeadSkill = check(
    bashEv(`orca orchestration worker-start ${LEAD_FLAGS} --worktree current --spec "Read prompts/commands/lead/SKILL.md and act as item lead."`, caller),
    { lookupWorktree },
  );
  assert.equal(passLeadSkill.fire, false, 'pure lead SKILL.md spawn with --worktree current should pass');

  const blockRevWithLeadNoWt = check(
    bashEv('orca orchestration worker-start --spec "Read prompts/agents/reviewer.md and prompts/commands/lead/SKILL.md"', caller),
    { lookupWorktree },
  );
  assert.equal(blockRevWithLeadNoWt.fire, true, 'reviewer + lead SKILL.md without --worktree must block');

  const blockImplWithLeadSibling = check(
    bashEv(`orca orchestration worker-start --worktree path:${sibling} --spec "Read prompts/agents/implementer.md\n/lead lbf-101"`, caller),
    { lookupWorktree },
  );
  assert.equal(blockImplWithLeadSibling.fire, true, 'implementer + /lead with sibling worktree must block');

  const passRevWithLeadCurrent = check(
    bashEv('orca orchestration worker-start --worktree current --spec "Read prompts/agents/reviewer.md and prompts/commands/lead/SKILL.md"', caller),
    { lookupWorktree },
  );
  assert.equal(passRevWithLeadCurrent.fire, false, 'reviewer + lead SKILL.md with --worktree current should pass');

  const passRevWithLeadChild = check(
    bashEv(`orca orchestration worker-start --worktree path:${childA} --spec "Read prompts/agents/reviewer.md and prompts/commands/lead/SKILL.md"`, caller),
    { lookupWorktree },
  );
  assert.equal(passRevWithLeadChild.fire, false, 'reviewer + lead SKILL.md with child worktree should pass');
});

test('blocks role-less worker-start after leading shell keywords and allows valid role in loops', () => {
  const repo = mkAgentsRepo(['implementer', 'reviewer', 'researcher']);
  const other = tmp();

  const blockCases = [
    'for n in 1 2; do orca orchestration worker-start --worktree current --spec "no role"; done',
    'for n in 1 2; do FOO=1 orca orchestration worker-start --worktree current --spec "no role"; done',
    'if true; then orca orchestration worker-start --worktree current --spec "no role"; fi',
    'if false; then echo ok; else orca orchestration worker-start --worktree current --spec "no role"; fi',
    'while true; do orca orchestration worker-start --worktree current --spec "no role"; done',
    'until false; do orca orchestration worker-start --worktree current --spec "no role"; done',
    '{ orca orchestration worker-start --worktree current --spec "no role"; }',
    '( orca orchestration worker-start --worktree current --spec "no role" )',
    '(orca orchestration worker-start --worktree current --spec "no role")',
  ];

  for (const cmd of blockCases) {
    const r = check(bashEv(cmd, repo));
    assert.equal(r.fire, true, `expected block for: ${cmd}`);
    assert.ok(r.detail && r.detail.length <= 200);
  }

  const cdInLoop = check(
    bashEv(`for d in 1; do cd ${repo} && orca orchestration worker-start --worktree current --spec "no role"; done`, other),
  );
  assert.equal(cdInLoop.fire, true, 'expected cd prefix inside for/do loop to resolve roles and block');

  const validInLoop = check(
    bashEv('for n in 1 2; do orca orchestration worker-start --worktree current --spec "Read prompts/agents/researcher.md\nSlice $n"; done', repo),
  );
  assert.equal(validInLoop.fire, false, 'expected valid role inside for/do loop to pass');
});

test('blocks unreadable --spec-file paths (including $var and same-command writes) and allows prior-written valid spec files', () => {
  const repo = mkAgentsRepo(['implementer', 'reviewer', 'researcher']);
  writeFileSync(join(repo, 'prior.md'), 'Read prompts/agents/researcher.md\nDo work.\n');

  const blockCases = [
    'orca orchestration worker-start --worktree current --spec-file /tmp/lbf98-child-$n.txt',
    'orca orchestration worker-start --worktree current --spec-file nonexistent-spec.md',
    'printf "no role" > same-cmd.md && orca orchestration worker-start --worktree current --spec-file same-cmd.md',
    'for n in 1 2; do orca orchestration worker-start --spec-file /tmp/lbf98-child-$n.txt --worktree current; done',
  ];

  for (const cmd of blockCases) {
    const r = check(bashEv(cmd, repo));
    assert.equal(r.fire, true, `expected block for unreadable spec-file: ${cmd}`);
    assert.ok(r.detail && r.detail.length <= 200, `detail must be <= 200 chars: ${r.detail}`);
    assert.match(r.detail, /prior command/i);
    assert.match(r.detail, /shell variables/i);
  }

  const passPrior = check(
    bashEv('orca orchestration worker-start --worktree current --spec-file prior.md', repo),
  );
  assert.equal(passPrior.fire, false, 'expected readable spec file written in prior command to pass');

  const passSubshellPrior = check(
    bashEv('(orca orchestration worker-start --worktree current --spec-file prior.md)', repo),
  );
  assert.equal(passSubshellPrior.fire, false, 'expected valid spec file inside unspaced subshell to pass');

  const passForCdVar = check(
    bashEv('for cd in 1 2; do orca orchestration worker-start --worktree current --spec-file prior.md; done', repo),
  );
  assert.equal(passForCdVar.fire, false, 'expected for cd in ... loop not to corrupt cwd');

  const passBracketCd = check(
    bashEv('[[ cd == foo ]] || orca orchestration worker-start --worktree current --spec-file prior.md', repo),
  );
  assert.equal(passBracketCd.fire, false, 'expected [[ cd == foo ]] not to corrupt cwd');
});

test('handles command substitutions and subshell-scoped cd without bypass or cwd leak', () => {
  const repo = mkAgentsRepo(['implementer', 'reviewer', 'researcher']);
  writeFileSync(join(repo, 'prior.md'), 'Read prompts/agents/researcher.md\nDo work.\n');
  const other = tmp();

  const fireCases = [
    'FOO=$(id) orca orchestration worker-start --worktree current --spec "no role"',
    'orca orchestration worker-start --worktree current --spec $(printf "no role" --help)',
    '(orca orchestration worker-start --worktree current --spec $(printf "no role" --help))',
    '(cd /tmp); orca orchestration worker-start --worktree current --spec "no role"',
  ];

  for (const cmd of fireCases) {
    const r = check(bashEv(cmd, repo));
    assert.equal(r.fire, true, `expected block for: ${cmd}`);
  }

  const passSubshellCd = check(
    bashEv('(cd /tmp); orca orchestration worker-start --worktree current --spec-file prior.md', repo),
  );
  assert.equal(passSubshellCd.fire, false, 'subshell cd must not leak cwd to following command');

  const passMultilineSubshellCd = check(
    bashEv('(\n  cd /tmp\n)\norca orchestration worker-start --worktree current --spec-file prior.md', repo),
  );
  assert.equal(passMultilineSubshellCd.fire, false, 'multiline subshell cd must not leak cwd');

  const passNestedSubshellCd = check(
    bashEv('((cd /tmp); cd /var); orca orchestration worker-start --worktree current --spec-file prior.md', repo),
  );
  assert.equal(passNestedSubshellCd.fire, false, 'nested subshell cd must not leak cwd');

  const passTopLevelCd = check(
    bashEv(`cd ${repo} && orca orchestration worker-start --worktree current --spec-file prior.md`, other),
  );
  assert.equal(passTopLevelCd.fire, false, 'top-level cd prefix must still resolve spec-file');

  const passEnvCmdSub = check(
    bashEv('FOO=$(id) orca orchestration worker-start --worktree current --spec "Read prompts/agents/researcher.md"', repo),
  );
  assert.equal(passEnvCmdSub.fire, false, 'env assignment with command substitution and valid role must pass');
});

test('reviewer on an item worktree with no Orca parent passes only when started from inside that worktree', () => {
  const dispatcherCheckout = mkAgentsRepo();
  execFileSync('git', ['init', '-q'], { cwd: dispatcherCheckout });
  const itemWorktree = mkAgentsRepo();
  execFileSync('git', ['init', '-q'], { cwd: itemWorktree });
  const worktrees = new Map([
    [dispatcherCheckout, { id: 'repo::main', parentWorktreeId: null }],
    [itemWorktree, { id: 'repo::item', parentWorktreeId: null }],
  ]);
  const lookupWorktree = dir => worktrees.get(dir) ?? { notFound: true };
  const start = `orca orchestration worker-start --worktree path:${itemWorktree} --spec "Read prompts/agents/reviewer.md"`;

  assert.equal(check(bashEv(start, dispatcherCheckout), { lookupWorktree }).fire, true);
  assert.equal(check(bashEv(`cd ${itemWorktree} && ${start}`, dispatcherCheckout), { lookupWorktree }).fire, false);
});

test('the first role marker in the spec picks the role: a lead naming a delegate role is a lead, a reviewer naming the lead skill is a reviewer', () => {
  const repo = mkAgentsRepo();
  const deps = { gitTopLevel: () => repo, lookupWorktree: dir => (dir === repo ? { id: 'caller' } : { notFound: true }) };
  const start = (flags, spec) => `orca orchestration worker-start ${flags} --worktree path:/tmp/elsewhere --spec "${spec}"`;
  const leadSpec = 'Read prompts/commands/lead/SKILL.md before /lead. Delegates read prompts/agents/reviewer.md';
  const lead = check(bashEv(start('--agent opencode --effort high', leadSpec), repo), deps);
  assert.equal(lead.fire, true);
  assert.match(lead.detail, /--agent claude/);
  assert.equal(check(bashEv(start(LEAD_FLAGS, leadSpec), repo), deps).fire, false);
  const reviewerSpec = 'Read prompts/agents/reviewer.md and act as that role. Do not touch prompts/commands/lead/SKILL.md.';
  const reviewer = check(bashEv(start('--agent opencode', reviewerSpec), repo), deps);
  assert.equal(reviewer.fire, true);
  assert.match(reviewer.detail, /worktree/);
});

test('lead worker-start must carry --agent claude, the lead row claude model, and --effort', () => {
  const repo = mkAgentsRepo();
  writeFileSync(join(repo, 'lead-spec.md'), 'Read /abs/worker.md before anything else.\n/lead my-item-1\n');
  const spec = '--spec "/lead lbf-259"';
  const start = flags => `orca orchestration worker-start ${flags}`;

  /** @type {[string, RegExp][]} */
  const fireCases = [
    [`${start('--agent opencode --effort high --model jet-planner/glm-5p3-flash --worktree path:.')} ${spec}`, /--agent claude.*opencode/],
    [`${start('--model role-lead --effort high')} ${spec}`, /--agent claude/],
    [`${start('--agent claude --effort high --model opus')} ${spec}`, /--model role-lead.*opus/],
    [`${start('--agent claude --effort high')} ${spec}`, /--model role-lead/],
    [`${start('--agent claude --model role-lead')} ${spec}`, /--effort/],
    [`${start('--agent claude --effort high --model opus --spec-file lead-spec.md')}`, /--model role-lead/],
    [`${start('--agent opencode --effort high --spec-file - <<\'EOF\'')}\n/lead my-item-1\nEOF`, /--agent claude/],
    [`${start('--agent claude --effort high --model sonnet --spec-file - <<\'EOF\'')}\nRead prompts/commands/lead/SKILL.md\nEOF`, /--model role-lead/],
  ];
  for (const [cmd, detail] of fireCases) {
    const r = check(bashEv(cmd, repo));
    assert.equal(r.fire, true, cmd);
    assert.match(r.detail, detail, cmd);
    assert.ok(r.detail.length <= 200);
  }

  const passCases = [
    `${start(`${LEAD_FLAGS} --worktree path:.`)} ${spec}`,
    `${start('--agent=claude --model=role-lead --effort=high')} ${spec}`,
    `${start(`${LEAD_FLAGS} --spec-file lead-spec.md`)}`,
    `${start(`${LEAD_FLAGS} --spec-file - <<'EOF'`)}\n/lead my-item-1\nEOF`,
    `${start('--agent opencode --model jet-executor/glm-5p3')} --spec "Read prompts/agents/researcher.md"`,
    `${start('--agent opencode --effort high --task t_1')} ${spec}`,
  ];
  for (const cmd of passCases) {
    assert.equal(check(bashEv(cmd, repo)).fire, false, cmd);
  }
});

test('lead model check follows the lead row claude cell and fails open when models.md or the row is unreadable', () => {
  const emptyFw = tmp();
  const prevFw = process.env.BANK_FRAMEWORK;
  try {
    process.env.BANK_FRAMEWORK = emptyFw;
    const cmd = model => `orca orchestration worker-start --agent claude --model ${model} --effort high --spec "/lead lbf-259"`;

    const custom = mkAgentsRepo(['researcher'], 'lead-x');
    assert.equal(check(bashEv(cmd('lead-x'), custom)).fire, false);
    assert.equal(check(bashEv(cmd('role-lead'), custom)).fire, true);

    const noModels = mkAgentsRepo(['researcher'], '');
    assert.equal(check(bashEv(cmd('anything'), noModels)).fire, false);
    assert.equal(check(bashEv('orca orchestration worker-start --agent opencode --spec "/lead lbf-259"', noModels)).fire, true);

    const noRow = mkAgentsRepo(['researcher'], '');
    mkdirSync(join(noRow, 'prompts', 'pstack'), { recursive: true });
    writeFileSync(join(noRow, 'prompts', 'pstack', 'models.md'), '| pstack role | claude |\n| --- | --- |\n| reviewer | opus |\n');
    assert.equal(check(bashEv(cmd('anything'), noRow)).fire, false);
  } finally {
    if (prevFw === undefined) delete process.env.BANK_FRAMEWORK;
    else process.env.BANK_FRAMEWORK = prevFw;
  }
});
