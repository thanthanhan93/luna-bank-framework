import test from 'node:test';
import assert from 'node:assert/strict';
import { repoRel } from './file-history.mjs';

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
