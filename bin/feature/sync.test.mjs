import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, g, run, mkrepo } from '../testkit.mjs';
import { today as localDate } from '../infra/time.mjs';


const put = mkput(0); // put with no age: mtime = now (as in the old bank.test)

function mkSyncRepos() {
  const root = tmp();
  const remote = join(root, 'remote.git');
  const bank = join(root, 'bank');
  const peer = join(root, 'peer');

  mkdirSync(bank);
  g(bank, 'init', '-q', '-b', 'main');
  g(bank, 'config', 'user.name', 'bank');
  g(bank, 'config', 'user.email', 'bank@example.com');
  put(bank, 'rules/global/init.md', '# Init\n');
  g(bank, 'add', '.');
  g(bank, 'commit', '-q', '-m', 'initial');

  mkdirSync(remote);
  g(remote, 'init', '--bare', '-q', '-b', 'main');
  g(bank, 'remote', 'add', 'origin', remote);
  g(bank, 'push', '-q', '-u', 'origin', 'main');

  g(root, 'clone', '-q', remote, peer);
  g(peer, 'config', 'user.name', 'peer');
  g(peer, 'config', 'user.email', 'peer@example.com');

  return {
    root, remote, bank, peer,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}



const basename = p => p.split('/').pop();
const snapshots = (cwd, ref = 'HEAD') => g(cwd, 'log', ref, '--format=%H', '--grep=^bank: ').split(/\r?\n/).filter(Boolean);
const filesOf = (cwd, sha) => g(cwd, 'show', '--name-only', '--format=', sha).split(/\r?\n/).filter(Boolean).sort();

test('bank sync: up to date', () => {
  const env = mkSyncRepos();
  try {
    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: up to date');
  } finally {
    env.cleanup();
  }
});

test('bank sync: behind only', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/remote1.md', '# R1\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'r1');
    put(env.peer, 'rules/global/remote2.md', '# R2\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'r2');
    g(env.peer, 'push', '-q', 'origin', 'main');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: pulled 2, pushed 0');
    assert.ok(existsSync(join(env.bank, 'rules/global/remote2.md')));
  } finally {
    env.cleanup();
  }
});

test('bank sync: ahead only', () => {
  const env = mkSyncRepos();
  try {
    put(env.bank, 'rules/global/local1.md', '# L1\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'l1');
    put(env.bank, 'rules/global/local2.md', '# L2\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'l2');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: pulled 0, pushed 2');
    g(env.peer, 'fetch', '-q', 'origin', 'main');
    const behind = g(env.peer, 'rev-list', '--count', 'HEAD..origin/main').trim();
    assert.equal(behind, '2');
  } finally {
    env.cleanup();
  }
});

test('bank sync: diverged', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/local.md', '# Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local commit');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: pulled 1, pushed 1');
    assert.ok(existsSync(join(env.bank, 'rules/global/remote.md')));
    assert.ok(existsSync(join(env.bank, 'rules/global/local.md')));
    g(env.peer, 'fetch', '-q', 'origin', 'main');
    const behind = g(env.peer, 'rev-list', '--count', 'HEAD..origin/main').trim();
    assert.equal(behind, '1');

    const r2 = run(env.bank, env.bank, 'sync');
    assert.equal(r2.status, 0);
    assert.equal(r2.stdout.trim(), 'bank sync: up to date');
  } finally {
    env.cleanup();
  }
});

test('bank sync: conflict', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/init.md', '# Conflict Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote conflict');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/init.md', '# Conflict Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local conflict');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /bank sync: conflict in /);
    assert.match(r.stderr, /rules\/global\/init\.md/);
    assert.match(r.stderr, /bank sync: conflict in rules\/global\/init\.md, aborted \(resolve by hand\)/);
    assert.equal(g(env.bank, 'status', '--porcelain').trim(), '');
    assert.equal(readFileSync(join(env.bank, 'rules/global/init.md'), 'utf8'), '# Conflict Local\n');
    assert.ok(!existsSync(join(env.bank, '.git/rebase-merge')));
    assert.ok(!existsSync(join(env.bank, '.git/rebase-apply')));
  } finally {
    env.cleanup();
  }
});

