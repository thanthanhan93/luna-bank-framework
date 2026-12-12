import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, runT } from '../../testkit.mjs';
import { HISTORY_REL } from '../../entity/audit-history.mjs';
import { runMeasure } from './measure-run.mjs';
import { line, newest, reportMain } from './report.mjs';
import measure from './measure/orchestrate-prompt-bytes.mjs';

/** @param {string} week @param {string} session @param {number} cost @param {string} [platform] */
const scRow = (week, session, cost, platform = 'claude-code') => JSON.stringify({
  v: 1, kind: 'session-cost', key: `${platform}|${session}|main`, week, at: '2026-11-10T00:00:00.000Z',
  platform, session, agent: 'main', model: 'm', project: 'p', directory: '/p',
  cost, tokens: { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 }, unmatched: 0,
});
/** @param {string} bank @param {string[]} lines */
const writeHistory = (bank, lines) => {
  const file = join(bank, HISTORY_REL);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, lines.join('\n') + '\n');
};

test('current tree measure marks its result and report line', () => {
  const [result] = runMeasure(measure, {}, { now: 0, forever: { repo: { promptTree: '100644 blob abc 42\tprompts/pstack/bank.md' } } });
  assert.equal(/** @type {{ current?: boolean }} */ (result).current, true);
  assert.match(line(result), /\(current\)$/);
});

test('JSON report names offline skipped measures', async () => {
  const old = console.log;
  /** @type {unknown[]} */
  const lines = [];
  console.log = x => lines.push(x);
  try {
    assert.equal(await reportMain(['--json', '--all', '--offline'], '/nonexistent'), 0);
    const output = JSON.parse(lines.join(''));
    assert.ok(Array.isArray(output.results));
    assert.deepEqual(output.skipped, ['hq-no-rework-share-proxy', 'fix-prs-per-merged-pr', 'curate-fix-prs-per-month', 'cost-per-merged-pr'].sort());
    assert.ok(output.results.length > 0);
    assert.ok(output.results.every((/** @type {{ id: string }} */ r) => !output.skipped.includes(r.id)));
  } finally { console.log = old; }
});

test('text report --offline names each skipped measure on stderr and still prints the other measures', async () => {
  const oldLog = console.log, oldErr = console.error;
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  console.log = x => out.push(String(x));
  console.error = x => err.push(String(x));
  try {
    assert.equal(await reportMain(['--all', '--offline'], '/nonexistent'), 0);
  } finally { console.log = oldLog; console.error = oldErr; }
  for (const id of ['hq-no-rework-share-proxy', 'fix-prs-per-merged-pr', 'curate-fix-prs-per-month', 'cost-per-merged-pr']) {
    assert.ok(err.includes(`bank: audit report: ${id} skipped (--offline)`), id);
    assert.ok(!out.some(l => l.includes(id)), id);
  }
  assert.ok(out.length > 0);
});

test('audit report prints newest period per measure family by default and includes earlier periods with --all', () => {
  const b = tmp();
  writeHistory(b, [scRow('2026-W44', 's1', 4), scRow('2026-W45', 's2', 2), scRow('2026-W45', 's3', 4)]);
  const latest = runT(b, 'audit', 'report', '--id', 'session-cost-usd-per-week');
  assert.equal(latest.status, 0, latest.stderr);
  assert.equal(latest.stderr, '');
  assert.match(latest.stdout, /session-cost-usd-per-week\.claude-code\s+2026-W45\s+6\s+n=2\s+usd\s+missing: pi/);
  assert.doesNotMatch(latest.stdout, /2026-W44/);
  const all = runT(b, 'audit', 'report', '--id', 'session-cost-usd-per-week', '--all');
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /session-cost-usd-per-week\.claude-code\s+2026-W44\s+4\s+n=1\s+usd\s+missing: pi/);
  assert.match(all.stdout, /session-cost-usd-per-week\.claude-code\s+2026-W45\s+6\s+n=2\s+usd\s+missing: pi/);
});

test('audit report --id: missing value or unknown measure prints error to stderr and exits 2', () => {
  const b = tmp();
  for (const args of [['audit', 'report', '--id'], ['audit', 'report', '--id=']]) {
    const r = runT(b, ...args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^usage:/);
  }
  const unk = runT(b, 'audit', 'report', '--id', 'no-such-measure');
  assert.equal(unk.status, 2);
  assert.equal(unk.stdout, '');
  assert.match(unk.stderr, /unknown measure id no-such-measure/);
});

