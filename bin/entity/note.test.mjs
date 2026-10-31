import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { symlinkSync } from 'node:fs';
import { tmp, put, note } from '../testkit.mjs';
import { noteProblems, isInvalid, fieldProblems, notesRoot, knowledgeFiles, noteRel } from './note.mjs';

const N = 'knowledge/p/x.md';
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
