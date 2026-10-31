import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, chmodSync, mkdirSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { tmp } from './testkit.mjs';
import { agentArgs, runAgent } from './curate-bg-agent.mjs';

// stub `claude`: node script first on PATH; logs argv/cwd/BANK_BG/pid to STUB_LOG, prints cost JSON.
const stub = () => {
  const d = tmp(), bin = join(d, 'bin'), log = join(d, 'stub.log'), runDir = join(d, 'run');
  mkdirSync(bin); mkdirSync(runDir);
  const f = join(bin, 'claude');
  writeFileSync(f, `#!/usr/bin/env node
require('node:fs').appendFileSync(process.env.STUB_LOG, JSON.stringify({argv: process.argv.slice(2), cwd: process.cwd(), bg: process.env.BANK_BG, pid: process.pid}) + '\\n');
const ms = Number(process.env.STUB_SLEEP || 0);
setTimeout(() => { console.log('{"total_cost_usd":0.02}'); process.exit(Number(process.env.STUB_EXIT || 0)); }, ms);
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
const seen = s => readFileSync(s.log, 'utf8').trim().split('\n').map(l => JSON.parse(l));

test('agentArgs: agent, model, budget and path-scoped tools without Bash', () => {
  const a = agentArgs({ role: 'extractor', runDir: '/b/.cache/curate/r', bank: '/b', prompt: 'p' });
  assert.equal(a[a.indexOf('--agent') + 1], 'curate-extractor');
  assert.equal(a[a.indexOf('--model') + 1], 'haiku');
  assert.ok(a.includes('--max-budget-usd'));
  assert.equal(a[a.indexOf('-p') + 1], 'p');
  const tools = a.filter(x => /^(Read|Edit|Write)\(/.test(x));
  assert.ok(tools.some(x => x.startsWith('Read(') && x.endsWith('/.pi/agent/sessions/**)')), 'pi sessions Read');
  assert.ok(tools.some(x => x.startsWith('Read(') && x.endsWith('/.claude/projects/**)')), 'claude projects Read');
  assert.ok(tools.some(x => x.startsWith('Read(//b/**)')), 'bank Read');
  const w = tools.filter(x => !x.startsWith('Read('));
  assert.equal(w.length, 2);
  for (const x of w) assert.ok(/^(Edit|Write)\(\/\/b\/\.cache\/curate\/r\/\*\*\)$/.test(x), x);
  assert.ok(!a.some(x => x === 'Bash' || x.startsWith('Bash(')));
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
  const r = await go(s, { STUB_SLEEP: '30000' }, { timeoutMs: 1500 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'timeout');
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; i < 40 && alive(seen(s)[0].pid); i++) await new Promise(res => setTimeout(res, 50));
  assert.equal(alive(seen(s)[0].pid), false);
});
