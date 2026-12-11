import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { appendRows, readHistory } from '../../../entity/audit-history.mjs';
import { isoWeek } from '../../../entity/period.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';
import collector from './rule-skill-stock.mjs';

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

test('rule-skill-stock collect(): counts rules and skills per scope, splits skill description vs body, and converts chars/4 to tokens', async () => {
  const bank = tmp();
  const gRule = '---\nsource: user 2026-01-01 "x"\ncreated: 2026-01-01\n---\nAlways check facts.\n';
  const pRule1 = '---\nsource: user 2026-01-01 "y"\ncreated: 2026-01-01\n---\nKeep imports layered.\n';
  const pRule2 = '---\nsource: user 2026-01-01 "z"\ncreated: 2026-01-01\n---\nNo npm deps.\n';
  put(bank, 'rules/global/g-rule.md', gRule);
  put(bank, 'rules/proj-alpha/p-rule-1.md', pRule1);
  put(bank, 'rules/proj-alpha/p-rule-2.md', pRule2);

  const gDesc = 'Run global check. Use when checking.';
  const gSkill = `---\nname: g-skill\ndescription: "${gDesc}"\nsource: user 2026-01-01 "s1"\ncreated: 2026-01-01\n---\nStep 1: run.\n`;
  const pDesc = 'Run project check.';
  const pSkill = `---\nname: p-skill\ndescription: "${pDesc}"\nsource: user 2026-01-01 "s2"\ncreated: 2026-01-01\n---\nStep 1: verify.\nStep 2: report.\n`;
  put(bank, 'skills/global/g-skill/SKILL.md', gSkill);
  put(bank, 'skills/proj-alpha/p-skill/SKILL.md', pSkill);
  mkdirSync(join(bank, 'skills/global/empty-skill'), { recursive: true });
  put(bank, 'skills/proj-beta/b-skill/SKILL.md', `---\nname: b-skill\ndescription: "Beta."\nsource: user 2026-01-01 "s3"\ncreated: 2026-01-01\n---\nBeta body.\n`);

  const rows = await collector.collect({ bank });
  const byScope = new Map(rows.map(r => [r.scope, r]));
  assert.deepEqual([...byScope.keys()].sort(), ['global', 'proj-alpha', 'proj-beta']);

  const g = byScope.get('global');
  assert.ok(g);
  assert.equal(g.kind, 'rule-skill-stock');
  assert.equal(g.ruleCount, 1);
  assert.equal(g.ruleTokens, Math.round(gRule.length / 4));
  assert.equal(g.skillCount, 1);
  assert.equal(g.skillDescTokens, Math.round(gDesc.length / 4));
  assert.equal(g.skillBodyTokens, Math.round((gSkill.length - gDesc.length) / 4));

  const pa = byScope.get('proj-alpha');
  assert.ok(pa);
  assert.equal(pa.ruleCount, 2);
  assert.equal(pa.ruleTokens, Math.round((pRule1.length + pRule2.length) / 4));
  assert.equal(pa.skillCount, 1);
  assert.equal(pa.skillDescTokens, Math.round(pDesc.length / 4));
  assert.equal(pa.skillBodyTokens, Math.round((pSkill.length - pDesc.length) / 4));

  const pb = byScope.get('proj-beta');
  assert.ok(pb);
  assert.equal(pb.ruleCount, 0);
  assert.equal(pb.ruleTokens, 0);
  assert.equal(pb.skillCount, 1);

  for (const row of rows) {
    /** @type {Record<string, unknown>} */
    const fields = { ...row };
    delete fields.kind;
    assert.deepEqual(checkRow('rule-skill-stock', fields), []);
  }

  const now = new Date('2026-11-27T12:00:00Z');
  appendRows(bank, rows, now);
  const saved = readHistory(bank).filter(r => r.kind === 'rule-skill-stock');
  assert.deepEqual(saved.map(r => r.key).sort(), [
    `${isoWeek(now)}|2026-11-27|global`,
    `${isoWeek(now)}|2026-11-27|proj-alpha`,
    `${isoWeek(now)}|2026-11-27|proj-beta`,
  ]);
  const nextDay = new Date('2026-11-28T12:00:00Z');
  appendRows(bank, rows, nextDay);
  assert.equal(readHistory(bank).filter(r => r.kind === 'rule-skill-stock').length, 6);
});