test('bank sync: untracked file blocks rebase', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'knowledge/n.md', '# Remote n\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote n');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/local.md', '# Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local commit');
    put(env.bank, 'knowledge/n.md', '# Local n ghp_' + 'a'.repeat(36) + '\n'); // untracked, held back as a secret, collides with remote's file

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /untracked files block rebase: knowledge\/n\.md/);
    assert.match(readFileSync(join(env.bank, 'knowledge/n.md'), 'utf8'), /^# Local n ghp_/);
    assert.ok(!existsSync(join(env.bank, '.git/rebase-merge')));
    assert.ok(!existsSync(join(env.bank, '.git/rebase-apply')));
  } finally {
    env.cleanup();
  }
});

test('bank sync: rebase conflict on a dirty tree restores local edits', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/init.md', '# Conflict Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote conflict');
    g(env.peer, 'push', '-q', 'origin', 'main');
    const peerHead = g(env.peer, 'rev-parse', 'HEAD').trim();

    put(env.bank, 'knowledge/k.md', 'k base\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local k base');
    put(env.bank, 'rules/global/init.md', '# Conflict Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local conflict');
    put(env.bank, 'knowledge/k.md', 'k base\nlocal edit\n'); // tracked + unstaged: autostash must stash it

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /bank sync: conflict in rules\/global\/init\.md, aborted/);
    assert.equal(readFileSync(join(env.bank, 'knowledge/k.md'), 'utf8'), 'k base\nlocal edit\n');
    assert.equal(g(env.bank, 'stash', 'list').trim(), '');
    assert.equal(readFileSync(join(env.bank, 'rules/global/init.md'), 'utf8'), '# Conflict Local\n');
    assert.ok(!existsSync(join(env.bank, '.git/rebase-merge')));
    assert.ok(!existsSync(join(env.bank, '.git/rebase-apply')));
    assert.equal(g(env.remote, 'rev-parse', 'main').trim(), peerHead);
  } finally {
    env.cleanup();
  }
});

test('bank sync: whole-bank snapshot', () => {
  const env = mkSyncRepos();
  try {
    put(env.bank, 'work/myproj/mod.md', 'mod base\n');
    put(env.bank, 'work/myproj/del.md', 'del base\n');
    put(env.bank, 'rules/global/r.md', 'r base\n');
    put(env.bank, 'knowledge/k.md', 'k base\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'fixtures');
    g(env.bank, 'push', '-q', 'origin', 'main');
    g(env.peer, 'pull', '-q', 'origin', 'main');

    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'work/myproj/log/x.md', '# Log\n');
    put(env.bank, 'work/myproj/mod.md', 'mod base\nmod edit\n');
    rmSync(join(env.bank, 'work/myproj/del.md'));
    put(env.bank, 'rules/global/r.md', 'r base\nrules unstaged edit\n');
    put(env.bank, 'knowledge/k.md', 'k base\nknowledge staged edit\n');
    g(env.bank, 'add', 'knowledge/k.md');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    const snaps = snapshots(env.bank);
    assert.equal(snaps.length, 1);
    assert.equal(g(env.bank, 'show', '-s', '--format=%s', snaps[0]).trim(), `bank: ${basename(env.bank)} ${localDate()}`);
    assert.deepEqual(filesOf(env.bank, snaps[0]), ['knowledge/k.md', 'rules/global/r.md', 'work/myproj/del.md', 'work/myproj/log/x.md', 'work/myproj/mod.md']);
    assert.equal(g(env.bank, 'status', '--porcelain').trim(), '');
    assert.deepEqual(snapshots(env.remote, 'main'), snaps);
  } finally {
    env.cleanup();
  }
});

test('bank sync: secret work file held back', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    const token = 'ghp_' + 'a'.repeat(36);
    put(env.bank, 'work/myproj/secret.md', `token ${token}\n`);
    put(env.bank, 'work/myproj/clean.md', '# Clean\n');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /bank sync: held back work\/myproj\/secret\.md \(possible secret github token\)/);
    const snaps = snapshots(env.bank);
    assert.equal(snaps.length, 1);
    assert.deepEqual(filesOf(env.bank, snaps[0]), ['work/myproj/clean.md']);
    assert.equal(g(env.bank, 'diff', '--cached', '--name-only').trim(), '');
    assert.ok(!g(env.bank, 'log', '-p', '--format=%s').includes(token));
    assert.ok(existsSync(join(env.bank, 'work/myproj/secret.md')));
    assert.match(g(env.bank, 'status', '--porcelain', '-uall'), /\?\? work\/myproj\/secret\.md/);
  } finally {
    env.cleanup();
  }
});

