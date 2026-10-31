import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { handoffName } from './handoff.mjs';

test('handoffName: Handoff: line inside this project handoff dir wins over the claim', () => {
  assert.equal(handoffName('p', 'work/p/handoff/mine.md', 'feat-a'), 'mine.md');
  assert.equal(handoffName('p', 'work/p/handoff/mine.md', ''), 'mine.md');
});

test('handoffName: a line outside the project handoff dir or malformed falls back to the claim branch', () => {
  assert.equal(handoffName('p', 'work/q/handoff/other.md', 'feat-a'), 'feat-a.md'); // other project
  assert.equal(handoffName('p', 'work/p/handoff/sub/x.md', 'feat-a'), 'feat-a.md'); // nested name not matched
  assert.equal(handoffName('p', 'notes/x.md', 'feat-a'), 'feat-a.md');
  assert.equal(handoffName('p', '', 'feat/x'), 'feat/x.md'); // slash branch keeps its subdir
});

test('handoffName: no claim, dir: key or path trick removes nothing', () => {
  assert.equal(handoffName('p', '', ''), '');
  assert.equal(handoffName('p', '', 'dir:/repo'), '');
  assert.equal(handoffName('p', '', '../evil'), '');
  assert.equal(handoffName('p', '', 'a/../b'), '');
  assert.equal(handoffName('p', 'work/p/handoff/../x.md', ''), '');
});

test('handoffPath: <bank>/work/<p>/handoff/<name>', () => {
  const bank = tmp();
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { handoffPath } from ${JSON.stringify(new URL('./handoff.mjs', import.meta.url).href)}; console.log(handoffPath('p', 'feat/x.md'))`], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), join(bank, 'work/p/handoff/feat/x.md'));
});
