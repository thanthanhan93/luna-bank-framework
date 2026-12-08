import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import check from './check.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const repoFW = resolve(HERE, '../../..');
const FW = process.env.BANK_FRAMEWORK || (existsSync(join(repoFW, 'bin/bank.mjs')) ? repoFW : join(homedir(), '.config/luna-bank/framework'));
const load = rel => import(pathToFileURL(join(FW, rel)).href);

const { tmp } = await load('bin/testkit.mjs');
const { parse } = await load('bin/infra/frontmatter.mjs');
const { guardProblems } = await load('bin/entity/guard-lint.mjs');
const { runFixtures, decide } = await load('bin/feature/guard/guard-check.mjs');

const editEv = (toolName, filePath, cwd = '/repos/alpha') => ({
  hook_event_name: 'PreToolUse',
  session_id: 's1',
  cwd,
  tool_name: toolName,
  tool_input: toolName === 'NotebookEdit' ? { notebook_path: filePath } : { file_path: filePath },
});

/** @param {Parameters<typeof check>[0]} ev */
const fires = async (ev) => {
  const res = await check(ev);
  return Boolean(res && res.fire);
};

test('GUARD.md passes guardProblems lint with zero errors and warnings', () => {
  const raw = readFileSync(join(HERE, 'GUARD.md'), 'utf8');
  const { fm, body } = parse(raw);
  assert.deepEqual(guardProblems('guards/global/session-project-edit', fm, body, true), { bad: [], warn: [] });
  assert.equal(fm.event, 'before-tool');
  assert.equal(fm.effect, 'block');
  assert.deepEqual(fm['match-tool'], ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
  assert.match(body, /bank project add <bank-project>/);
  assert.match(body, /bank project list/);
});

test('fixtures pass via runFixtures', async () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const r = await runFixtures({ id: 'session-project-edit', scope: 'global', dir: HERE, fm });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('check.mjs: blocks outside registered projects, allows registered, bank, bots, and unregistered', async () => {
  const bank = tmp();
  const home = tmp();
  const regDir = join(bank, '.cache', 'session-projects');
  mkdirSync(regDir, { recursive: true });
  writeFileSync(join(regDir, 'term_1.json'), JSON.stringify({
    key: 'term_1',
    projects: [{ name: 'alpha', path: '/repos/alpha' }],
  }));
  writeFileSync(join(regDir, 'sess_2.json'), JSON.stringify({
    key: 'sess_2',
    projects: [{ name: 'beta', path: '/repos/beta' }],
  }));

  const botMemTarget = join(bank, 'work', 'global', 'bots', 'dispatcher', 'memory');
  mkdirSync(botMemTarget, { recursive: true });
  mkdirSync(join(home, '.orca', 'bots', 'Dispatcher'), { recursive: true });
  symlinkSync(botMemTarget, join(home, '.orca', 'bots', 'Dispatcher', 'memory'));

  const prevHome = process.env.HOME;
  const prevBank = process.env.MEMORY_BANK;
  const prevTerm = process.env.ORCA_TERMINAL_HANDLE;
  const prevSess = process.env.ORCA_AGENT_SESSION_ID;
  try {
    process.env.HOME = home;
    process.env.MEMORY_BANK = bank;

    process.env.ORCA_TERMINAL_HANDLE = '';
    process.env.ORCA_AGENT_SESSION_ID = '';
    assert.equal(await fires(editEv('Edit', '/repos/other/x.mjs', '/repos/other')), false);

    process.env.ORCA_TERMINAL_HANDLE = 'term_1';
    process.env.ORCA_AGENT_SESSION_ID = 'sess_2';
    assert.equal(await fires(editEv('Edit', 'src/b.mjs', '/repos/beta')), false);
    assert.equal(await fires(editEv('Edit', '/repos/beta-extra/b.mjs', '/repos/beta-extra')), true);
    assert.equal(await fires(editEv('Edit', '/repos/alpha/a.mjs', '/repos/alpha')), true);
    assert.equal(await fires(editEv('Write', join(bank, 'rules/global/r.md'), bank)), false);
    assert.equal(await fires(editEv('Edit', join(homedir(), '.orca/bots/Dispatcher/memory/m.md'), '/')), false);
    assert.equal(await fires(editEv('Edit', join(homedir(), '.orca/bots/other/m.md'), '/')), false);

    process.env.ORCA_TERMINAL_HANDLE = 'term_1';
    process.env.ORCA_AGENT_SESSION_ID = '';
    assert.equal(await fires(editEv('Write', '/repos/alpha/a.mjs', '/repos/alpha')), false);
    assert.equal(await fires(editEv('MultiEdit', '/repos/other/x.mjs', '/repos/other')), false);
  } finally {
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevBank === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = prevBank;
    if (prevTerm === undefined) delete process.env.ORCA_TERMINAL_HANDLE; else process.env.ORCA_TERMINAL_HANDLE = prevTerm;
    if (prevSess === undefined) delete process.env.ORCA_AGENT_SESSION_ID; else process.env.ORCA_AGENT_SESSION_ID = prevSess;
  }
});

test('decide matches Edit, Write, MultiEdit, NotebookEdit and skips Read', async () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const guard = { id: 'session-project-edit', scope: 'global', dir: HERE, fm };
  const bank = tmp();
  const regDir = join(bank, '.cache', 'session-projects');
  mkdirSync(regDir, { recursive: true });
  writeFileSync(join(regDir, 'sess_d.json'), JSON.stringify({
    key: 'sess_d',
    projects: [{ name: 'alpha', path: '/repos/alpha' }],
  }));
  const env = { MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: '', ORCA_AGENT_SESSION_ID: 'sess_d' };

  for (const tool of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) {
    const r = await decide(guard, editEv(tool, '/repos/other/x.mjs', '/repos/other'), { env });
    assert.equal(r.fire, true, `expected ${tool} to block`);
  }
  const readRes = await decide(guard, editEv('Read', '/repos/other/x.mjs', '/repos/other'), { env });
  assert.equal(readRes.fire, false);
});

test('check.mjs: accepts keys with . and : and resolves new nested dir under symlinked project root', async () => {
  const bank = tmp();
  const regDir = join(bank, '.cache', 'session-projects');
  mkdirSync(regDir, { recursive: true });
  const root = tmp();
  const realProj = join(root, 'real-proj');
  const linkProj = join(root, 'link-proj');
  mkdirSync(realProj, { recursive: true });
  symlinkSync(realProj, linkProj);

  writeFileSync(join(regDir, 'sess:1.2.json'), JSON.stringify({
    key: 'sess:1.2',
    projects: [{ name: 'real-proj', path: realProj }],
  }));

  const prevBank = process.env.MEMORY_BANK;
  const prevTerm = process.env.ORCA_TERMINAL_HANDLE;
  const prevSess = process.env.ORCA_AGENT_SESSION_ID;
  try {
    process.env.MEMORY_BANK = bank;
    process.env.ORCA_TERMINAL_HANDLE = '';
    process.env.ORCA_AGENT_SESSION_ID = 'sess:1.2';

    assert.equal(await fires(editEv('Edit', '/repos/outside/x.mjs', '/repos/outside')), true);
    assert.equal(await fires(editEv('Write', join(linkProj, 'new-dir', 'sub', 'file.mjs'), linkProj)), false);
  } finally {
    if (prevBank === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = prevBank;
    if (prevTerm === undefined) delete process.env.ORCA_TERMINAL_HANDLE; else process.env.ORCA_TERMINAL_HANDLE = prevTerm;
    if (prevSess === undefined) delete process.env.ORCA_AGENT_SESSION_ID; else process.env.ORCA_AGENT_SESSION_ID = prevSess;
  }
});

test('check.mjs: allows bot memory symlink into temporary bank and blocks symlink resolving outside bank', async () => {
  const bank = tmp();
  const home = tmp();
  const outside = tmp();
  const regDir = join(bank, '.cache', 'session-projects');
  mkdirSync(regDir, { recursive: true });
  writeFileSync(join(regDir, 'sess_bot.json'), JSON.stringify({
    key: 'sess_bot',
    projects: [{ name: 'alpha', path: '/repos/alpha' }],
  }));

  const inBankTarget = join(bank, 'work', 'global', 'bots', 'dispatcher', 'memory');
  mkdirSync(inBankTarget, { recursive: true });
  mkdirSync(join(home, '.orca', 'bots', 'Dispatcher'), { recursive: true });
  symlinkSync(inBankTarget, join(home, '.orca', 'bots', 'Dispatcher', 'memory'));

  mkdirSync(join(home, '.orca', 'bots', 'Escape'), { recursive: true });
  symlinkSync(outside, join(home, '.orca', 'bots', 'Escape', 'memory'));

  const prevHome = process.env.HOME;
  const prevBank = process.env.MEMORY_BANK;
  const prevTerm = process.env.ORCA_TERMINAL_HANDLE;
  const prevSess = process.env.ORCA_AGENT_SESSION_ID;
  try {
    process.env.HOME = home;
    process.env.MEMORY_BANK = bank;
    process.env.ORCA_TERMINAL_HANDLE = '';
    process.env.ORCA_AGENT_SESSION_ID = 'sess_bot';

    assert.equal(await fires(editEv('Edit', join(homedir(), '.orca/bots/Dispatcher/memory/m.md'), '/')), false);
    assert.equal(await fires(editEv('Edit', join(homedir(), '.orca/bots/Escape/memory/m.md'), '/')), true);
  } finally {
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevBank === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = prevBank;
    if (prevTerm === undefined) delete process.env.ORCA_TERMINAL_HANDLE; else process.env.ORCA_TERMINAL_HANDLE = prevTerm;
    if (prevSess === undefined) delete process.env.ORCA_AGENT_SESSION_ID; else process.env.ORCA_AGENT_SESSION_ID = prevSess;
  }
});

test('check.mjs: two distinct ORCA_AGENT_SESSION_IDs sharing ORCA_TERMINAL_HANDLE are treated as two registrations', async () => {
  const bank = tmp();
  const regDir = join(bank, '.cache', 'session-projects');
  mkdirSync(regDir, { recursive: true });
  writeFileSync(join(regDir, 'sess_a.json'), JSON.stringify({
    key: 'sess_a',
    projects: [{ name: 'alpha', path: '/repos/alpha' }],
  }));
  writeFileSync(join(regDir, 'sess_b.json'), JSON.stringify({
    key: 'sess_b',
    projects: [{ name: 'beta', path: '/repos/beta' }],
  }));

  const prevBank = process.env.MEMORY_BANK;
  const prevTerm = process.env.ORCA_TERMINAL_HANDLE;
  const prevSess = process.env.ORCA_AGENT_SESSION_ID;
  try {
    process.env.MEMORY_BANK = bank;
    process.env.ORCA_TERMINAL_HANDLE = 'term_shared';

    process.env.ORCA_AGENT_SESSION_ID = 'sess_a';
    assert.equal(await fires(editEv('Edit', '/repos/alpha/a.mjs', '/repos/alpha')), false);
    assert.equal(await fires(editEv('Edit', '/repos/beta/b.mjs', '/repos/beta')), true);

    process.env.ORCA_AGENT_SESSION_ID = 'sess_b';
    assert.equal(await fires(editEv('Edit', '/repos/beta/b.mjs', '/repos/beta')), false);
    assert.equal(await fires(editEv('Edit', '/repos/alpha/a.mjs', '/repos/alpha')), true);
  } finally {
    if (prevBank === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = prevBank;
    if (prevTerm === undefined) delete process.env.ORCA_TERMINAL_HANDLE; else process.env.ORCA_TERMINAL_HANDLE = prevTerm;
    if (prevSess === undefined) delete process.env.ORCA_AGENT_SESSION_ID; else process.env.ORCA_AGENT_SESSION_ID = prevSess;
  }
});
