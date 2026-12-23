import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, put } from '../testkit.mjs';
import * as g from './guard.mjs';
import { GUARD_ID_RE, guardsDir, declVersion, readGuards } from './guard.mjs';

const decl = (extra = '', msg = 'Message.\n') => `---\nid: g-one\nbehaviour: b\nfact: f\nparent: bug\nsource: user order\nevent: before-tool\neffect: block\n${extra}---\n${msg}`;
const G = 'guards/global/g-one/GUARD.md';

test('GUARD_ID_RE: accepts valid slugs, rejects invalid', () => {
  for (const ok of ['no-force-push', 'a1']) assert.ok(GUARD_ID_RE.test(ok), ok);
  for (const bad of ['A', '-a', 'a-', 'a--b', '1a', 'a_b', '', 'é']) assert.ok(!GUARD_ID_RE.test(bad), bad);
});

test('guardsDir: <bank>/guards', () => {
  assert.equal(guardsDir('/b'), '/b/guards');
});

test('declVersion: 8 hex, same text same version, one char changes it', () => {
  const v = declVersion('abc');
  assert.match(v, /^[0-9a-f]{8}$/);
  assert.equal(declVersion('abc'), v);
  assert.notEqual(declVersion('abd'), v);
  assert.match(declVersion(''), /^[0-9a-f]{8}$/);
});

test('declVersion: CRLF and LF text give one version', () => {
  assert.equal(declVersion('a\r\nb\r\n'), declVersion('a\nb\n'));
});

test('declVersion: unicode and quotes hash without throwing and differ', () => {
  const a = declVersion('é "q" ü');
  const b = declVersion('e "q" u');
  assert.match(a, /^[0-9a-f]{8}$/);
  assert.notEqual(a, b);
});

test('readGuards: no guards folder gives []', () => {
  assert.deepEqual(readGuards(tmp()), []);
});

test('readGuards: reads scope, id, dir, fm, body and version of one guard', () => {
  const b = tmp();
  const raw = decl();
  put(b, G, raw);
  const r = readGuards(b);
  assert.equal(r.length, 1);
  assert.equal(r[0].id, 'g-one');
  assert.equal(r[0].scope, 'global');
  assert.equal(r[0].dir, join(b, 'guards', 'global', 'g-one'));
  assert.ok(r[0].fm);
  assert.equal(r[0].fm.event, 'before-tool');
  assert.equal(r[0].body, 'Message.\n');
  assert.equal(r[0].version, declVersion(raw));
});

test('readGuards: scopes then ids in name order, project scope included', () => {
  const b = tmp();
  put(b, 'guards/proj/b-two/GUARD.md', decl());
  put(b, 'guards/global/z-last/GUARD.md', decl());
  put(b, 'guards/global/a-first/GUARD.md', decl());
  const r = readGuards(b);
  assert.deepEqual(r.map(g => g.id), ['a-first', 'z-last', 'b-two']);
  assert.deepEqual(r.map(g => g.scope), ['global', 'global', 'proj']);
});

test('readGuards: event list parses as an array', () => {
  const b = tmp();
  put(b, G, decl().replace('event: before-tool', 'event: [before-tool, after-tool]'));
  const fm = readGuards(b)[0].fm;
  assert.ok(fm);
  assert.deepEqual(fm.event, ['before-tool', 'after-tool']);
});

test('readGuards: message keeps quotes, newlines and unicode verbatim', () => {
  const b = tmp();
  const msg = 'Say "x" - don\'t.\n\nLine two é ü 日本\n';
  put(b, G, decl('', msg));
  assert.equal(readGuards(b)[0].body, msg);
});

test('readGuards: CRLF declaration parses and its body has no frontmatter', () => {
  const b = tmp();
  put(b, G, decl().replace(/\n/g, '\r\n'));
  const g = readGuards(b)[0];
  assert.ok(g.fm);
  assert.equal(g.fm.id, 'g-one');
  assert.ok(g.body.startsWith('Message.'));
});

test('readGuards: a nested map value reads as empty, not as a throw', () => {
  const b = tmp();
  put(b, G, decl('match:\n  tool: Bash\n'));
  const fm = readGuards(b)[0].fm;
  assert.ok(fm);
  assert.equal(fm.match, '');
});

test('readGuards: hasCheck is true only when check.mjs exists in the guard folder', () => {
  const b = tmp();
  put(b, G, decl());
  put(b, 'guards/global/g-two/GUARD.md', decl());
  put(b, 'guards/global/g-one/check.mjs', 'export default () => true;\n');
  const r = readGuards(b);
  const g1 = r.find(g => g.id === 'g-one');
  const g2 = r.find(g => g.id === 'g-two');
  assert.ok(g1 && g2);
  assert.equal(g1.hasCheck, true);
  assert.equal(g2.hasCheck, false);
});

