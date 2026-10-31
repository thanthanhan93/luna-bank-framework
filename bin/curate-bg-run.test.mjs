import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, chmodSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, put, g, mkbank, LOG, KN } from './testkit.mjs';
import { runBg, BG_LATEST, BG_BATCH, BG_PARALLEL } from './curate-bg-run.mjs';
import { ROLES } from './curate-bg-agent.mjs';
import { RUN_STALE_MS, runState } from './curate-runs.mjs';

const ABS = new URL('./curate-bg-run.mjs', import.meta.url).pathname;

// stub `claude` (node script first on PATH). Logs {agent, prompt} per call to STUB_LOG, counts calls per agent in STUB_DIR.
// Modes by env: STUB_EXTRACTOR=bad|bad-once (invalid JSON), STUB_WRITER=exit|false|false-once (manifest `new` entry with no note file).
const STUB = `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
const a = process.argv.slice(2), prompt = a[a.indexOf('-p') + 1], agent = a[a.indexOf('--agent') + 1];
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ agent, prompt }) + '\\n');
const line = k => (prompt.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1];
const cf = path.join(process.env.STUB_DIR, 'count-' + agent);
const n = (fs.existsSync(cf) ? Number(fs.readFileSync(cf, 'utf8')) : 0) + 1;
fs.writeFileSync(cf, String(n));
const out = line('out');
fs.mkdirSync(path.dirname(out), { recursive: true });
if (agent === 'curate-extractor') {
  const k = Number(path.basename(out).match(/batch-(\\d+)/)[1]), R = JSON.parse(fs.readFileSync('units.json', 'utf8')), o = {};
  for (const u of R.units.slice((k - 1) * R.batch, k * R.batch)) o[u.log] = [];
  const m = process.env.STUB_EXTRACTOR;
  fs.writeFileSync(out, m === 'bad' || (m === 'bad-once' && n === 1) ? '{not json' : JSON.stringify(o));
} else if (agent === 'curate-writer') {
  const m = process.env.STUB_WRITER;
  if (m === 'exit') process.exit(1);
  fs.writeFileSync(out, m === 'false' || (m === 'false-once' && n === 1) ? JSON.stringify([{ target: 'demo/note-one', status: 'new', summary: 'adds note', claims: ['x'] }]) : '[]');
} else fs.writeFileSync(out, '[]');
console.log('{"total_cost_usd":0.01}');
`;

