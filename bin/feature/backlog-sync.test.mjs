import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { mkrepo, put, tmp, mkEnv, BASE, SCRIPT } from '../testkit.mjs';
import { today } from '../infra/time.mjs';

const MOD = new URL('./backlog-sync.mjs', import.meta.url).href;
const DAY = 'a-' + today() + '.md';

// Fake gh: prints $GH_PR for `pr`, $GH_REPO for `repo`, exits $GH_RC, logs "$PWD $@" to $GH_LOG.
const fakeGh = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), [
    '#!/bin/sh',
    'echo "$PWD $@" >> "$GH_LOG"',
    'if [ "$1" = pr ]; then printf "%s" "$GH_PR"; else printf "%s" "$GH_REPO"; fi',
    'exit "${GH_RC:-0}"',
    '',
  ].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
const setup = ({ link = true, item = '# a\n\n- [ ] merge step\n', cache } = {}) => {
  const bank = tmp(), repo = mkrepo('r', 'main'), home = tmp(), bin = fakeGh(), log = join(tmp(), 'gh.log');
  const cd = realpathSync(join(repo, '.git'));
  put(bank, 'work/p/backlog/a.md', item);
  if (link) put(bank, 'work/p/backlog/a.claim', `feat-s\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  if (cache) put(bank, '.cache/backlog-sync.json', JSON.stringify(cache));
  return { bank, repo, home, bin, log, cd };
};
const envOf = (s, extra = {}) => mkEnv(s.home, { MEMORY_BANK: s.bank, PATH: s.bin + ':' + BASE, GH_LOG: s.log, GH_REPO: JSON.stringify({ defaultBranchRef: { name: 'main' } }), ...extra });
const sync = (s, extra = {}) => {
  const r = spawnSync('node', ['--input-type=module', '-e', `import {syncBacklog} from '${MOD}'; console.log(JSON.stringify(syncBacklog('p')))`], { env: envOf(s, extra), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const cacheOf = s => JSON.parse(readFileSync(join(s.bank, '.cache/backlog-sync.json'), 'utf8'));
const bdir = s => join(s.bank, 'work/p/backlog');
const pr = (number, state, base = 'main', mergedAt = null) => ({ number, state, baseRefName: base, mergedAt });

test('backlog-sync exports', async () => {
  const m = await import('./backlog-sync.mjs');
  assert.equal(typeof m.syncBacklog, 'function');
  assert.equal(typeof m.moveToDone, 'function');
});

test('sync: a landing PR merged after link time moves the item to done/ with the Done line and drops link and cache entry', () => {
  const s = setup({ cache: { 'p/a': { pr: 7, prState: 'OPEN', base: 'main', at: 'x', ghOk: true } } });
  const r = sync(s, { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z')]) });
  assert.deepEqual(r.moved, [{ id: 'a', pr: 7, date: '2026-11-05', branch: 'feat-s', openTodos: 1 }]);
  assert.deepEqual(r.lines, ['moved a: PR 7 merged 2026-11-05, 1 open Todo lines left']);
  assert.equal(existsSync(join(bdir(s), 'a.md')), false);
  assert.equal(existsSync(join(bdir(s), 'a.claim')), false);
  const txt = readFileSync(join(bdir(s), 'done', DAY), 'utf8');
  assert.ok(txt.endsWith('\nDone: PR 7 merged 2026-11-05, branch feat-s\n'), txt);
  assert.equal('p/a' in cacheOf(s), false);
});

test('sync: a merged PR from before the link time does not close the item; entry records MERGED', () => {
  const s = setup();
  const r = sync(s, { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-10-01T00:00:00Z')]) });
  assert.deepEqual(r.moved, []);
  assert.ok(existsSync(join(bdir(s), 'a.md')));
  const e = cacheOf(s)['p/a'];
  assert.equal(e.prState, 'MERGED'); assert.equal(e.pr, 7); assert.equal(e.ghOk, true);
});

test('sync: an unparsable or empty linked time never lands the item', () => {
  const s = setup();
  put(s.bank, 'work/p/backlog/a.claim', `feat-s\ncheckout: ${s.cd}\nlinked: garbage\n`);
  const r = sync(s, { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z')]) });
  assert.deepEqual(r.moved, []);
  assert.ok(existsSync(join(bdir(s), 'a.md')));
  const s2 = setup();
  put(s2.bank, 'work/p/backlog/a.claim', `feat-s\ncheckout: ${s2.cd}\n`);
  assert.deepEqual(sync(s2, { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z')]) }).moved, []);
});

test('sync: an open landing PR keeps the item and caches OPEN with the PR number, even beside an older merged one', () => {
  const s = setup();
  const r = sync(s, { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z'), pr(9, 'OPEN')]) });
  assert.deepEqual(r.moved, []);
  assert.ok(existsSync(join(bdir(s), 'a.md')));
  const e = cacheOf(s)['p/a'];
  assert.equal(e.pr, 9); assert.equal(e.prState, 'OPEN'); assert.equal(e.base, 'main'); assert.equal(e.ghOk, true);
});

test('sync: a PR into a non-default base does not land; entry has pr null and that base', () => {
  const s = setup();
  const r = sync(s, { GH_PR: JSON.stringify([pr(7, 'MERGED', 'develop', '2026-11-05T10:00:00Z')]) });
  assert.deepEqual(r.moved, []);
  const e = cacheOf(s)['p/a'];
  assert.equal(e.pr, null); assert.equal(e.prState, null); assert.equal(e.base, 'develop');
});

test('sync: gh failure moves nothing, keeps the old entry and sets ghOk false', () => {
  const T0 = '2026-11-02T00:00:00.000Z';
  const s = setup({ cache: { 'p/a': { pr: 7, prState: 'OPEN', base: 'main', at: T0, ghOk: true } } });
  const r = sync(s, { GH_RC: '1' });
  assert.deepEqual(r.moved, []);
  assert.ok(existsSync(join(bdir(s), 'a.md')));
  const e = cacheOf(s)['p/a'];
  assert.equal(e.pr, 7); assert.equal(e.prState, 'OPEN'); assert.equal(e.at, T0); assert.equal(e.ghOk, false);
});

test('sync: gh failure with no prior entry writes a ghOk:false entry', () => {
  const s = setup();
  sync(s, { GH_RC: '1' });
  const e = cacheOf(s)['p/a'];
  assert.equal(e.pr, null); assert.equal(e.prState, null); assert.equal(e.base, null); assert.equal(e.ghOk, false);
  assert.ok(Math.abs(Date.now() - Date.parse(e.at)) < 120000, e.at);
});

test('sync: released item (no link) loses its stale OPEN cache entry and lists open', () => {
  const s = setup({ link: false, cache: { 'p/a': { pr: 7, prState: 'OPEN', base: 'main', at: new Date().toISOString(), ghOk: true } } });
  sync(s);
  assert.equal('p/a' in cacheOf(s), false);
  const r = spawnSync('node', [SCRIPT, 'backlog', 'list', '--project', 'p'], { env: envOf(s), encoding: 'utf8' });
  assert.match(r.stdout, /^- a$/m);
  assert.doesNotMatch(r.stdout, /in review/);
});

test('sync: legacy one-line link and missing checkout dir make no gh call', () => {
  const s = setup({ link: false });
  put(s.bank, 'work/p/backlog/old.md', '# old\n');
  put(s.bank, 'work/p/backlog/old.claim', 'feat-old\n');
  put(s.bank, 'work/p/backlog/x.md', '# x\n');
  put(s.bank, 'work/p/backlog/x.claim', 'feat-x\ncheckout: /nonexistent\nlinked: 2026-11-01T00:00:00.000Z\n');
  const r = sync(s, { GH_PR: '[]' });
  assert.deepEqual(r.moved, []);
  assert.ok(!existsSync(s.log) || readFileSync(s.log, 'utf8') === '');
  const c = existsSync(join(s.bank, '.cache/backlog-sync.json')) ? cacheOf(s) : {};
  assert.equal('p/old' in c, false); assert.equal('p/x' in c, false);
});

test('sync: existing done/<id>-<today>.md survives; no second Done line', () => {
  const s = setup();
  put(s.bank, 'work/p/backlog/done/' + DAY, 'MARKER\n');
  sync(s, { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z')]) });
  const txt = readFileSync(join(bdir(s), 'done', DAY), 'utf8');
  assert.equal(txt, 'MARKER\n');
  assert.ok(!/^Done:/m.test(txt));
});

test('sync: one failing item does not stop the others', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const s = setup();
  put(s.bank, 'work/p/backlog/b.md', '# b\n');
  put(s.bank, 'work/p/backlog/b.claim', `feat-t\ncheckout: ${s.cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  const done = join(bdir(s), 'done');
  mkdirSync(done);
  chmodSync(done, 0o555);
  try {
    const r = sync(s, { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z')]) });
    assert.deepEqual(r.moved, []);
    assert.ok(existsSync(join(bdir(s), 'a.md')) && existsSync(join(bdir(s), 'b.md')));
  } finally { chmodSync(done, 0o755); }
});

test('moveToDone: ENOENT path (source removed between read and move) counts as already done', async () => {
  const { moveToDone } = await import('./backlog-sync.mjs');
  const d = tmp(), src = join(d, 'a.md'), dest = join(d, 'done', 'a-2026-11-08.md');
  writeFileSync(src, 'x\n');
  assert.equal(moveToDone(src, dest), true);
  assert.equal(readFileSync(dest, 'utf8'), 'x\n');
  assert.equal(moveToDone(src, dest), false);
  assert.equal(readFileSync(dest, 'utf8'), 'x\n');
  const dest2 = join(d, 'done', 'b-2026-11-08.md');
  assert.equal(moveToDone(join(d, 'gone.md'), dest2), false);
  assert.equal(existsSync(dest2), false);
  assert.deepEqual(readdirSync(join(d, 'done')), ['a-2026-11-08.md']);
});

const syncRaw = (s, extra = {}) => spawnSync('node', ['--input-type=module', '-e', `import {syncBacklog} from '${MOD}'; console.log(JSON.stringify(syncBacklog('p')))`], { env: envOf(s, extra), encoding: 'utf8' });
const MERGED = JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z')]);

test('sync: a failing item is reported on stderr with its id; exit stays 0', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const s = setup();
  const done = join(bdir(s), 'done');
  mkdirSync(done);
  chmodSync(done, 0o555);
  try {
    const r = syncRaw(s, { GH_PR: MERGED });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /^bank: backlog sync: a: /m);
    assert.deepEqual(JSON.parse(r.stdout).moved, []);
  } finally { chmodSync(done, 0o755); }
});

test('sync: an unwritable cache is reported as "cache:" on stderr while moved lines still print', () => {
  const s = setup();
  put(s.bank, '.cache', 'not a dir\n');
  const r = syncRaw(s, { GH_PR: MERGED });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^bank: backlog sync: cache: /m);
  assert.deepEqual(JSON.parse(r.stdout).lines, ['moved a: PR 7 merged 2026-11-05, 1 open Todo lines left']);
});

