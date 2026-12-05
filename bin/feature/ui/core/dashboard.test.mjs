import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fmt,
  CTX_LIMIT,
  CTX_SUB,
  PARTS,
  partChars,
  scopeRow,
  sumParts,
} from './dashboard.mjs';

test('fmt formats numbers with en-US grouping and CTX_LIMIT/CTX_SUB keep expected defaults', () => {
  assert.equal(fmt(0), '0');
  assert.equal(fmt(45000), '45,000');
  assert.equal(CTX_LIMIT, 45000);
  assert.deepEqual(CTX_SUB, {
    rules: 'project rules',
    index: 'knowledge note summaries',
    skills: 'project skill index',
  });
});

test('partChars and sumParts read always-loaded shared sizes and switchable scope parts', () => {
  const sh = { glossary: 100, protocol: 200, globalRules: 300, globalSkills: 400 };
  const z = {
    scope: 'p',
    rules: 500,
    index: 600,
    lines: 10,
    skills: 700,
    parts: { rules: 500, index: 0, skills: 700 },
    session: 2200,
  };
  const always = PARTS.filter((p) => p.group === 'always');
  const sw = PARTS.filter((p) => p.group === 'switch');

  assert.equal(partChars(always[0], sh, z), 200);
  assert.equal(partChars(sw[0], sh, z), 500);
  assert.equal(partChars(sw[1], sh, z), 0);
  assert.equal(sumParts(always, sh, z), 1000);
  assert.equal(sumParts(sw, sh, z), 1200);
  assert.equal(sumParts(PARTS, sh, z), 2200);
});

test('scopeRow returns matching scope row or undefined when absent', () => {
  const rowA = { scope: 'global', rules: 0, index: 10, lines: 1, skills: 20, parts: { rules: 0, index: 0, skills: 20 }, session: 30 };
  const rowB = { scope: 'p', rules: 50, index: 20, lines: 2, skills: 30, parts: { rules: 50, index: 0, skills: 30 }, session: 90 };
  const check = { bad: [], warn: [], sizes: [rowA, rowB], shared: { glossary: 1, protocol: 2, globalRules: 3, globalSkills: 4 }, scope: 'p' };

  assert.equal(scopeRow(check, 'p'), rowB);
  assert.equal(scopeRow(check, 'missing'), undefined);
});
