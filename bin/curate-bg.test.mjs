import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, chmodSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, put, g, mkbank, LOG, KN, SCRIPT } from './testkit.mjs';

// stub `claude` (node script first on PATH): every agent writes an empty valid result at out=, extractors one empty entry per unit.
const STUB = `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
const a = process.argv.slice(2), prompt = a[a.indexOf('-p') + 1], agent = a[a.indexOf('--agent') + 1];
const out = (prompt.match(/^out=(.*)$/m) || [])[1];
fs.mkdirSync(path.dirname(out), { recursive: true });
if (agent === 'curate-extractor') {
  const k = Number(path.basename(out).match(/batch-(\\d+)/)[1]), R = JSON.parse(fs.readFileSync('units.json', 'utf8')), o = {};
  for (const u of R.units.slice((k - 1) * R.batch, k * R.batch)) o[u.log] = [];
  fs.writeFileSync(out, JSON.stringify(o));
} else fs.writeFileSync(out, '[]');
console.log('{"total_cost_usd":0.01}');
`;

// Poll `cond` every stepMs until it holds or deadlineMs passes.
const until = async (cond, deadlineMs = 90000, stepMs = 100) => { for (const end = Date.now() + deadlineMs; Date.now() < end;) { if (cond()) return true; await new Promise(r => setTimeout(r, stepMs)); } return cond(); };

const fixture = ({ logs = 5 } = {}) => {
  const bank = mkbank(), d = tmp(), bin = join(d, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'claude'), STUB); chmodSync(join(bin, 'claude'), 0o755);
  for (let i = 0; i < logs; i++) put(bank, `work/demo/log/2026-01-01-010${i}-a.md`, LOG('sess-a' + i));
  put(bank, 'knowledge/demo/overview.md', KN('demo overview'));
  g(bank, 'add', '-A'); g(bank, 'commit', '-q', '-m', 'seed');
  const cache = join(bank, '.cache/curate');
  const bank_ = (args, env = {}) => {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [SCRIPT, 'curate', ...args], { env: { ...process.env, MEMORY_BANK: bank, PATH: bin + delimiter + process.env.PATH, ...env }, cwd: d, encoding: 'utf8' });
    return { r, ms: Date.now() - t0 };
  };
  const runs = () => existsSync(cache) ? readdirSync(cache).filter(x => x !== 'bg.lock') : [];
  const statusOf = () => { try { return JSON.parse(readFileSync(join(cache, runs()[0], 'status.json'), 'utf8')); } catch { return null; } };
  const settle = state => until(() => statusOf()?.state === state && !existsSync(join(cache, 'bg.lock')));
  return { bank, cache, run: bank_, runs, statusOf, settle };
};

test('curate --bg --quiet below threshold: silent exit 0, no run dir, no lock', () => {
  const f = fixture({ logs: 2 }), { r } = f.run(['--bg', '--quiet', '--project', 'demo']);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
  assert.deepEqual(f.runs(), []);
  assert.ok(!existsSync(join(f.cache, 'bg.lock')));
});

test('curate --bg manual below threshold: exit 1, stderr below-threshold', () => {
  const f = fixture({ logs: 2 }), { r } = f.run(['--bg', '--project', 'demo']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /below-threshold/);
});

