import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { today } from '../../infra/time.mjs';
import { readLiveBank } from './live-bank.mjs';

/** @param {string} cwd @param {...string} args */
const g = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

test('readLiveBank reports git sync commits ahead, dirty files, and log stubs per CLI in window', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-bank-'));
  const remote = join(root, 'remote.git');
  const bank = join(root, 'bank');
  try {
    execFileSync('git', ['init', '--bare', remote], { stdio: 'ignore' });
    execFileSync('git', ['clone', remote, bank], { stdio: 'ignore' });
    g(bank, 'config', 'user.email', 'test@example.com');
    g(bank, 'config', 'user.name', 'Test');

    const now = new Date('2026-12-08T12:00:00.000Z');
    const curDate = today(now);
    const oldDate = today(new Date(now.getTime() - 10 * 86_400_000));
    const logDir = join(bank, 'work', 'demo', 'log');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(join(bank, 'README.md'), 'init\n');
    g(bank, 'add', '.');
    g(bank, 'commit', '-m', 'init');
    const branch = g(bank, 'symbolic-ref', '--short', 'HEAD');
    g(bank, 'push', '-u', 'origin', branch);

    writeFileSync(join(logDir, `${curDate}-1000-stub-aaaaaaaa.md`), '# Log stub (SessionEnd)\n\nsession: aaaaaaaa-1111-2222-3333-444455556666\n');
    writeFileSync(join(logDir, `${curDate}-1010-stub-ses_1234.md`), '# Log stub (SessionEnd)\n\nsession: ses_1234\n');
    writeFileSync(join(logDir, `${oldDate}-0900-stub-bbbbbbbb.md`), '# Log stub (SessionEnd)\n\nsession: bbbbbbbb-1111-2222-3333-444455556666\n');
    writeFileSync(join(logDir, `${curDate}-1020-real-log.md`), '# Session log\n\nDone:\n- shipped\n');
    g(bank, 'add', 'work');
    g(bank, 'commit', '-m', 'log: add session stubs');

    writeFileSync(join(bank, 'dirty.md'), 'uncommitted\n');

    const todayRes = readLiveBank({ bank, win: 'today', now: now.getTime() });
    assert.equal(todayRes.sync.hasUpstream, true);
    assert.equal(todayRes.sync.ahead, 1);
    assert.equal(todayRes.sync.dirty, 1);
    assert.equal(todayRes.sync.commits.length, 1);
    assert.equal(todayRes.sync.commits[0].msg, 'log: add session stubs');
    assert.equal(todayRes.sync.dirtyFiles[0].path, 'dirty.md');
    assert.equal(todayRes.stubs.byCli.claude, 1);
    assert.equal(todayRes.stubs.byCli.opencode, 1);
    assert.equal(todayRes.stubs.stubsTotal, 2);
    assert.equal(todayRes.stubs.logsTotal, 1);

    const twoWeeksRes = readLiveBank({ bank, win: '2w', now: now.getTime() });
    assert.equal(twoWeeksRes.stubs.byCli.claude, 2);
    assert.equal(twoWeeksRes.stubs.stubsTotal, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readLiveBank counts ended and covered stubs per CLI and excludes open stubs from ended denominator', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-bank-cov-'));
  const bank = join(root, 'bank');
  try {
    mkdirSync(bank, { recursive: true });
    g(bank, 'init');
    g(bank, 'config', 'user.email', 'test@example.com');
    g(bank, 'config', 'user.name', 'Test');

    const now = new Date();
    const curDate = today(now);
    const oldDate = today(new Date(now.getTime() - 10 * 86_400_000));
    const logDir = join(bank, 'work', 'demo', 'log');
    mkdirSync(logDir, { recursive: true });

    const closedFm = `---\nclosed: ${now.toISOString()}\n---\n`;
    writeFileSync(
      join(logDir, `${curDate}-1000-stub-aaaaaaaa.md`),
      `${closedFm}# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: aaaaaaaa-1111-2222-3333-444455556666\n`,
    );
    writeFileSync(
      join(logDir, `${curDate}-1005-stub-bbbbbbbb.md`),
      `${closedFm}# Log stub (SessionEnd): session left no log\n\nsession: bbbbbbbb-1111-2222-3333-444455556666\n`,
    );
    writeFileSync(
      join(logDir, `${curDate}-1010-stub-cccccccc.md`),
      '# Log stub (PreCompact): session wrote a log; transcript for signals only\n\nsession: cccccccc-1111-2222-3333-444455556666\n',
    );
    writeFileSync(
      join(logDir, `${curDate}-1015-stub-ses_1234.md`),
      `${closedFm}# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: ses_1234\n`,
    );
    writeFileSync(
      join(logDir, `${curDate}-1020-stub-unknown1.md`),
      `${closedFm}# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: custom-cli-id\n`,
    );
    writeFileSync(
      join(logDir, `${curDate}-1025-stub-unknown2.md`),
      `${closedFm}# Log stub (SessionEnd): session left no log\n\nsession: custom-cli-id-2\n`,
    );
    writeFileSync(
      join(logDir, `${oldDate}-0900-stub-dddddddd.md`),
      `${closedFm}# Log stub (SessionEnd): session left no log\n\nsession: dddddddd-1111-2222-3333-444455556666\n`,
    );
    g(bank, 'add', '.');
    g(bank, 'commit', '-m', 'init');

    const todayRes = readLiveBank({ bank, win: 'today', now: now.getTime() });
    assert.equal(todayRes.stubs.stubsTotal, 6);
    assert.equal(todayRes.stubs.endedTotal, 5);
    assert.equal(todayRes.stubs.coveredTotal, 3);
    assert.deepEqual(todayRes.stubs.byCli, { claude: 3, opencode: 1, agy: 0 });
    assert.deepEqual(todayRes.stubs.endedByCli, { claude: 2, opencode: 1, agy: 0 });
    assert.deepEqual(todayRes.stubs.coveredByCli, { claude: 1, opencode: 1, agy: 0 });
    assert.equal(todayRes.stubs.unknown, 2);
    assert.equal(todayRes.stubs.unknownEnded, 2);
    assert.equal(todayRes.stubs.unknownCovered, 1);

    const twoWeeksRes = readLiveBank({ bank, win: '2w', now: now.getTime() });
    assert.equal(twoWeeksRes.stubs.endedTotal, 6);
    assert.equal(twoWeeksRes.stubs.coveredTotal, 3);
    assert.equal(twoWeeksRes.stubs.endedByCli.claude, 3);
    assert.equal(twoWeeksRes.stubs.coveredByCli.claude, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
