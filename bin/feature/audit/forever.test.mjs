import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { FOREVER, cachedPrs, clearForeverCache } from './forever.mjs';
import { runMeasures, loadKinds, historyLoader } from './measure-run.mjs';

test('bank tree exposes current notes and logs', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-forever-'));
  try {
    mkdirSync(join(bank, 'knowledge', 'global'), { recursive: true });
    mkdirSync(join(bank, 'work', 'global', 'log'), { recursive: true });
    writeFileSync(join(bank, 'knowledge', 'global', 'a.md'), '---\ncreated: 2026-01-01\nsummary: Test\n---\n');
    writeFileSync(join(bank, 'work', 'global', 'log', '2026-01-01-1200-test.md'), 'test');
    const tree = FOREVER['bank-tree']({ bank });
    assert.equal(tree.notes[0].rel, 'knowledge/global/a.md');
    assert.equal(tree.logs[0].text, 'test');
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('bank tree dates curate writes from git history', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-history-'));
  /** @param {...string} args */
  const git = (...args) => execFileSync('git', args, { cwd: bank, stdio: 'ignore' });
  try {
    git('init', '-q');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    mkdirSync(join(bank, 'knowledge', 'global'), { recursive: true });
    const file = join(bank, 'knowledge', 'global', 'a.md');
    writeFileSync(file, '---\nsummary: First\n---\n');
    git('add', '.');
    execFileSync('git', ['commit', '-qm', 'curate: first'], { cwd: bank, env: { ...process.env, GIT_AUTHOR_DATE: '2026-01-02T12:00:00Z', GIT_COMMITTER_DATE: '2026-01-02T12:00:00Z' } });
    writeFileSync(file, '---\nsummary: Second\n---\n');
    git('add', '.');
    execFileSync('git', ['commit', '-qm', 'curate: second'], { cwd: bank, env: { ...process.env, GIT_AUTHOR_DATE: '2026-02-03T12:00:00Z', GIT_COMMITTER_DATE: '2026-02-03T12:00:00Z' } });
    assert.deepEqual(FOREVER['bank-tree']({ bank }).items.map(({ path, date }) => ({ path, date })), [
      { path: 'knowledge/global/a.md', date: '2026-01-02T12:00:00Z' },
    ]);
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('bank tree counts a curate move (skill folded into a rule) as a write of the new path', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-history-'));
  /** @param {...string} args */
  const git = (...args) => execFileSync('git', args, { cwd: bank, stdio: 'ignore' });
  const body = '---\nsummary: Same text\n---\nCheck the merged head before stating state.\n';
  try {
    git('init', '-q');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    mkdirSync(join(bank, 'skills', 'global', 's'), { recursive: true });
    writeFileSync(join(bank, 'skills', 'global', 's', 'SKILL.md'), body);
    git('add', '.');
    git('commit', '-qm', 'curate: first');
    mkdirSync(join(bank, 'rules', 'global'), { recursive: true });
    git('mv', 'skills/global/s/SKILL.md', 'rules/global/s.md');
    git('commit', '-qm', 'curate: second');
    assert.deepEqual(FOREVER['bank-tree']({ bank }).items.map(({ path, exists }) => ({ path, exists })).sort((a, b) => a.path.localeCompare(b.path)), [
      { path: 'rules/global/s.md', exists: true },
      { path: 'skills/global/s/SKILL.md', exists: false },
    ]);
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('offline skips and names measures requiring merged PRs while other measures still run', async () => {
  const local = { id: 'local', combine: 'sum', unit: 'count', inputs: { kinds: {} }, window: { days: [0, 7] }, compute: (/** @type {unknown} */ _rows, /** @type {{ period: string }} */ { period }) => [{ period, value: 3, n: 1 }] };
  const list = /** @type {NonNullable<Parameters<typeof runMeasures>[0]>['list']} */ (/** @type {unknown} */ ([
    { name: 'example', load: async () => ({ default: { id: 'example', inputs: { kinds: {}, forever: ['prs'] } } }) },
    { name: 'local', load: async () => ({ default: local }) },
  ]));
  const result = await runMeasures({ bank: tmpdir(), offline: true, list });
  assert.deepEqual(result.skippedMeasures, ['example']);
  assert.deepEqual(result.results.map(r => [r.id, r.value]), [['local', 3]]);
});

test('loader failure is reported for its measure without stopping other measures', async () => {
  /** @param {string} id */
  const unit = id => /** @type {NonNullable<NonNullable<Parameters<typeof runMeasures>[0]>['list']>[number]} */ (/** @type {unknown} */ ({ name: id, load: async () => ({ default: { id, combine: 'sum', unit: 'count', inputs: { kinds: {}, forever: ['prs'] }, window: { days: [0, 7] }, compute: () => [] } }) }));
  const loaders = /** @type {NonNullable<Parameters<typeof runMeasures>[0]>['loaders']} */ (/** @type {unknown} */ ({ prs: () => { throw new Error('merged PRs unavailable'); } }));
  const result = await runMeasures({ bank: tmpdir(), list: [unit('a'), unit('b')], loaders });
  assert.deepEqual(result.results.map(r => [r.id, /** @type {{ error?: string }} */ (r).error]), [['a', 'merged PRs unavailable'], ['b', 'merged PRs unavailable']]);
});

test('a forever loader runs once per report run and every measure reads the same value', async () => {
  /** @param {string} id */
  const unit = id => /** @type {NonNullable<NonNullable<Parameters<typeof runMeasures>[0]>['list']>[number]} */ (/** @type {unknown} */ ({ name: id, load: async () => ({ default: { id, combine: 'sum', unit: 'count', inputs: { kinds: {}, forever: ['prs'] }, window: { days: [0, 7] }, compute: (/** @type {unknown} */ _rows, /** @type {{ period: string, forever: { prs: { v: number } } }} */ { period, forever }) => [{ period, value: forever.prs.v, n: 1 }] } }) }));
  let calls = 0;
  const loaders = /** @type {NonNullable<Parameters<typeof runMeasures>[0]>['loaders']} */ (/** @type {unknown} */ ({ prs: () => { calls++; return { v: calls }; } }));
  const result = await runMeasures({ bank: tmpdir(), list: [unit('a'), unit('b')], loaders });
  assert.equal(calls, 1);
  assert.deepEqual(result.results.map(r => [r.id, r.value]), [['a', 1], ['b', 1]]);
});

test('cachedPrs: one cache entry per repo, so another repo neither evicts nor reads the default repo entry', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-prs-repos-'));
  const other = mkdtempSync(join(tmpdir(), 'audit-prs-other-'));
  try {
    assert.deepEqual(cachedPrs({ bank, fetch: () => [{ number: 1 }] }), [{ number: 1 }]);
    assert.deepEqual(cachedPrs({ bank, repo: other, fetch: () => [{ number: 6 }] }), [{ number: 6 }]);
    assert.deepEqual(cachedPrs({ bank, ttl: Infinity, fetch: () => null }), [{ number: 1 }], 'default repo entry survives the other repo write');
    assert.deepEqual(cachedPrs({ bank, repo: other, ttl: Infinity, fetch: () => null }), [{ number: 6 }]);
  } finally {
    rmSync(bank, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

test('cachedPrs: fresh cache skips the fetch, stale refetches, failed fetch falls back to the stale cache, corrupt cache refetches', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-prs-cache-'));
  const ttl = 1000;
  let fetched = 0;
  const ok = () => ({ rows: [{ number: ++fetched }], fetch: () => [{ number: fetched }] });
  const { rows: r1 } = ok();
  assert.deepEqual(cachedPrs({ bank, now: 5000, ttl, fetch: () => r1 }), [{ number: 1 }]);
  assert.deepEqual(cachedPrs({ bank, now: 5500, ttl, fetch: () => { throw new Error('must not fetch'); } }), [{ number: 1 }], 'fresh cache skips the fetch');
  assert.deepEqual(cachedPrs({ bank, now: 7000, ttl, fetch: () => null }), [{ number: 1 }], 'failed fetch falls back to the stale cache');
  assert.deepEqual(cachedPrs({ bank, now: 8000, ttl, fetch: () => [{ number: 2 }] }), [{ number: 2 }], 'stale cache refetches');
  const [cacheFile] = readdirSync(join(bank, '.cache/audit')).filter(f => f.startsWith('gh-merged-prs-'));
  writeFileSync(join(bank, '.cache/audit', cacheFile), '{nope');
  assert.deepEqual(cachedPrs({ bank, now: 9000, ttl, fetch: () => [{ number: 3 }] }), [{ number: 3 }], 'corrupt cache refetches');
});

test('repo loader reads the committed prompt tree filtered to *.md', () => {
  const tree = FOREVER.repo({}).promptTree;
  assert.match(tree, /\tprompts\/pstack\/bank\.md$/m);
  assert.match(tree, /\tprompts\/agents\/implementer\.md$/m);
  assert.doesNotMatch(tree, /prompts\/pstack\/version/);
});

test('repo loader reads prompts/pstack/ and prompts/agents/ *.md files and excludes non-md files', () => {
  const repo = mkdtempSync(join(tmpdir(), 'audit-prompt-tree-'));
  /** @param {...string} args */
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  try {
    git('init', '-q');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    mkdirSync(join(repo, 'prompts/pstack'), { recursive: true });
    mkdirSync(join(repo, 'prompts/agents'), { recursive: true });
    writeFileSync(join(repo, 'prompts/pstack/a.md'), '# a\n');
    writeFileSync(join(repo, 'prompts/pstack/version'), '1.0.0\n');
    writeFileSync(join(repo, 'prompts/agents/b.md'), '# b\n');
    git('add', '.');
    git('commit', '-qm', 'prompts');
    const tree = FOREVER.repo({ repo }).promptTree;
    assert.match(tree, /\tprompts\/pstack\/a\.md$/m);
    assert.match(tree, /\tprompts\/agents\/b\.md$/m);
    assert.doesNotMatch(tree, /prompts\/pstack\/version/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('repo-project loader names the project of the checkout, the same from a subfolder', () => {
  const parent = mkdtempSync(join(tmpdir(), 'audit-repo-project-'));
  const repo = join(parent, 'demo-project');
  try {
    mkdirSync(join(repo, 'sub'), { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: repo, stdio: 'ignore' });
    assert.equal(FOREVER['repo-project']({ repo }), 'demo-project');
    assert.equal(FOREVER['repo-project']({ repo: join(repo, 'sub') }), 'demo-project');
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test('bank tree dates notes, logs and guards from their first and last commits', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-dates-'));
  /** @param {...string} args */
  const git = (...args) => execFileSync('git', args, { cwd: bank, stdio: 'ignore' });
  try {
    git('init', '-q'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const paths = ['knowledge/global/a.md', 'work/global/log/2026-01-01-1200-test.md', 'guards/global/example/GUARD.md'];
    for (const path of paths) { mkdirSync(join(bank, path, '..'), { recursive: true }); writeFileSync(join(bank, path), 'first'); }
    /** @param {string} date */
    const commit = date => { git('add', '.'); execFileSync('git', ['commit', '-qm', date], { cwd: bank, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }); };
    commit('2026-01-02T12:00:00Z');
    for (const path of paths) writeFileSync(join(bank, path), 'second');
    commit('2026-02-03T12:00:00Z');
    const tree = FOREVER['bank-tree']({ bank });
    for (const entry of [tree.notes[0], tree.logs[0], tree.guards[0]]) {
      assert.equal(entry.firstCommitDate, '2026-01-02T12:00:00Z');
      assert.equal(entry.lastCommitDate, '2026-02-03T12:00:00Z');
    }
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('forever loaders expose decisions, action-ledger, session-roles, and stub dates', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-forever-ext-'));
  try {
    mkdirSync(join(bank, 'curate'), { recursive: true });
    writeFileSync(join(bank, 'curate', 'decisions.jsonl'), JSON.stringify({
      layer: 'note', target: 'knowledge/p/a.md', kind: 'skip', skip: 'thin',
      reason: 'thin', summary: 'x', claims: ['c1'], src: 'l.md', run: 'r1', date: '2026-11-10',
    }) + '\n');
    mkdirSync(join(bank, 'work', 'proj', 'ledger'), { recursive: true });
    writeFileSync(join(bank, 'work', 'proj', 'ledger', '2026-11.jsonl'), JSON.stringify({
      t: '2026-11-10T10:00:00.000Z', cli: 'claude', session: 's1', actor: 't1', role: 'lead', branch: 'b', item: 'i1', action: 'dispatch', detail: '',
    }) + '\n');
    mkdirSync(join(bank, 'work', 'proj', 'log'), { recursive: true });
    writeFileSync(join(bank, 'work', 'proj', 'log', '2026-11-10-1200-stub-abcd1234.md'), '# Log stub (SessionEnd)\n\nsignals:\n- tool errors: 2\n  - EISDIR\n');
    mkdirSync(join(bank, '.cache'), { recursive: true });
    writeFileSync(join(bank, '.cache', 'role-map-worker-sessions'), 's-worker\timplementer\n');

    assert.equal(FOREVER.decisions({ bank }).length, 1);
    assert.equal(FOREVER['action-ledger']({ bank }).length, 1);
    assert.equal(FOREVER['action-ledger']({ bank })[0].project, 'proj');
    assert.equal(FOREVER['session-roles']({ bank })['s-worker'], 'implementer');
    assert.equal(FOREVER['bank-tree']({ bank }).stubs[0].date, '2026-11-10');
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('backlog-claims maps worktree directories and claimed branches to item ids', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-claims-bank-'));
  const repo = mkdtempSync(join(tmpdir(), 'audit-claims-repo-'));
  const wt = join(repo, '.worktrees', 'feat-alpha');
  /** @param {string} cwd @param {...string} args */
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  try {
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'config', 'user.name', 'Test');
    git(repo, 'config', 'user.email', 'test@example.invalid');
    writeFileSync(join(repo, 'README.md'), 'hi\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'init');
    git(repo, 'worktree', 'add', '-q', '-b', 'feat-alpha', wt);

    mkdirSync(join(bank, 'work', 'demo', 'backlog'), { recursive: true });
    writeFileSync(join(bank, 'work', 'demo', 'backlog', 'alpha-item.md'), '# Alpha\n');
    writeFileSync(join(bank, 'work', 'demo', 'backlog', 'alpha-item.claim'), `feat-alpha\ncheckout: ${join(repo, '.git')}\nlinked: 2026-11-28T00:00:00.000Z\n`);

    const res = FOREVER['backlog-claims']({ bank });
    assert.equal(res.claims.demo['feat-alpha'], 'alpha-item');
    assert.equal(res.branches[realpathSync(wt)] ?? res.branches[wt], 'feat-alpha');
  } finally {
    rmSync(bank, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('backlog-claims maps closed backlog items from Done branch lines while letting open claims win', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-done-claims-'));
  try {
    mkdirSync(join(bank, 'work', 'demo', 'backlog', 'done'), { recursive: true });
    writeFileSync(
      join(bank, 'work', 'demo', 'backlog', 'done', 'closed-item-2026-11-20.md'),
      '# Closed\n\nDone: PR #700, branch feat-closed\n',
    );
    writeFileSync(
      join(bank, 'work', 'demo', 'backlog', 'done', 'older-reused-2026-11-10.md'),
      '# Old\n\nDone: PR #600, branch feat-reused\n',
    );
    writeFileSync(join(bank, 'work', 'demo', 'backlog', 'open-reused.md'), '# Open\n');
    writeFileSync(join(bank, 'work', 'demo', 'backlog', 'open-reused.claim'), 'feat-reused\n');

    const res = FOREVER['backlog-claims']({ bank });
    assert.equal(res.claims.demo['feat-closed'], 'closed-item');
    assert.equal(res.claims.demo['feat-reused'], 'open-reused');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('backlog-items gives each item its kind and the PR of its Done line, and none for an open or PR-less item', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-backlog-items-'));
  try {
    const dir = join(bank, 'work', 'demo', 'backlog');
    mkdirSync(join(dir, 'done'), { recursive: true });
    writeFileSync(join(dir, 'done', 'shipped-2026-11-20.md'), '---\nkind: feat\n---\n# Shipped\n\nDone: PR 700 merged 2026-11-20, branch feat-shipped\n');
    writeFileSync(join(dir, 'done', 'by-hand-2026-11-21.md'), '---\nkind: fix\n---\n# By hand\n\nDone: closed by hand, branch fix-hand\n');
    writeFileSync(join(dir, 'open-one.md'), '---\nkind: chore\n---\n# Open\n');
    writeFileSync(join(dir, 'no-kind.md'), '# No kind\n');
    assert.deepEqual(FOREVER['backlog-items']({ bank }), { demo: {
      shipped: { kind: 'feat', pr: 700 },
      'by-hand': { kind: 'fix', pr: null },
      'open-one': { kind: 'chore', pr: null },
      'no-kind': { kind: '', pr: null },
    } });
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('bank-tree loader: a second run on unchanged data is served from cache, a changed note or log busts it, clearForeverCache busts it', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-forever-cache-'));
  try {
    mkdirSync(join(bank, 'knowledge', 'global'), { recursive: true });
    mkdirSync(join(bank, 'work', 'global', 'log'), { recursive: true });
    writeFileSync(join(bank, 'knowledge', 'global', 'a.md'), '---\ncreated: 2026-01-01\nsummary: Test\n---\n');
    clearForeverCache();
    const first = FOREVER['bank-tree']({ bank });
    assert.equal(FOREVER['bank-tree']({ bank }), first, 'unchanged bank returns the cached value');

    writeFileSync(join(bank, 'knowledge', 'global', 'b.md'), '---\ncreated: 2026-01-02\nsummary: Two\n---\n');
    const second = FOREVER['bank-tree']({ bank });
    assert.notEqual(second, first);
    assert.deepEqual(second.notes.map(/** @param {{ rel: string }} n */ n => n.rel).sort(), ['knowledge/global/a.md', 'knowledge/global/b.md']);

    writeFileSync(join(bank, 'work', 'global', 'log', '2026-01-01-1200-test.md'), 'one');
    const third = FOREVER['bank-tree']({ bank });
    assert.equal(third.logs[0].text, 'one');
    writeFileSync(join(bank, 'work', 'global', 'log', '2026-01-01-1200-test.md'), 'two-longer');
    assert.equal(FOREVER['bank-tree']({ bank }).logs[0].text, 'two-longer');

    const cached = FOREVER['bank-tree']({ bank });
    assert.equal(FOREVER['bank-tree']({ bank }), cached);
    clearForeverCache();
    assert.notEqual(FOREVER['bank-tree']({ bank }), cached);
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('repo loader: cached per repo HEAD, a new commit busts it', () => {
  const repo = mkdtempSync(join(tmpdir(), 'audit-forever-repo-'));
  /** @param {...string} args */
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    writeFileSync(join(repo, 'a.txt'), 'a\n');
    git('add', '.');
    git('commit', '-qm', 'first');
    clearForeverCache();
    const first = FOREVER.repo({ repo });
    assert.equal(FOREVER.repo({ repo }), first);
    writeFileSync(join(repo, 'a.txt'), 'b\n');
    git('commit', '-qam', 'second');
    const second = FOREVER.repo({ repo });
    assert.notEqual(second, first);
    assert.match(second.history, /second/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('session-roles loader and runMeasures see history rows appended after a cached read', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-forever-history-'));
  const row = (/** @type {string} */ session, /** @type {string} */ role) => JSON.stringify({ v: 1, kind: 'session-role', key: `${session}|${role}`, week: '2026-W01', at: '2026-01-01T00:00:00.000Z', session, role }) + '\n';
  try {
    mkdirSync(join(bank, 'audit'), { recursive: true });
    writeFileSync(join(bank, 'audit', 'history.jsonl'), row('s1', 'lead'));
    clearForeverCache();
    assert.deepEqual(FOREVER['session-roles']({ bank }), { s1: 'lead' });
    assert.equal(loadKinds(bank, ['session-role']).byKind['session-role'].length, 1);
    writeFileSync(join(bank, 'audit', 'history.jsonl'), row('s1', 'lead') + row('s2', 'reviewer'));
    assert.deepEqual(FOREVER['session-roles']({ bank }), { s1: 'lead', s2: 'reviewer' });
    assert.equal(loadKinds(bank, ['session-role']).byKind['session-role'].length, 2);
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('historyLoader: one loader serves several kind sets with the same rows and skipped list as loadKinds', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-history-loader-'));
  try {
    mkdirSync(join(bank, 'audit'), { recursive: true });
    const good = { v: 1, kind: 'session-role', key: 'g|lead', week: '2026-W01', at: '2026-01-01T00:00:00.000Z', session: 'g', role: 'lead' };
    const bad = { v: 1, kind: 'session-role', key: 'b|lead', week: '2026-W01', at: '2026-01-01T00:00:00.000Z', session: 'b', role: 7 };
    writeFileSync(join(bank, 'audit', 'history.jsonl'), [good, bad].map(r => JSON.stringify(r)).join('\n') + '\n');
    const load = historyLoader(bank);
    const once = load(['session-role']), again = load(['session-role']);
    assert.deepEqual(once, loadKinds(bank, ['session-role']));
    assert.deepEqual(again, once);
    assert.equal(once.byKind['session-role'].length, 1);
    assert.equal(once.skipped.length, 1);
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('backlog-claims: a branch switch in a claimed checkout busts the worktree cache', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-claims-cache-bank-'));
  const repo = mkdtempSync(join(tmpdir(), 'audit-claims-cache-repo-'));
  const wt = join(repo, '.worktrees', 'feat-beta');
  /** @param {string} cwd @param {...string} args */
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  try {
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'config', 'user.name', 'Test');
    git(repo, 'config', 'user.email', 'test@example.invalid');
    writeFileSync(join(repo, 'README.md'), 'hi\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'init');
    git(repo, 'worktree', 'add', '-q', '-b', 'feat-beta', wt);
    mkdirSync(join(bank, 'work', 'demo', 'backlog'), { recursive: true });
    writeFileSync(join(bank, 'work', 'demo', 'backlog', 'beta-item.md'), '# Beta\n');
    writeFileSync(join(bank, 'work', 'demo', 'backlog', 'beta-item.claim'), `feat-beta\ncheckout: ${join(repo, '.git')}\n`);
    clearForeverCache();
    const path = realpathSync(wt);
    assert.equal(FOREVER['backlog-claims']({ bank }).branches[path], 'feat-beta');
    assert.equal(FOREVER['backlog-claims']({ bank }).branches[path], 'feat-beta');
    git(wt, 'checkout', '-q', '-b', 'feat-gamma');
    assert.equal(FOREVER['backlog-claims']({ bank }).branches[path], 'feat-gamma');
    git(repo, 'worktree', 'remove', '--force', wt);
    assert.equal(FOREVER['backlog-claims']({ bank }).branches[path], undefined);
  } finally {
    rmSync(bank, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('no forever loader reads judge labels, since nothing writes them', () => {
  assert.equal('judges' in FOREVER, false);
});
