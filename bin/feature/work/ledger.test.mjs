import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { writeRoleEntry } from '../../entity/role-map.mjs';
import { readActions } from '../../entity/action-ledger.mjs';

const ROOT = dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url)))));
const BIN = join(ROOT, 'bin', 'bank.mjs');

/** @param {import('node:test').TestContext} t */
function makeEnvSandbox(t, proj = 'demo-proj') {
  const root = mkdtempSync(join(tmpdir(), 'action-ledger-feat-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bank = join(root, 'bank');
  const repo = join(root, proj);
  const wt = join(root, 'wt');
  mkdirSync(bank, { recursive: true });
  mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-b', 'main'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['commit', '--allow-empty', '-m', 'init'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['worktree', 'add', '-q', wt, '-b', 'feat-ledger'], { cwd: repo, stdio: 'ignore' });
  t.after(() => { try { execFileSync('git', ['worktree', 'remove', '--force', wt], { cwd: repo, stdio: 'ignore' }); } catch {} });
  return { root, bank, repo, wt, proj };
}

/** @param {string} bank @param {Record<string, string>} [extra] @returns {NodeJS.ProcessEnv} */
function cleanCliEnv(bank, extra = {}) {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, MEMORY_BANK: bank, BANK_FRAMEWORK: ROOT };
  for (const k of ['ORCA_TERMINAL_HANDLE', 'ORCA_AGENT_LAUNCH', 'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'OPENCODE', 'OPENCODE_CLIENT', 'OPENCODE_PID', 'OPENCODE_SESSION_ID', 'ANTIGRAVITY_AGENT', 'ANTIGRAVITY_CONVERSATION_ID', 'AGY']) {
    delete env[k];
  }
  return { ...env, ...extra };
}

/** @param {string[]} args @param {{ cwd: string, env: NodeJS.ProcessEnv }} opts */
const runBank = (args, { cwd, env }) => spawnSync(process.execPath, [BIN, ...args], { cwd, env, encoding: 'utf8' });

test('bank ledger add/read round-trips in time order, fails open on add, and joins PRs on read', (t) => {
  const { root, bank, wt, proj } = makeEnvSandbox(t);
  writeRoleEntry('term_rev1', 'reviewer', { bank });

  const addOk = runBank(
    ['ledger', 'add', '--action', 'commit', '--item', 'item-1', '--detail', 'abc1234 first commit'],
    { cwd: wt, env: cleanCliEnv(bank, { ORCA_TERMINAL_HANDLE: 'term_rev1', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: '12345678-abcd-ef01' }) },
  );
  assert.equal(addOk.status, 0, addOk.stderr);

  const addOther = runBank(
    ['ledger', 'add', '--action', 'commit', '--item', 'item-2', '--detail', 'other session'],
    { cwd: wt, env: cleanCliEnv(bank, { ORCA_TERMINAL_HANDLE: 'term_rev1', ANTIGRAVITY_AGENT: '1', ANTIGRAVITY_CONVERSATION_ID: 'aaaa1111-2222-3333', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: '12345678-abcd-ef01' }) },
  );
  assert.equal(addOther.status, 0, addOther.stderr);

  const addNoBank = runBank(
    ['ledger', 'add', '--action', 'commit', '--detail', 'missing'],
    { cwd: wt, env: cleanCliEnv(join(root, 'no-such-bank')) },
  );
  assert.equal(addNoBank.status, 0, addNoBank.stderr);

  const fakeBin = join(root, 'fake-bin');
  mkdirSync(fakeBin, { recursive: true });
  writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\necho \'[{"number":642,"state":"OPEN","baseRefName":"main","mergedAt":null}]\'\n');
  chmodSync(join(fakeBin, 'gh'), 0o755);

  const readPr = runBank(
    ['ledger', '--item', 'item-1'],
    { cwd: wt, env: cleanCliEnv(bank, { PATH: `${fakeBin}:${process.env.PATH}` }) },
  );
  assert.equal(readPr.status, 0, readPr.stderr);
  assert.match(readPr.stdout, /claude\s+12345678\s+term_rev1\s+reviewer\s+item-1\s+commit\s+abc1234 first commit.*PR #642/);

  const readSess = runBank(
    ['ledger', '--session', 'aaaa1111'],
    { cwd: wt, env: cleanCliEnv(bank, { PATH: `${fakeBin}:${process.env.PATH}` }) },
  );
  assert.equal(readSess.status, 0, readSess.stderr);
  assert.match(readSess.stdout, /agy\s+aaaa1111\s+term_rev1\s+reviewer\s+item-2\s+commit\s+other session/);
  assert.doesNotMatch(readSess.stdout, /item-1/);

  writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\nexit 1\n');
  const readNoPr = runBank(
    ['ledger', '--item', 'item-1'],
    { cwd: wt, env: cleanCliEnv(bank, { PATH: `${fakeBin}:${process.env.PATH}` }) },
  );
  assert.equal(readNoPr.status, 0, readNoPr.stderr);
  assert.match(readNoPr.stdout, /abc1234 first commit/);
  assert.doesNotMatch(readNoPr.stdout, /PR #642/);

  const stored = readActions({ project: proj, bank });
  assert.equal(stored.length, 2);
  assert.equal(stored[0].detail, 'abc1234 first commit');
});

test('capture points: backlog mutating verbs, handoff add/remove, log-close; role-register writes no duplicate dispatch; ledger survives log deletion', (t) => {
  const { bank, wt, proj } = makeEnvSandbox(t);
  writeRoleEntry('term_lead1', 'lead', { bank });
  const env = cleanCliEnv(bank, { ORCA_TERMINAL_HANDLE: 'term_lead1', CLAUDECODE: '1' });

  assert.equal(runBank(['backlog', 'add', 'Demo item', '--kind', 'feat', '--id', 'demo-item', '--intent', 'works'], { cwd: wt, env }).status, 0);
  assert.equal(runBank(['backlog', 'assign', 'demo-item', 'agent-1'], { cwd: wt, env }).status, 0);
  assert.equal(runBank(['backlog', 'status', 'demo-item', 'running'], { cwd: wt, env }).status, 0);
  assert.equal(runBank(['backlog', 'claim', 'demo-item'], { cwd: wt, env }).status, 0);
  assert.equal(runBank(['backlog', 'comment', 'demo-item', 'a comment'], { cwd: wt, env }).status, 0);
  assert.equal(runBank(['backlog', 'todo', 'demo-item', '--add', 'step 1'], { cwd: wt, env }).status, 0);
  assert.equal(runBank(['backlog', 'done', 'demo-item', '--evidence', 'ok'], { cwd: wt, env }).status, 0);

  assert.equal(runBank(['backlog', 'add', 'Drop me', '--kind', 'chore', '--id', 'drop-me', '--intent', 'drop'], { cwd: wt, env }).status, 0);
  assert.equal(runBank(['backlog', 'drop', 'drop-me'], { cwd: wt, env }).status, 0);

  const logRel = `work/${proj}/log/2026-11-26-0800-test.md`;
  const logAbs = join(bank, logRel);
  mkdirSync(dirname(logAbs), { recursive: true });
  writeFileSync(logAbs, '# Log\nDone:\n- did stuff (backlog demo-item)\n');
  assert.equal(runBank(['handoff', 'add', logRel, 'continue'], { cwd: wt, env }).status, 0);
  assert.equal(runBank(['handoff', 'remove', logRel], { cwd: wt, env }).status, 0);

  assert.equal(runBank(['role-register', '--terminal', 'term_worker1', '--role', 'implementer'], { cwd: wt, env }).status, 0);

  assert.equal(runBank(['log-close', logAbs], { cwd: wt, env }).status, 0);

  rmSync(join(bank, 'work', proj, 'log'), { recursive: true, force: true });

  const all = readActions({ project: proj, bank });
  assert.deepEqual(
    all.map(e => [e.action, e.item]),
    [
      ['backlog:add', 'demo-item'],
      ['backlog:assign', 'demo-item'],
      ['backlog:status', 'demo-item'],
      ['backlog:claim', 'demo-item'],
      ['backlog:done', 'demo-item'],
      ['backlog:add', 'drop-me'],
      ['backlog:drop', 'drop-me'],
      ['handoff:add', ''],
      ['handoff:remove', ''],
      ['log:close', 'demo-item'],
    ],
  );

  const itemRead = runBank(['ledger', '--item', 'demo-item'], { cwd: wt, env });
  assert.equal(itemRead.status, 0, itemRead.stderr);
  assert.equal(itemRead.stdout.trim().split('\n').length, 6);
});

test('git hooks post-commit and post-merge record commit and merge in action ledger with CLI/role resolution', (t) => {
  const { bank, repo, wt, proj } = makeEnvSandbox(t);
  const hooksDir = join(repo, '.git', 'hooks');
  mkdirSync(hooksDir, { recursive: true });
  symlinkSync(join(ROOT, 'hooks', 'git', 'post-commit'), join(hooksDir, 'post-commit'));
  symlinkSync(join(ROOT, 'hooks', 'git', 'post-merge'), join(hooksDir, 'post-merge'));

  writeRoleEntry('term_cl', 'implementer', { bank });
  writeRoleEntry('term_oc', 'reviewer', { bank });
  writeRoleEntry('term_ag', 'researcher', { bank });

  const envCl = cleanCliEnv(bank, { ORCA_TERMINAL_HANDLE: 'term_cl', CLAUDECODE: '1' });
  assert.equal(runBank(['backlog', 'add', 'Hook item', '--kind', 'feat', '--id', 'hook-item', '--intent', 'hooks'], { cwd: wt, env: envCl }).status, 0);
  assert.equal(runBank(['backlog', 'claim', 'hook-item'], { cwd: wt, env: envCl }).status, 0);

  writeFileSync(join(wt, 'a.txt'), '1\n');
  execFileSync('git', ['add', 'a.txt'], { cwd: wt });
  execFileSync('git', ['commit', '-q', '-m', 'claude commit'], { cwd: wt, env: envCl });

  writeFileSync(join(wt, 'a.txt'), '2\n');
  execFileSync('git', ['add', 'a.txt'], { cwd: wt });
  execFileSync('git', ['commit', '-q', '-m', 'opencode commit'], { cwd: wt, env: cleanCliEnv(bank, { ORCA_TERMINAL_HANDLE: 'term_oc', OPENCODE: '1' }) });

  writeFileSync(join(wt, 'a.txt'), '3\n');
  execFileSync('git', ['add', 'a.txt'], { cwd: wt });
  execFileSync('git', ['commit', '-q', '-m', 'agy commit'], { cwd: wt, env: cleanCliEnv(bank, { ORCA_TERMINAL_HANDLE: 'term_ag', ANTIGRAVITY_AGENT: '1' }) });

  writeFileSync(join(wt, 'a.txt'), '4\n');
  execFileSync('git', ['add', 'a.txt'], { cwd: wt });
  execFileSync('git', ['commit', '-q', '-m', 'bare commit'], { cwd: wt, env: cleanCliEnv(bank) });

  execFileSync('git', ['merge', '--no-ff', '-q', 'feat-ledger', '-m', 'merge feat-ledger'], { cwd: repo, env: envCl });

  const events = readActions({ project: proj, bank });
  const commits = events.filter(e => e.action === 'commit');
  assert.equal(commits.length, 4);
  assert.deepEqual(
    commits.map(c => [c.cli, c.actor, c.role, c.item]),
    [
      ['claude', 'term_cl', 'implementer', 'hook-item'],
      ['opencode', 'term_oc', 'reviewer', 'hook-item'],
      ['agy', 'term_ag', 'researcher', 'hook-item'],
      ['?', '?', '?', 'hook-item'],
    ],
  );
  assert.match(commits[0].detail, /^[0-9a-f]+ claude commit$/);

  const merges = events.filter(e => e.action === 'merge');
  assert.equal(merges.length, 1);
  assert.equal(merges[0].cli, 'claude');
  assert.equal(merges[0].actor, 'term_cl');
  assert.match(merges[0].detail, /^[0-9a-f]+ merge feat-ledger$/);
});

test('ledger: defaults project from session list when cwd is not a git repo; unchanged inside a checkout', async t => {
  const { root, bank, repo, proj } = makeEnvSandbox(t, 'sess-led-a');
  const other = join(root, 'sess-led-b');
  mkdirSync(other, { recursive: true });
  execFileSync('git', ['init', '-b', 'main'], { cwd: other, stdio: 'ignore' });
  const botHome = join(root, 'bot-home');
  mkdirSync(botHome, { recursive: true });

  const { addSessionProject } = await import('../../entity/session-projects.mjs');
  const { appendAction } = await import('../../entity/action-ledger.mjs');
  addSessionProject('sess_led_1', { name: proj, path: repo }, bank);
  appendAction({ cli: 'claude', actor: 'term_1', role: 'lead', item: 'i-1', action: 'claim' }, { bank, cwd: repo });
  appendAction({ cli: 'claude', actor: 'term_2', role: 'lead', item: 'i-2', action: 'claim' }, { bank, cwd: other });

  const rBot = spawnSync('node', [BIN, 'ledger'], { cwd: botHome, env: cleanCliEnv(bank, { ORCA_AGENT_SESSION_ID: 'sess_led_1' }), encoding: 'utf8' });
  assert.equal(rBot.status, 0, rBot.stderr);
  assert.match(rBot.stdout, /i-1/);

  const rCheckout = spawnSync('node', [BIN, 'ledger'], { cwd: other, env: cleanCliEnv(bank, { ORCA_AGENT_SESSION_ID: 'sess_led_1' }), encoding: 'utf8' });
  assert.equal(rCheckout.status, 0, rCheckout.stderr);
  assert.match(rCheckout.stdout, /i-2/);
  assert.doesNotMatch(rCheckout.stdout, /i-1/);
});
