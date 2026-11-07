import test from 'node:test';
import assert from 'node:assert/strict';
import { repoRel } from './file-history.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmp, mkput } from '../testkit.mjs';
import { today } from '../infra/time.mjs';

const MOD = fileURLToPath(new URL('./file-history.mjs', import.meta.url));
// run `expr` (JS using the exports of file-history.mjs, printing JSON) in a child whose bank is `bank`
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

test('repoRel: path equal to root (or to a worktree root) is "."', () => {
  assert.equal(repoRel(root, root, home), '.');
  assert.equal(repoRel(`${root}/`, root, home), '.');
  assert.equal(repoRel(`${root}/.worktrees/b-1`, root, home), '.');
});

test('fileSessions: stubs touching the path, kind, file count with omitted, worktree path matched', () => {
  const bank = tmp(), put = mkput(0), root = '/r', d = today();
  put(bank, `work/p/log/${d}-0900-stub-aaaa1111.md`, `session: s1\nbranch: b-1\nfiles modified:\n- ${root}/.worktrees/b-1/bin/x.mjs t1 L2\n- ${root}/bin/y.mjs t1 L5\nfiles read:\n- ${root}/docs/map.md\n- (+3 omitted)\n`);
  put(bank, `work/p/log/${d}-0910-stub-bbbb2222.md`, `session: s2\nbranch: b-2\nfiles read:\n- ${root}/bin/x.mjs\n`);
  put(bank, `work/p/log/${d}-0920-stub-cccc3333.md`, `session: s3\nfiles read:\n- ${root}/bin/other.mjs\n`);
  const r = child(bank, 'fileSessions', `fileSessions('p', 'bin/x.mjs', ${JSON.stringify(root)})`).sort((a, b) => a.f.localeCompare(b.f));
  assert.deepEqual(r.map(e => [e.sid, e.kind, e.branch, e.nFiles]), [['s1', 'modified', 'b-1', 6], ['s2', 'read', 'b-2', 1]]);
});

test('fileSessions: path in both sections counts once, missing log dir, non-stub ignored, no session -> sid empty', () => {
  const bank = tmp(), put = mkput(0), root = '/r', d = today();
  assert.deepEqual(child(bank, 'fileSessions', `fileSessions('none', 'bin/x.mjs', '/r')`), []);
  put(bank, `work/p/log/${d}-0900-stub-aaaa1111.md`, `files modified:\n- ${root}/bin/x.mjs t1 L2\nfiles read:\n- ${root}/.worktrees/b/bin/x.mjs\n- ${root}/bin/z.mjs\n`);
  put(bank, `work/p/log/${d}-0905-real.md`, `session: s9\nfiles read:\n- ${root}/bin/x.mjs\n`);
  const r = child(bank, 'fileSessions', `fileSessions('p', 'bin/x.mjs', ${JSON.stringify(root)})`);
  assert.deepEqual(r.map(e => [e.sid, e.kind, e.nFiles]), [['', 'modified', 2]]);
});
