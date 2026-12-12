import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeLiveBank } from './live-bank.mjs';

test('shapeLiveBank computes sync, project-filtered leftovers sorted by severity, context size, and stub counts', () => {
  const now = Date.parse('2026-12-08T12:00:00.000Z');
  const shaped = shapeLiveBank({
    pjv: 'alpha',
    apiData: {
      win: '7d',
      now,
      sync: {
        ahead: 2,
        hasUpstream: true,
        dirty: 1,
        commits: [
          { sha: 'a1b2c3d', at: '2026-12-08T11:30:00.000Z', msg: 'backlog: update' },
          { sha: 'd4e5f6a', at: '2026-12-08T10:00:00.000Z', msg: 'log: add stub' },
        ],
        pushed: [{ sha: '0001112', at: '2026-12-08T08:00:00.000Z', msg: 'prev' }],
        dirtyFiles: [{ path: 'work/alpha/backlog/a.md', status: 'M' }],
      },
      leftovers: [
        { project: 'alpha', kind: 'claim', name: 'LBF-2', detail: 'idle claim', tone: 'watch' },
        { project: 'alpha', kind: 'worktree', name: 'LBF-1', detail: 'worker dead', tone: 'act' },
        { project: 'beta', kind: 'branch', name: 'BETA-1', detail: 'stale branch', tone: 'act' },
      ],
      stubs: {
        byCli: { claude: 5, opencode: 2, agy: 0 },
        endedByCli: { claude: 4, opencode: 2, agy: 0 },
        coveredByCli: { claude: 2, opencode: 1, agy: 0 },
        unknown: 1,
        unknownEnded: 1,
        unknownCovered: 1,
        logsTotal: 4,
        stubsTotal: 8,
        endedTotal: 7,
        coveredTotal: 4,
      },
    },
    checkData: {
      bad: [],
      warn: [],
      scope: 'alpha',
      limit: 60000,
      shared: { glossary: 1000, protocol: 2000, globalRules: 500, globalSkills: 500 },
      sizes: [
        { scope: 'alpha', rules: 1000, index: 2000, lines: 20, skills: 500, parts: { rules: 1000, index: 2000, skills: 500 }, session: 7500 },
        { scope: 'beta', rules: 5000, index: 8000, lines: 80, skills: 1000, parts: { rules: 5000, index: 8000, skills: 1000 }, session: 18000 },
      ],
    },
  });

  assert.equal(shaped.sync.ahead, 2);
  assert.equal(shaped.sync.dirty, 1);
  assert.equal(shaped.leftovers.length, 2);
  assert.equal(shaped.leftovers[0].name, 'LBF-1');
  assert.equal(shaped.leftovers[0].tone, 'act');
  assert.equal(shaped.ctx.scope, 'alpha');
  assert.equal(shaped.ctx.chars, 7500);
  assert.equal(shaped.ctx.limit, 60000);
  assert.equal(shaped.stubs.stubsTotal, 8);
  assert.equal(shaped.stubs.endedTotal, 7);
  assert.equal(shaped.stubs.coveredTotal, 4);
  assert.equal(shaped.stubs.openTotal, 1);
  assert.equal(shaped.stubs.pct, 4 / 7);
  assert.equal(shaped.stubs.unknownEnded, 1);
  assert.equal(shaped.stubs.unknownCovered, 1);
  assert.equal(shaped.stubs.unknownPct, 1);
  assert.deepEqual(shaped.stubs.cliRows.find((r) => r.cli === 'claude'), { cli: 'claude', stubs: 5, ended: 4, covered: 2, pct: 0.5 });
  assert.deepEqual(shaped.stubs.cliRows.find((r) => r.cli === 'opencode'), { cli: 'opencode', stubs: 2, ended: 2, covered: 1, pct: 0.5 });
  assert.deepEqual(shaped.stubs.cliRows.find((r) => r.cli === 'agy'), { cli: 'agy', stubs: 0, ended: 0, covered: 0, pct: null });
  assert.match(shaped.say, /2 commits not pushed/);
  assert.match(shaped.say, /1 dirty file/);
  assert.match(shaped.say, /2 leftovers to tidy/);
});

test('shapeLiveBank returns null pct when endedTotal is 0', () => {
  const shaped = shapeLiveBank({
    apiData: {
      win: 'today',
      now: Date.now(),
      sync: { ahead: 0, hasUpstream: true, dirty: 0, commits: [], pushed: [], dirtyFiles: [] },
      leftovers: [],
      stubs: {
        byCli: { claude: 2, opencode: 0, agy: 0 },
        endedByCli: { claude: 0, opencode: 0, agy: 0 },
        coveredByCli: { claude: 0, opencode: 0, agy: 0 },
        unknown: 0,
        logsTotal: 0,
        stubsTotal: 2,
        endedTotal: 0,
        coveredTotal: 0,
      },
    },
  });
  assert.equal(shaped.stubs.endedTotal, 0);
  assert.equal(shaped.stubs.openTotal, 2);
  assert.equal(shaped.stubs.pct, null);
  assert.equal(shaped.stubs.cliRows.find((r) => r.cli === 'claude')?.pct, null);
});

test('shapeLiveBank flags context over only above the configured limit from the check payload', () => {
  /** @param {number} session @param {number} limit */
  const shapeAt = (session, limit) => shapeLiveBank({
    pjv: 'alpha',
    apiData: { win: '7d', now: Date.now(), sync: { ahead: 0, hasUpstream: true, dirty: 0, commits: [], pushed: [], dirtyFiles: [] }, leftovers: [], stubs: { byCli: {}, endedByCli: {}, coveredByCli: {}, unknown: 0, logsTotal: 0, stubsTotal: 0, endedTotal: 0, coveredTotal: 0 } },
    checkData: {
      bad: [], warn: [], scope: 'alpha', limit,
      shared: { glossary: 1, protocol: 1, globalRules: 1, globalSkills: 1 },
      sizes: [{ scope: 'alpha', rules: 1, index: 1, lines: 1, skills: 1, parts: { rules: 1, index: 1, skills: 1 }, session }],
    },
  });
  assert.equal(shapeAt(50000, 60000).ctx.over, false);
  assert.equal(shapeAt(50000, 60000).ctx.limit, 60000);
  assert.equal(shapeAt(65000, 60000).ctx.over, true);
  assert.equal(shapeAt(50000, 40000).ctx.over, true);
  assert.equal(shapeAt(50000, 40000).ctx.limit, 40000);
});
