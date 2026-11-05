import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, g, mergeFixture as fixture, tmp } from '../testkit.mjs';

export const PULL_MAIN_GUARD_DECL = {
  id: 'pull-main',
  scope: 'global',
  fm: {
    id: 'pull-main',
    behaviour: 'pull main after a PR merge',
    fact: 'gh pr merge execution',
    parent: 'After a PR merge, pull main',
    source: 'user order: 2026-11-05 "pull main giống 1 guard hơn vì agent hay quên khi tạo worktree hay merge"',
    event: 'after-tool',
    effect: 'fix',
    command: 'node "${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/bin/bank.mjs" pull-main --now',
    'match-tool': 'Bash',
    'match-command': '(?:^|[;&|])\\s*(?:gh|gh-axi)\\s+pr\\s+merge\\b',
    cli: ['claude', 'opencode', 'pi'],
  },
  body: 'A PR was merged; the main checkout is fast-forwarded so the next worktree starts from current main.\n',
  fixtures: [
    { name: 'gh-pr-merge', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'gh pr merge 12 --squash' } } },
    { name: 'gh-axi-pr-merge', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'gh-axi pr merge 3' } } },
    { name: 'chained-merge', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'git fetch && gh pr merge 3' } } },
    { name: 'echo-merge', expect: 'pass', event: { tool_name: 'Bash', tool_input: { command: 'echo "gh pr merge later"' } } },
    { name: 'pr-view', expect: 'pass', event: { tool_name: 'Bash', tool_input: { command: 'gh pr view 12' } } },
    { name: 'non-bash', expect: 'pass', event: { tool_name: 'Edit', tool_input: { command: 'gh pr merge 12' } } },
  ],
};

const hook = (command, cwd, tool_name = 'Bash') => {
  const r = spawnSync('node', [SCRIPT, 'pull-main'], { input: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name, tool_input: { command }, cwd }), encoding: 'utf8' });
  assert.equal(r.status, 0);
  return r.stdout;
};
const note = out => JSON.parse(out).hookSpecificOutput;
const log = cwd => g(cwd, 'log', '--format=%s', '-1').trim();

test('pull-main: gh pr merge in a worktree fast-forwards the main checkout', () => {
  const { main, wt } = fixture();
  const n = note(hook('gh pr merge 12 --squash', wt));
  assert.equal(n.hookEventName, 'PostToolUse');
  assert.match(n.additionalContext, /pulled main in the main checkout/);
  assert.equal(log(main), 'merged pr');
});

test('pull-main: gh-axi pr merge and a chained command also pull', () => {
  const a = fixture(), b = fixture();
  hook('gh-axi pr merge 12', a.wt);
  assert.equal(log(a.main), 'merged pr');
  hook('git fetch && gh pr merge 3 --merge', b.main);
  assert.equal(log(b.main), 'merged pr');
});

test('pull-main: other commands, other tools and bad JSON do nothing', () => {
  const { main, wt } = fixture();
  assert.equal(hook('gh pr view 12', wt), '');
  assert.equal(hook('echo "run gh pr merge later"', wt), '', 'text that only mentions the command');
  assert.equal(hook('grep -n "gh pr merge" README.md', wt), '');
  assert.equal(hook('gh pr merge 12', wt, 'Edit'), '');
  assert.equal(spawnSync('node', [SCRIPT, 'pull-main'], { input: '{bad', encoding: 'utf8' }).stdout, '');
  assert.notEqual(log(main), 'merged pr');
});

test('pull-main: a dirty main checkout is left alone with a one-line note', () => {
  const { main, wt } = fixture();
  writeFileSync(join(main, 'f.txt'), 'a'); g(main, 'add', 'f.txt'); g(main, 'commit', '-q', '-m', 'local');
  writeFileSync(join(main, 'f.txt'), 'dirty');
  const n = note(hook('gh pr merge 12', wt));
  assert.match(n.additionalContext, /not updated .*uncommitted changes/);
  assert.equal(readFileSync(join(main, 'f.txt'), 'utf8'), 'dirty');
});

