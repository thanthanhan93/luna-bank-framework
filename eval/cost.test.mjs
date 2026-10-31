import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmp } from '../bin/testkit.mjs';
import { staticCost } from './cost.mjs';

const put = (root, rel, s) => { const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, s); };
const note = (summary, body) => `---\nsource: t\ncreated: 2026-09-01\nsummary: ${summary}\n---\n${body}\n`;

test('staticCost: surfaces, INDEX rows, search size on a small bank', async () => {
  const bank = tmp('cost-bank-');
  put(bank, 'knowledge/demo/a.md', note('alpha cache ttl', 'Cache TTL is 90s.'));
  put(bank, 'knowledge/demo/b.md', note('beta retry policy', 'Retries 7 times.'));
  put(bank, 'rules/global/g.md', 'Write dates as ISO.\n');
  const c = await staticCost({ bank, project: 'demo', query: 'cache' });
  assert.equal(c.project, 'demo'); assert.equal(c.branch, 'main');
  assert.equal(c.indexRows, 2); assert.ok(c.indexRowAvg.est > 0);
  assert.ok(c.claudeCode.globalRules.bytes >= 20);
  assert.equal(c.opencodePi.globalRules, undefined);
  assert.equal(c.claudeCode.total.est, Object.entries(c.claudeCode).filter(([k]) => k !== 'total').reduce((s, [, v]) => s + v.est, 0));
  assert.ok(c.search.bytes > 0);
});
test('staticCost: bank with no knowledge returns zeros, not an error', async () => {
  const bank = tmp('cost-empty-'); mkdirSync(join(bank, 'rules/global'), { recursive: true });
  const c = await staticCost({ bank, project: 'empty', query: 'x' });
  assert.equal(c.indexRows, 0); assert.equal(c.indexRowAvg.est, 0);
});