test('readGuards: skips .removed at scope and id level, and skips .locks', () => {
  const b = tmp();
  put(b, G, decl());
  put(b, 'guards/global/.removed/old/abc12345/GUARD.md', decl());
  put(b, 'guards/global/.removed/old/GUARD.md', decl());
  put(b, 'guards/.removed/x/GUARD.md', decl());
  put(b, 'guards/.locks/race-guard/GUARD.md', decl());
  assert.equal(readGuards(b).length, 1);
});

test('readGuards: folder without GUARD.md and a stray file are skipped', () => {
  const b = tmp();
  put(b, G, decl());
  mkdirSync(join(b, 'guards/global/half'), { recursive: true });
  put(b, 'guards/global/notes.txt', 'x\n');
  assert.deepEqual(readGuards(b).map(g => g.id), ['g-one']);
});

test('readGuards: no frontmatter gives fm null and the whole text as body', () => {
  const b = tmp();
  put(b, G, 'Just text.\n');
  const g = readGuards(b)[0];
  assert.equal(g.fm, null);
  assert.equal(g.body, 'Just text.\n');
});

test('readGuards: empty GUARD.md gives fm null, empty body, a version', () => {
  const b = tmp();
  put(b, G, '');
  const g = readGuards(b)[0];
  assert.equal(g.fm, null);
  assert.equal(g.body, '');
  assert.match(g.version, /^[0-9a-f]{8}$/);
});

test('readGuards: unreadable GUARD.md (a directory) gives error unreadable and does not throw', () => {
  const b = tmp();
  put(b, G, decl());
  mkdirSync(join(b, 'guards/global/g-dir/GUARD.md'), { recursive: true });
  const r = readGuards(b);
  assert.equal(r.length, 2);
  const bad = r.find(g => g.id === 'g-dir');
  const ok = r.find(g => g.id === 'g-one');
  assert.ok(bad && ok);
  assert.equal(bad.error, 'unreadable');
  assert.equal(bad.fm, null);
  assert.equal(ok.error, undefined);
});

test('guardFoldersWithoutDecl: lists a folder with no GUARD.md, in scope order, hidden folders skipped', () => {
  const bank = tmp();
  put(bank, 'guards/global/ok/GUARD.md', decl());
  put(bank, 'guards/global/misnamed/GUARD.txt', decl());
  put(bank, 'guards/p/empty/check.mjs', 'x');
  put(bank, 'guards/global/.removed/x/GUARD.md', decl());
  assert.deepEqual(g.guardFoldersWithoutDecl(bank).map(f => `${f.scope}/${f.id}`), ['global/misnamed', 'p/empty']);
});

test('exported guard tables: CELLS, UNROUTED, MOMENT_OF, CLIS, MATCH_KEYS, EFFECTS, limits', () => {
  assert.deepEqual(g.CELLS, {
    'prompt-submit': ['block', 'inject'],
    'before-tool': ['block'],
    'after-tool': ['inject'],
    'pre-compact': ['block'],
    'subagent-start': ['inject'],
  });
  assert.deepEqual(g.UNROUTED, [
    { cli: 'opencode', moment: 'pre-compact', effect: 'block' },
    { cli: 'agy', moment: 'pre-compact', effect: 'block' },
  ]);
  assert.deepEqual(g.MOMENT_OF, {
    UserPromptSubmit: 'prompt-submit',
    PreToolUse: 'before-tool',
    PostToolUse: 'after-tool',
    PreCompact: 'pre-compact',
    SubagentStart: 'subagent-start',
  });
  assert.deepEqual(g.CLIS, ['claude', 'opencode', 'agy']);
  assert.deepEqual(g.MATCH_KEYS, ['match-tool', 'match-path', 'match-command', 'match-content']);
  assert.deepEqual(g.EVENTS, Object.keys(g.CELLS));
  assert.equal(g.GUARD_ID_MAX, 60);
  assert.equal(g.GUARD_BODY_MAX, 2000);
  assert.deepEqual(g.EFFECTS, ['block', 'inject']);
  assert.equal(g.GUARD_FILE, 'GUARD.md');
  assert.equal(g.CHECK_FILE, 'check.mjs');
});

/** @param {string} root @param {string} bank */
const stale = (root, bank) => g.staleGuardFolders(root, bank).map(f => `${f.scope}/${f.id}`);

