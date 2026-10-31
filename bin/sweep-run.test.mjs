import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, utimesSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const SWEEP = join(dirname(fileURLToPath(import.meta.url)), 'sweep.mjs');
const H = 3600 * 1000, MIN = 60 * 1000;

// tmp HOME + bank + git repo `r`; sweep runs in a child (logStub chdirs, list() resolves from homedir()).
function env() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sweep-run-')));
  const home = join(root, 'home'), bank = join(root, 'bank'), repo = join(root, 'r');
  mkdirSync(home); mkdirSync(join(bank, 'work'), { recursive: true }); mkdirSync(repo);
  spawnSync('git', ['init', '-q'], { cwd: repo });
  const sweep = () => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import * as m from ${JSON.stringify(SWEEP)}; console.log(JSON.stringify(m.sweep()));`], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const line = r.stdout.trim().split('\n').pop();
    assert.ok(line, `no output: ${r.stderr}`);
    return JSON.parse(line);
  };
  // transcript with a user turn and an assistant reply; last record `lastAgoMs` ago; file mtime `mtimeAgoMs` ago
  const transcript = (sid, { cwd = repo, lastAgoMs = 3 * H, mtimeAgoMs = 2 * H, user = true, trailer = '' } = {}) => {
    const dir = join(home, '.claude', 'projects', 'p'); mkdirSync(dir, { recursive: true });
    const ts = ms => new Date(Date.now() - ms).toISOString();
    const lines = [];
    if (user) lines.push({ type: 'user', timestamp: ts(lastAgoMs + 60000), sessionId: sid, cwd, message: { role: 'user', content: 'please fix the thing' } });
    else lines.push({ type: 'system', timestamp: ts(lastAgoMs + 60000), sessionId: sid, cwd, content: 'nothing' });
    lines.push({ type: 'assistant', timestamp: ts(lastAgoMs), sessionId: sid, cwd, message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'done' }] } });
    const p = join(dir, `${sid}.jsonl`);
    writeFileSync(p, lines.map(l => JSON.stringify(l)).join('\n') + '\n' + trailer);
    const at = new Date(Date.now() - mtimeAgoMs); utimesSync(p, at, at);
    return { path: p, lastTs: Date.now() - lastAgoMs };
  };
  const logDir = join(bank, 'work', 'r', 'log');
  const stubs = () => existsSync(logDir) ? readdirSync(logDir).filter(f => f.includes('-stub-')) : [];
  return { root, home, bank, repo, sweep, transcript, logDir, stubs };
}

const SID = 'aaaa1111-0000-4000-8000-000000000001';

test('idle session without a record gets a stub', () => {
  const e = env(); const t = e.transcript(SID);
  assert.deepEqual(e.sweep(), { scanned: 1, wrote: 1, skipped: 0 });
  assert.equal(e.stubs().length, 1);
  const text = readFileSync(join(e.logDir, e.stubs()[0]), 'utf8');
  const m = /^closed: (.+)$/m.exec(text);
  assert.ok(m, text);
  assert.ok(Math.abs(Date.parse(m[1]) - t.lastTs) < 2000);
});

test('live session (mtime 5 min ago) is left alone', () => {
  const e = env(); e.transcript(SID, { lastAgoMs: 10 * MIN, mtimeAgoMs: 5 * MIN });
  const r = e.sweep();
  assert.equal(r.wrote, 0);
  assert.equal(e.stubs().length, 0);
});

test('already closed record is not rewritten', () => {
  const e = env();
  // trailing timestamp-less line: file mtime is 30 min after the last record
  e.transcript(SID, { lastAgoMs: 3 * H, mtimeAgoMs: 3 * H - 30 * MIN, trailer: JSON.stringify({ type: 'cost-state', total: 1 }) + '\n' });
  assert.equal(e.sweep().wrote, 1);
  const f = join(e.logDir, e.stubs()[0]), before = readFileSync(f);
  const r = e.sweep();
  assert.equal(r.wrote, 0);
  assert.deepEqual(readFileSync(f), before);
});

test('no-user-text session is ledgered once', () => {
  const e = env(); e.transcript(SID, { user: false });
  assert.deepEqual(e.sweep(), { scanned: 1, wrote: 0, skipped: 1 });
  assert.match(readFileSync(join(e.bank, '.cache', 'sweep-seen'), 'utf8'), new RegExp(`^${SID} `, 'm'));
  assert.equal(e.sweep().scanned, 0);
});

test('cap: at most 20 sessions per run', () => {
  const e = env();
  for (let i = 0; i < 25; i++) e.transcript(`${String(i).padStart(2, '0')}aa1111-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`);
  const r = e.sweep();
  assert.equal(r.wrote + r.skipped, 20);
});

test('lock: fresh lock returns zeros, stale lock is replaced', () => {
  const e = env(); e.transcript(SID);
  const cache = join(e.bank, '.cache'), lock = join(cache, 'sweep.lock');
  mkdirSync(cache, { recursive: true }); writeFileSync(lock, '');
  assert.deepEqual(e.sweep(), { scanned: 0, wrote: 0, skipped: 0 });
  assert.equal(e.stubs().length, 0);
  const old = new Date(Date.now() - 20 * MIN); utimesSync(lock, old, old);
  assert.equal(e.sweep().wrote, 1);
  assert.equal(existsSync(lock), false);
});

test('dead cwd: removed worktree under a repo resolves to the repo project', () => {
  const e = env();
  const dead = join(e.repo, '.worktrees', 'gone'); mkdirSync(dead, { recursive: true }); rmSync(dead, { recursive: true });
  e.transcript(SID, { cwd: dead });
  assert.equal(e.sweep().wrote, 1);
  assert.equal(e.stubs().length, 1);
});

const BANK_CLI = join(dirname(fileURLToPath(import.meta.url)), 'bank.mjs');

test('log-sweep CLI: exit 0, empty stdout, writes stubs; --bg returns at once', async () => {
  const run = (e, args, bank = e.bank) => spawnSync(process.execPath, [BANK_CLI, 'log-sweep', ...args], { env: { ...process.env, HOME: e.home, MEMORY_BANK: bank }, encoding: 'utf8' });
  const e = env(); e.transcript(SID);
  const r = run(e, []);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(e.stubs().length, 1);

  const b = env(); b.transcript(SID);
  const rb = run(b, ['--bg']);
  assert.equal(rb.status, 0, rb.stderr);
  assert.equal(rb.stdout, '');
  for (let i = 0; i < 60 && !b.stubs().length; i++) await new Promise(r => setTimeout(r, 50));
  assert.equal(b.stubs().length, 1);

  const n = env();
  const rn = run(n, [], join(n.root, 'no-such-bank'));
  assert.equal(rn.status, 0, rn.stderr);
  assert.equal(rn.stdout, '');
});
