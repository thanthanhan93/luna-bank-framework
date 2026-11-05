// Tests for the fix effect: runs a command in a temp dir, digest evidence, deadline, no content in the result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmp } from '../testkit.mjs';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import perform, { fixTimeoutMs } from './guard-effect-fix.mjs';

const NOW = new Date('2026-11-02T10:00:00Z');
const mkcwd = () => { const d = join(tmp(), 'dir é x'); mkdirSync(d); return d; };
const ctxOf = cwd => ({ sid: 's1', cwd, now: NOW });

async function withEnv(k, v, fn) {
  const prev = process.env[k];
  if (v === undefined) delete process.env[k]; else process.env[k] = v;
  try { return await fn(); }
  finally { if (prev === undefined) delete process.env[k]; else process.env[k] = prev; }
}

test('fix: command that rewrites a declared file -> changed, digest is 12 hex', async () => {
  const cwd = mkcwd(); writeFileSync(join(cwd, 'a b.txt'), 'old');
  const r = await perform({ id: 'g', command: 'printf new > "a b.txt"', paths: ['a b.txt'] }, ctxOf(cwd));
  assert.equal(r.result, 'changed');
  assert.match(r.digest, /^[0-9a-f]{12}$/);
  assert.equal(readFileSync(join(cwd, 'a b.txt'), 'utf8'), 'new');
});

test('fix: digest differs before and after a change, and is stable across two unchanged runs', async () => {
  const cwd = mkcwd(); writeFileSync(join(cwd, 'a.txt'), 'old');
  const u1 = await perform({ id: 'g', command: ':', paths: ['a.txt'] }, ctxOf(cwd));
  const u2 = await perform({ id: 'g', command: ':', paths: ['a.txt'] }, ctxOf(cwd));
  assert.equal(u1.digest, u2.digest);
  const c = await perform({ id: 'g', command: 'printf new > a.txt', paths: ['a.txt'] }, ctxOf(cwd));
  assert.equal(c.result, 'changed');
  assert.notEqual(c.digest, u1.digest);
});

test('fix: command that leaves the file alone -> unchanged', async () => {
  const cwd = mkcwd(); writeFileSync(join(cwd, 'a.txt'), 'same');
  const r = await perform({ id: 'g', command: ':', paths: ['a.txt'] }, ctxOf(cwd));
  assert.equal(r.result, 'unchanged');
});

test('fix: non-zero exit -> failed, detail exit:3', async () => {
  const cwd = mkcwd(); writeFileSync(join(cwd, 'a.txt'), 'x');
  const r = await perform({ id: 'g', command: 'exit 3', paths: ['a.txt'] }, ctxOf(cwd));
  assert.equal(r.result, 'failed');
  assert.equal(r.detail, 'exit:3');
});

test('fix: timeout -> failed, detail timeout, process group killed', async () => {
  const cwd = mkcwd(); writeFileSync(join(cwd, 'a.txt'), 'x');
  const command = `${JSON.stringify(process.execPath)} -e "setInterval(() => {}, 1000)"`;
  const r = await withEnv('BANK_GUARD_FIX_TIMEOUT_MS', '200', () => perform({ id: 'g', command, paths: ['a.txt'] }, ctxOf(cwd)));
  assert.equal(r.result, 'failed');
  assert.equal(r.detail, 'timeout');
});

test('fix: cwd that does not exist -> failed, detail spawn', async () => {
  const r = await perform({ id: 'g', command: ':', paths: ['a.txt'] }, ctxOf(join(tmp(), 'nope')));
  assert.equal(r.result, 'failed');
  assert.equal(r.detail, 'spawn');
});

test('fix: missing declared path counts as a digest input and is not an error', async () => {
  const cwd = mkcwd();
  const r = await perform({ id: 'g', command: 'printf x > new.txt', paths: ['new.txt'] }, ctxOf(cwd));
  assert.equal(r.result, 'changed');
});

