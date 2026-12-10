import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { statStamp } from './stamp.mjs';

test('statStamp: same tree gives the same stamp; add, resize and remove change it', () => {
  const d = mkdtempSync(join(tmpdir(), 'stamp-'));
  try {
    mkdirSync(join(d, 'a'));
    writeFileSync(join(d, 'a', 'x.md'), 'one');
    const s0 = statStamp([d]);
    assert.equal(statStamp([d]), s0);
    writeFileSync(join(d, 'a', 'y.md'), 'two');
    const s1 = statStamp([d]);
    assert.notEqual(s1, s0);
    writeFileSync(join(d, 'a', 'y.md'), 'three');
    const s2 = statStamp([d]);
    assert.notEqual(s2, s1);
    rmSync(join(d, 'a', 'y.md'));
    assert.notEqual(statStamp([d]), s2);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('statStamp: a missing root is a stable stamp that changes once the root appears', () => {
  const d = mkdtempSync(join(tmpdir(), 'stamp-'));
  try {
    const missing = join(d, 'nope');
    const s0 = statStamp([missing]);
    assert.equal(statStamp([missing]), s0);
    mkdirSync(missing);
    assert.notEqual(statStamp([missing]), s0);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
