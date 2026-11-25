import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import * as L from './layers.mjs';
import { SWITCHABLE } from './context-switch.mjs';

test('CONTEXT_LAYERS is the LAYERS entries that carry a context sub', () => {
  assert.ok(Array.isArray(L.CONTEXT_LAYERS));
  for (const l of L.CONTEXT_LAYERS) {
    assert.ok(L.LAYERS.includes(l));
    assert.equal(typeof l.context, 'string');
    assert.ok(l.context.length > 0);
  }
  assert.deepEqual(L.CONTEXT_LAYERS.map(l => l.context), ['rules', 'index', 'skills']);
});

test('CONTEXT_LAYERS keeps LAYERS order', () => {
  assert.deepEqual(L.CONTEXT_LAYERS.map(l => l.context), L.LAYERS.filter(l => l.context).map(l => l.context));
});

test('LAYERS has a guards entry with no context, no lint, and layerDirs lists it', () => {
  assert.deepEqual(L.LAYERS.find(l => l.dir === 'guards'), { dir: 'guards' });
  assert.ok(L.layerDirs().includes('guards'));
});

test('guards is in LAYERS but not CONTEXT_LAYERS or SWITCHABLE', () => {
  assert.equal(L.CONTEXT_LAYERS.some(l => l.dir === 'guards'), false);
  assert.deepEqual(SWITCHABLE, ['rules', 'index', 'skills', 'works']);
});

test('SWITCHABLE is the context subs plus works, no undefined', () => {
  assert.deepEqual(SWITCHABLE, ['rules', 'index', 'skills', 'works']);
  assert.ok(SWITCHABLE.every(n => typeof n === 'string'));
});

test('itemOfRel / bankItemOf: layer/scope/name without extension; paths outside the layers give nothing', () => {
  assert.equal(L.itemOfRel('rules/global/a.md'), 'rules/global/a');
  assert.equal(L.itemOfRel('skills/global/s/SKILL.md'), 'skills/global/s');
  assert.equal(L.itemOfRel('knowledge/bank/overview.md'), 'knowledge/bank/overview');
  for (const r of ['work/p/log/x.md', 'rules/global', 'rules/../x/y', '', 'README.md']) assert.equal(L.itemOfRel(r), '', r);
  assert.equal(L.bankItemOf('/b/rules/g/a.md', '/b'), 'rules/g/a');
  assert.equal(L.bankItemOf('/elsewhere/rules/g/a.md', '/b'), '');
  // checkout .claude/skills/<name>/SKILL.md symlinked into bank resolves to skills/<scope>/<name>; repo-local non-bank skill gives ''
  const bank = tmp(), repo = tmp();
  mkdirSync(join(bank, 'skills/p/proj-sk'), { recursive: true });
  writeFileSync(join(bank, 'skills/p/proj-sk/SKILL.md'), 'body\n');
  mkdirSync(join(repo, '.claude/skills/local-only'), { recursive: true });
  writeFileSync(join(repo, '.claude/skills/local-only/SKILL.md'), 'local\n');
  symlinkSync(join(bank, 'skills/p/proj-sk'), join(repo, '.claude/skills/proj-sk'));
  assert.equal(L.bankItemOf(join(repo, '.claude/skills/proj-sk/SKILL.md'), bank), 'skills/p/proj-sk');
  assert.equal(L.bankItemOf(join(repo, '.claude/skills/local-only/SKILL.md'), bank), '');
});

test('bankFile: .md anywhere; any kind under work/<p>/docs/ and docs/; never a dotfile', () => {
  for (const p of ['rules/global/r.md', 'work/p/docs/x/a-report.html', 'docs/p/a.json', 'work/p/docs/x/s.mjs.txt']) assert.ok(L.bankFile(p), p);
  for (const p of ['knowledge/p/a.txt', 'work/p/log/x.json', 'work/p/docs/x/.DS_Store', 'docs/.git/x.md', 'work/p/runs/r.json']) assert.ok(!L.bankFile(p), p);
});