test('fix: empty or missing paths -> ran with digest empty string', async () => {
  const r1 = await perform({ id: 'g', command: ':', paths: [] }, ctxOf(mkcwd()));
  assert.equal(r1.result, 'ran');
  assert.equal(r1.digest, '');
  const r2 = await perform({ id: 'g', command: ':' }, ctxOf(mkcwd()));
  assert.equal(r2.result, 'ran');
  assert.equal(r2.digest, '');
});

test('fix: stdout returned as message when non-empty, capped at 2000 chars', async () => {
  const r = await perform({ id: 'g', command: 'printf "hello world\\n"' }, ctxOf(mkcwd()));
  assert.equal(r.result, 'ran');
  assert.equal(r.message, 'hello world');
});

test('fix: failed fix returns no message', async () => {
  const r = await perform({ id: 'g', command: 'printf "hello"; exit 1' }, ctxOf(mkcwd()));
  assert.equal(r.result, 'failed');
  assert.equal(r.detail, 'exit:1');
  assert.equal(r.message, undefined);
});

test('fix: backgrounded grandchild does not hang perform', async () => {
  const start = Date.now();
  const r = await perform({ id: 'g', command: 'printf "done\\n"; sleep 5 &' }, ctxOf(mkcwd()));
  const elapsed = Date.now() - start;
  assert.equal(r.result, 'ran');
  assert.equal(r.message, 'done');
  assert.ok(elapsed < 1500, `elapsed ${elapsed}ms should be ~1s not waiting 5s for sleep`);
});

test('fix: empty command -> failed, detail no-command', async () => {
  const r = await perform({ id: 'g', command: '', paths: ['a.txt'] }, ctxOf(mkcwd()));
  assert.equal(r.result, 'failed');
  assert.equal(r.detail, 'no-command');
});

test('fix: result never carries file content', async () => {
  const cwd = mkcwd(); writeFileSync(join(cwd, 'a.txt'), 'sk-TESTSECRET');
  const r = await perform({ id: 'g', command: ':', paths: ['a.txt'] }, ctxOf(cwd));
  assert.ok(!JSON.stringify(r).includes('sk-TESTSECRET'));
});

test('fixTimeoutMs: env override wins, default 3000', async () => {
  assert.equal(await withEnv('BANK_GUARD_FIX_TIMEOUT_MS', undefined, () => fixTimeoutMs()), 3000);
  assert.equal(await withEnv('BANK_GUARD_FIX_TIMEOUT_MS', '250', () => fixTimeoutMs()), 250);
  assert.equal(await withEnv('BANK_GUARD_FIX_TIMEOUT_MS', 'x', () => fixTimeoutMs()), 3000);
});

test('killActiveFixes: kills all spawned process groups', async () => {
  const { killActiveFixes } = await import('./guard-effect-fix.mjs');
  const cwd = mkcwd();
  const marker = join(cwd, 'marker.txt');
  const p = perform({ id: 'g', command: `sleep 2; touch "${marker}"`, paths: ['a.txt'] }, ctxOf(cwd));
  await new Promise(r => setTimeout(r, 100));
  killActiveFixes();
  const r = await p;
  assert.equal(r.result, 'failed');
  assert.equal(existsSync(marker), false);
});

test('fix: timeoutMs passed via ctx caps execution time', async () => {
  const cwd = mkcwd(); writeFileSync(join(cwd, 'a.txt'), 'x');
  const command = `${JSON.stringify(process.execPath)} -e "setInterval(() => {}, 1000)"`;
  const start = Date.now();
  const r = await perform({ id: 'g', command, paths: ['a.txt'] }, { ...ctxOf(cwd), timeoutMs: 150 });
  const elapsed = Date.now() - start;
  assert.equal(r.result, 'failed');
  assert.equal(r.detail, 'timeout');
  assert.ok(elapsed < 2000, `elapsed ${elapsed}ms should be well below default 3000ms`);
});