const fixture = ({ logs = 1 } = {}) => {
  const bank = mkbank(), d = tmp(), bin = join(d, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'claude'), STUB); chmodSync(join(bin, 'claude'), 0o755);
  for (let i = 0; i < logs; i++) put(bank, `work/demo/log/2026-01-01-010${i}-a.md`, LOG('sess-a' + i));
  put(bank, 'knowledge/demo/overview.md', KN('demo overview'));
  g(bank, 'add', '-A'); g(bank, 'commit', '-q', '-m', 'seed');
  const log = join(d, 'stub.log');
  const go = (env = {}) => {
    mkdirSync(join(bank, '.cache/curate/bg.lock'), { recursive: true }); // as the gate leaves it
    const r = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import(${JSON.stringify(ABS)}).then(m => m.runBg({ project: 'demo' })).then(c => { process.exitCode = c; })`],
    { env: { ...process.env, MEMORY_BANK: bank, PATH: bin + delimiter + process.env.PATH, STUB_LOG: log, STUB_DIR: d, ...env }, cwd: d, encoding: 'utf8' });
    const cache = join(bank, '.cache/curate'), runs = existsSync(cache) ? readdirSync(cache).filter(x => x !== 'bg.lock') : [];
    const runDir = runs.length ? join(cache, runs[0]) : null;
    return { r, bank, runDir, lockGone: !existsSync(join(cache, 'bg.lock')),
      status: runDir && JSON.parse(readFileSync(join(runDir, 'status.json'), 'utf8')),
      calls: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [] };
  };
  return { go, bank };
};

test('runBg: happy path ends ready with zero counts, bank untouched, lock released', () => {
  const { go } = fixture(), x = go();
  assert.equal(x.r.status, 0, x.r.stderr);
  assert.equal(x.status.state, 'ready');
  assert.deepEqual(x.status.counts, { drafts: 0, updates: 0, newNotes: 0 });
  assert.equal(x.status.costUsd, 0.03); // extractor + writer + drafter, 0.01 each
  const rows = readFileSync(join(x.runDir, 'agents.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(rows.map(r => r.role).sort(), ['drafter', 'extractor', 'writer']);
  for (const r of rows) { assert.equal(r.ok, true); assert.equal(r.model, 'haiku'); assert.equal(r.reportedUsd, 0.01); assert.equal(typeof r.ms, 'number'); }
  const dirty = g(x.bank, 'status', '--short').split('\n').filter(l => l && !l.includes('.cache'));
  assert.deepEqual(dirty, []);
  assert.ok(x.lockGone);
});

test('runBg: writer exit 1 -> failed write, lock released, units free', () => {
  const { go } = fixture(), x = go({ STUB_WRITER: 'exit' });
  assert.equal(x.r.status, 1);
  assert.equal(x.status.state, 'failed');
  assert.equal(x.status.step, 'write');
  assert.ok(x.lockGone);
  assert.equal(runState(x.runDir), 'failed');
  const w = readFileSync(join(x.runDir, 'agents.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).find(r => r.role === 'writer');
  assert.equal(w.ok, false, 'a failed call still leaves its row');
});

test('runBg: extractor invalid JSON twice -> failed validate after one respawn', () => {
  const { go } = fixture(), x = go({ STUB_EXTRACTOR: 'bad' });
  assert.equal(x.r.status, 1);
  assert.equal(x.status.state, 'failed');
  assert.equal(x.status.step, 'validate');
  assert.equal(x.calls.filter(c => c.agent === 'curate-extractor').length, 2);
  assert.equal(x.status.costUsd, 0.02); // failed after agent calls still carries cost
});

test('runBg: extractor invalid once -> one respawn with batch-1 error line, then ready', () => {
  const { go } = fixture(), x = go({ STUB_EXTRACTOR: 'bad-once' });
  assert.equal(x.r.status, 0, x.r.stderr);
  assert.equal(x.status.state, 'ready');
  const ex = x.calls.filter(c => c.agent === 'curate-extractor');
  assert.equal(ex.length, 2);
  assert.ok(!/^batch-1:/m.test(ex[0].prompt));
  assert.match(ex[1].prompt, /^batch-1: /m);
  assert.equal(x.status.costUsd, 0.04); // respawn call included: 2 extractor + writer + drafter
});

test('runBg: false receipt once -> one writer respawn carrying the verify error, then ready', () => {
  const { go } = fixture(), x = go({ STUB_WRITER: 'false-once' });
  assert.equal(x.r.status, 0, x.r.stderr);
  assert.equal(x.status.state, 'ready');
  const w = x.calls.filter(c => c.agent === 'curate-writer');
  assert.equal(w.length, 2);
  assert.ok(!/invented claim id/.test(w[0].prompt));
  assert.match(w[1].prompt, /invented claim id 'x'/);
  assert.equal(x.calls.filter(c => c.agent === 'curate-drafter').length, 1);
});

test('runBg: false receipt twice -> failed verify', () => {
  const { go } = fixture(), x = go({ STUB_WRITER: 'false' });
  assert.equal(x.r.status, 1);
  assert.equal(x.status.state, 'failed');
  assert.equal(x.status.step, 'verify');
  assert.equal(x.calls.filter(c => c.agent === 'curate-writer').length, 2);
  assert.ok(x.lockGone);
});

test('runBg: RUN_STALE_MS exceeds the worst-case run', () => {
  assert.ok(RUN_STALE_MS > ROLES.extractor.timeoutMs * Math.ceil(BG_LATEST / BG_BATCH / BG_PARALLEL) + ROLES.writer.timeoutMs + ROLES.drafter.timeoutMs);
  assert.deepEqual([BG_LATEST, BG_BATCH, BG_PARALLEL], [30, 3, 4]);
  assert.equal(typeof runBg, 'function');
});

test('runBg: no settled logs -> exit 0, no run dir, lock released', () => {
  const { go } = fixture({ logs: 0 }), x = go();
  assert.equal(x.r.status, 0, x.r.stderr);
  assert.equal(x.runDir, null);
  assert.ok(x.lockGone);
  assert.equal(x.calls.length, 0);
});

test('runBg: every call carries one of the three agents; writer prompt names stage=<run>/stage', () => {
  const { go } = fixture(), x = go();
  assert.deepEqual([...new Set(x.calls.map(c => c.agent))].sort(), ['curate-drafter', 'curate-extractor', 'curate-writer']);
  const w = x.calls.find(c => c.agent === 'curate-writer');
  assert.ok(w.prompt.split('\n').includes(`stage=${x.runDir}/stage`));
  assert.ok(w.prompt.split('\n').includes(`out=${x.runDir}/writer/manifest.json`));
});
