import test from 'node:test';
import assert from 'node:assert/strict';
import { repoRel, repoRelAny, fileScore } from './file-history.mjs';
import { cfgDefault } from '../infra/config.mjs';
const FILE_LINES_MAX = cfgDefault('windows.file_history_max_sessions');
import { cap } from '../infra/fs.mjs';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp, mkput } from '../testkit.mjs';
import { today } from '../infra/time.mjs';

const MOD = fileURLToPath(new URL('./file-history.mjs', import.meta.url));
/** @param {string} bank @param {string} names @param {string} expr */
const child = (bank, names, expr) => JSON.parse(spawnSync('node', ['--input-type=module', '-e',
  `import { ${names} } from ${JSON.stringify(MOD)}; console.log(JSON.stringify(${expr}))`],
  { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

const root = '/home/u/w/luna-bank-framework', home = '/home/u', want = 'docs/proposals/x.md';

test('repoRel: worktree path (worktree gone), repo-relative, ./, ~/ and absolute inputs meet on one form', () => {
  assert.equal(repoRel(`${root}/.worktrees/episodic-recall-file-1107/${want}`, root, home), want);
  assert.equal(repoRel(`${root}/${want}`, root, home), want);
  assert.equal(repoRel(want, root, home), want);
  assert.equal(repoRel(`./${want}`, root, home), want);
  assert.equal(repoRel('~/w/luna-bank-framework/' + want, root, home), want);
  assert.equal(repoRel('/etc/hosts', root, home), '/etc/hosts');
  assert.equal(repoRel(`/other/place/.worktrees/b-0101/${want}`, root, home), `/other/place/.worktrees/b-0101/${want}`);
});

test('repoRel: branch name with dashes and digits under .worktrees', () => {
  assert.equal(repoRel(`${root}/.worktrees/work-layer-rework-1107/README.md`, root, home), 'README.md');
});

test('repoRel: ./x stays x', () => {
  assert.equal(repoRel('./x', root, home), 'x');
});

test('repoRel: ~/ expands with home, outside root stays absolute', () => {
  assert.equal(repoRel('~/w/luna-bank-framework/a.md', root, home), 'a.md');
  assert.equal(repoRel('~/notes/a.md', root, home), '/home/u/notes/a.md');
});

test('repoRel: .worktrees under a different root does not match', () => {
  assert.equal(repoRel('/x/other/.worktrees/b/README.md', '/home/u/w/luna-bank-framework', home), '/x/other/.worktrees/b/README.md');
  assert.equal(repoRel('/x/other/.worktrees/b/README.md', '/x/another', home), '/x/other/.worktrees/b/README.md');
});

test('repoRel: sibling dir sharing the root as a string prefix is not under root', () => {
  assert.equal(repoRel(`${root}-old/a.md`, root, home), `${root}-old/a.md`);
});

test('repoRel: empty string stays empty', () => {
  assert.equal(repoRel('', root, home), '');
});

test('repoRel: trailing slash on root', () => {
  assert.equal(repoRel(`${root}/${want}`, root + '/', home), want);
  assert.equal(repoRel(`${root}/.worktrees/b-1/${want}`, root + '/', home), want);
});

test('repoRel: path equal to root is "."; a bare worktree root stays .worktrees/<b>', () => {
  assert.equal(repoRel(root, root, home), '.');
  assert.equal(repoRel(`${root}/`, root, home), '.');
  assert.equal(repoRel(`${root}/.worktrees/b-1`, root, home), '.worktrees/b-1');
});

test('fileSessions: stubs touching the path, kind, file count with omitted, worktree path matched', () => {
  const bank = tmp(), put = mkput(0), root = '/r', d = today();
  put(bank, `work/p/log/${d}-0900-stub-aaaa1111.md`, `session: s1\nbranch: b-1\nfiles modified:\n- ${root}/.worktrees/b-1/bin/x.mjs t1 L2\n- ${root}/bin/y.mjs t1 L5\nfiles read:\n- ${root}/docs/map.md\n- (+3 omitted)\n`);
  put(bank, `work/p/log/${d}-0910-stub-bbbb2222.md`, `session: s2\nbranch: b-2\nfiles read:\n- ${root}/bin/x.mjs\n`);
  put(bank, `work/p/log/${d}-0920-stub-cccc3333.md`, `session: s3\nfiles read:\n- ${root}/bin/other.mjs\n`);
  const r = child(bank, 'fileSessions', `fileSessions('p', 'bin/x.mjs', ${JSON.stringify(root)})`).sort(/** @param {any} a @param {any} b */ (a, b) => a.f.localeCompare(b.f));
  assert.deepEqual(r.map(/** @param {any} e */ e => [e.sid, e.kind, e.branch, e.nFiles]), [['s1', 'modified', 'b-1', 6], ['s2', 'read', 'b-2', 1]]);
});

test('fileSessions: path in both sections counts once, missing log dir, non-stub ignored, no session -> sid empty', () => {
  const bank = tmp(), put = mkput(0), root = '/r', d = today();
  assert.deepEqual(child(bank, 'fileSessions', `fileSessions('none', 'bin/x.mjs', '/r')`), []);
  put(bank, `work/p/log/${d}-0900-stub-aaaa1111.md`, `files modified:\n- ${root}/bin/x.mjs t1 L2\nfiles read:\n- ${root}/.worktrees/b/bin/x.mjs\n- ${root}/bin/z.mjs\n`);
  put(bank, `work/p/log/${d}-0905-real.md`, `session: s9\nfiles read:\n- ${root}/bin/x.mjs\n`);
  const r = child(bank, 'fileSessions', `fileSessions('p', 'bin/x.mjs', ${JSON.stringify(root)})`);
  assert.deepEqual(r.map(/** @param {any} e */ e => [e.sid, e.kind, e.nFiles]), [['', 'modified', 2]]);
});

const whyBank = () => {
  const bank = tmp(), put = mkput(0), d = today();
  /** @param {string} n */
  const L = n => `work/p/log/${d}-${n}`;
  put(bank, 'work/p/backlog/item-a.md', '# t\nIntent: from the item\nTodo:\n');
  put(bank, 'work/p/backlog/item-s1.md', '# t\nIntent: stub intent\nTodo:\n');
  put(bank, 'work/p/backlog/item-long.md', `# t\nIntent: ${'x'.repeat(150)}\nTodo:\n`);
  put(bank, L('0900-stub-aaaa0001.md'), 'session: s1\nitem: item-s1\nuser:\n- L1: ignored\n');
  put(bank, L('0901-stub-aaaa0002.md'), 'session: s2\nuser:\n- L1: not this\n');
  put(bank, L('0905-x.md'), 'session: s2\nDone:\n- y (backlog item-a)\n');
  put(bank, L('0902-stub-aaaa0003.md'), 'session: s3\nuser:\n- L1: fix the parser\n');
  put(bank, L('0903-stub-aaaa0004.md'), 'user turns: 0\n');
  put(bank, L('0906-z.md'), 'Done:\n- w (backlog item-a)\n');
  put(bank, L('0904-stub-aaaa0005.md'), 'session: s5\nitem: item-gone\n');
  put(bank, L('0907-stub-aaaa0006.md'), 'session: s6\nitem: item-long\n');
  put(bank, L('0910-stub-aaaa0008.md'), 'session: s8\nitem: item-a\nuser:\n- L1: ignored\n');
  put(bank, L('0908-stub-aaaa0007.md'), 'session: s7\nuser:\n- L1: falls through\n');
  put(bank, L('0909-q.md'), 'session: s7\nDone:\n- y (backlog item-gone)\n');
  return bank;
};
/** @param {string} bank @param {string} sid @param {string} name */
const why = (bank, sid, name) => {
  const f = readdirSync(join(bank, 'work/p/log')).find(f => f.includes(name));
  assert.ok(f);
  return child(bank, 'whyOf', `whyOf('p', { sid: ${JSON.stringify(sid)}, text: ${JSON.stringify(readFileSync(join(bank, 'work/p/log', f), 'utf8'))} })`);
};

test('whyOf: stub item intent, else paired log tag item intent, else first user turn, else empty', () => {
  const bank = whyBank();
  assert.equal(why(bank, 's1', 'aaaa0001'), 'stub intent');
  assert.equal(why(bank, 's2', 'aaaa0002'), 'from the item');
  assert.equal(why(bank, 's3', 'aaaa0003'), 'fix the parser');
  assert.equal(why(bank, '', 'aaaa0004'), '');
  assert.equal(why(bank, 's5', 'aaaa0005'), '');
  assert.equal(why(bank, 's6', 'aaaa0006').length, 100);
  assert.equal(why(bank, 's7', 'aaaa0007'), 'falls through');
  assert.equal(why(bank, 's8', 'aaaa0008'), 'from the item');
});

test('fileScore: modified +2, narrow session +2 (<=3) or +1 (<=8)', () => {
  assert.equal(fileScore({ kind: 'modified', nFiles: 3 }), 4);
  assert.equal(fileScore({ kind: 'modified', nFiles: 8 }), 3);
  assert.equal(fileScore({ kind: 'read', nFiles: 3 }), 2);
  assert.equal(fileScore({ kind: 'read', nFiles: 9 }), 0);
});

/** @param {number} _n @param {string} started @param {string} body */
const stubAt = (_n, started, body) => `---\nstarted: ${started}\n---\n${body}`;
const lineRe = /^ {2}\d\d-\d\d \d\d:\d\d {2}/;

test('fileLines: ranked by score then newest, line shape', () => {
  const bank = tmp(), put = mkput(0), root = '/r', d = today();
  const broad = Array.from({ length: 8 }, (_, i) => `- ${root}/bin/f${i}.mjs t1 L1`).join('\n');
  put(bank, 'work/p/backlog/item-s1.md', '# t\nIntent: stub intent\nTodo:\n');
  put(bank, `work/p/log/${d}-0900-stub-aaaa0001.md`, stubAt(1, `${d}T09:00:00Z`, `session: s1\nbranch: b-1\nitem: item-s1\nfiles modified:\n- ${root}/bin/x.mjs t1 L1\n`));
  put(bank, `work/p/log/${d}-1000-stub-aaaa0002.md`, stubAt(2, `${d}T10:00:00Z`, `session: s2\nbranch: b-2\nfiles read:\n- ${root}/bin/x.mjs\n`));
  put(bank, `work/p/log/${d}-1100-stub-aaaa0003.md`, stubAt(3, `${d}T11:00:00Z`, `session: s3\nbranch: b-3\nfiles modified:\n- ${root}/bin/x.mjs t1 L1\n${broad}\n`));
  const lines = child(bank, 'fileLines', `fileLines('p', 'bin/x.mjs', ${JSON.stringify(root)})`);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^ {2}\d\d-\d\d \d\d:\d\d {2}b-1 {2}modified {2}stub intent$/);
  assert.match(lines[1], / {2}b-3 {2}modified$/);
  assert.match(lines[2], / {2}b-2 {2}read$/);
});

test('fileLines: tie on score orders newest first; missing branch prints ?; empty why has no trailing space', () => {
  const bank = tmp(), put = mkput(0), root = '/r', d = today();
  put(bank, `work/p/log/${d}-0900-stub-aaaa0001.md`, stubAt(1, `${d}T09:00:00Z`, `session: s1\nbranch: old\nfiles read:\n- ${root}/bin/x.mjs\n`));
  put(bank, `work/p/log/${d}-1000-stub-aaaa0002.md`, stubAt(2, `${d}T10:00:00Z`, `session: s2\nfiles read:\n- ${root}/bin/x.mjs\n`));
  const lines = child(bank, 'fileLines', `fileLines('p', 'bin/x.mjs', ${JSON.stringify(root)})`);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^ {2}\d\d-\d\d \d\d:\d\d {2}\? {2}read$/);
  assert.match(lines[1], / {2}old {2}read$/);
  assert.ok(lines.every(/** @param {string} l */ l => l === l.trimEnd()));
  assert.deepEqual(child(bank, 'fileLines', `fileLines('p', 'nope.md', '/r')`), []);
});

test('fileLines: at most FILE_LINES_MAX lines, whole text under cap', () => {
  const bank = tmp(), put = mkput(0), root = '/r', d = today();
  put(bank, 'work/p/backlog/item-w.md', `# t\nIntent: ${'w'.repeat(100)}\nTodo:\n`);
  for (let i = 0; i < 10; i++) {
    const mm = String(i).padStart(2, '0');
    put(bank, `work/p/log/${d}-09${mm}-stub-aaaa00${mm}.md`, stubAt(i, `${d}T09:${mm}:00Z`, `session: s${i}\nbranch: b-${i}\nitem: item-w\nfiles modified:\n- ${root}/bin/x.mjs t1 L1\n`));
  }
  const lines = child(bank, 'fileLines', `fileLines('p', 'bin/x.mjs', ${JSON.stringify(root)})`);
  assert.equal(lines.length, FILE_LINES_MAX);
  assert.ok(lines.every(/** @param {string} l */ l => lineRe.test(l)));
  assert.equal(cap(lines.join('\n')), lines.join('\n'));
});

test('repoRel, repoRelAny, fileSessions, whyOf, fileScore edge cases', () => {
  assert.equal(repoRel('~/a.js', '/home/u', '/home/u/'), 'a.js');
  assert.equal(repoRel('/other/a.js', '/repo'), '/other/a.js');

  const d = tmp();
  const realRoot = join(d, 'real');
  const linkRoot = join(d, 'link');
  const homeLink = join(d, 'homelink');
  mkdirSync(realRoot, { recursive: true });
  symlinkSync(realRoot, linkRoot);
  symlinkSync(realRoot, homeLink);
  assert.equal(repoRelAny(join(linkRoot, 'missing/sub/file.js'), realRoot), 'missing/sub/file.js');
  assert.equal(repoRelAny('/second/a.js', ['/first', '/second']), 'a.js');
  assert.equal(repoRelAny('~/a.js', [realRoot], homeLink), 'a.js');

  assert.equal(fileScore({ kind: 'read', nFiles: 3 }), 2);
  assert.equal(fileScore({ kind: 'read', nFiles: 4 }), 1);

  const bank = tmp(), put = mkput(0), dayStr = today();
  put(bank, `work/p/log/archive/${dayStr}-0900-stub-aaaa0001.md`, stubAt(1, `${dayStr}T09:00:00Z`, `session: s1\nfiles read:\n- /r/bin/x.mjs\nuser:\n- L1: first msg\n`));
  put(bank, `work/p/log/archive/${dayStr}-0900-log-aaaa0001.md`, `---\nsession: s1\nstarted: ${dayStr}T09:00:00Z\n---\n`);
  const sessions = child(bank, 'fileSessions', `fileSessions('p', 'bin/x.mjs', '/r')`);
  assert.equal(sessions.length, 1);
  const why = child(bank, 'whyOf', `whyOf('p', ${JSON.stringify(sessions[0])})`);
  assert.equal(why, 'first msg');
});

test('repoRelAny: a ~/ path through a symlink resolves into the root', () => {
  const base = mkdtempSync(join(tmpdir(), 'fh-any-'));
  const repo = join(base, 'repo'), link = join(base, 'link');
  mkdirSync(repo, { recursive: true });
  symlinkSync(repo, link);
  assert.equal(repoRelAny('~/link/foo.md', repo, base + '/'), 'foo.md');
});

test('fileSessions: openMs prefers started fm, then closed fm, then the filename clock', () => {
  const bank = tmp(), put = mkput(0), root = '/r', d = today();
  put(bank, `work/p/log/${d}-0800-stub-aaaa1111.md`, `---\nstarted: 2026-11-29T08:00:00.000Z\nclosed: 2026-11-29T09:30:00.000Z\n---\nfiles read:\n- ${root}/bin/x.mjs\n`);
  put(bank, `work/p/log/${d}-0805-stub-bbbb2222.md`, `files read:\n- ${root}/bin/x.mjs\n`);
  const r = child(bank, 'fileSessions', `fileSessions('p', 'bin/x.mjs', ${JSON.stringify(root)})`).sort((/** @type {{ f: string }} */ a, /** @type {{ f: string }} */ b) => a.f.localeCompare(b.f));
  assert.equal(r[0].openMs, Date.parse('2026-11-29T08:00:00.000Z'));
  assert.equal(r[1].openMs, new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 8, 5).getTime());
});

test('whyOf: a paired log in archive/ carries the intent too', () => {
  const bank = whyBank();
  mkdirSync(join(bank, 'work/p/log/archive'), { recursive: true });
  writeFileSync(join(bank, 'work/p/log/archive/0915-w.md'), 'session: s9\nDone:\n- z (backlog item-a)\n');
  writeFileSync(join(bank, 'work/p/log', `${today()}-0916-stub-aaaa0009.md`), 'session: s9\nuser:\n- L1: archive fallback\n');
  const name = /** @type {string} */ (readdirSync(join(bank, 'work/p/log')).find(f => f.includes('aaaa0009')));
  readFileSync(join(bank, 'work/p/log', name), 'utf8');
  assert.equal(why(bank, 's9', 'aaaa0009'), 'from the item');
});
