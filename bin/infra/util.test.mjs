import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { one, readJson, writeJson, isUrlSource } from './util.mjs';
import { runFiles } from '../entity/run.mjs';

test('util: writeJson mkdirs and formats, readJson roundtrips, one collapses whitespace', () => {
  const d = tmp(), f = join(d, 'a', 'b.json');
  writeJson(f, { x: 1 });
  assert.ok(existsSync(f));
  assert.equal(readFileSync(f, 'utf8'), '{\n "x": 1\n}\n');
  assert.deepEqual(readJson(f), { x: 1 });
  assert.equal(one('  a   b\tc '), 'a b c');
});

test('isUrlSource: urls true, evidence false', () => {
  assert.equal(isUrlSource('https://a.b/c'), true);
  assert.equal(isUrlSource(' WWW.a.b'), true);
  assert.equal(isUrlSource('commit abc1234'), false);
  assert.equal(isUrlSource('bin/x.mjs:3'), false);
  assert.equal(isUrlSource(undefined), false);
});

test('writeJson: a reader polling during repeated writes never sees a partial file, and no temp file is left (G4)', async () => {
  const d = tmp(), f = runFiles(d).status, big = { pad: 'x'.repeat(4e6) };
  writeJson(f, big);
  const util = fileURLToPath(new URL('./util.mjs', import.meta.url));
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import { writeJson } from ${JSON.stringify(util)}; for (let i = 0; i < 60; i++) writeJson(${JSON.stringify(f)}, { pad: 'x'.repeat(4e6), i });`], { stdio: 'ignore' });
  let running = true, bad = 0, reads = 0;
  child.on('exit', () => { running = false; });
  while (running) {
    reads++;
    try { JSON.parse(readFileSync(f, 'utf8')); } catch { bad++; }
    await new Promise(r => setImmediate(r));
  }
  assert.ok(reads > 5, `reads ${reads}`);
  assert.equal(bad, 0, `${bad} of ${reads} reads saw a partial file`);
  assert.deepEqual(readdirSync(d), ['status.json']);
});
