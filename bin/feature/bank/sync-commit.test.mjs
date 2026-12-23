import { test } from 'node:test';
import { readJson } from '../../infra/util.mjs';
import assert from 'node:assert/strict';
import { rmSync, mkdirSync, writeFileSync, chmodSync, utimesSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { spawnProc } from '../../testkit/proc.mjs';
import { tmp, mkput, g, run, mkrepo, spawnBank, SCRIPT, mkEnv, waitUntil } from '../../testkit.mjs';
import { MOMENT_OF } from '../../entity/guard.mjs';


const put = mkput(0);

/** @param {string} name */
const bareSync = (name) => { const repo = mkrepo(name); g(repo, 'config', 'user.name', 't'); g(repo, 'config', 'user.email', 't@t'); return repo; };

const LSOF_ENV = { ...process.env, PATH: `${process.env.PATH || ''}:/usr/sbin:/sbin` };
/** @param {string} repo @param {number} [ms] */
const settle = (repo, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const r = spawnSync('lsof', ['-t', '+D', repo], { encoding: 'utf8', env: LSOF_ENV });
    if (r.error) return false;
    if (!r.stdout.trim()) return true;
    if (Date.now() >= end) return false;
    spawnSync('sleep', ['0.05']);
  }
};
/** @param {string} repo */
const rmBg = repo => { settle(repo); rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); };

/**
 * A TCP server that accepts connections and never answers: the remote a network git step hangs on.
 * @returns {Promise<{ port: number, close: () => void }>}
 */
const hungServer = () => new Promise(resolve => {
  /** @type {import('node:net').Socket[]} */
  const socks = [];
  const srv = createServer(s => { socks.push(s); s.on('error', () => {}); });
  srv.listen(0, '127.0.0.1', () => resolve({
    port: /** @type {import('node:net').AddressInfo} */ (srv.address()).port,
    close: () => { for (const s of socks) s.destroy(); srv.close(); },
  }));
});
const psLines = () => (spawnSync('ps', ['-axo', 'pid= command='], { encoding: 'utf8' }).stdout || '').split('\n');
/**
 * Kill by PID only after verifying the command line names our remote port (a bare name match could hit another job).
 * @param {number} port
 */
const killGitChildrenOfPort = port => {
  for (const l of psLines()) {
    if (!l.includes(String(port)) || !/git-remote-https?\b/.test(l)) continue;
    const pid = parseInt(l.trim(), 10);
    if (Number.isInteger(pid)) try { process.kill(pid, 'SIGKILL'); } catch {}
  }
};

