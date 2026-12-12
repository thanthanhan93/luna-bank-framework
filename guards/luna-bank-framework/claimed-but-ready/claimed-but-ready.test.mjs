import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const repoFW = resolve(HERE, '../../..');
const FW = process.env.BANK_FRAMEWORK || (existsSync(join(repoFW, 'bin/bank.mjs')) ? repoFW : join(homedir(), '.config/luna-bank/framework'));
const { runFixtures } = await import(pathToFileURL(join(FW, 'bin/feature/guard/guard-check.mjs')).href);

test('fixtures pass', async () => {
  const r = await runFixtures({ id: 'claimed-but-ready', scope: 'luna-bank-framework', dir: HERE, fm: { event: 'prompt-submit', effect: 'inject' } });
  assert.deepEqual(r, { pass: true, failed: [] });
});
