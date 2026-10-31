import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, chmodSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, put, g, mkbank, LOG, KN } from './testkit.mjs';
import { BG_LATEST, BG_BATCH, BG_PARALLEL, CLI_TIMEOUT_MS, blame } from './curate-bg-run.mjs';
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
  const REAL_BANK = new URL('./bank.mjs', import.meta.url).pathname;
// stand-in for bank.mjs: delegates to the real one except where WRAP_MODE breaks one subcommand.
const wrapper = d => {
  const f = join(d, 'wrap.mjs');
  writeFileSync(f, `import { spawnSync } from 'node:child_process';
const a = process.argv.slice(2), m = process.env.WRAP_MODE;
if (m === 'ctxfail' && a[0] === 'context') { console.error('boom ctx'); process.exit(1); }
if (m === 'ctxempty' && a[0] === 'context') process.exit(0);
if (m === 'prepfail' && a[1] === 'prep') { console.error('prep exploded'); process.exit(1); }
if (m === 'prepjunk' && a[1] === 'prep') { console.log('weird'); process.exit(0); }
if (m === 'prephang' && a[1] === 'prep') await new Promise(r => setTimeout(r, 60000));
if (m === 'verifythrow' && a[1] === 'verify') { console.log('verify failed'); process.exit(1); }
const r = spawnSync(process.execPath, [${JSON.stringify(REAL_BANK)}, ...a], { stdio: 'inherit' });
process.exit(r.status ?? 1);
`);
  return f;
};

const go = (env = {}) => {
    mkdirSync(join(bank, '.cache/curate/bg.lock'), { recursive: true }); // as the gate leaves it
    const r = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import(${JSON.stringify(ABS)}).then(m => m.runBg({ project: 'demo', bankJs: process.env.WRAP || undefined, cliTimeoutMs: process.env.WRAP_TO ? Number(process.env.WRAP_TO) : undefined })).then(c => { process.exitCode = c; })`],
    { env: { ...process.env, MEMORY_BANK: bank, PATH: bin + delimiter + process.env.PATH, STUB_LOG: log, STUB_DIR: d, WRAP: wrapper(d), ...env }, cwd: d, encoding: 'utf8' });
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
  const dirty = g(x.bank, 'status', '--short').split('\n').filter(l => l && !l.includes('.cache'));
  assert.deepEqual(dirty, []);
  assert.ok(x.lockGone);
});

test('runBg: writer exit 1 -> failed write, lock released, units free', () => {
  const { go } = fixture(), x = go({ STUB_WRITER: 'exit' });
  assert.equal(x.r.status, 1);
  assert.equal(x.status.state, 'failed');
  assert.equal(x.status.step, 'write');
  assert.match(x.status.error, /exit 1/);
  assert.ok(x.lockGone);
  assert.equal(runState(x.runDir), 'failed');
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

test('runBg: RUN_STALE_MS exceeds the worst-case run (every stage respawned once, real wave math)', () => {
  const t = r => ROLES[r].timeoutMs, waves = Math.ceil(BG_LATEST / BG_BATCH / BG_PARALLEL);
  const extract = t('extractor') * waves * 2;        // first pass + respawn of the failed batches
  const write = Math.max(t('writer'), t('drafter')) * 2; // writer and drafter run together; verify respawn
  const cli = 8 * CLI_TIMEOUT_MS;                    // prep, validate x2, grep, inputs, verify x2 and slack
  assert.ok(RUN_STALE_MS > extract + write + cli, `${RUN_STALE_MS} <= ${extract + write + cli}`);
  assert.deepEqual([BG_LATEST, BG_BATCH, BG_PARALLEL], [30, 3, 4]);
});

test('runBg: failed status carries the error message, and the step that was running', () => {
  const { go } = fixture(), x = go({ STUB_EXTRACTOR: 'bad' });
  assert.equal(x.status.step, 'validate');
  assert.equal(typeof x.status.error, 'string');
  assert.ok(x.status.error.length > 0 && x.status.error.length <= 300);
});

test('runBg: prep failure writes a prepfail run dir with failed status step prep, so the cooldown applies', () => {
  const { go } = fixture(), x = go({ WRAP_MODE: 'prepfail' });
  assert.equal(x.r.status, 1);
  assert.match(x.runDir, /-demo-prepfail$/);
  assert.equal(x.status.state, 'failed');
  assert.equal(x.status.step, 'prep');
  assert.equal(x.status.project, 'demo');
  assert.match(x.status.error, /prep exploded/);
  assert.equal(runState(x.runDir), 'failed');
  assert.ok(x.lockGone);
});

test('runBg: unparsed prep output with exit 0 is a prep failure', () => {
  const { go } = fixture(), x = go({ WRAP_MODE: 'prepjunk' });
  assert.equal(x.r.status, 1);
  assert.equal(x.status.step, 'prep');
  assert.match(x.status.error, /unparsed prep output: weird/);
});

test('runBg: a hanging CLI step times out and fails that step', () => {
  const { go } = fixture(), x = go({ WRAP_MODE: 'prephang', WRAP_TO: '800' });
  assert.equal(x.r.status, 1);
  assert.equal(x.status.step, 'prep');
  assert.match(x.status.error, /timeout/);
});

test('runBg: a failing or empty `context agent` fails the step before any agent call', () => {
  for (const mode of ['ctxfail', 'ctxempty']) {
    const { go } = fixture(), x = go({ WRAP_MODE: mode });
    assert.equal(x.r.status, 1, mode);
    assert.equal(x.status.state, 'failed', mode);
    assert.equal(x.status.step, 'extract', mode);
    assert.match(x.status.error, /context agent extractor failed/, mode);
    assert.equal(x.calls.length, 0, mode);
  }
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

test('blame: draft error lines go to the drafter, everything else to the writer, none or mixed to the right roles', () => {
  assert.deepEqual(blame([]), { writer: true, drafter: true });
  assert.deepEqual(blame(["false receipt: new note-one but knowledge/demo/note-one.md not written during run"]), { writer: true, drafter: false });
  assert.deepEqual(blame(['draft rules/p/r.md: quote missing', 'duplicate draft target rules/p/r.md', 'claim a:1:1 not in claims-lesson.json', 'drafts.json missing']), { writer: false, drafter: true });
  assert.deepEqual(blame(["claim id 'a:1:1' missing from writer manifest", 'draft rules/p/r.md: staged file missing']), { writer: true, drafter: true });
});
