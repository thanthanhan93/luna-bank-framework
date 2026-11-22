import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkFields, decodeGeneration, genBlob, worktreeOf, render } from './agy-token-burn.mjs';

test('walkFields visits varint fields; length-delimited fields recurse without a callback', () => {
  const seen = [];
  walkFields(genBlob('gemini-4-hydrogen', 16814, 1526), (k, v) => seen.push([k, v]));
  // field 34 (model string) is wire 2: it recurses only, so only the usage varints appear
  assert.ok(seen.some(([k, v]) => k.endsWith('1') && v === 16814));
  assert.ok(seen.some(([k, v]) => k.endsWith('2') && v === 1526));
});

test('decodeGeneration reads model, request context and output from a gen blob', () => {
  const g = decodeGeneration(genBlob('gemini-4-neon', 134800, 3740));
  assert.equal(g.model, 'neon');
  assert.equal(g.context, 134800);
  assert.equal(g.output, 3740);
});

test('decodeGeneration tolerates multi-byte varints and unknown wire types end the walk', () => {
  // 1200 encodes as two varint bytes, nested one group deep; a wire-type-3 group byte
  // after it aborts the rest of the walk.
  const buf = Buffer.concat([genBlob('gemini-4-argon', 1, 1), Buffer.from([0x2a, 0x03, 0x08, 0xb0, 0x09]), Buffer.from([0x03, 0xff])]);
  const g = decodeGeneration(buf);
  assert.equal(g.context, 1200); // field 1 max: 1200 replaces the seeded 1
});

test('worktreeOf extracts the worktree name from trajectory metadata', () => {
  const blob = Buffer.from(`file:///Users/x/.worktrees/backlog-kanban-tab\x00repo`);
  assert.equal(worktreeOf(blob), 'backlog-kanban-tab');
  assert.equal(worktreeOf(Buffer.from('no worktree here')), '');
});

test('render ranks models by prompt and adds a TOTAL row', () => {
  const out = render({ dbs: 2, per: new Map([
    ['neon', { gens: 1, prompt: 10, output: 2, dbs: new Set(['a']) }],
    ['hydrogen', { gens: 3, prompt: 100, output: 9, dbs: new Set(['a', 'b']) }],
  ]) });
  const lines = out.split('\n');
  assert.match(lines[2], /^hydrogen/);
  assert.match(lines[3], /^neon/);
  assert.match(lines[4], /TOTAL/);
});
