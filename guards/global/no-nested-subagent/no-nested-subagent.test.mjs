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
const check = async e => (/** @type {(ev: unknown, ctx?: { state: { dir: string } }) => { fire: boolean }} */ ((await import('./check.mjs')).default))(e, { state: { dir: '' } });

test('fixtures pass', async () => {
  const r = await runFixtures({ id: 'no-nested-subagent', scope: 'global', dir: HERE, fm: { event: 'before-tool', effect: 'block' } });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('fires only for an Agent call with an agent_id and no top_level_worker marker', async () => {
  assert.equal((await check({ tool_name: 'Agent', agent_id: 'a1' })).fire, true);
  assert.equal((await check({ tool_name: 'Agent', agent_id: 'a1', top_level_worker: true })).fire, false);
  assert.equal((await check({ tool_name: 'Agent' })).fire, false);
  assert.equal((await check({ tool_name: 'Agent', agent_id: '' })).fire, false);
  assert.equal((await check({ tool_name: 'Bash', agent_id: 'a1' })).fire, false);
});

test('fails open on a malformed event', async () => {
  for (const e of [null, undefined, {}, 'x', 7]) assert.equal((await check(e)).fire, false);
});
