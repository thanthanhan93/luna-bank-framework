import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { appendRows, readHistory } from '../../../entity/audit-history.mjs';
import { isoWeek } from '../../../entity/period.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';
import collector from './context-size.mjs';

process.env.CLAUDE_CONFIG_DIR = tmp();
process.env.BANK_CTX_TOTAL_WARN_CHARS = '45000';

/**
 * @param {string} bank
 * @param {string} rel
 * @param {string} content
 */
function put(bank, rel, content) {
  const f = join(bank, rel);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, content);
}

test('context-size collect(): respects ctx.bank, computes numeric total, and emits schema-valid rows', async () => {
  const bankA = tmp();
  put(bankA, 'rules/global/g-rule.md', '---\ntitle: g\n---\nAlways check facts.\n');
  put(bankA, 'rules/proj-alpha/p-rule.md', '---\ntitle: p\n---\nKeep imports layered.\n');
  put(bankA, 'knowledge/global/g-note.md', '---\nsource: docs/map.md\ncreated: 2026-01-01\nsummary: Global note summary\n---\nbody\n');
  put(bankA, 'knowledge/proj-alpha/p-note.md', '---\nsource: bin/bank.mjs\ncreated: 2026-01-01\nsummary: Project note summary\n---\nbody\n');
  put(bankA, 'skills/proj-alpha/my-skill/SKILL.md', '---\nname: my-skill\ndescription: "Run check. Use when checking."\nsource: user 2026-01-01 "x"\ncreated: 2026-01-01\n---\nsteps\n');
  put(bankA, 'work/proj-alpha/log/2026-11-10-1000-work.md', 'Done:\n- x\nFailures:\nLessons:\nFacts:\nOpen:\n');

  const bankB = tmp();
  put(bankB, 'knowledge/proj-beta/b-note.md', '---\nsource: bin/bank.mjs\ncreated: 2026-01-01\nsummary: Beta note summary\n---\nbody\n');

  const rowsA = await collector.collect({ bank: bankA });
  const byScopeA = new Map(rowsA.map(r => [r.scope, r]));
  assert.deepEqual([...byScopeA.keys()].sort(), ['global', 'proj-alpha']);

  const g = byScopeA.get('global');
  assert.ok(g);
  assert.equal(g.kind, 'context-size');
  assert.equal(g.warn, 45000);
  assert.ok(g.index > 0);
  assert.equal(g.lines, 3);
  assert.equal(g.skills, 0);
  assert.equal(typeof g.total, 'number');
  assert.equal(g.total, g.rules + g.works + g.index + g.skills);
  assert.ok(g.session > g.index);

  const p = byScopeA.get('proj-alpha');
  assert.ok(p);
  assert.equal(p.kind, 'context-size');
  assert.equal(p.warn, 45000);
  assert.ok(p.rules > g.rules);
  assert.equal(p.works, 0);
  assert.ok(p.index > g.index);
  assert.equal(p.lines, 5);
  assert.ok(p.skills > 0);
  assert.equal(typeof p.total, 'number');
  assert.equal(p.total, p.rules + p.works + p.index + p.skills);
  assert.ok(p.session > g.session);

  for (const row of rowsA) {
    /** @type {Record<string, unknown>} */
    const fields = { ...row };
    delete fields.kind;
    assert.deepEqual(checkRow('context-size', fields), []);
  }

  const rowsB = await collector.collect({ bank: bankB });
  assert.deepEqual(rowsB.map(r => r.scope).sort(), ['global', 'proj-beta']);
  for (const row of rowsB) {
    /** @type {Record<string, unknown>} */
    const fields = { ...row };
    delete fields.kind;
    assert.equal(typeof fields.total, 'number');
    assert.deepEqual(checkRow('context-size', fields), []);
  }

  const now = new Date('2026-11-27T12:00:00Z');
  appendRows(bankA, rowsA, now);
  const saved = readHistory(bankA).filter(r => r.kind === 'context-size');
  assert.deepEqual(saved.map(r => r.key).sort(), [`${isoWeek(now)}|2026-11-27|global`, `${isoWeek(now)}|2026-11-27|proj-alpha`]);
  const nextDay = new Date('2026-11-28T12:00:00Z');
  appendRows(bankA, rowsA, nextDay);
  const savedTwoDays = readHistory(bankA).filter(r => r.kind === 'context-size');
  assert.equal(savedTwoDays.length, 4);
});

test('context-size collect(): a dot folder under a layer (guards/.locks) is not a scope', async () => {
  const bank = tmp();
  put(bank, 'rules/global/g-rule.md', '---\ntitle: g\n---\nAlways check facts.\n');
  put(bank, 'work/proj-alpha/log/2026-11-10-1000-work.md', 'Done:\n- x\nFailures:\nLessons:\nFacts:\nOpen:\n');
  put(bank, 'guards/.locks/race-guard/GUARD.md', 'x\n');
  const rows = await collector.collect({ bank });
  assert.deepEqual(rows.map(r => r.scope).sort(), ['global', 'proj-alpha']);
});
