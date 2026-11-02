import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, g, mergeFixture as fixture } from '../testkit.mjs';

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