test('staleGuardFolders: lists bank guards the repo does not own in global and other scopes, skips repo-owned and hidden folders', () => {
  const root = tmp(), bank = tmp();
  put(root, 'guards/global/keep/GUARD.md', decl());
  for (const f of ['global/keep', 'global/extra', 'other/extra', 'global/.removed', '.locks/race']) put(bank, `guards/${f}/GUARD.md`, decl());
  put(bank, 'guards/global/notes.txt', 'x\n');
  assert.deepEqual(stale(root, bank), ['global/extra', 'other/extra']);
});

test('staleGuardFolders: a repo with no guards lists every real visible bank guard folder', () => {
  const root = tmp(), bank = tmp();
  for (const f of ['global/g-one', 'proj/g-two', 'global/.hidden', '.hidden/g-three']) put(bank, `guards/${f}/GUARD.md`, decl());
  assert.deepEqual(stale(root, bank), ['global/g-one', 'proj/g-two']);
  assert.deepEqual(stale(root, tmp()), []);
});

test('staleGuardFolders: skips a symlinked bank guards root, scope or guard folder', () => {
  const root = tmp(), store = tmp();
  put(store, 'guards/global/store/GUARD.md', decl());
  const linkedRoot = tmp();
  symlinkSync(join(store, 'guards'), join(linkedRoot, 'guards'), 'dir');
  assert.deepEqual(stale(root, linkedRoot), []);

  const linkedScope = tmp();
  put(linkedScope, 'guards/real/keep/GUARD.md', decl());
  symlinkSync(join(store, 'guards/global'), join(linkedScope, 'guards/global'), 'dir');
  assert.deepEqual(stale(root, linkedScope), ['real/keep']);

  const linkedFolder = tmp();
  mkdirSync(join(linkedFolder, 'guards/global'), { recursive: true });
  symlinkSync(join(store, 'guards/global/store'), join(linkedFolder, 'guards/global/store'), 'dir');
  symlinkSync(join(store, 'guards/global/dangling'), join(linkedFolder, 'guards/global/dangling'));
  assert.deepEqual(stale(root, linkedFolder), []);
});

test('deployGuardFolder: copies over a symlinked guards root or scope without deleting files in the target', () => {
  for (const kind of ['root', 'scope']) {
    const src = tmp(), store = tmp(), bank = tmp();
    put(src, 'GUARD.md', 'new\n');
    put(store, 'guards/global/g-one/GUARD.md', 'old\n');
    put(store, 'guards/global/g-one/sentinel.txt', 'keep\n');
    if (kind === 'scope') mkdirSync(join(bank, 'guards'), { recursive: true });
    const linked = kind === 'root' ? join(bank, 'guards') : join(bank, 'guards/global');
    symlinkSync(kind === 'root' ? join(store, 'guards') : join(store, 'guards/global'), linked, 'dir');
    const dest = join(bank, 'guards/global/g-one');
    g.deployGuardFolder(src, dest);
    assert.equal(readFileSync(join(dest, 'GUARD.md'), 'utf8'), 'new\n');
    assert.equal(readFileSync(join(dest, 'sentinel.txt'), 'utf8'), 'keep\n');
    assert.ok(lstatSync(linked).isSymbolicLink());
  }
});

test('deployGuardFolder: copies into the target of a symlinked guard folder without deleting its files', () => {
  const src = tmp(), store = tmp(), bank = tmp();
  put(src, 'GUARD.md', 'new\n');
  put(store, 'target/GUARD.md', 'old\n');
  put(store, 'target/sentinel.txt', 'keep\n');
  mkdirSync(join(bank, 'guards/global'), { recursive: true });
  const dest = join(bank, 'guards/global/g-one');
  symlinkSync(join(store, 'target'), dest, 'dir');
  g.deployGuardFolder(src, dest);
  assert.equal(readFileSync(join(store, 'target/GUARD.md'), 'utf8'), 'new\n');
  assert.equal(readFileSync(join(store, 'target/sentinel.txt'), 'utf8'), 'keep\n');
  assert.ok(lstatSync(dest).isSymbolicLink());
});

test('readGuards: unreadable GUARD.md returns error unreadable with empty fields', () => {
  const b = tmp();
  mkdirSync(join(b, 'guards/global/g-bad/GUARD.md'), { recursive: true });
  assert.deepEqual(readGuards(b), [{
    id: 'g-bad',
    scope: 'global',
    dir: join(b, 'guards/global/g-bad'),
    fm: null,
    body: '',
    version: '',
    hasCheck: false,
    error: 'unreadable',
  }]);
});