test('sync: a merged PR settles its run records: accepted when the merged head is the delivered head', () => {
  const s = setup();
  const rec = (run, head, pr = 7) => ({ run, item: 'a', branch: 'feat-s', head, pr, accepted: null, events: [], steps: [] });
  put(s.bank, 'work/p/runs/r1.json', JSON.stringify(rec('r1', 'h1')));
  put(s.bank, 'work/p/runs/r2.json', JSON.stringify(rec('r2', 'h0')));
  put(s.bank, 'work/p/runs/r3.json', JSON.stringify(rec('r3', 'h1', 8)));
  sync(s, { GH_PR: JSON.stringify([{ ...pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z'), headRefOid: 'h1' }]) });
  const acc = id => JSON.parse(readFileSync(join(s.bank, 'work/p/runs', `${id}.json`), 'utf8')).accepted;
  assert.deepEqual([acc('r1'), acc('r2'), acc('r3')], [true, false, null]);
});

test('sync: settling skips settled records and an empty merged head; a pr-less record matches by branch', () => {
  const s = setup();
  const rec = (run, o) => ({ run, item: 'a', branch: 'feat-s', head: 'h1', pr: 7, accepted: null, events: [], steps: [], ...o });
  put(s.bank, 'work/p/runs/r1.json', JSON.stringify(rec('r1', { accepted: false })));
  put(s.bank, 'work/p/runs/r2.json', JSON.stringify(rec('r2', { pr: null })));
  put(s.bank, 'work/p/runs/r3.json', JSON.stringify(rec('r3', { pr: null, branch: 'other' })));
  sync(s, { GH_PR: JSON.stringify([{ ...pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z'), headRefOid: 'h1' }]) });
  const acc = id => JSON.parse(readFileSync(join(s.bank, 'work/p/runs', `${id}.json`), 'utf8')).accepted;
  assert.deepEqual([acc('r1'), acc('r2'), acc('r3')], [false, true, null]);
  const t = setup();
  put(t.bank, 'work/p/runs/r1.json', JSON.stringify(rec('r1')));
  sync(t, { GH_PR: JSON.stringify([{ ...pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z'), headRefOid: '' }]) });
  assert.equal(JSON.parse(readFileSync(join(t.bank, 'work/p/runs/r1.json'), 'utf8')).accepted, null);
});

test('sync: a failed run-record write is reported and the item still moves', () => {
  const s = setup();
  put(s.bank, 'work/p/runs/r1.json', JSON.stringify({ run: 'r1', item: 'a', branch: 'feat-s', head: 'h1', pr: 7, accepted: null }));
  chmodSync(join(s.bank, 'work/p/runs'), 0o555);
  try {
    const r = syncRaw(s, { GH_PR: JSON.stringify([{ ...pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z'), headRefOid: 'h1' }]) });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /bank: backlog sync: a: run record: /);
    assert.deepEqual(JSON.parse(r.stdout).lines, ['moved a: PR 7 merged 2026-11-05, 1 open Todo lines left']);
  } finally { chmodSync(join(s.bank, 'work/p/runs'), 0o755); }
});

test('sync: a merged kind fix item without Cause: adds a warn line; a kind fix item with both stays quiet', () => {
  const fix = '---\nkind: fix\n---\n# a\nTodo:\n';
  const r = sync(setup({ item: fix }), { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z')]) });
  assert.deepEqual(r.lines, ['moved a: PR 7 merged 2026-11-05, 0 open Todo lines left', 'warn: a is kind fix and closes without Cause: and catchable: yes|no']);
  const ok = sync(setup({ item: fix.replace('Todo:', 'Cause: PR 3\ncatchable: yes\nTodo:') }), { GH_PR: JSON.stringify([pr(7, 'MERGED', 'main', '2026-11-05T10:00:00Z')]) });
  assert.deepEqual(ok.lines, ['moved a: PR 7 merged 2026-11-05, 0 open Todo lines left']);
});
