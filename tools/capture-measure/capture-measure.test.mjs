import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp } from '../../bin/testkit.mjs';

const SCRIPT = new URL('./capture-measure.mjs', import.meta.url).pathname;
const ts = '2026-01-01T00:00:00Z';
const asst = (id, content) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, content } });
const fixture = () => {
  const f = path.join(tmp('cm-'), 't.jsonl');
  fs.writeFileSync(f, [
    JSON.stringify({ type: 'user', timestamp: ts, message: { content: 'please fix the parser' } }),
    asst('m1', [{ type: 'text', text: 'Fixing the parser' }]),
    asst('m1', [{ type: 'tool_use', id: 'w1', name: 'Write', input: { file_path: '/repo/src/a.ts', content: 'x' } }]),
    asst('m2', [{ type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/repo/src/b.ts' } }]),
  ].join('\n') + '\n');
  return f;
};
const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { encoding: 'utf8' });

test('capture-measure: prints one JSON line with stub bytes, hook ms, section bytes', () => {
  const f = fixture();
  const r = run(f, '--runs', '1');
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.ok(o.bytes > 0);
  assert.ok(o.ms > 0);
  assert.ok(o.sections['files modified'] > 0);
  assert.ok(o.sections['files read'] > 0);
  assert.equal(o.transcriptBytes, fs.statSync(f).size);
});

test('capture-measure: --event PreCompact is accepted', () => {
  const r = run(fixture(), '--event', 'PreCompact', '--runs', '1');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(r.stdout).bytes > 0);
});

test('capture-measure: missing file arg exits 1 with usage', () => {
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /usage:/);
});

test('capture-measure: unreadable transcript or bad event exits 1 with usage', () => {
  assert.equal(run('/nonexistent/x.jsonl').status, 1);
  const r = run(fixture(), '--event', 'Bogus');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /usage:/);
});
