import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../bin/testkit.mjs';

const RUN = new URL('./run.mjs', import.meta.url).pathname;
const FX = new URL('./fixtures/stream-tiny.jsonl', import.meta.url).pathname;

test('live run with a fake claude writes a cost object per result', () => {
  const bin = tmp('fakeclaude-');
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\ncat "${FX}"\n`); chmodSync(join(bin, 'claude'), 0o755);
  const out = tmp('evalout-'); // results go to a temp dir, never eval/results/
  const r = spawnSync('node', [RUN, '--only', 'recall-1', '--repeat', '1', '--out', out], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /in=\d+ out=\d+ usd=\d\.\d{3} turns=\d+ ret=\d+/);
  assert.match(r.stdout, /usd total \d+\.\d\d \(judge excluded\)/);
  assert.ok(!/run without cost/.test(r.stdout), r.stdout);
  const f = r.stdout.match(/results: (\S+)/)[1];
  assert.ok(f.startsWith(out), f);
  const res = JSON.parse(readFileSync(f, 'utf8')).results[0];
  assert.ok(res.cost.tok_in > 0 && res.cost.turns >= 2);
});
test('live run: runs without a result event (cost null) are counted next to usd total', () => {
  const bin = tmp('fakeclaude-nores-');
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\nexit 0\n'); chmodSync(join(bin, 'claude'), 0o755);
  const out = tmp('evalout-');
  const r = spawnSync('node', [RUN, '--only', 'recall-1', '--repeat', '1', '--out', out], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /usd total 0\.00 \(judge excluded; \d+ run without cost\)/);
});
