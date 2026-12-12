import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir, tmpdir } from 'node:os';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const repoFW = resolve(HERE, '../../..');
const FW = process.env.BANK_FRAMEWORK || (existsSync(join(repoFW, 'bin/bank.mjs')) ? repoFW : join(homedir(), '.config/luna-bank/framework'));
const { runFixtures } = await import(pathToFileURL(join(FW, 'bin/feature/guard/guard-check.mjs')).href);

test('fixtures pass', async () => {
  const r = await runFixtures({ id: 'claimed-but-ready', scope: 'luna-bank-framework', dir: HERE, fm: { event: 'prompt-submit', effect: 'inject' } });
  assert.deepEqual(r, { pass: true, failed: [] });
});

const tempBank = (status, claim, project = 'luna-bank-framework') => {
  const bank = mkdtempSync(join(tmpdir(), 'cbr-bank-'));
  const backlog = join(bank, 'work', project, 'backlog');
  mkdirSync(backlog, { recursive: true });
  writeFileSync(join(backlog, 'P-1.md'), status === null ? '---\ntitle: t\n---\nbody\n' : `---\nstatus: ${status}\n---\nbody\n`);
  if (claim) writeFileSync(join(backlog, 'P-1.claim'), 'x');
  const stateDir = join(bank, '.cache', 'guard-state', 'luna-bank-framework', 'claimed-but-ready');
  mkdirSync(stateDir, { recursive: true });
  return { bank, stateDir };
};

const runCheck = async (stateDir) => {
  const saved = process.env.BANK_CLAIMED_READY_ROWS;
  delete process.env.BANK_CLAIMED_READY_ROWS;
  try {
    const check = (await import(pathToFileURL(join(HERE, 'check.mjs')).href)).default;
    return await check({ hook_event_name: 'UserPromptSubmit' }, { state: { dir: stateDir } });
  } finally {
    if (saved !== undefined) process.env.BANK_CLAIMED_READY_ROWS = saved;
  }
};

test('fires for a claimed ready item found from the real state dir shape', async () => {
  const { bank, stateDir } = tempBank('ready', true);
  try {
    const r = await runCheck(stateDir);
    assert.equal(r.fire, true);
    assert.equal(r.detail, '1 claimed backlog item(s) still status ready');
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('stays silent for a claimed running item or an unclaimed ready item', async () => {
  for (const [status, claim] of [['running', true], ['ready', false]]) {
    const { bank, stateDir } = tempBank(status, claim);
    try {
      assert.deepEqual(await runCheck(stateDir), { fire: false });
    } finally { rmSync(bank, { recursive: true, force: true }); }
  }
});

test('stays silent for a claimed item with no status line', async () => {
  const { bank, stateDir } = tempBank(null, true);
  try {
    assert.deepEqual(await runCheck(stateDir), { fire: false });
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('stays silent for a claimed ready item in another project', async () => {
  const { bank, stateDir } = tempBank('ready', true, 'other-project');
  try {
    assert.deepEqual(await runCheck(stateDir), { fire: false });
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('BANK_CLAIMED_READY_ROWS fires only for rows with status ready', async () => {
  const saved = process.env.BANK_CLAIMED_READY_ROWS;
  process.env.BANK_CLAIMED_READY_ROWS = JSON.stringify([{ id: 'a' }, { id: 'b', status: 'running' }]);
  try {
    const check = (await import(pathToFileURL(join(HERE, 'check.mjs')).href)).default;
    assert.deepEqual(await check({ hook_event_name: 'UserPromptSubmit' }, { state: { dir: '' } }), { fire: false });
  } finally {
    if (saved === undefined) delete process.env.BANK_CLAIMED_READY_ROWS; else process.env.BANK_CLAIMED_READY_ROWS = saved;
  }
});
