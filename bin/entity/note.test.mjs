import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { symlinkSync } from 'node:fs';
import { tmp, put, note } from '../testkit.mjs';
import { noteProblems, isInvalid, isOverview, fieldProblems, notesRoot, knowledgeFiles, noteRel, extractFactSource, factSources, isInvalidFactLine, stripInvalidFacts } from './note.mjs';

const N = 'knowledge/p/x.md';
/** @param {string} bank @param {string} code */
const inBank = (bank, code) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import * as m from ${JSON.stringify(new URL('./note.mjs', import.meta.url).href)}; ${code}`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

test('noteProblems: a complete note has no problems', () => {
  assert.deepEqual(noteProblems(N, { source: 's', created: 'c', summary: 'x' }), []);
});

test('noteProblems: no frontmatter is one problem', () => {
  assert.deepEqual(noteProblems(N, null), [`${N}: missing frontmatter`]);
});

test('noteProblems: each missing field is named in order source, created, summary', () => {
  assert.deepEqual(noteProblems(N, {}), ['source', 'created', 'summary'].map(k => `${N}: missing frontmatter field '${k}'`));
  assert.deepEqual(noteProblems(N, { source: 's', created: 'c' }), [`${N}: missing frontmatter field 'summary'`]);
  assert.deepEqual(noteProblems(N, { source: 's', summary: 'x', created: '' }), [`${N}: missing frontmatter field 'created'`]);
});

test('fieldProblems: arbitrary key list, empty value counts as missing', () => {
  assert.deepEqual(fieldProblems('r', { a: 1, b: '' }, ['a', 'b']), ["r: missing frontmatter field 'b'"]);
  assert.deepEqual(fieldProblems('r', undefined, ['a']), ['r: missing frontmatter']);
});

test('isInvalid: a note is invalid when invalid_at is set; absent or empty is live', () => {
  assert.equal(isInvalid({ invalid_at: '2026-02-01' }), true);
  assert.equal(isInvalid({ summary: 's' }), false);
  assert.equal(isInvalid({ invalid_at: '' }), false);
  assert.equal(isInvalid(null), false);
  assert.equal(isInvalid(undefined), false);
});

test('notesRoot / noteRel: <bank>/knowledge and knowledge/<scope>/<file>', () => {
  assert.equal(notesRoot('/b'), '/b/knowledge');
  assert.equal(noteRel('p', 'a.md'), 'knowledge/p/a.md');
});

test('noteDir / overviewPath: under the bank knowledge dir', () => {
  const bank = tmp();
  assert.equal(inBank(bank, "console.log(m.noteDir('p'))"), join(bank, 'knowledge/p'));
  assert.equal(inBank(bank, "console.log(m.overviewPath('p'))"), join(bank, 'knowledge/p/overview.md'));
});

test('indexItems: summary rows in name order; invalid_at, no-summary and no-frontmatter notes skipped; other scopes ignored', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/b.md', note('Bee'));
  put(bank, 'knowledge/p/a.md', note('Ay'));
  put(bank, 'knowledge/p/dead.md', note('Dead', 'invalid_at: 2026-02-01\n'));
  put(bank, 'knowledge/p/nosum.md', '---\nsource: s\ncreated: c\n---\nbody\n');
  put(bank, 'knowledge/p/plain.md', 'body only\n');
  put(bank, 'knowledge/q/z.md', note('Zed'));
  assert.equal(inBank(bank, "console.log(JSON.stringify(m.indexItems('p')))"), JSON.stringify(['- a: Ay', '- b: Bee']));
  assert.equal(inBank(bank, "console.log(m.indexItems('none').length)"), '0');
});

test('indexItems: a long summary is clipped to the index width', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/long.md', note('w'.repeat(200)));
  const row = JSON.parse(inBank(bank, "console.log(JSON.stringify(m.indexItems('p')))"))[0];
  assert.equal(row.length, 80);
  assert.ok(row.endsWith('…'));
});

test('knowledgeFiles: alias symlink to a listed note is dropped, outside link excluded, own-root link to unlisted note kept once', () => {
  const b = tmp(), out = tmp();
  put(b, 'knowledge/p/real.md', note('R')); put(out, 'o.md', 'x');
  symlinkSync(join(b, 'knowledge/p/real.md'), join(b, 'knowledge/p/alias.md'));
  symlinkSync(join(out, 'o.md'), join(b, 'knowledge/p/out.md'));
  assert.deepEqual(knowledgeFiles(b), ['p/real.md']);
  assert.deepEqual(knowledgeFiles(join(b, 'nobank')), []);
});

test('noteProblems: subject note with per-fact (source: ...) needs no frontmatter source; overview still does', () => {
  const body = '- Fact one (source: src/a.ts)\n- Fact two (source: cmd foo(1), 2026-11-22)\n';
  assert.deepEqual(noteProblems(N, { created: 'c', summary: 'x' }, body), []);
  assert.deepEqual(noteProblems(N, { created: 'c', summary: 'x' }, '- No source here\n'), [`${N}: missing frontmatter field 'source'`]);
  assert.deepEqual(noteProblems('knowledge/p/overview.md', { created: 'c', summary: 'x' }, body), [`knowledge/p/overview.md: missing frontmatter field 'source'`]);
});

test('extractFactSource / factSources / isInvalidFactLine / stripInvalidFacts', () => {
  assert.equal(extractFactSource('- X (source: src/a.ts)'), 'src/a.ts');
  assert.equal(extractFactSource('- X (source: cmd foo(bar), 2026-11-22; invalid_at: 2026-11-22)'), 'cmd foo(bar), 2026-11-22');
  assert.equal(extractFactSource('- X (source: src/a.ts) (invalid_at: 2026-11-22)'), 'src/a.ts');
  assert.equal(extractFactSource('- X (source: user 2026-11-22 "see a) and (b")'), 'user 2026-11-22 "see a) and (b"');
  assert.equal(extractFactSource('- X (source: user 2026-11-22 "say \\"hi)\\"")'), 'user 2026-11-22 "say \\"hi)\\""');
  assert.equal(extractFactSource("- X (source: Bob's PR)"), "Bob's PR");
  assert.deepEqual(factSources('- A (source: a.md)\n```\n- B (source: ignored.md)\n```\n- C (source: c.md)\n'), ['a.md', 'c.md']);
  assert.equal(isInvalidFactLine('- A (source: a.md; invalid_at: 2026-11-22)'), true);
  assert.equal(isInvalidFactLine('- A (source: a.md) (invalid_at: 2026-11-22)'), true);
  assert.equal(isInvalidFactLine('- A (source: a.md)'), false);
  const raw = '---\ncreated: 2026-11-22\nsummary: s\n---\n- Keep (source: a.md)\n- Drop (source: b.md; invalid_at: 2026-11-22)\n';
  assert.equal(stripInvalidFacts(raw), '---\ncreated: 2026-11-22\nsummary: s\n---\n- Keep (source: a.md)\n');
});

test('isOverview, extractFactSource, stripInvalidFacts, noteProblems edge cases', () => {
  assert.equal(isOverview('overview.md'), true);
  assert.equal(isOverview('other.md'), false);

  assert.equal(extractFactSource('(source: foo)'), 'foo');
  assert.equal(extractFactSource('a (source:foo)'), 'foo');
  assert.equal(extractFactSource('a (source: a) (extra)'), 'a');
  assert.equal(extractFactSource("a (source: 'a)b')"), "'a)b'");
  assert.equal(extractFactSource("a (source:'a)b')"), "'a)b'");
  assert.equal(extractFactSource("a (source: user's (a))"), "user's (a)");
  assert.equal(extractFactSource('a (source: unclosed'), '');

  assert.equal(stripInvalidFacts(/** @type {string} */ (/** @type {unknown} */ (null))), '');
  assert.equal(
    stripInvalidFacts('---\ninvalid_at: 2026-01-01\n---\n- Keep\n- Drop (invalid_at: 2026-01-01)\n'),
    '---\ninvalid_at: 2026-01-01\n---\n- Keep\n'
  );

  assert.deepEqual(noteProblems(N, { created: '2026-01-01', summary: 's' }, undefined), [`${N}: missing frontmatter field 'source'`]);
});

test('stripInvalidFacts: frontmatter preserved verbatim, body invalid fact lines dropped', () => {
  const withFm = '---\nnote: (a; invalid_at: 2026-01-01)\n---\nbody (b; invalid_at: 2026-01-02)\n';
  assert.equal(stripInvalidFacts(withFm), '---\nnote: (a; invalid_at: 2026-01-01)\n---\n');
  const fmTwo = '---\ncreated: x\nnote: (a; invalid_at: 2026-01-01)\n---\nkept\n';
  assert.equal(stripInvalidFacts(fmTwo), fmTwo);
  assert.equal(stripInvalidFacts('hello\n(a; invalid_at: x)\nworld\n'), 'hello\nworld\n');
  assert.equal(stripInvalidFacts('A\n---\n(a; invalid_at: x)\nB\n'), 'A\n---\nB\n');
});

test('stripInvalidFacts: an fm-terminating --- on line 2 still starts the body', () => {
  assert.equal(stripInvalidFacts('---\n---\n(a; invalid_at: x)\n'), '---\n---\n');
});
