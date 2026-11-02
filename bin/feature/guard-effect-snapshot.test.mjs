// Tests for the snapshot effect: copies outside the bank, retention, evidence without content.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmp } from '../testkit.mjs';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import perform, { pruneSnapshots, snapshotRoot, SNAPSHOT_RETENTION_DAYS } from './guard-effect-snapshot.mjs';

const NOW = new Date('2026-11-02T10:00:00Z');
const DAY = 864e5;

async function withRoot(root, fn) {
  const prev = process.env.BANK_GUARD_SNAPSHOT_DIR;
  process.env.BANK_GUARD_SNAPSHOT_DIR = root;
  try { return await fn(); }
  finally { if (prev === undefined) delete process.env.BANK_GUARD_SNAPSHOT_DIR; else process.env.BANK_GUARD_SNAPSHOT_DIR = prev; }
}

async function withEnv(k, v, fn) {
  const prev = process.env[k];
  if (v === undefined) delete process.env[k]; else process.env[k] = v;
  try { return await fn(); }
  finally { if (prev === undefined) delete process.env[k]; else process.env[k] = prev; }
}
const put = (p, s) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, s); return p; };
const copyOf = (dir, src) => join(dir, src.replace(/^[\\/]+/, ''));

test('snapshotRoot: env override wins, default is ~/.cache/luna-bank/guard-snapshots', async () => {
  const prev = process.env.BANK_GUARD_SNAPSHOT_DIR;
  try {
    delete process.env.BANK_GUARD_SNAPSHOT_DIR;
    assert.equal(snapshotRoot(), join(homedir(), '.cache', 'luna-bank', 'guard-snapshots'));
    process.env.BANK_GUARD_SNAPSHOT_DIR = '/x/y';
    assert.equal(snapshotRoot(), '/x/y');
  } finally { if (prev === undefined) delete process.env.BANK_GUARD_SNAPSHOT_DIR; else process.env.BANK_GUARD_SNAPSHOT_DIR = prev; }
});

test('snapshot copies a file under <id>/<sid>/<stamp> and returns changed with dir, files, bytes', async () => {
  const root = join(tmp(), 'snaps'), src = put(join(tmp(), 'a.txt'), 'hello');
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: [src] }, { sid: 's1', cwd: tmp(), now: NOW }));
  assert.equal(r.result, 'changed');
  assert.equal(r.files, 1);
  assert.equal(r.bytes, statSync(src).size);
  assert.ok(r.dir.startsWith(join(root, 'g-one', 's1')));
  assert.equal(readFileSync(copyOf(r.dir, src), 'utf8'), 'hello');
});

test('snapshot keeps spaces and unicode in paths', async () => {
  const root = join(tmp(), 'snaps'), src = put(join(tmp(), 'dir é x', 'fichier ü.txt'), 'ü');
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: [src] }, { sid: 's1', cwd: tmp(), now: NOW }));
  assert.equal(r.result, 'changed');
  assert.equal(readFileSync(copyOf(r.dir, src), 'utf8'), 'ü');
});

test('snapshot resolves a relative path against ctx.cwd', async () => {
  const root = join(tmp(), 'snaps'), cwd = tmp(), src = put(join(cwd, 'rel.txt'), 'rel');
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: ['rel.txt'] }, { sid: 's1', cwd, now: NOW }));
  assert.equal(r.result, 'changed');
  assert.equal(readFileSync(copyOf(r.dir, src), 'utf8'), 'rel');
});

test('snapshot copies a directory recursively', async () => {
  const root = join(tmp(), 'snaps'), d = join(tmp(), 'tree');
  put(join(d, 'a.txt'), 'aa'); put(join(d, 'sub', 'b.txt'), 'bbb');
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: [d] }, { sid: 's1', cwd: tmp(), now: NOW }));
  assert.equal(r.result, 'changed');
  assert.equal(r.files, 2);
  assert.equal(r.bytes, 5);
  assert.equal(readFileSync(join(copyOf(r.dir, d), 'sub', 'b.txt'), 'utf8'), 'bbb');
});

test('snapshot: two fires in the same millisecond get distinct folders and neither overwrites', async () => {
  const root = join(tmp(), 'snaps'), src = put(join(tmp(), 'a.txt'), 'one');
  const ctx = { sid: 's1', cwd: tmp(), now: NOW };
  const r1 = await withRoot(root, () => perform({ id: 'g-one', paths: [src] }, ctx));
  writeFileSync(src, 'two');
  const r2 = await withRoot(root, () => perform({ id: 'g-one', paths: [src] }, ctx));
  assert.notEqual(r1.dir, r2.dir);
  assert.equal(readFileSync(copyOf(r1.dir, src), 'utf8'), 'one');
  assert.equal(readFileSync(copyOf(r2.dir, src), 'utf8'), 'two');
});

test('snapshot: missing source file only -> failed, detail no-source, nothing created', async () => {
  const root = join(tmp(), 'snaps');
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: [join(tmp(), 'nope.txt')] }, { sid: 's1', cwd: tmp(), now: NOW }));
  assert.equal(r.result, 'failed');
  assert.equal(r.detail, 'no-source');
  assert.ok(!existsSync(root) || !readdirSync(root).includes('g-one'));
});

test('snapshot: one missing and one present -> changed, detail missing:1', async () => {
  const root = join(tmp(), 'snaps'), src = put(join(tmp(), 'a.txt'), 'x');
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: [join(tmp(), 'nope.txt'), src] }, { sid: 's1', cwd: tmp(), now: NOW }));
  assert.equal(r.result, 'changed');
  assert.equal(r.detail, 'missing:1');
  assert.equal(r.files, 1);
});

