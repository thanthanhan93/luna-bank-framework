import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, tmp, mkbank, mkrepo, run, put } from '../../testkit.mjs';

const HEADER = [
  '# Pending Handoffs',
  'Show this file only when the user asks for pending handoffs; never load it at session startup.',
  'Read a listed log and remove its line right after; keep the log file.',
].join('\n');

/** @param {string} bank @param {string} proj */
const regPath = (bank, proj) => join(bank, 'work', proj, 'CURRENT_HANDOFF.md');

/** @param {string} bank @param {string} cwd @param {...string} args */
function spawnChild(bank, cwd, ...args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, 'handoff', ...args], {
      cwd,
      env: { ...process.env, MEMORY_BANK: bank },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stdout, stderr }));
  });
}

test('handoff add: creates CURRENT_HANDOFF.md with exact header on missing file', () => {
  const bank = mkbank(), repo = mkrepo('ho1');
  const r = run(bank, repo, 'handoff', 'add', 'work/ho1/log/2026-11-26-0700-a.md', 'finish tests');
  assert.equal(r.status, 0, r.stderr);
  const content = readFileSync(regPath(bank, 'ho1'), 'utf8');
  assert.equal(content, `${HEADER}\n- work/ho1/log/2026-11-26-0700-a.md - finish tests\n`);
});

test('handoff add: bare entry without focus and upsert same log path in place', () => {
  const bank = mkbank(), repo = mkrepo('ho2');
  const r1 = run(bank, repo, 'handoff', 'add', 'work/ho2/log/2026-11-26-0700-a.md');
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(readFileSync(regPath(bank, 'ho2'), 'utf8'), `${HEADER}\n- work/ho2/log/2026-11-26-0700-a.md\n`);

  const r2 = run(bank, repo, 'handoff', 'add', 'work/ho2/log/2026-11-26-0700-a.md', 'first focus');
  assert.equal(r2.status, 0, r2.stderr);
  const r3 = run(bank, repo, 'handoff', 'add', 'work/ho2/log/2026-11-26-0700-a.md', 'updated focus');
  assert.equal(r3.status, 0, r3.stderr);
  const content = readFileSync(regPath(bank, 'ho2'), 'utf8');
  assert.equal(content, `${HEADER}\n- work/ho2/log/2026-11-26-0700-a.md - updated focus\n`);
});

test('handoff add: preserves unrelated lines and updates matching line in place', () => {
  const bank = mkbank(), repo = mkrepo('ho3');
  put(bank, 'work/ho3/CURRENT_HANDOFF.md', [
    HEADER,
    '- work/ho3/log/2026-11-26-0600-first.md - keep me',
    '- work/ho3/log/2026-11-26-0700-mid.md - old focus',
    '- work/ho3/log/2026-11-26-0800-last.md',
    '',
  ].join('\n'));
  const r = run(bank, repo, 'handoff', 'add', 'work/ho3/log/2026-11-26-0700-mid.md', 'new focus');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(regPath(bank, 'ho3'), 'utf8'), [
    HEADER,
    '- work/ho3/log/2026-11-26-0600-first.md - keep me',
    '- work/ho3/log/2026-11-26-0700-mid.md - new focus',
    '- work/ho3/log/2026-11-26-0800-last.md',
    '',
  ].join('\n'));
});

