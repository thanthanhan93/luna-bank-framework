import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../bin/testkit.mjs';
import * as R from './repo.mjs';

const RUN = new URL('./run.mjs', import.meta.url).pathname;
const FX = new URL('./fixtures/stream-tiny.jsonl', import.meta.url).pathname;

test('eval SessionStart hooks equal hooks/hooks.json SessionStart: same commands, same order, framework path swapped to this checkout bin/bank.mjs', () => {
  const hooks = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8'));
  const want = hooks.hooks.SessionStart[0].hooks;
  const got = R.sessionStartHooks();
  assert.deepEqual(got.map(h => h.command.split(' context ')[1]), ['glossary', 'protocol', 'rules', 'index']);
  assert.deepEqual(got, want.map(h => ({ ...h, command: h.command.replace('${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/bin/bank.mjs', R.BANK_MJS) })));
  assert.ok(got.every(h => h.command.startsWith(`node "${R.BANK_MJS}" context `)));
});
test('live run with a fake claude writes a cost object per result', () => {
  const bin = tmp('fakeclaude-');
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\ncat "${FX}"\n`); chmodSync(join(bin, 'claude'), 0o755);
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
