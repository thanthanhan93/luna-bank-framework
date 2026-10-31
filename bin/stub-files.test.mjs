import test from 'node:test';
import assert from 'node:assert/strict';
import { renderFiles, FILES_CAP } from './stub-files.mjs';

const snip = (s, n) => s.slice(0, n);
const mod = (path, t = 1, L = 1) => ({ path, t, L, sub: false });

test('renders modified with intent and read sections', () => {
  const out = renderFiles([{ path: '/a.ts', t: 2, L: 41, sub: false, intent: 'fix parser' }], ['/b.ts'], snip);
  assert.equal(out, 'files modified:\n- /a.ts t2 L41 | intent: fix parser\nfiles read:\n- /b.ts\n');
});

test('sub entry renders without t/L', () => {
  const out = renderFiles([{ path: '/s.ts', t: null, L: null, sub: true }], [], snip);
  assert.equal(out, 'files modified:\n- /s.ts (sub)\n');
});

test('empty inputs render nothing; empty list omits its heading', () => {
  assert.equal(renderFiles([], [], snip), '');
  assert.equal(renderFiles([], ['/b.ts'], snip), 'files read:\n- /b.ts\n');
});

test('30 distinct reads: first 8, omitted marker, last 7', () => {
  const read = Array.from({ length: 30 }, (_, i) => `/r${i}.ts`);
  const lines = renderFiles([], read, snip).trimEnd().split('\n');
  assert.equal(lines.length, 1 + 8 + 1 + 7);
  assert.equal(lines[1], '- /r0.ts');
  assert.equal(lines[8], '- /r7.ts');
  assert.equal(lines[9], '- (+15 omitted)');
  assert.equal(lines[10], '- /r23.ts');
  assert.equal(lines[16], '- /r29.ts');
});

test('reads alone have no separate byte cap: 15 long entries all render under FILES_CAP', () => {
  const read = Array.from({ length: 15 }, (_, i) => `/${'x'.repeat(190)}${i}`);
  const out = renderFiles([], read, snip);
  assert.ok(Buffer.byteLength(out) > 1024 && Buffer.byteLength(out) <= FILES_CAP);
  assert.doesNotMatch(out, /omitted/);
});

test('200 modified entries stay within FILES_CAP, keep first and last', () => {
  const mods = Array.from({ length: 200 }, (_, i) => mod(`/${String(i).padStart(3, '0')}${'p'.repeat(76)}`, i, i));
  const out = renderFiles(mods, ['/b.ts'], snip);
  assert.ok(Buffer.byteLength(out) <= FILES_CAP);
  assert.ok(out.includes(mods[0].path));
  assert.ok(out.includes(mods[199].path));
  assert.match(out, /\(\+\d+ omitted\)/);
  assert.ok(out.includes('files read:\n- /b.ts\n'));
});

test('modified and read together never exceed FILES_CAP', () => {
  const mods = Array.from({ length: 200 }, (_, i) => mod(`/m${i}${'p'.repeat(100)}`));
  const read = Array.from({ length: 40 }, (_, i) => `/r${i}${'q'.repeat(100)}`);
  assert.ok(Buffer.byteLength(renderFiles(mods, read, snip)) <= FILES_CAP);
});

test('modified entries take priority: all listed, reads only get the remaining budget under FILES_CAP', () => {
  const mods = Array.from({ length: 35 }, (_, i) => mod(`/m${String(i).padStart(2, '0')}${'p'.repeat(90)}`));
  const read = Array.from({ length: 40 }, (_, i) => `/r${i}${'q'.repeat(100)}`);
  const out = renderFiles(mods, read, snip);
  assert.ok(Buffer.byteLength(out) <= FILES_CAP);
  for (const m of mods) assert.ok(out.includes(m.path + ' t1 L1\n'), m.path);
  assert.doesNotMatch(out.split('files read:')[0], /omitted/);
  assert.match(out.split('files read:')[1], /\(\+\d+ omitted\)/);
});

test('duplicate read paths collapse to one line', () => {
  assert.equal(renderFiles([], ['/b.ts', '/c.ts', '/b.ts'], snip), 'files read:\n- /b.ts\n- /c.ts\n');
});

test('path longer than 200 chars is clipped by snip', () => {
  const out = renderFiles([mod('/' + 'a'.repeat(300))], [], snip);
  assert.equal(out.split('\n')[1], `- ${'/' + 'a'.repeat(199)} t1 L1`);
});
