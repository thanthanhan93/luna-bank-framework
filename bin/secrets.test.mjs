import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SECRETS } from './secrets.mjs';
import { mkbank, tmp, run } from './testkit.mjs';

const hit = s => SECRETS.some(([, re]) => re.test(s));

test('R16 flags env-style secret assignments', () => {
  for (const s of ['PGPASSWORD=hunter2', 'DB_PASSWORD=s3cret', 'GITHUB_TOKEN=abcd1234', 'export API_KEY="abcd1234"'])
    assert.ok(hit(s), `not matched: ${s}`);
});

test('R16 leaves non-secrets alone', () => {
  for (const s of ['ANTHROPIC_AUTH_TOKEN=$NINEROUTER_KEY', 'max_tokens=4096', 'key: true', 'TOKEN=<your-token>', 'KEY=${KEY}', 'MY_KEY=abc', 'password=hunter2'])
    assert.ok(!hit(s), `wrongly matched: ${s}`);
});

test('R16 reaches check and sync', () => {
  const bank = mkbank();
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  writeFileSync(join(bank, 'rules/global/x.md'), 'PGPASSWORD=hunter2\n');
  const r = run(bank, tmp(), 'check');
  assert.match(r.stdout, /possible secret \(env assignment\)/);
});