test('bank sync: commits a dirty knowledge/ file', () => {
  const repo = bareSync('kn');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/k.md');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: --msg file is the commit message', () => {
  const repo = bareSync('msg');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const mf = join(tmp(), 'm.txt'); writeFileSync(mf, 'curate: custom msg\n\nbody line\n');
    const r = run(repo, repo, 'sync', '--msg', mf);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(g(repo, 'log', '-1', '--format=%B').trim(), 'curate: custom msg\n\nbody line');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: unreadable or missing --msg file exits 1, no commit', () => {
  const repo = bareSync('msgbad');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const n = g(repo, 'rev-list', '--count', 'HEAD').trim();
    for (const args of [['--msg', join(tmp(), 'nope.txt')], ['--msg']]) {
      const r = run(repo, repo, 'sync', ...args);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /bank sync: cannot read --msg file/);
    }
    assert.equal(g(repo, 'rev-list', '--count', 'HEAD').trim(), n);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: clean tree makes no commit', () => {
  const repo = bareSync('clean');
  try {
    const head = g(repo, 'rev-parse', 'HEAD').trim();
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(g(repo, 'rev-parse', 'HEAD').trim(), head);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: secret file anywhere stays unstaged and named; non-ASCII path ok', () => {
  const repo = bareSync('sec');
  try {
    const token = 'ghp_' + 'a'.repeat(36);
    put(repo, 'knowledge/s.md', `token ${token}\n`);
    put(repo, 'knowledge/caf\u00e9 \u00fc.md', '# ok\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /bank sync: held back knowledge\/s\.md \(possible secret github token\)/);
    assert.equal(g(repo, 'diff', '--cached', '--name-only').trim(), '');
    assert.match(g(repo, 'status', '--porcelain', '-uall'), /\?\? knowledge\/s\.md/);
    assert.ok(!g(repo, 'log', '-p', '--format=%s').includes(token));
    assert.ok(g(repo, 'ls-tree', '-r', '--name-only', '-z', 'HEAD').includes('caf'));
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: Archify html under work/<p>/docs/ is committed, same text in a note is held', () => {
  const repo = bareSync('exempthtml');
  try {
    const js = "const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');\npassword: hunter2hunter2\n";
    put(repo, 'work/p/docs/x/page.html', js);
    put(repo, 'knowledge/p/n.md', 'password: hunter2hunter2\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /page\.html/);
    assert.match(r.stderr, /held back knowledge\/p\/n\.md/);
    assert.ok(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD').includes('work/p/docs/x/page.html'));
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: only a secret file dirty makes no commit', () => {
  const repo = bareSync('seconly');
  try {
    const head = g(repo, 'rev-parse', 'HEAD').trim();
    put(repo, 'knowledge/s.md', `token ghp_${'a'.repeat(36)}\n`);
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(g(repo, 'rev-parse', 'HEAD').trim(), head);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: unreachable remote exits 0 with one stderr line, local commit kept', () => {
  const repo = bareSync('offline');
  try {
    g(repo, 'remote', 'add', 'origin', join(tmp(), 'does-not-exist.git'));
    put(repo, 'knowledge/k.md', '# K\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
    assert.match(r.stderr, /^bank sync: /);
    assert.match(g(repo, 'log', '-1', '--format=%s').trim(), /^bank: offline /);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: hung remote ends at BANK_GIT_NETWORK_TIMEOUT_MS, names the step, keeps the commit, no git child left', async () => {
  const repo = bareSync('hungnet');
  const branch = `h${Math.random().toString(36).slice(2, 8)}`;
  g(repo, 'branch', '-m', branch);
  const { port, close } = await hungServer();
  try {
    g(repo, 'remote', 'add', 'origin', `http://127.0.0.1:${port}/bank.git`);
    put(repo, 'knowledge/k.md', '# K\n');
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [SCRIPT, 'sync'], {
      cwd: repo,
      env: { ...process.env, MEMORY_BANK: repo, BANK_GIT_NETWORK_TIMEOUT_MS: '2000' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(r.status, 0, `signal ${r.signal}: ${r.stderr}`);
    assert.ok(Date.now() - t0 < 7000, `sync took ${Date.now() - t0}ms`);
    assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
    assert.match(r.stderr.trim(), /^bank sync: fetch timed out after 2s/);
    assert.match(g(repo, 'log', '-1', '--format=%s').trim(), /^bank: /);
    const live = psLines().filter(l => (/git-remote-https?\b/.test(l) && l.includes(String(port))) || (l.includes(branch) && /\bgit\s+(fetch|push|ls-remote)\b/.test(l)));
    assert.deepEqual(live, []);
    assert.equal(settle(repo), true);
  } finally {
    killGitChildrenOfPort(port);
    close();
    rmBg(repo);
  }
});

test('bank sync: hung push past a fast fetch ends at the limit, names push, keeps the commit, no git child left', async () => {
  const repo = bareSync('pushhang');
  const remote = join(tmp(), 'pushhang-remote.git');
  mkdirSync(remote);
  const branch = `p${Math.random().toString(36).slice(2, 8)}`;
  g(repo, 'branch', '-m', branch);
  try {
    g(remote, 'init', '--bare', '-q', '-b', branch);
    g(repo, 'remote', 'add', 'origin', remote);
    g(repo, 'push', '-q', '-u', 'origin', branch);
    const remoteHead = g(remote, 'rev-parse', branch).trim();
    writeFileSync(join(repo, '.git/hooks/pre-push'), '#!/bin/sh\nsleep 30\n');
    chmodSync(join(repo, '.git/hooks/pre-push'), 0o755);
    put(repo, 'knowledge/k.md', '# K\n');
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [SCRIPT, 'sync'], {
      cwd: repo,
      env: { ...process.env, MEMORY_BANK: repo, BANK_GIT_NETWORK_TIMEOUT_MS: '2000' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(r.status, 0, `signal ${r.signal}: ${r.stderr}`);
    assert.ok(Date.now() - t0 < 7000, `sync took ${Date.now() - t0}ms`);
    assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
    assert.match(r.stderr.trim(), /^bank sync: push timed out after 2s \(BANK_GIT_NETWORK_TIMEOUT_MS\)$/);
    assert.match(g(repo, 'log', '-1', '--format=%s').trim(), /^bank: /);
    assert.equal(g(remote, 'rev-parse', branch).trim(), remoteHead);
    const live = psLines().filter(l => l.includes(branch) && /\bgit\s+(fetch|push|ls-remote)\b/.test(l));
    assert.deepEqual(live, []);
    assert.equal(settle(repo), true);
  } finally {
    rmBg(repo);
    rmBg(remote);
  }
});

test('bank sync: staged-then-deleted file (AD) commits fine', () => {
  const repo = bareSync('ad');
  try {
    put(repo, 'knowledge/gone.md', '# G\n');
    put(repo, 'knowledge/keep.md', '# K\n');
    g(repo, 'add', 'knowledge/gone.md');
    rmSync(join(repo, 'knowledge/gone.md'));
    assert.match(g(repo, 'status', '--porcelain'), /^AD knowledge\/gone\.md/m);
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/keep.md');
    assert.equal(g(repo, 'status', '--porcelain').trim(), '');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: index.lock exits 0 with a stderr line', () => {
  const repo = bareSync('lock');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    writeFileSync(join(repo, '.git/index.lock'), '');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /^bank sync: /m);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

/** @param {string} repo @param {number} [ageSec] */
const oldIndexLock = (repo, ageSec = 3600) => {
  const lock = join(repo, '.git/index.lock');
  writeFileSync(lock, '');
  const t = Date.now() / 1000 - ageSec;
  utimesSync(lock, t, t);
  return lock;
};
/**
 * @param {string} repo
 * @param {import('node:test').TestContext} t
 */
const liveGit = async (repo, t) => {
  const p = spawnProc('git', ['cat-file', '--batch'], { cwd: repo, stdio: ['pipe', 'pipe', 'pipe'], t });
  p.stdin?.write('no-such-object\n');
  await p.waitFor(/missing/);
  return p;
};

test('bank sync: stale .git/index.lock with no git process is removed and the dirty file committed', async t => {
  const repo = bareSync('stalelock');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const lock = join(repo, '.git/index.lock');
    const git = spawnProc('git', ['update-index', '--index-info'], { cwd: repo, stdio: ['pipe', 'pipe', 'pipe'], t });
    assert.ok(await waitUntil(() => existsSync(lock), { timeoutMs: 10000 }), 'git created the zero-byte index.lock');
    git.kill('SIGKILL');
    assert.equal((await git.done).signal, 'SIGKILL');
    assert.equal(existsSync(lock), true, 'lock left by the killed git');
    assert.equal(statSync(lock).size, 0);
    const old = Date.now() / 1000 - 3600;
    utimesSync(lock, old, old);
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /^bank sync: removed stale \.git\/index\.lock$/m);
    assert.equal(existsSync(lock), false);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/k.md');
    assert.equal(g(repo, 'status', '--porcelain').trim(), '');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: a sync process running in the bank directory removes the stale index.lock and commits', async t => {
  const repo = bareSync('cwdlock');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const lock = oldIndexLock(repo);
    const r = await spawnProc(process.execPath, [SCRIPT, 'sync'], { cwd: repo, env: { ...process.env, MEMORY_BANK: repo }, t }).done;
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /^bank sync: removed stale \.git\/index\.lock$/m);
    assert.equal(existsSync(lock), false);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/k.md');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: a probe timeout with a git process working in the bank keeps the stale index.lock', async t => {
  const repo = bareSync('probehang');
  let git;
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    git = await liveGit(repo, t);
    const lock = oldIndexLock(repo);
    const r = spawnSync(process.execPath, [SCRIPT, 'sync'], {
      cwd: repo,
      env: { ...process.env, MEMORY_BANK: repo, BANK_GIT_LONG_TIMEOUT_MS: '100' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(lock), true, 'stale lock kept when the probe timed out');
    assert.doesNotMatch(r.stderr, /removed stale/);
    assert.match(r.stderr, /^bank sync: commit failed: /m);
  } finally {
    git?.kill();
    await git?.done;
    rmSync(repo, { recursive: true, force: true });
  }
});

test('bank sync: stale index.lock is kept while a git process works in the bank', async t => {
  const repo = bareSync('livelock');
  let git;
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    git = await liveGit(repo, t);
    const lock = oldIndexLock(repo);
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(lock), true);
    assert.match(r.stderr, /^bank sync: commit failed: /m);
    assert.doesNotMatch(r.stderr, /removed stale/);
    assert.ok(!g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').includes('knowledge/k.md'));
  } finally {
    git?.kill();
    await git?.done;
    rmSync(repo, { recursive: true, force: true });
  }
});

test('bank sync: stale index.lock is removed while a git process works outside the bank', async t => {
  const repo = bareSync('otherlock');
  const elsewhere = bareSync('elsewhere');
  let git;
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    git = await liveGit(elsewhere, t);
    const lock = oldIndexLock(repo);
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /^bank sync: removed stale \.git\/index\.lock$/m);
    assert.equal(existsSync(lock), false);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/k.md');
  } finally {
    git?.kill();
    await git?.done;
    rmSync(repo, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
  }
});

test('bank sync: two concurrent syncs both exit 0 and commit the change', async t => {
  const repo = bareSync('twosync');
  try {
    const hook = join(repo, '.git/hooks/pre-commit');
    writeFileSync(hook, '#!/bin/sh\nsleep 1\n');
    chmodSync(hook, 0o755);
    put(repo, 'knowledge/k.md', '# K\n');
    const env = { ...process.env, MEMORY_BANK: repo };
    const a = spawnProc(process.execPath, [SCRIPT, 'sync'], { cwd: repo, env, t });
    const b = spawnProc(process.execPath, [SCRIPT, 'sync'], { cwd: repo, env, t });
    const [ra, rb] = await Promise.all([a.done, b.done]);
    for (const r of [ra, rb]) {
      assert.equal(r.code, 0, `${r.out}${r.err}`);
      assert.doesNotMatch(`${r.out}${r.err}`, /index\.lock|commit failed/);
    }
    assert.equal(existsSync(join(repo, '.git/index.lock')), false);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/k.md');
    assert.equal(g(repo, 'status', '--porcelain').trim(), '');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: a sync that times out waiting on the lock exits 0, prints skipped, returns unpushed', async t => {
  const repo = bareSync('lockwait');
  let first;
  try {
    const hook = join(repo, '.git/hooks/pre-commit');
    writeFileSync(hook, '#!/bin/sh\nsleep 3\n');
    chmodSync(hook, 0o755);
    put(repo, 'knowledge/k.md', '# K\n');
    first = spawnProc(process.execPath, [SCRIPT, 'sync'], { cwd: repo, env: { ...process.env, MEMORY_BANK: repo }, t });
    assert.ok(await waitUntil(() => existsSync(join(repo, '.cache/sync/bg.lock')), { timeoutMs: 10000 }), 'the slow sync took the lock');
    const syncPath = new URL('./sync.mjs', import.meta.url).pathname;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import * as m from ${JSON.stringify(syncPath)}; console.log(JSON.stringify(await m.syncBank()));`], {
      cwd: tmp(),
      env: { ...process.env, MEMORY_BANK: repo, BANK_LOCK_WAIT_MS: '150', BANK_LOCK_POLL_MS: '20' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(r.status, 0, `signal ${r.signal}: ${r.stderr}`);
    assert.match(r.stderr, /bank sync: another sync is running, skipped/);
    const res = JSON.parse(r.stdout.trim());
    assert.equal(res.code, 0);
    assert.equal(res.unpushed, 'another sync is running');
  } finally {
    first?.kill();
    await first?.done;
    rmSync(repo, { recursive: true, force: true });
  }
});

test('bank sync: merge in progress exits 0 and skips', () => {
  const repo = bareSync('merging');
  try {
    writeFileSync(join(repo, '.git/MERGE_HEAD'), g(repo, 'rev-parse', 'HEAD'));
    put(repo, 'knowledge/k.md', '# K\n');
    const head = g(repo, 'rev-parse', 'HEAD').trim();
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /merge in progress, skipped/);
    assert.equal(g(repo, 'rev-parse', 'HEAD').trim(), head);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: not a git repo or detached HEAD', () => {
  const plainDir = tmp();
  try {
    const r1 = run(plainDir, plainDir, 'sync');
    assert.equal(r1.status, 1);
    assert.equal(r1.stderr.trim(), 'bank sync: not a git repository');

    const repo = mkrepo('detached');
    try {
      g(repo, 'checkout', '-q', '--detach', 'HEAD');
      const r2 = run(repo, repo, 'sync');
      assert.equal(r2.status, 1);
      assert.equal(r2.stderr.trim(), 'bank sync: detached HEAD');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  } finally {
    rmSync(plainDir, { recursive: true, force: true });
  }
});

test('bank sync --bg: returns fast, detached child commits', async () => {
  const repo = bareSync('bg');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const t0 = Date.now(), r = run(repo, repo, 'sync', '--bg');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Date.now() - t0 < 10000, `took ${Date.now() - t0}ms`);
    const ok = await waitUntil(() => spawnSync('git', ['-C', repo, 'rev-parse', '-q', '--verify', 'HEAD']).status === 0 && g(repo, 'ls-tree', '-r', '--name-only', 'HEAD').includes('knowledge/k.md'));
    assert.ok(ok, 'background commit not made');
  } finally { rmBg(repo); }
});

test('bank sync --bg --msg: path with space and non-ASCII reaches child', async () => {
  const repo = bareSync('bgmsg');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const d = join(tmp(), 'sp ace é'); mkdirSync(d, { recursive: true });
    const mf = join(d, 'm.txt'); writeFileSync(mf, 'bg: custom\n');
    assert.equal(run(repo, repo, 'sync', '--bg', '--msg', mf).status, 0);
    const lastMsg = () => { const r = spawnSync('git', ['-C', repo, 'log', '-1', '--format=%s'], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };
    await waitUntil(() => lastMsg() === 'bg: custom');
    assert.equal(lastMsg(), 'bg: custom');
  } finally { rmBg(repo); }
});

test('settle: true on idle repo and missing dir; false (bounded) while a process holds the repo', t => {
  const lsofProbe = spawnSync('lsof', ['-v'], { env: LSOF_ENV, stdio: 'ignore' });
  if (/** @type {NodeJS.ErrnoException | undefined} */ (lsofProbe.error)?.code === 'ENOENT') {
    t.skip('lsof not installed');
    return;
  }
  const repo = bareSync('settle');
  try {
    assert.equal(settle(repo), true);
    assert.equal(settle(join(repo, 'nope')), true);
    const c = spawnProc(process.execPath, ['-e', 'setTimeout(()=>{},3000)'], { cwd: repo, stdio: 'ignore', t });
    try {
      spawnSync('sleep', ['0.3']);
      const t0 = Date.now();
      assert.equal(settle(repo, 300), false);
      assert.ok(Date.now() - t0 < 15000, `settle took ${Date.now() - t0}ms`);
    } finally { c.kill(); }
  } finally { rmBg(repo); }
});

test('bank sync --bg: missing bank and --msg without path never fail the hook', () => {
  const r = run(join(tmp(), 'nope'), tmp(), 'sync', '--bg');
  assert.equal(r.status, 0);
  assert.equal(run(join(tmp(), 'nope'), tmp(), 'sync', '--bg', '--msg').status, 1);
});

test('hooks.json: SessionEnd runs log-stub then sync --bg', () => {
  const groups = readJson(new URL('../../../hooks/hooks.json', import.meta.url)).hooks.SessionEnd;
  assert.equal(groups.length, 1);
  assert.equal(groups[0].hooks.length, 1);
  const [hook] = groups[0].hooks;
  assert.equal(hook.type, 'command');
  assert.equal(hook.timeout, 10);
  const stub = hook.command.indexOf('bank.mjs" log-stub');
  const sync = hook.command.indexOf('bank.mjs" sync --bg');
  assert.ok(stub >= 0, 'command runs log-stub');
  assert.ok(sync > stub, 'sync --bg after log-stub');
  assert.match(hook.command.slice(stub, sync), /;\s*node "[^"]*$/);
});

/** @typedef {{ hooks: { type: string, command: string, timeout?: number }[], matcher?: string }} HookGroup */

test('hooks.json: SessionStart skips glossary and protocol on resume; rules and skills run on resume', () => {
  const ss = readJson(new URL('../../../hooks/hooks.json', import.meta.url)).hooks.SessionStart;
  /** @param {HookGroup} g */
  const names = g => g.hooks.map(x => x.command.split('bank.mjs" ')[1]);
  assert.equal(ss.length, 4);
  assert.equal(ss[0].matcher, 'startup|clear|compact');
  assert.ok(!ss[0].matcher.includes('resume'));
  assert.deepEqual(names(ss[0]), ['context glossary', 'context glossary --inbox --group', 'context protocol --part 1', 'context protocol --part 2', 'guard run subagent-start --cli claude']);
  assert.deepEqual(ss[0].hooks.map((/** @type {HookGroup['hooks'][number]} */ h) => h.timeout), [10, 10, 10, 10, 10]);
  assert.ok(ss[1].matcher.includes('resume'));
  assert.ok(!ss[0].matcher.includes('fork'));
  assert.ok(ss[1].matcher.includes('fork') && ss[2].matcher.includes('fork') && ss[3].matcher.includes('fork'));
  assert.deepEqual(names(ss[1]), ['context rules', 'context skills']);
  assert.equal(ss[2].matcher, 'resume|fork');
  assert.deepEqual(names(ss[2]), ['context glossary --group', 'context glossary --inbox --group', 'context protocol --part 1 --group', 'context protocol --part 2 --group']);
  assert.deepEqual(ss[2].hooks.map((/** @type {HookGroup['hooks'][number]} */ h) => h.timeout), [10, 10, 10, 10]);
  assert.deepEqual(names(ss[3]), ['skills-sync --hook', 'log-sweep --bg', 'backlog sync --bg', 'audit snapshot --due --bg', 'curate-bg --quiet || true']);
  for (const ev of ['resume', 'fork']) {
    const cmds = ss.filter(g => new RegExp(`^(?:${g.matcher})$`).test(ev)).flatMap(names);
    assert.ok(!cmds.includes('context glossary'), `${ev} skips non-group glossary`);
    assert.ok(!cmds.some(c => /^context protocol(?: --part \d)?$/.test(c)), `${ev} skips non-group protocol`);
    assert.ok(cmds.includes('context glossary --group'), `${ev} runs group glossary`);
    assert.ok(cmds.includes('context glossary --inbox --group'), `${ev} runs group inbox`);
    assert.ok(cmds.includes('context protocol --part 1 --group'), `${ev} runs group protocol part 1`);
    assert.ok(cmds.includes('context protocol --part 2 --group'), `${ev} runs group protocol part 2`);
  }
});

/** @param {HookGroup} g */
const hookNames = g => g.hooks.map(x => { assert.equal(x.type, 'command'); return x.command.split('bank.mjs" ')[1]; });
/** @param {string} ev @returns {HookGroup[]} */
const hooksOf = ev => { const h = readJson(new URL('../../../hooks/hooks.json', import.meta.url)).hooks; assert.ok(ev in h, `hooks.json has event ${ev}`); return h[ev]; };
/** @param {string} m */
const claudeRun = m => `guard run ${m} --cli claude`;

test('hooks.json: PreCompact runs log-stub then context-check, then the guard dispatcher', () => {
  const groups = hooksOf('PreCompact');
  assert.equal(groups.length, 2);
  assert.deepEqual(hookNames(groups[0]), ['log-stub', 'context-check']);
  assert.deepEqual(hookNames(groups[1]), [claudeRun('pre-compact')]);
});

test('hooks.json: UserPromptSubmit runs context-check, then the guard dispatcher', () => {
  const groups = hooksOf('UserPromptSubmit');
  assert.equal(groups.length, 2);
  assert.deepEqual(hookNames(groups[0]), ['context-check']);
  assert.deepEqual(hookNames(groups[1]), [claudeRun('prompt-submit')]);
});

test('hooks.json: Stop runs context-check, no questions-hook or guard dispatcher', () => {
  const groups = hooksOf('Stop');
  assert.equal(groups.length, 1);
  assert.deepEqual(hookNames(groups[0]), ['context-check']);
});

test('hooks.json: PreToolUse runs git-guard and ledger-hook on Bash, agent-isolation on Agent, tool-event --scan-transcript, then the dispatcher on every tool', () => {
  const groups = hooksOf('PreToolUse');
  assert.equal(groups.length, 4);
  assert.equal(groups[0].matcher, 'Bash');
  assert.deepEqual(hookNames(groups[0]), ['git-guard', 'ledger-hook --cli=claude']);
  assert.equal(groups[1].matcher, 'Agent');
  assert.deepEqual(hookNames(groups[1]), ['agent-isolation']);
  assert.equal(groups[2].matcher, undefined, 'no matcher: every tool');
  assert.deepEqual(hookNames(groups[2]), ['tool-event --cli=claude --scan-transcript']);
  assert.equal(groups[3].matcher, undefined, 'no matcher: every tool');
  assert.deepEqual(hookNames(groups[3]), [claudeRun('before-tool')]);
});

test('hooks.json: PostToolUse runs ledger-hook on Agent|Bash, tool-event, context-check, and the guard dispatcher on every tool', () => {
  const groups = hooksOf('PostToolUse');
  assert.equal(groups.length, 4);
  assert.equal(groups[0].matcher, 'Agent|Bash');
  assert.deepEqual(hookNames(groups[0]), ['ledger-hook --cli=claude']);
  assert.equal(groups[1].matcher, undefined, 'no matcher: every tool');
  assert.deepEqual(hookNames(groups[1]), ['tool-event --cli=claude']);
  assert.equal(groups[2].matcher, undefined, 'no matcher: every tool');
  assert.deepEqual(hookNames(groups[2]), ['context-check']);
  assert.equal(groups[3].matcher, undefined, 'no matcher: every tool');
  assert.deepEqual(hookNames(groups[3]), [claudeRun('after-tool')]);
});

test('hooks.json: one dispatcher per MOMENT_OF event, last in its event, timeout 10, no onFailure anywhere', () => {
  const all = readJson(new URL('../../../hooks/hooks.json', import.meta.url));
  assert.doesNotMatch(JSON.stringify(all), /onFailure/);
  for (const [ev, moment] of Object.entries(MOMENT_OF)) {
    const groups = hooksOf(ev);
    assert.equal(groups.filter((/** @type {HookGroup} */ g) => g.hooks.some(h => / guard run /.test(h.command))).length, 1, `${ev}: one dispatcher group`);
    const last = groups.at(-1);
    assert.ok(last);
    assert.equal(last.hooks.length, 1, ev);
    assert.equal(last.hooks[0].command.split('bank.mjs" ')[1], claudeRun(moment), ev);
    assert.equal(last.hooks[0].timeout, 10, ev);
  }
  const ssGuards = hooksOf('SessionStart').flatMap((/** @type {HookGroup} */ g) => g.hooks).filter(h => / guard run /.test(h.command));
  assert.equal(ssGuards.length, 1);
  assert.equal(ssGuards[0].command.split('bank.mjs" ')[1], claudeRun('subagent-start'));
  assert.equal(ssGuards[0].timeout, 10);
});

/** @param {string} bank @param {string} code */
const runNode = (bank, code) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: tmp(),
    env: { ...process.env, MEMORY_BANK: bank },
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`runNode failed (status ${r.status}): ${r.stderr || r.stdout}`);
  return JSON.parse(r.stdout.trim());
};

test('snapshotBank: commits one new file without pushing to origin', () => {
  const repo = bareSync('snap1');
  try {
    const branch = g(repo, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
    const remote = join(tmp(), 'remote.git');
    mkdirSync(remote);
    g(remote, 'init', '--bare', '-q', '-b', branch);
    g(repo, 'remote', 'add', 'origin', remote);
    g(repo, 'push', '-q', '-u', 'origin', branch);
    const remoteHeadBefore = g(remote, 'rev-parse', 'HEAD').trim();

    put(repo, 'knowledge/new.md', '# New\n');
    const syncPath = new URL('./sync.mjs', import.meta.url).pathname;
    const res = runNode(repo, `import * as m from ${JSON.stringify(syncPath)}; console.log(JSON.stringify(typeof m.snapshotBank === 'function' ? await m.snapshotBank() : { missing: true }));`);
    assert.deepEqual(res, { code: 0, stop: false, committed: true, held: [], messages: [] });
    assert.match(g(repo, 'log', '-1', '--format=%s').trim(), /^bank: /);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/new.md');
    const remoteHeadAfter = g(remote, 'rev-parse', 'HEAD').trim();
    assert.equal(remoteHeadAfter, remoteHeadBefore);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('snapshotBank: holds back file matching SECRET_PATTERNS pattern', () => {
  const repo = bareSync('snapsecret');
  try {
    const token = 'ghp_' + 'a'.repeat(36);
    put(repo, 'knowledge/secret.md', `token ${token}\n`);
    put(repo, 'knowledge/clean.md', '# ok\n');
    const syncPath = new URL('./sync.mjs', import.meta.url).pathname;
    const res = runNode(repo, `import * as m from ${JSON.stringify(syncPath)}; console.log(JSON.stringify(typeof m.snapshotBank === 'function' ? await m.snapshotBank() : { missing: true }));`);
    assert.equal(res.code, 0);
    assert.equal(res.stop, false);
    assert.equal(res.committed, true);
    assert.deepEqual(res.held, ['knowledge/secret.md']);
    assert.deepEqual(res.messages, [{ level: 'warn', text: 'bank sync: held back knowledge/secret.md (possible secret github token)' }]);
    assert.ok(!g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').includes('secret.md'));
    assert.ok(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').includes('clean.md'));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('snapshotBank: clean tree returns committed false and stop false', () => {
  const repo = bareSync('snapclean');
  try {
    const syncPath = new URL('./sync.mjs', import.meta.url).pathname;
    const res = runNode(repo, `import * as m from ${JSON.stringify(syncPath)}; console.log(JSON.stringify(typeof m.snapshotBank === 'function' ? await m.snapshotBank() : { missing: true }));`);
    assert.deepEqual(res, { code: 0, stop: false, committed: false, held: [], messages: [] });
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('snapshotBank: not a git repo returns code 1 and stop true', () => {
  const plainDir = tmp();
  try {
    const syncPath = new URL('./sync.mjs', import.meta.url).pathname;
    const res = runNode(plainDir, `import * as m from ${JSON.stringify(syncPath)}; console.log(JSON.stringify(typeof m.snapshotBank === 'function' ? await m.snapshotBank() : { missing: true }));`);
    assert.deepEqual(res, {
      code: 1,
      stop: true,
      committed: false,
      held: [],
      messages: [{ level: 'error', text: 'bank sync: not a git repository' }],
    });
  } finally {
    rmSync(plainDir, { recursive: true, force: true });
  }
});

/** @param {HookGroup} group @param {string} source */
const claudeMatches = (group, source) => new RegExp(`^(?:${group.matcher})$`).test(source);
/** @param {string} source @returns {string[]} */
const sessionStartCmds = (source) => {
  /** @type {HookGroup[]} */
  const ss = readJson(new URL('../../../hooks/hooks.json', import.meta.url)).hooks.SessionStart;
  return ss.filter(g => claudeMatches(g, source)).flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1]));
};

test('Claude Code SessionStart startup/clear/compact: runs glossary, protocol, rules and skills commands', () => {
  const bank = tmp(), repo = mkrepo('cc-ss');
  g(repo, 'symbolic-ref', '--short', 'HEAD');
  put(bank, 'rules/cc-ss/r.md', '---\nsource: x\ncreated: 2026-01-01\n---\nCC RULE\n');
  put(bank, 'knowledge/cc-ss/n.md', '---\nsource: src/a.ts\ncreated: 2026-01-01\nsummary: CC NOTE\n---\nbody\n');
  put(bank, 'skills/cc-ss/sk/SKILL.md', '---\nname: sk\ndescription: CC SKILL\nsource: x\ncreated: 2026-01-01\n---\nbody\n');
  for (const ev of ['startup', 'clear', 'compact']) {
    const cmds = sessionStartCmds(ev).filter(c => c.startsWith('context '));
    assert.deepEqual(cmds, ['context glossary', 'context glossary --inbox --group', 'context protocol --part 1', 'context protocol --part 2', 'context rules', 'context skills'], ev);
  }
  const outs = Object.fromEntries(sessionStartCmds('startup').filter(c => c.startsWith('context ')).map(c => {
    const r = run(bank, repo, ...c.split(' '));
    assert.equal(r.status, 0, c);
    return [c, r.stdout];
  }));
  assert.equal(outs['context glossary --inbox --group'], '', 'group inbox is empty with group memory off');
  assert.match(outs['context glossary'], /# Bank glossary/);
  assert.match(outs['context protocol --part 1'], /# Memory bank protocol/);
  assert.match(outs['context protocol --part 2'], /^## /m);
  for (const c of ['context protocol --part 1', 'context protocol --part 2']) assert.ok(outs[c].length < 10000, `${c}: ${outs[c].length}`);
  assert.equal(outs['context protocol --part 1'] + outs['context protocol --part 2'], run(bank, repo, 'context', 'protocol').stdout);
  assert.match(outs['context rules'], /CC RULE/);
  assert.match(outs['context skills'], /CC SKILL/);
});

test('Claude Code SessionStart resume/fork: runs rules, skills and group-only context; group commands print nothing when off', () => {
  const bank = tmp(), repo = mkrepo('cc-rf'), home = tmp();
  g(repo, 'symbolic-ref', '--short', 'HEAD');
  put(bank, 'rules/cc-rf/r.md', '---\nsource: x\ncreated: 2026-01-01\n---\nRF RULE\n');
  put(bank, 'skills/cc-rf/sk/SKILL.md', '---\nname: sk\ndescription: RF SKILL\nsource: x\ncreated: 2026-01-01\n---\nbody\n');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  for (const ev of ['resume', 'fork']) {
    const cmds = sessionStartCmds(ev).filter(c => c.startsWith('context '));
    assert.deepEqual(cmds, ['context rules', 'context skills', 'context glossary --group', 'context glossary --inbox --group', 'context protocol --part 1 --group', 'context protocol --part 2 --group'], ev);
    assert.ok(!cmds.includes('context glossary'), `${ev} skips non-group glossary`);
    for (const c of ['context protocol', 'context protocol --part 1', 'context protocol --part 2']) assert.ok(!cmds.includes(c), `${ev} skips non-group ${c}`);
  }
  for (const c of sessionStartCmds('resume').filter(c => c.startsWith('context '))) {
    const r = spawnBank(c.split(' '), { env, cwd: repo });
    assert.equal(r.status, 0, c);
    assert.equal(r.stderr, '', c);
    if (c.endsWith('--group')) assert.equal(r.stdout, '', `${c} prints nothing with group memory off`);
    else assert.ok(r.stdout.length > 0, c);
  }
});

test('Claude Code SubagentStart context carries rules and skills, no protocol', () => {
  const bank = tmp(), repo = mkrepo('cc-sub');
  g(repo, 'symbolic-ref', '--short', 'HEAD');
  put(bank, 'rules/cc-sub/r.md', '---\nsource: x\ncreated: 2026-01-01\n---\nCC SUB RULE\n');
  put(bank, 'skills/cc-sub/sk/SKILL.md', '---\nname: sk\ndescription: CC SUB SKILL\nsource: x\ncreated: 2026-01-01\n---\nbody\n');
  const sub = hooksOf('SubagentStart').flatMap(g => g.hooks).map(h => h.command.split('bank.mjs" ')[1]).find(c => c.startsWith('context subagent'));
  assert.ok(sub, 'SubagentStart runs context subagent');
  const r = run(bank, repo, ...sub.split(' '));
  assert.equal(r.status, 0, r.stderr);
  const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /CC SUB RULE/);
  assert.match(ctx, /CC SUB SKILL/);
  assert.doesNotMatch(ctx, /# Memory bank protocol/);
  assert.doesNotMatch(ctx, /^## (Bank|Rules|Knowledge|Skills|Guards|Dispatch|Work)$/m);
});

test('Claude Code SessionStart background jobs: runs skills-sync, log-sweep, backlog sync, due audit snapshot and curate-bg', () => {
  const bank = tmp(), repo = mkrepo('cc-bg'), home = tmp();
  const bg = sessionStartCmds('startup').filter(c => !c.startsWith('context ') && !c.startsWith('guard '));
  assert.deepEqual(bg, ['skills-sync --hook', 'log-sweep --bg', 'backlog sync --bg', 'audit snapshot --due --bg', 'curate-bg --quiet || true']);
  for (const ev of ['resume', 'clear', 'compact', 'fork']) assert.deepEqual(sessionStartCmds(ev).filter(c => !c.startsWith('context ') && !c.startsWith('guard ')), bg, ev);
  const env = mkEnv(home, { MEMORY_BANK: bank });
  for (const raw of bg) {
    const args = raw.replace(/\s*\|\|\s*true$/, '').split(' ');
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { env, cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, `${raw}: ${r.stderr}`);
  }
  settle(bank);
});