test('handoff remove: deletes only matching line, silent on absent, errors when file missing', () => {
  const bank = mkbank(), repo = mkrepo('ho4');
  const missing = run(bank, repo, 'handoff', 'remove', 'work/ho4/log/2026-11-26-0700-a.md');
  assert.notEqual(missing.status, 0);
  assert.notEqual(missing.stderr, '');
  assert.equal(existsSync(regPath(bank, 'ho4')), false);

  assert.equal(run(bank, repo, 'handoff', 'add', 'work/ho4/log/a.md', 'alpha').status, 0);
  assert.equal(run(bank, repo, 'handoff', 'add', 'work/ho4/log/b.md', 'beta').status, 0);

  const rmAbsent = run(bank, repo, 'handoff', 'remove', 'work/ho4/log/nope.md');
  assert.equal(rmAbsent.status, 0, rmAbsent.stderr);
  assert.equal(rmAbsent.stdout, '');
  assert.equal(rmAbsent.stderr, '');

  const rmA = run(bank, repo, 'handoff', 'remove', 'work/ho4/log/a.md');
  assert.equal(rmA.status, 0, rmA.stderr);
  assert.equal(readFileSync(regPath(bank, 'ho4'), 'utf8'), `${HEADER}\n- work/ho4/log/b.md - beta\n`);
});

test('handoff list: prints no pending handoffs on missing file without creating it, and lists entries when present', () => {
  const bank = mkbank(), cwd = tmp();
  const r1 = run(bank, cwd, 'handoff', 'list', '--project', 'ho5');
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(r1.stdout, 'no pending handoffs\n');
  assert.equal(existsSync(regPath(bank, 'ho5')), false);

  assert.equal(run(bank, cwd, 'handoff', 'add', 'work/ho5/log/a.md', 'focus a', '--project', 'ho5').status, 0);
  assert.equal(run(bank, cwd, 'handoff', 'add', 'work/ho5/log/b.md', '--project', 'ho5').status, 0);
  const r2 = run(bank, cwd, 'handoff', 'list', '--project', 'ho5');
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(r2.stdout, '- work/ho5/log/a.md - focus a\n- work/ho5/log/b.md\n');

  assert.equal(run(bank, cwd, 'handoff', 'remove', 'work/ho5/log/a.md', '--project', 'ho5').status, 0);
  assert.equal(run(bank, cwd, 'handoff', 'remove', 'work/ho5/log/b.md', '--project', 'ho5').status, 0);
  const r3 = run(bank, cwd, 'handoff', 'list', '--project', 'ho5');
  assert.equal(r3.status, 0, r3.stderr);
  assert.equal(r3.stdout, 'no pending handoffs\n');
});

test('handoff add concurrency: two parallel child processes preserve both lines without lost update', async () => {
  const bank = mkbank(), repo = mkrepo('ho6');
  const [a, b] = await Promise.all([
    spawnChild(bank, repo, 'add', 'work/ho6/log/2026-11-26-0700-one.md', 'focus one'),
    spawnChild(bank, repo, 'add', 'work/ho6/log/2026-11-26-0701-two.md', 'focus two'),
  ]);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(b.status, 0, b.stderr);
  const content = readFileSync(regPath(bank, 'ho6'), 'utf8');
  assert.match(content, /^- work\/ho6\/log\/2026-11-26-0700-one\.md - focus one$/m);
  assert.match(content, /^- work\/ho6\/log\/2026-11-26-0701-two\.md - focus two$/m);
  assert.equal(existsSync(join(bank, '.cache', 'handoff', 'ho6')), true);
  assert.equal(existsSync(join(bank, 'work', 'ho6', 'bg.lock')), false);
});

test('handoff add: focus containing literal --project is preserved; only trailing --project <name> overrides project', () => {
  const bank = mkbank(), repo = mkrepo('ho7'), cwd = tmp();
  const r1 = run(bank, repo, 'handoff', 'add', 'work/ho7/log/a.md', 'fix', '--project', 'flag', 'handling');
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(readFileSync(regPath(bank, 'ho7'), 'utf8'), `${HEADER}\n- work/ho7/log/a.md - fix --project flag handling\n`);

  const r2 = run(bank, cwd, 'handoff', 'add', 'work/ho8/log/b.md', 'fix', '--project', 'parsing', '--project', 'ho8');
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(readFileSync(regPath(bank, 'ho8'), 'utf8'), `${HEADER}\n- work/ho8/log/b.md - fix --project parsing\n`);
});
