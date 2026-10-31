import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, chmodSync, mkdirSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { tmp } from './testkit.mjs';
import { agentArgs, runAgent, batchTranscripts } from './curate-bg-agent.mjs';

// stub `claude`: node script first on PATH; logs argv/cwd/BANK_BG/pid to STUB_LOG, prints cost JSON.
const stub = () => {
  const d = tmp(), bin = join(d, 'bin'), log = join(d, 'stub.log'), runDir = join(d, 'run');
  mkdirSync(bin); mkdirSync(runDir);
  const f = join(bin, 'claude');
  writeFileSync(f, `#!/usr/bin/env node
require('node:fs').appendFileSync(process.env.STUB_LOG, JSON.stringify({argv: process.argv.slice(2), cwd: process.cwd(), bg: process.env.BANK_BG, pid: process.pid}) + '\\n');
if (process.env.STUB_GRANDCHILD) {
  const g = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { stdio: 'ignore' });
  require('node:fs').appendFileSync(process.env.STUB_LOG, JSON.stringify({ grandchild: g.pid }) + '\\n');
}
if (process.env.STUB_ERR) console.error(process.env.STUB_ERR);
const ms = Number(process.env.STUB_SLEEP || 0);
setTimeout(() => { console.log(process.env.STUB_OUT || '{"total_cost_usd":0.02}'); process.exit(Number(process.env.STUB_EXIT || 0)); }, ms);
`);
  chmodSync(f, 0o755);
  return { bin, log, runDir };
};
const withEnv = async (env, fn) => {
  const old = {};
  for (const k of Object.keys(env)) { old[k] = process.env[k]; process.env[k] = env[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(old)) old[k] === undefined ? delete process.env[k] : (process.env[k] = old[k]); }
};
const go = (s, env, extra = {}) => withEnv({ PATH: s.bin + delimiter + process.env.PATH, STUB_LOG: s.log, ...env },
  () => runAgent({ role: 'extractor', runDir: s.runDir, bank: '/b', prompt: 'p', ...extra }));
