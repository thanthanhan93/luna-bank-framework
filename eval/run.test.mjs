import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../bin/testkit.mjs';

const RUN = new URL('./run.mjs', import.meta.url).pathname;
const FX = new URL('./fixtures/stream-tiny.jsonl', import.meta.url).pathname;

test('eval hook order equals hooks/hooks.json SessionStart', () => {
  const hooks = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8'));
  const subs = hooks.hooks.SessionStart[0].hooks.map(h => h.command.match(/context (\w+)"?$/)[1]);
  assert.deepEqual(subs, ['glossary', 'protocol', 'rules', 'index']);
  const src = readFileSync(RUN, 'utf8');
  const order = [...src.matchAll(/hook\('(\w+)'\)/g)].map(m => m[1]);
  assert.deepEqual(order, subs);
});
test('live run with a fake claude writes a cost object per result', () => {
  const bin = tmp('fakeclaude-');
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\ncat ${FX}\n`); chmodSync(join(bin, 'claude'), 0o755);
  const out = tmp('evalout-'); // results go to a temp dir, never eval/results/
  const r = spawnSync('node', [RUN, '--only', 'recall-1', '--repeat', '1', '--out', out], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /in=\d+ out=\d+ usd=\d\.\d{3} turns=\d+ ret=\d+/);
  assert.match(r.stdout, /usd total \d+\.\d\d \(judge excluded\)/);
  const f = r.stdout.match(/results: (\S+)/)[1];
  assert.ok(f.startsWith(out), f);
  const res = JSON.parse(readFileSync(f, 'utf8')).results[0];
  assert.ok(res.cost.tok_in > 0 && res.cost.turns >= 2);
});
test('positive-control variants keep gold: a positive never defines its own gold', async () => {
  const { questions } = await import('./questions.mjs');
  for (const q of questions.filter(x => x.positive)) {
    assert.equal(q.positive.gold, undefined, `${q.id}: positive must not override gold`);
    assert.deepEqual({ ...q, ...q.positive }.gold, q.gold, q.id);
  }
});