test('curate --bg --quiet with 5 settled logs: returns fast, detached run reaches ready, lock released', async () => {
  const f = fixture(), { r, ms } = f.run(['--bg', '--quiet', '--project', 'demo']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(ms < 5000, `took ${ms} ms`);
  assert.ok(await f.settle('ready'), `status ${JSON.stringify(f.statusOf())}`);
});

test('curate --bg with a ready run: exit 1 waiting for review; --quiet silent exit 0', async () => {
  const f = fixture();
  f.run(['--bg', '--quiet', '--project', 'demo']);
  assert.ok(await f.settle('ready'));
  const m = f.run(['--bg', '--project', 'demo']);
  assert.equal(m.r.status, 1);
  assert.match(m.r.stderr, /waiting for review/);
  const q = f.run(['--bg', '--quiet', '--project', 'demo']);
  assert.equal(q.r.status, 0);
  assert.equal(q.r.stdout + q.r.stderr, '');
});

test('BANK_BG=1 curate --bg (no --bg-run): nested guard, exit 0, nothing created', () => {
  const f = fixture(), { r } = f.run(['--bg', '--project', 'demo'], { BANK_BG: '1' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, '');
  assert.deepEqual(f.runs(), []);
  assert.ok(!existsSync(join(f.cache, 'bg.lock')));
});

test('BANK_BG=1 curate --bg --bg-run --project p (detached child argv): reaches runBg, ready', () => {
  const f = fixture();
  mkdirSync(join(f.cache, 'bg.lock'), { recursive: true }); // as the gate leaves it
  writeFileSync(join(f.cache, 'bg.lock', 'owner'), 'tok-1');
  const { r } = f.run(['--bg', '--bg-run', '--project', 'demo'], { BANK_BG: '1', BANK_BG_LOCK: 'tok-1' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.statusOf()?.state, 'ready');
  assert.ok(!existsSync(join(f.cache, 'bg.lock')));
});

test('curate --bg --bg-run with a live lock held by another driver: exit 0, lock untouched, no run', () => {
  const f = fixture();
  mkdirSync(join(f.cache, 'bg.lock'), { recursive: true });
  writeFileSync(join(f.cache, 'bg.lock', 'owner'), 'someone-else');
  const { r } = f.run(['--bg', '--bg-run', '--project', 'demo'], { BANK_BG: '1', BANK_BG_LOCK: 'wrong-token' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(f.cache, 'bg.lock')), 'lock of another driver was released');
  assert.deepEqual(f.runs(), []);
  const none = f.run(['--bg', '--bg-run', '--project', 'demo'], { BANK_BG: '1' }); // no token at all
  assert.equal(none.r.status, 0);
  assert.ok(existsSync(join(f.cache, 'bg.lock')));
  assert.deepEqual(f.runs(), []);
});

test('curate --bg: the detached child appends its stderr to <cache>/bg.log', async () => {
  const f = fixture();
  f.run(['--bg', '--quiet', '--project', 'demo']);
  assert.ok(await f.settle('ready'));
  assert.ok(existsSync(join(f.cache, 'bg.log')), 'bg.log missing');
});

test('curate --bg after a recent failed run: manual exit 1 with cooldown text and no new run; --quiet silent', () => {
  const f = fixture(), rd = join(f.cache, '2026-01-01-000000');
  mkdirSync(rd, { recursive: true });
  writeFileSync(join(rd, 'status.json'), JSON.stringify({ state: 'failed', project: 'demo', step: 'extract', at: Date.now() - 36e5 }));
  const m = f.run(['--bg', '--project', 'demo']);
  assert.equal(m.r.status, 1);
  assert.match(m.r.stderr, /a recent run failed \(extract\); retry after \d\d:\d\d/);
  assert.deepEqual(f.runs(), ['2026-01-01-000000']);
  const q = f.run(['--bg', '--quiet', '--project', 'demo']);
  assert.equal(q.r.status, 0);
  assert.equal(q.r.stdout + q.r.stderr, '');
  assert.deepEqual(f.runs(), ['2026-01-01-000000']);
});

test('curate --bg --project without a value: exit 2 missing value, nothing created', () => {
  const f = fixture();
  for (const args of [['--bg', '--project'], ['--bg', '--project', '--quiet']]) {
    const { r } = f.run(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--project: missing value/);
  }
  assert.deepEqual(f.runs(), []);
});

test('curate --bg manual: every gate reason prints its own line (running, locked, no-claude)', () => {
  const f = fixture(), mk = (id, o) => { const d = join(f.cache, id); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'units.json'), JSON.stringify({ project: 'other', files: {} })); writeFileSync(join(d, 'status.json'), JSON.stringify({ project: 'other', at: Date.now(), ...o })); };
  mk('2026-01-01-000000-other', { state: 'running' });
  assert.match(f.run(['--bg', '--project', 'demo']).r.stderr, /running: a background run is in progress/);
  rmSync(join(f.cache, '2026-01-01-000000-other'), { recursive: true });
  mkdirSync(join(f.cache, 'bg.lock'));
  assert.match(f.run(['--bg', '--project', 'demo']).r.stderr, /locked: another background run holds the lock/);
  rmSync(join(f.cache, 'bg.lock'), { recursive: true });
  const noClaude = f.run(['--bg', '--project', 'demo'], { PATH: '/usr/bin:/bin' }).r; // node found by absolute path in run(); no claude on this PATH
  assert.match(noClaude.stderr, /no-claude: the claude CLI is not on PATH/);
});