const seen = s => readFileSync(s.log, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(x => x.argv);
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('agentArgs: agent, model, budget and path-scoped tools without Bash', () => {
  const a = agentArgs({ role: 'extractor', runDir: '/b/.cache/curate/r', bank: '/b', prompt: 'p' });
  assert.equal(a[a.indexOf('--agent') + 1], 'curate-extractor');
  assert.equal(a[a.indexOf('--model') + 1], 'haiku');
  assert.ok(a.includes('--max-budget-usd'));
  assert.equal(a[a.indexOf('-p') + 1], 'p');
  const tools = a.filter(x => /^(Read|Edit|Write)\(/.test(x));
  assert.ok(!tools.some(x => /\.pi\/agent\/sessions|\.claude\/projects/.test(x)), 'no blanket transcript Read');
  assert.equal(tools.filter(x => x.startsWith('Read(')).length, 1, 'bank only without reads');
  assert.ok(tools.some(x => x.startsWith('Read(//b/**)')), 'bank Read');
  const w = tools.filter(x => !x.startsWith('Read('));
  assert.equal(w.length, 2);
  for (const x of w) assert.ok(/^(Edit|Write)\(\/\/b\/\.cache\/curate\/r\/\*\*\)$/.test(x), x);
  assert.ok(!a.slice(a.indexOf('--allowedTools')).some(x => x === 'Bash' || x.startsWith('Bash(')));
});

test('agentArgs: built-in tool set restricted to Read,Edit,Write and Bash denied', () => {
  const a = agentArgs({ role: 'writer', runDir: '/b/r', bank: '/b', prompt: 'p' });
  assert.equal(a[a.indexOf('--tools') + 1], 'Read,Edit,Write');
  assert.equal(a[a.indexOf('--disallowedTools') + 1], 'Bash');
});

test('runAgent: happy path runs claude in runDir with BANK_BG=1', async () => {
  const s = stub();
  const r = await go(s, {});
  assert.deepEqual(r, { ok: true, code: 0, costUsd: 0.02 });
  const [c] = seen(s);
  assert.equal(c.cwd, s.runDir);
  assert.equal(c.bg, '1');
});

test('runAgent: non-zero exit is not ok', async () => {
  const s = stub();
  const r = await go(s, { STUB_EXIT: '1' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 1);
});

test('runAgent: timeout kills the child', async () => {
  const s = stub();
  const r = await go(s, { STUB_SLEEP: '30000' }, { timeoutMs: 5000 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'timeout');
  for (let i = 0; i < 40 && alive(seen(s)[0].pid); i++) await new Promise(res => setTimeout(res, 50));
  assert.equal(alive(seen(s)[0].pid), false);
});

test('runAgent: a JSON result with is_error is not ok (budget stop)', async () => {
  const s = stub();
  const r = await go(s, { STUB_OUT: '{"is_error":true,"subtype":"error_max_budget_usd","total_cost_usd":0.5}' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 0);
  assert.equal(r.costUsd, 0.5);
  assert.match(r.error, /error_max_budget_usd/);
});

test('runAgent: a non-success subtype is not ok', async () => {
  const s = stub();
  const r = await go(s, { STUB_OUT: '{"subtype":"error_during_execution"}' });
  assert.equal(r.ok, false);
});

test('runAgent: non-zero exit carries the last 500 chars of stderr in error', async () => {
  const s = stub();
  const r = await go(s, { STUB_EXIT: '1', STUB_ERR: 'x'.repeat(600) + 'BOOM' });
  assert.equal(r.ok, false);
  assert.ok(r.error.endsWith('BOOM'));
  assert.ok(r.error.length <= 500);
});

test('runAgent: timeout kills grandchildren too', async () => {
  const s = stub();
  const r = await go(s, { STUB_SLEEP: '30000', STUB_GRANDCHILD: '1' }, { timeoutMs: 4000 }); // generous: the stub must have spawned its grandchild before the kill, even on a loaded machine
  assert.equal(r.error, 'timeout');
  const gc = readFileSync(s.log, 'utf8').trim().split('\n').map(l => JSON.parse(l)).find(x => x.grandchild).grandchild;
  for (let i = 0; i < 40 && alive(gc); i++) await new Promise(res => setTimeout(res, 50));
  assert.equal(alive(gc), false);
});

test('agentArgs: reads adds one exact-file Read per transcript; batchTranscripts takes them from the batch stubs only', () => {
  const a = agentArgs({ role: 'extractor', runDir: '/b/.cache/curate/r', bank: '/b', prompt: 'p', reads: ['/t/one.jsonl'] });
  assert.ok(a.includes('Read(//t/one.jsonl)'), a.join(' '));
  const d = tmp(), runDir = join(d, 'run'), bank = join(d, 'bank');
  mkdirSync(runDir); mkdirSync(join(bank, 'work/p/log'), { recursive: true });
  const stubs = ['s1.md', 's2.md', 's3.md', 's4.md'];
  stubs.forEach((f, i) => writeFileSync(join(bank, 'work/p/log', f), `session: x\ntranscript: ${['/t/1.jsonl', '?', 'opencode session export z', '/t/4.jsonl'][i]}\n`));
  writeFileSync(join(runDir, 'units.json'), JSON.stringify({ batch: 2, units: stubs.map((f, i) => ({ log: `l${i}.md`, stub: f })) }));
  assert.deepEqual(batchTranscripts({ runDir, bank, project: 'p', k: 1 }), ['/t/1.jsonl']);
  assert.deepEqual(batchTranscripts({ runDir, bank, project: 'p', k: 2 }), ['/t/4.jsonl']);
  assert.deepEqual(batchTranscripts({ runDir: join(d, 'none'), bank, project: 'p', k: 1 }), []);
});

test('runAgent: claude missing from PATH resolves ok false with an error, never throws', async () => {
  const s = stub();
  const empty = join(tmp(), 'empty'); mkdirSync(empty);
  const r = await withEnv({ PATH: empty }, () => runAgent({ role: 'extractor', runDir: s.runDir, bank: '/b', prompt: 'p' }));
  assert.equal(r.ok, false);
  assert.equal(r.code, null);
  assert.match(r.error, /ENOENT/);
});