test('pull-main: a main that cannot fast-forward is reported with git\'s error, not merged', () => {
  const { main, wt } = fixture();
  g(main, 'commit', '-q', '--allow-empty', '-m', 'diverged');
  const n = note(hook('gh pr merge 12', wt));
  assert.match(n.additionalContext, /not updated after the merge \(.*fast-forward/);
  assert.equal(log(main), 'diverged');
});

test('pull-main: a detached main checkout is reported, not pulled', () => {
  const { main, wt } = fixture();
  g(main, 'checkout', '-q', '--detach');
  const n = note(hook('gh pr merge 12', wt));
  assert.match(n.additionalContext, /not updated after the merge \(detached HEAD\)/);
});

test('pull-main: a main checkout on another branch says which branch it pulled', () => {
  const { main, wt } = fixture();
  g(main, 'checkout', '-q', '-b', 'side', '--track', 'origin/main');
  const n = note(hook('gh pr merge 12', wt));
  assert.match(n.additionalContext, /pulled side in the main checkout/);
});

test('pull-main: local probes use gitMs (BANK_GIT_TIMEOUT_MS)', () => {
  const { wt } = fixture();
  const src = readFileSync(new URL('./pull-main.mjs', import.meta.url).pathname, 'utf8');
  assert.ok(/LOCAL_MS\s*=\s*(?:gitMs\b|\(\)\s*=>\s*gitMs\(\))/.test(src), 'LOCAL_MS must delegate to gitMs');
  assert.doesNotMatch(src, /LOCAL_MS\s*=\s*\(\)\s*=>\s*Number\(process\.env\.BANK_GIT_TIMEOUT_MS\)\s*\|\|\s*5000/);
});

test('pullMainNow: clean main behind origin pulls detached and fast-forwards', async () => {
  const { pullMainNow } = await import('./pull-main.mjs');
  const { main, wt } = fixture();
  const out = pullMainNow(wt);
  assert.match(out, /pulling main in the main checkout/);
  assert.ok(out.includes(main));
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && log(main) !== 'merged pr') {
    await new Promise(r => setTimeout(r, 50));
  }
  assert.equal(log(main), 'merged pr');
});

test('pullMainNow: dirty main leaves checkout unchanged with note', async () => {
  const { pullMainNow } = await import('./pull-main.mjs');
  const { main, wt } = fixture();
  writeFileSync(join(main, 'f.txt'), 'a'); g(main, 'add', 'f.txt'); g(main, 'commit', '-q', '-m', 'local');
  writeFileSync(join(main, 'f.txt'), 'dirty');
  const out = pullMainNow(wt);
  assert.equal(out, `main checkout not updated after the merge (uncommitted changes); run git -C ${main} pull --ff-only yourself.`);
  assert.equal(readFileSync(join(main, 'f.txt'), 'utf8'), 'dirty');
});

test('pullMainNow: detached HEAD leaves checkout unchanged with note', async () => {
  const { pullMainNow } = await import('./pull-main.mjs');
  const { main, wt } = fixture();
  g(main, 'checkout', '-q', '--detach');
  const out = pullMainNow(wt);
  assert.equal(out, `main checkout not updated after the merge (detached HEAD); run git -C ${main} pull --ff-only yourself.`);
});

test('pullMainNow: returns within local probe time independent of BANK_PULL_TIMEOUT_MS', async () => {
  const { pullMainNow } = await import('./pull-main.mjs');
  const { main, wt } = fixture();
  const start = Date.now();
  const out = pullMainNow(wt);
  const elapsed = Date.now() - start;
  assert.match(out, /pulling main in the main checkout/);
  assert.ok(elapsed < 2000, `pullMainNow took ${elapsed}ms, should return immediately without waiting for pull`);
});

test('pullMainNow: bare repo prints nothing', async () => {
  const { pullMainNow } = await import('./pull-main.mjs');
  const bare = tmp();
  g(bare, 'init', '-q', '--bare');
  const out = pullMainNow(bare);
  assert.equal(out, '');
});

test('pull-main bank guard declaration adds cleanly and appears in guard list', async () => {
  const { mkbank, run } = await import('../testkit.mjs');
  const { main: guardAddMain } = await import('./guard-add.mjs');
  const bank = mkbank();
  const declFile = join(tmp(), 'pull-main-decl.json');
  writeFileSync(declFile, JSON.stringify(PULL_MAIN_GUARD_DECL));

  const addExit = await guardAddMain(['--file', declFile], { bank });
  assert.equal(addExit, 0);

  const r = run(bank, tmp(), 'guard', 'list');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('pull-main'), 'pull-main must appear in guard list');
});

test('bank pull-main --now runs pullMainNow from process.cwd() via CLI', () => {
  const { main, wt } = fixture();
  const r = spawnSync('node', [SCRIPT, 'pull-main', '--now'], { cwd: wt, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /pulling main in the main checkout/);
});





