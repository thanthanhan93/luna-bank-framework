import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../bin/testkit.mjs';
import { staticCost } from './cost.mjs';
import { put } from './repo.mjs';

const note = (summary, body) => `---\nsource: t\ncreated: 2026-09-01\nsummary: ${summary}\n---\n${body}\n`;

test('staticCost: surfaces, INDEX rows, search size on a small bank', async () => {
  const bank = tmp('cost-bank-');
  put(bank, 'knowledge/demo/a.md', note('alpha cache ttl', 'Cache TTL is 90s.'));
  put(bank, 'knowledge/demo/b.md', note('beta retry policy', 'Retries 7 times.'));
  put(bank, 'rules/global/g.md', 'Write dates as ISO.\n');
  const c = await staticCost({ bank, project: 'demo', query: 'cache' });
  assert.equal(c.project, 'demo'); assert.equal('branch' in c, false); assert.match(c.bankSha, /^(none|[0-9a-f]{7,})$/);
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
test('staticCost: noteAvg is the mean whole-file size of project + global knowledge notes', async () => {
  const bank = tmp('cost-notes-');
  put(bank, 'knowledge/demo/a.md', note('alpha cache ttl', 'Cache TTL is 90s.')); // 81 bytes
  put(bank, 'knowledge/demo/b.md', note('beta retry policy', 'Retries 7 times.')); // 82 bytes
  put(bank, 'knowledge/global/g.md', note('gamma shared', 'x'.repeat(100))); // 4+10+20+22+4+101 = 161 bytes
  put(bank, 'knowledge/other/o.md', note('omega elsewhere', 'y'.repeat(1000))); // other project: excluded
  const c = await staticCost({ bank, project: 'demo', query: 'cache' });
  assert.equal(c.noteAvg?.bytes, 108); // (81 + 82 + 161) / 3
  assert.equal(c.noteAvg?.est, 28); // mean of per-note est, rounded
});
test('staticCost: noteAvg counts notes in nested directories under the scope', async () => {
  const bank = tmp('cost-nested-');
  put(bank, 'knowledge/demo/a.md', note('alpha cache ttl', 'Cache TTL is 90s.')); // 81 bytes
  put(bank, 'knowledge/demo/sub/deep/c.md', note('gamma nested', 'x'.repeat(100))); // 4+10+20+21+4+101 = 160 bytes
  const c = await staticCost({ bank, project: 'demo', query: 'cache' });
  assert.equal(c.noteAvg.bytes, Math.round((81 + 160) / 2)); // 121: the nested note is counted
});
test('staticCost: searchHitAvg is the mean size of one hit block (path line + snippet lines)', async () => {
  const bank = tmp('cost-hit-');
  put(bank, 'knowledge/demo/a.md', note('alpha cache ttl', 'Cache TTL is 90s.'));
  put(bank, 'knowledge/demo/b.md', note('beta retry policy', 'Retries 7 times.'));
  const hit = await staticCost({ bank, project: 'demo', query: 'cache' });
  assert.ok(hit.searchHitAvg?.bytes > 0);
  assert.ok(hit.searchHitAvg.bytes <= hit.search.bytes);
  const none = await staticCost({ bank, project: 'demo', query: 'zzzqqq' });
  assert.deepEqual(none.searchHitAvg, { bytes: 0, est: 0 });
});
test('staticCost: a missing bank throws a clear error instead of returning zeros', () => {
  assert.throws(() => staticCost({ bank: join(tmp('cost-gone-'), 'nope'), project: 'demo' }), /no bank at .*nope/);
});