test('bank sync: dirty bank autostash', () => {
  const env = mkSyncRepos();
  try {
    put(env.bank, 'knowledge/k.md', 'k base\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'add k');
    g(env.bank, 'push', '-q', 'origin', 'main');
    g(env.peer, 'pull', '-q', 'origin', 'main');

    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/init.md', '# Init\nunstaged local edit\n');
    put(env.bank, 'knowledge/k.md', 'k base\nstaged local edit\n');
    g(env.bank, 'add', 'knowledge/k.md');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(env.bank, 'rules/global/remote.md')));
    assert.equal(readFileSync(join(env.bank, 'rules/global/init.md'), 'utf8'), '# Init\nunstaged local edit\n');
    assert.equal(readFileSync(join(env.bank, 'knowledge/k.md'), 'utf8'), 'k base\nstaged local edit\n');
    assert.equal(g(env.bank, 'status', '--porcelain').trim(), '');
    assert.equal(g(env.bank, 'stash', 'list').trim(), '');
    g(env.peer, 'fetch', '-q', 'origin', 'main');
    assert.equal(g(env.peer, 'rev-parse', 'origin/main').trim(), g(env.bank, 'rev-parse', 'HEAD').trim());
  } finally {
    env.cleanup();
  }
});

test('bank sync: autostash conflict', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/init.md', '# Init peer edit\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'peer edit');
    g(env.peer, 'push', '-q', 'origin', 'main');
    const remoteHead = g(env.peer, 'rev-parse', 'HEAD').trim();

    put(env.bank, 'rules/global/init.md', '# Init local edit ghp_' + 'a'.repeat(36) + '\n'); // secret: held back, stays dirty, autostash conflicts

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /init\.md/);
    const sha = r.stderr.match(/\b[0-9a-f]{40}\b/)?.[0];
    assert.ok(sha, r.stderr);
    assert.match(r.stderr, /rebased locally, not pushed/);
    assert.ok(r.stderr.includes(`git stash apply ${sha}; do not drop it`), r.stderr);
    assert.ok(g(env.bank, 'stash', 'list', '--format=%H').split(/\r?\n/).includes(sha));
    assert.equal(g(env.remote, 'rev-parse', 'main').trim(), remoteHead);
  } finally {
    env.cleanup();
  }
});

test('bank sync: unresolved conflict blocks snapshot', () => {
  const env = mkSyncRepos();
  try {
    put(env.bank, 'work/myproj/n.md', 'base\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'add n');
    put(env.bank, 'work/myproj/n.md', 'stashed\n');
    g(env.bank, 'stash', 'push', '-q', '-m', 'conflict-repro');
    put(env.bank, 'work/myproj/n.md', 'committed\n');
    g(env.bank, 'commit', '-q', '-am', 'edit n');
    assert.throws(() => g(env.bank, 'stash', 'apply', '-q'), /./); // autostash-style leftover: unmerged, no MERGE_HEAD
    assert.match(g(env.bank, 'status', '--porcelain'), /^UU work\/myproj\/n\.md/m);
    const head = g(env.bank, 'rev-parse', 'HEAD').trim();

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /bank sync: unresolved conflict in .*work\/myproj\/n\.md.*skipped \(resolve by hand\)/);
    assert.equal(g(env.bank, 'rev-parse', 'HEAD').trim(), head);
    assert.ok(!g(env.bank, 'log', '-p', '--all', '--format=%s').includes('<<<<<<<'));
  } finally {
    env.cleanup();
  }
});

