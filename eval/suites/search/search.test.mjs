import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmp } from '../../../bin/testkit.mjs';

const SEARCH_MJS = new URL('./search.mjs', import.meta.url).pathname;

test('--old --new --json <file> writes -old and -new suffixed files without overwriting', () => {
  const dir = tmp('search-ab-json-');
  const bank = join(dir, 'bank');
  mkdirSync(join(bank, 'knowledge', 'demo'), { recursive: true });
  writeFileSync(join(bank, 'knowledge', 'demo', 'note.md'), '# Demo\nhello world\n');
  const qfile = join(dir, 'queries.jsonl');
  writeFileSync(qfile, JSON.stringify({ q: 'hello', expected: ['knowledge/demo/note.md'], lang: 'en', kind: 'recall' }) + '\n');
  const outJson = join(dir, 'out.json');

  const r = spawnSync('node', [SEARCH_MJS, '--old', '--new', '--bank', bank, '--json', outJson, qfile], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);

  const oldPath = join(dir, 'out-old.json');
  const newPath = join(dir, 'out-new.json');
  assert.equal(existsSync(oldPath), true, `expected ${oldPath} to exist`);
  assert.equal(existsSync(newPath), true, `expected ${newPath} to exist`);
  assert.equal(existsSync(outJson), false, `expected ${outJson} not to be overwritten/used directly`);
  assert.ok(JSON.parse(readFileSync(oldPath, 'utf8')).summary);
  assert.ok(JSON.parse(readFileSync(newPath, 'utf8')).summary);
});