test('snapshot: empty or absent paths -> failed, detail no-paths', async () => {
  const root = join(tmp(), 'snaps');
  for (const fire of [{ id: 'g-one', paths: [] }, { id: 'g-one' }]) {
    const r = await withRoot(root, () => perform(fire, { sid: 's1', cwd: tmp(), now: NOW }));
    assert.equal(r.result, 'failed');
    assert.equal(r.detail, 'no-paths');
  }
});

test('snapshot: id or sid with .. or a slash -> failed, detail bad-id, nothing written', async () => {
  const root = join(tmp(), 'snaps'), src = put(join(tmp(), 'a.txt'), 'x');
  for (const bad of ['..', 'a/b', '', '.hidden']) {
    for (const [id, sid] of [[bad, 's1'], ['g-one', bad]]) {
      const r = await withRoot(root, () => perform({ id, paths: [src] }, { sid, cwd: tmp(), now: NOW }));
      assert.equal(r.result, 'failed', `${id}|${sid}`);
      assert.equal(r.detail, 'bad-id');
      assert.equal(r.dir, '');
    }
  }
  assert.ok(!existsSync(root));
});

test('snapshot: unwritable root (a file where the root should be) -> failed, detail copy, no throw', async () => {
  const root = put(join(tmp(), 'rootfile'), 'i am a file'), src = put(join(tmp(), 'a.txt'), 'x');
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: [src] }, { sid: 's1', cwd: tmp(), now: NOW }));
  assert.equal(r.result, 'failed');
  assert.equal(r.detail, 'copy');
});

test('snapshot result never carries file content', async () => {
  const root = join(tmp(), 'snaps'), src = put(join(tmp(), 'a.txt'), 'sk-TESTSECRET');
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: [src] }, { sid: 's1', cwd: tmp(), now: NOW }));
  assert.ok(!JSON.stringify(r).includes('sk-TESTSECRET'));
});

test('pruneSnapshots removes session folders older than 14 days, keeps day 14 and newer, drops an emptied id folder', () => {
  assert.equal(SNAPSHOT_RETENTION_DAYS, 14);
  const root = tmp();
  put(join(root, 'g', 'old', 'x'), '1'); put(join(root, 'g', 'new', 'x'), '2'); put(join(root, 'g2', 'old', 'x'), '3');
  const age = (p, days) => { const t = new Date(NOW.getTime() - days * DAY); utimesSync(p, t, t); };
  age(join(root, 'g', 'old'), 15); age(join(root, 'g', 'new'), 13); age(join(root, 'g2', 'old'), 15);
  assert.equal(pruneSnapshots(NOW, root), 2);
  assert.ok(!existsSync(join(root, 'g', 'old')));
  assert.ok(existsSync(join(root, 'g', 'new', 'x')));
  assert.ok(!existsSync(join(root, 'g2')));
});

test('perform prunes expired sessions after copying', async () => {
  const root = join(tmp(), 'snaps'), src = put(join(tmp(), 'a.txt'), 'x');
  put(join(root, 'g-old', 'sold', 'x'), 'old');
  const t = new Date(NOW.getTime() - 15 * DAY);
  utimesSync(join(root, 'g-old', 'sold'), t, t);
  const r = await withRoot(root, () => perform({ id: 'g-one', paths: [src] }, { sid: 's1', cwd: tmp(), now: NOW }));
  assert.equal(r.result, 'changed');
  assert.ok(!existsSync(join(root, 'g-old')));
});

test('snapshot: source exceeding max bytes or max files is refused as a failed effect', async () => {
  const root = join(tmp(), 'snaps'), cwd = tmp();
  const big = put(join(cwd, 'big.bin'), 'x'.repeat(100));
  const rBytes = await withRoot(root, () => withEnv('BANK_GUARD_SNAPSHOT_MAX_BYTES', '50', () => perform({ id: 'g-cap', paths: [big] }, { sid: 's1', cwd, now: NOW })));
  assert.equal(rBytes.result, 'failed');
  assert.equal(rBytes.detail, 'cap:bytes');
  assert.ok(!existsSync(root));

  const d = join(cwd, 'many');
  for (let i = 0; i < 5; i++) put(join(d, `f${i}.txt`), '1');
  const rFiles = await withRoot(root, () => withEnv('BANK_GUARD_SNAPSHOT_MAX_FILES', '3', () => perform({ id: 'g-cap', paths: [d] }, { sid: 's1', cwd, now: NOW })));
  assert.equal(rFiles.result, 'failed');
  assert.equal(rFiles.detail, 'cap:files');
});

test('snapshot: defaults for maxSnapshotBytes (50MB) and maxSnapshotFiles (2000)', async () => {
  const { maxSnapshotBytes, maxSnapshotFiles } = await import('./guard-effect-snapshot.mjs');
  assert.equal(await withEnv('BANK_GUARD_SNAPSHOT_MAX_BYTES', undefined, () => maxSnapshotBytes()), 50 * 1024 * 1024);
  assert.equal(await withEnv('BANK_GUARD_SNAPSHOT_MAX_FILES', undefined, () => maxSnapshotFiles()), 2000);
  assert.equal(await withEnv('BANK_GUARD_SNAPSHOT_MAX_BYTES', '1234', () => maxSnapshotBytes()), 1234);
  assert.equal(await withEnv('BANK_GUARD_SNAPSHOT_MAX_FILES', '45', () => maxSnapshotFiles()), 45);
});


