import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp } from '../../bin/testkit.mjs';

const SCRIPT = new URL('./note-size-measure.mjs', import.meta.url).pathname;
const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { encoding: 'utf8' });

function makeBank() {
  const bank = tmp('nsm-');
  const writeNote = (scope, name, body) => {
    const dir = path.join(bank, 'knowledge', scope);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  };
  writeNote('proj', 'overview.md', '---\nsource: test\ncreated: 2026-01-01\nsummary: overview\n---\n# Overview\n');
  writeNote('proj', 'small.md', '---\nsource: test\ncreated: 2026-01-01\nsummary: small\n---\n- fact 1\n');
  writeNote('proj', 'large.md', '---\nsource: test\ncreated: 2026-01-01\nsummary: large\n---\n' + 'x'.repeat(200) + '\n');
  writeNote('proj', 'old.md', '---\nsource: test\ncreated: 2026-01-01\nsummary: old\ninvalid_at: 2026-02-01\n---\n' + 'y'.repeat(300) + '\n');
  return bank;
}

test('note-size-measure: counts live regular notes, overviews, invalidated, and warn threshold', () => {
  const bank = makeBank();
  const r = run('--bank', bank, '--warn-chars', '100');
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.total, 4);
  assert.equal(o.unreadable, 0);
  assert.equal(o.invalidated, 1);
  assert.equal(o.live, 3);
  assert.equal(o.overviews, 1);
  assert.equal(o.regular, 2);
  assert.equal(o.warnChars, 100);
  assert.equal(o.overWarnChars, 1);
  assert.ok(o.chars.min < o.chars.max);
  assert.equal(o.lines.min, 6);
  assert.equal(o.lines.max, 6);
});

test('note-size-measure: empty bank returns null summaries', () => {
  const bank = tmp('nsm-empty-');
  const r = run('--bank', bank);
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.total, 0);
  assert.equal(o.regular, 0);
  assert.equal(o.overWarnChars, 0);
  assert.equal(o.chars, null);
  assert.equal(o.lines, null);
});

test('note-size-measure: bad args exit 1 with usage', () => {
  const r = run('--warn-chars', '0');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /usage:/);
});
