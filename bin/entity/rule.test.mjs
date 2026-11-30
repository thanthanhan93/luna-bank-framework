import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmp, put } from '../testkit.mjs';
import { ruleProblems } from './rule.mjs';

const R = 'rules/p/x.md';
/** @param {string} bank @param {string} code */
const inBank = (bank, code) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import * as m from ${JSON.stringify(new URL('./rule.mjs', import.meta.url).href)}; ${code}`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

test('ruleProblems: a rule without frontmatter is a problem', () => {
  assert.deepEqual(ruleProblems(R, null), [`${R}: rule needs frontmatter (source:, created:)`]);
});

test('ruleProblems: a complete lesson has no problems', () => {
  assert.deepEqual(ruleProblems(R, { source: 'src/a.ts', created: '2026-01-01' }), []);
});

test('ruleProblems: each missing field is named, source before created', () => {
  assert.deepEqual(ruleProblems(R, {}), [`${R}: missing frontmatter field 'source'`, `${R}: missing frontmatter field 'created'`]);
  assert.deepEqual(ruleProblems(R, { source: 's' }), [`${R}: missing frontmatter field 'created'`]);
  assert.deepEqual(ruleProblems(R, { created: 'c' }), [`${R}: missing frontmatter field 'source'`]);
});

test('ruleProblems: paths: is unsupported and reported before the field problems', () => {
  assert.deepEqual(ruleProblems(R, { paths: 'a/**' }), [
    `${R}: frontmatter 'paths:' is not supported; state when the rule applies in its text`,
    `${R}: missing frontmatter field 'source'`, `${R}: missing frontmatter field 'created'`]);
  assert.deepEqual(ruleProblems(R, { paths: 'a', source: 's', created: 'c' }).length, 1);
});

test('ruleProblems: a url source is not external evidence; url check follows the field problems', () => {
  const url = `${R}: lesson source must be external evidence, not a url`;
  assert.deepEqual(ruleProblems(R, { source: 'https://x.dev/a', created: 'c' }), [url]);
  assert.deepEqual(ruleProblems(R, { source: 'www.x.dev', created: 'c' }), [url]);
  assert.deepEqual(ruleProblems(R, { source: 'https://x.dev/a' }), [`${R}: missing frontmatter field 'created'`, url]);
  assert.deepEqual(ruleProblems(R, { source: 'src/a.ts', created: 'c' }), []);
});

test('rulesDir: <bank>/rules/<scope>', () => {
  const bank = tmp();
  assert.equal(inBank(bank, "console.log(m.rulesDir('p'))"), join(bank, 'rules/p'));
});

test('rulesOf: [rel, parsed] per rule in name order, bank-relative rel, other scopes and non-md ignored', () => {
  const bank = tmp();
  put(bank, 'rules/p/b.md', '---\nsource: s\n---\nB body\n');
  put(bank, 'rules/p/a.md', 'A plain\n');
  put(bank, 'rules/p/c.txt', 'no');
  put(bank, 'rules/q/z.md', 'other scope\n');
  assert.equal(inBank(bank, "console.log(JSON.stringify(m.rulesOf('p').map(([r, p]) => [r, p.body.trim(), p.fm?.source ?? null])))"),
    JSON.stringify([['rules/p/a.md', 'A plain', null], ['rules/p/b.md', 'B body', 's']]));
  assert.equal(inBank(bank, "console.log(m.rulesOf('none').length)"), '0');
});

test('ruleItems: lists rules/<scope>/<slug> without .md extension', () => {
  const bank = tmp();
  put(bank, 'rules/p/a.md', 'A\n');
  put(bank, 'rules/p/b.md', 'B\n');
  assert.equal(inBank(bank, "console.log(JSON.stringify(m.ruleItems('p')))"), JSON.stringify(['rules/p/a', 'rules/p/b']));
});
