import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkrepo, g, tmp } from '../testkit.mjs';
import { spawnProc } from '../testkit/proc.mjs';
import { repoRoot, gitProcessIn } from './git.mjs';

test('repoRoot: main checkout root from a repo cwd, empty outside', () => {
  const r = mkrepo('rr');
  assert.equal(repoRoot(r), realpathSync(r));
  assert.equal(repoRoot('/'), '');
});

test('repoRoot: worktree cwd resolves to the main checkout root', () => {
  const r = mkrepo('rr-wt');
  const wt = join(r, '.worktrees', 'feat-x');
  g(r, 'worktree', 'add', '-q', '-b', 'feat-x', wt);
  assert.equal(repoRoot(wt), realpathSync(r));
});

test('worktrees: lists the main checkout and a linked worktree with branch and tip time; missing dir and "" give null', async () => {
  const { worktrees } = await import('./git.mjs');
  assert.equal(typeof worktrees, 'function');
  const repo = mkrepo('wt1'), wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-wt');
  const cd = realpathSync(join(repo, '.git'));
  const ws = worktrees(cd);
  assert.ok(ws);
  assert.equal(ws.length, 2);
  assert.equal(ws[0].main, true);
  const w = ws.find(x => x.branch === 'feat-wt');
  assert.ok(w);
  assert.equal(w.path, realpathSync(wt)); assert.equal(w.main, false);
  assert.ok(Math.abs(w.commitMs - Date.now()) < 120000);
  assert.equal(worktrees(join(tmp(), 'nope')), null);
  assert.equal(worktrees(''), null);
});

test('worktrees: slash branch resolves commitMs, detached worktree has branch "", path with spaces kept', async () => {
  const { worktrees } = await import('./git.mjs');
  const repo = mkrepo('wt2'), base = tmp();
  const slash = join(base, 'a b slash'), det = join(base, 'det');
  g(repo, 'worktree', 'add', '-q', slash, '-b', 'feat/x');
  g(repo, 'worktree', 'add', '-q', '--detach', det);
  const ws = worktrees(realpathSync(join(repo, '.git')));
  assert.ok(ws);
  assert.equal(ws.length, 3);
  const s = ws.find(x => x.branch === 'feat/x');
  assert.ok(s);
  assert.equal(s.path, realpathSync(slash));
  assert.ok(Math.abs(s.commitMs - Date.now()) < 120000);
  const d = ws.find(x => x.path === realpathSync(det));
  assert.ok(d);
  assert.equal(d.branch, ''); assert.equal(d.commitMs, 0); assert.equal(d.main, false);
});

test('worktrees: bare repo entry and prunable worktree do not break the list', async () => {
  const { worktrees } = await import('./git.mjs');
  const root = tmp(), bare = join(root, 'b.git'), wt = join(root, 'wt');
  g(root, 'init', '-q', '--bare', '-b', 'main', bare);
  const seed = mkrepo('seed', 'main');
  g(seed, 'push', '-q', bare, 'main');
  g(bare, 'worktree', 'add', '-q', wt, 'main');
  g(bare, 'worktree', 'add', '-q', '-b', 'gone', join(root, 'gone'));
  g(bare, 'worktree', 'lock', wt);
  const { rmSync } = await import('node:fs');
  rmSync(join(root, 'gone'), { recursive: true });
  const ws = worktrees(realpathSync(bare));
  assert.ok(Array.isArray(ws));
  assert.ok(ws.some(x => x.branch === 'main' && x.path === realpathSync(wt)));
  assert.ok(ws.some(x => x.branch === 'gone'));
});

test('gitProcessIn: a non-git process working in the dir is false, a git process there is true', async t => {
  const repo = mkrepo('probe');
  const node = spawnProc(process.execPath, ['-e', 'console.log("up"); process.stdin.resume()'], { cwd: repo, stdio: ['pipe', 'pipe', 'pipe'], t });
  await node.waitFor(/up/);
  assert.equal(gitProcessIn(repo), false);
  const git = spawnProc('git', ['cat-file', '--batch'], { cwd: repo, stdio: ['pipe', 'pipe', 'pipe'], t });
  git.stdin?.write('no-such-object\n');
  await git.waitFor(/missing/);
  assert.equal(gitProcessIn(repo), true);
});

test('gitProcessIn: an lsof that times out or may not list processes is null, never false', t => {
  if (process.platform !== 'darwin') { t.skip('lsof probe is macOS only'); return; }
  const repo = mkrepo('probefail');
  const code = `import { gitProcessIn } from ${JSON.stringify(new URL('./git.mjs', import.meta.url).href)}; console.log(String(gitProcessIn(${JSON.stringify(repo)})));`;
  const node = [process.execPath, '--input-type=module', '-e', code];
  const slow = spawnSync(node[0], node.slice(1), { env: { ...process.env, BANK_GIT_LONG_TIMEOUT_MS: '1' }, encoding: 'utf8' });
  assert.equal(slow.stdout.trim(), 'null', slow.stderr);
  const deny = ['-p', '(version 1)(allow default)(deny process-info*)'];
  if (spawnSync('sandbox-exec', [...deny, '/usr/bin/true']).status !== 0) { t.diagnostic('sandbox-exec unavailable: denied probe not run'); return; }
  const denied = spawnSync('sandbox-exec', [...deny, ...node], { encoding: 'utf8' });
  assert.equal(denied.stdout.trim(), 'null', denied.stderr);
});