test('audit report skips malformed and schema-invalid history rows while keeping valid rows', () => {
  const b = tmp();
  const invalid = JSON.stringify({
    v: 1, kind: 'session-cost', key: 'claude-code|bad|main', week: '2026-W45', at: '2026-11-10T00:00:00.000Z',
    platform: 'claude-code', session: 'bad', cost: 1,
  });
  writeHistory(b, ['{broken', invalid, scRow('2026-W45', 'ok1', 7)]);
  const r = runT(b, 'audit', 'report', '--id', 'session-cost-usd-per-week');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /session-cost-usd-per-week\.claude-code\s+2026-W45\s+7\s+n=1\s+usd/);
  assert.match(r.stderr, /bank: audit report: row skipped: session-cost claude-code\|bad\|main:/);
  const j = runT(b, 'audit', 'report', '--id', 'session-cost-usd-per-week', '--json');
  assert.equal(j.status, 0, j.stderr);
  assert.match(j.stderr, /bank: audit report: row skipped: session-cost claude-code\|bad\|main:/);
});

test('audit report without a user-set bar shows each measure number with no pass or fail verdict', () => {
  const b = tmp();
  writeHistory(b, [scRow('2026-W45', 's1', 6)]);
  const text = runT(b, 'audit', 'report', '--id', 'session-cost-usd-per-week');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /session-cost-usd-per-week\.claude-code\s+2026-W45\s+6\s+n=1\s+usd/);
  assert.doesNotMatch(text.stdout, /\b(pass|passed|fail|failed|verdict)\b/i);
  const json = runT(b, 'audit', 'report', '--id', 'session-cost-usd-per-week', '--json');
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  const row = parsed.results.find(/** @param {{ id: string }} r */ r => r.id === 'session-cost-usd-per-week.claude-code');
  assert.equal(row.value, 6);
  assert.equal(row.n, 1);
  assert.equal(row.unit, 'usd');
  for (const field of ['verdict', 'pass', 'fail', 'bar']) assert.equal(field in row, false);
});

test('audit report surfaces covers.sessions in text output and JSON for role-invariants', () => {
  const b = tmp();
  const checked = JSON.stringify({
    v: 1, kind: 'role-invariants', key: 'lead|claude|s1|checked', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
    role: 'lead', cli: 'claude', session: 's1', checked: true,
  });
  const hit = JSON.stringify({
    v: 1, kind: 'role-invariants', key: 'lead|claude|s1|L1|0', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
    role: 'lead', cli: 'claude', session: 's1', invariant: 'L1', evidence: 0,
  });
  writeHistory(b, [checked, hit]);
  const text = runT(b, 'audit', 'report', '--id', 'role-invariants');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /role-invariants\.lead\.L1\s+2026-W48\s+1\s+n=1\s+violations\s+sessions: s1\s+topic: worktree/);
  assert.doesNotMatch(text.stdout, /role-invariants\.lead\.L1.*not yet reliable/);
  const json = runT(b, 'audit', 'report', '--id', 'role-invariants', '--json');
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  const row = parsed.results.find(/** @param {{ id: string }} r */ r => r.id === 'role-invariants.lead.L1');
  assert.deepEqual(row.covers, {
    sessions: ['s1'],
    topic: 'worktree',
    topicLabel: 'Worktree and file scope',
    live: true,
    reportCard: true,
    precision: { tp: 20, n: 20, rate: 1 },
  });
});

test('newest keeps the latest period of each family: a family of one kind by that kind, a mixed family by period end', () => {
  const result = (/** @type {string} */ base, /** @type {string | null} */ period) => ({ base, period, id: base });
  const results = [
    result('weekly', '2026-W48'), result('weekly', '2026-W49'),
    result('daily', '2026-12-01'), result('daily', '2026-12-02'),
    result('mixed', '2026-W49'), result('mixed', '2026-12'), result('mixed', '2026-12-01'),
    result('undated', null),
  ];
  const kept = newest(results, false).map(r => `${r.base}:${r.period}`);
  assert.deepEqual(kept, ['weekly:2026-W49', 'daily:2026-12-02', 'mixed:2026-12', 'undated:null']);
  assert.equal(newest(results, true).length, results.length);
});

test('newest declared difference: a family that mixes a non-period window with a dated period keeps the dated period', () => {
  const result = (/** @type {string} */ period) => ({ base: 'win', period, id: 'win' });
  assert.deepEqual(newest([result('all'), result('2026-W49'), result('last-5')], false).map(r => r.period), ['2026-W49']);
});