test('bank sync: no remote', () => {
  const repo = mkrepo('noremote');
  try {
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: no remote, push skipped');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('bank sync: no remote still snapshots', () => {
  const repo = mkrepo('noremote-work');
  try {
    g(repo, 'config', 'user.name', 't'); g(repo, 'config', 'user.email', 't@t');
    put(repo, 'work/note.md', '# Note\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: no remote, push skipped');
    assert.match(g(repo, 'log', '-1', '--format=%s').trim(), /^bank: noremote-work \d{4}-\d\d-\d\d$/);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'work/').trim(), 'work/note.md');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('bank sync: first sync into an empty bare remote pushes the branch', () => {
  const root = tmp();
  try {
    const remote = join(root, 'remote.git'), bank = join(root, 'bank');
    mkdirSync(remote);
    g(remote, 'init', '--bare', '-q', '-b', 'main');
    mkdirSync(bank);
    g(bank, 'init', '-q', '-b', 'main');
    put(bank, 'rules/global/init.md', '# Init\n');
    g(bank, 'add', '.');
    g(bank, 'commit', '-q', '-m', 'initial');
    g(bank, 'remote', 'add', 'origin', remote);
    const local = g(bank, 'rev-parse', 'HEAD').trim();

    const r = run(bank, bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(g(remote, 'for-each-ref', '--format=%(objectname)', 'refs/heads/main').trim(), local);
    assert.equal(g(bank, 'config', '--get', 'branch.main.remote').trim(), 'origin');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('bank sync: fetch failing for another reason exits 0 and pushes nothing', () => {
  const root = tmp();
  try {
    const missing = join(root, 'missing.git'), bank = join(root, 'bank');
    mkdirSync(bank);
    g(bank, 'init', '-q', '-b', 'main');
    put(bank, 'rules/global/init.md', '# Init\n');
    g(bank, 'add', '.');
    g(bank, 'commit', '-q', '-m', 'initial');
    g(bank, 'remote', 'add', 'origin', missing);

    const r = run(bank, bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /^bank sync: /);
    assert.equal(r.stderr.trim().split('\n').length, 1);
    assert.equal(existsSync(missing), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('bank sync: unborn branch (no commits yet) makes the first commit and exits 0', () => {
  const root = tmp();
  try {
    const bank = join(root, 'bank');
    mkdirSync(bank);
    g(bank, 'init', '-q', '-b', 'main');
    g(bank, 'config', 'user.name', 'bank');
    g(bank, 'config', 'user.email', 'bank@example.com');
    put(bank, 'rules/global/init.md', '# Init\n');

    const r = run(bank, bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(g(bank, 'rev-list', '--count', 'HEAD').trim(), '1');
    assert.deepEqual(filesOf(bank, 'HEAD'), ['rules/global/init.md']);
    assert.match(r.stdout, /no remote, push skipped/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('bank sync: truly detached HEAD still exits 1', () => {
  const root = tmp();
  try {
    const bank = join(root, 'bank');
    mkdirSync(bank);
    g(bank, 'init', '-q', '-b', 'main');
    put(bank, 'rules/global/init.md', '# Init\n');
    g(bank, 'add', '.');
    g(bank, 'commit', '-q', '-m', 'initial');
    g(bank, 'checkout', '-q', '--detach');

    const r = run(bank, bank, 'sync');
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim(), 'bank sync: detached HEAD');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('bank sync: a failed or held sync leaves a marker that context works prints until a sync succeeds', () => {
  const env = mkSyncRepos();
  try {
    const marker = join(env.bank, '.cache/sync-fail');
    const works = () => run(env.bank, env.bank, 'context', 'works').stdout;
    put(env.bank, 'rules/global/new.md', '# N\n');
    rmSync(env.remote, { recursive: true, force: true });
    assert.equal(run(env.bank, env.bank, 'sync').status, 0);
    assert.ok(existsSync(marker));
    assert.match(works(), /^bank not synced: /m);
    g(env.bank, 'remote', 'remove', 'origin');
    assert.equal(run(env.bank, env.bank, 'sync').status, 0);
    assert.ok(!existsSync(marker));
    assert.doesNotMatch(works(), /bank not synced/);
    put(env.bank, 'work/myproj/secret.md', 'token ghp_' + 'a'.repeat(36) + '\n');
    run(env.bank, env.bank, 'sync');
    assert.match(works(), /^bank not synced: .*held back work\/myproj\/secret\.md/m);
    rmSync(join(env.bank, 'work/myproj/secret.md'));
    run(env.bank, env.bank, 'sync');
    assert.doesNotMatch(works(), /bank not synced/);
  } finally {
    env.cleanup();
  }
});
