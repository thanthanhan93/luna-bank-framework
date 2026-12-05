import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const UI_DIR = join(REPO, 'bin/feature/ui');
const MAX_LINES = 600;

/** @param {string} dir @returns {string[]} */
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  if (e.isDirectory()) return walk(p);
  return e.name.endsWith('.mjs') || e.name.endsWith('.css') ? [p] : [];
});

test('every .mjs and .css under bin/feature/ui/ has <= 600 lines', () => {
  assert.ok(existsSync(UI_DIR), 'bin/feature/ui/ exists');
  const files = walk(UI_DIR);
  assert.ok(files.length > 0, 'at least one .mjs or .css file under bin/feature/ui/');
  const over = files
    .map((f) => ({ path: f.slice(REPO.length + 1), lines: readFileSync(f, 'utf8').split('\n').length }))
    .filter((x) => x.lines > MAX_LINES);
  assert.deepEqual(over, []);
});
