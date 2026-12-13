import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, put, runT } from '../../testkit.mjs';
import { HISTORY_REL } from '../../entity/audit-history.mjs';
import { runMeasure } from './measure-run.mjs';
import fixPrsMeasure from './measure/fix-prs-per-merged-pr.mjs';
import correctsMeasure from './measure/corrects-lines-per-month.mjs';
import { reportMain } from './report.mjs';

/** @param {string} week @param {string} session @param {number | null} cost @param {string} [platform] @param {Record<string, unknown>} [extra] */
const scRow = (week, session, cost, platform = 'claude-code', extra = {}) => JSON.stringify({
  v: 1, kind: 'session-cost', key: `${platform}|${session}|main`, week, at: '2026-11-10T00:00:00.000Z',
  platform, session, agent: 'main', model: 'm', project: 'p', directory: '/p',
  cost, tokens: { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 }, unmatched: 0, ...extra,
});

/** @param {string} bank @param {string[]} lines */
const writeHistory = (bank, lines) => {
  const file = join(bank, HISTORY_REL);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, lines.join('\n') + '\n');
};

/** @param {string} bank @param {string} proj @param {string} month @param {Array<Record<string, unknown>>} rows */
const writeLedger = (bank, proj, month, rows) => {
  const dir = join(bank, 'work', proj, 'ledger');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${month}.jsonl`), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
};

/** @param {string[]} args @param {string} bank @param {Record<string, unknown>} [opts] */
async function runReport(args, bank, opts) {
  const oldLog = console.log, oldErr = console.error;
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  console.log = (...xs) => out.push(xs.join(' '));
  console.error = (...xs) => err.push(xs.join(' '));
  try {
    const status = await reportMain(args, bank, opts);
    return { status, stdout: out.join('\n'), stderr: err.join('\n') };
  } finally {
    console.log = oldLog;
    console.error = oldErr;
  }
}

test('full happy path: prints all fields, before/after series around merge, session costs, same-period PRs, and citing fix items', async () => {
  const bank = tmp();
  const pr = {
    number: 100,
    title: 'feat(audit): wire impact command',
    headRefName: 'feat-impact',
    mergedAt: '2026-11-12T10:00:00Z',
    state: 'MERGED',
    files: [{ path: 'prompts/protocol/backlog.md' }, { path: 'bin/feature/audit/report.mjs' }],
  };
  writeLedger(bank, 'proj', '2026-11', [
    { t: '2026-11-11T09:00:00Z', cli: 'claude', session: 'sess-c1', actor: 'term_1', role: 'lead', branch: 'feat-impact', item: 'impact-item', action: 'dispatch', detail: '' },
    { t: '2026-11-11T10:00:00Z', cli: 'opencode', session: 'ses_o1', actor: 'term_2', role: 'implementer', branch: 'feat-impact', item: 'impact-item', action: 'commit', detail: 'wip' },
    { t: '2026-11-11T11:00:00Z', cli: 'claude', session: 'sess-c2', actor: 'term_3', role: 'reviewer', branch: 'feat-impact', item: '', action: 'commit', detail: 'review' },
  ]);
  put(bank, 'work/proj/backlog/done/impact-item-2026-11-12.md', [
    '---',
    'kind: feat',
    'status: done',
    '---',
    '# Impact item',
    'Intent: ship impact report',
    'Measure: session-cost-usd-per-week',
    'Todo:',
    '',
  ].join('\n'));
  put(bank, 'work/proj/backlog/follow-up-fix.md', [
    '---',
    'kind: fix',
    'status: todo',
    '---',
    '# Follow up fix',
    'Intent: fix bug',
    'Cause: PR #100',
    'Todo:',
    '',
  ].join('\n'));
  writeHistory(bank, [
    scRow('2026-W45', 'sess-c1', 4, 'claude-code'),
    scRow('2026-W45', 'sess-before', 2, 'claude-code'),
    scRow('2026-W46', 'sess-merge', 5, 'claude-code'),
    scRow('2026-W47', 'sess-after', 3, 'claude-code'),
    scRow('2026-W45', 'ses_o1', 1.5, 'opencode'),
  ]);
  const gh = {
    /** @param {unknown} _cwd @param {number} n */
    prView: (_cwd, n) => (n === 100 ? pr : null),
    mergedPrs: () => [
      { number: 100, title: pr.title, mergedAt: pr.mergedAt },
      { number: 101, title: 'fix: sibling same week', mergedAt: '2026-11-13T12:00:00Z' },
      { number: 99, title: 'chore: earlier week', mergedAt: '2026-11-05T12:00:00Z' },
    ],
  };

  const r = await runReport(['--pr', '100'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^pr: #100 feat\(audit\): wire impact command \(head: feat-impact\)$/m);
  assert.match(r.stdout, /^merge date: 2026-11-12$/m);
  assert.match(r.stdout, /^item: impact-item$/m);
  assert.match(r.stdout, /^cli: claude, opencode$/m);
  assert.match(r.stdout, /^sessions: 3$/m);
  assert.match(r.stdout, /^item kind: feat$/m);
  assert.match(r.stdout, /^change type: prompt\+code$/m);
  assert.match(r.stdout, /^target measure: session-cost-usd-per-week$/m);
  assert.match(r.stdout, /series: session-cost-usd-per-week\.claude-code/);
  assert.match(r.stdout, /before: \(1 ended\) 2026-W45 6 n=2 usd/);
  assert.match(r.stdout, /merge period \(excluded\): 2026-W46/);
  assert.match(r.stdout, /after: \(1 ended\) 2026-W47 3 n=1 usd/);
  assert.match(r.stdout, /^session cost: claude-code: 4 usd, opencode: 1\.5 usd; missing: sess-c2$/m);
  assert.match(r.stdout, /^same-period PRs: #101 fix: sibling same week \(2026-11-13\)$/m);
  assert.doesNotMatch(r.stdout, /#99 chore: earlier week/);
  assert.match(r.stdout, /^fix items citing this PR: follow-up-fix$/m);

  const j = await runReport(['--pr', '100', '--json'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(j.status, 0, j.stderr);
  const parsed = JSON.parse(j.stdout);
  assert.equal(parsed.item, 'impact-item');
  assert.equal(parsed.changeType, 'prompt+code');
  assert.equal(parsed.sessions, 3);
  assert.deepEqual(parsed.fixItemsCitingPr, ['follow-up-fix']);
});

test('PR with no ledger rows prints item: missing and other missing reasons', async () => {
  const bank = tmp();
  const pr = {
    number: 200,
    title: 'docs: update readme',
    headRefName: 'docs-only',
    mergedAt: '2026-11-12T10:00:00Z',
    state: 'MERGED',
    files: [{ path: 'README.md' }],
  };
  const gh = { prView: () => pr, mergedPrs: () => [] };
  const r = await runReport(['--pr', '200'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^item: missing \(/m);
  assert.match(r.stdout, /^cli: missing \(/m);
  assert.match(r.stdout, /^item kind: missing \(/m);
  assert.match(r.stdout, /^change type: other$/m);
  assert.match(r.stdout, /^target measure: missing \(/m);
  assert.match(r.stdout, /^session cost: missing \(/m);
  assert.match(r.stdout, /^same-period PRs: none$/m);
  assert.match(r.stdout, /^fix items citing this PR: none$/m);
});

test('measure with only current rows or non-dated periods prints no dated series', async () => {
  const bank = mkbank();
  writeLedger(bank, 'proj', '2026-11', [
    { t: '2026-11-11T09:00:00Z', cli: 'claude', session: 's1', actor: 't1', role: 'lead', branch: 'cur-br', item: 'cur-item', action: 'commit', detail: '' },
  ]);
  put(bank, 'work/proj/backlog/cur-item.md', '---\nkind: feat\n---\n# Cur\nMeasure: knowledge-summary-defects-share\nTodo:\n');
  put(bank, 'knowledge/proj/note.md', '---\nsource: x\ncreated: 2026-11-01\nsummary: ok\n---\nbody\n');
  const pr = {
    number: 300,
    title: 'feat: prompt tweak',
    headRefName: 'cur-br',
    mergedAt: '2026-11-12T10:00:00Z',
    state: 'MERGED',
    files: [{ path: 'prompts/protocol/protocol.md' }],
  };
  const gh = { prView: () => pr, mergedPrs: () => [] };

  const cur = await runReport(['--pr', '300'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(cur.status, 0, cur.stderr);
  assert.match(cur.stdout, /^change type: prompt$/m);
  assert.match(cur.stdout, /^target measure: knowledge-summary-defects-share$/m);
  assert.match(cur.stdout, /^\s*no dated series$/m);

  put(bank, 'work/proj/backlog/cur-item.md', '---\nkind: feat\n---\n# Cur\nMeasure: curate-accepted-items-per-run\nTodo:\n');
  writeHistory(bank, [JSON.stringify({
    v: 3, kind: 'curate-run', key: 'r1|committed', week: '2026-W45', at: '2026-11-10T00:00:00.000Z',
    run: 'r1', project: 'proj', state: 'committed', source: 'dir', step: null, class: null,
    costUsd: null, costUnknown: null, roleCosts: null, durationMs: null, manual: null,
    drafts: 1, newNotes: 1, updates: 0, applied: 1, declined: 0, vetoed: 0,
    appliedByKind: { rule: 1, skill: 0, note: 0 }, declinedByKind: { rule: 0, skill: 0 }, vetoedByKind: { rule: 0, skill: 0 }, skippedByKind: { rule: 0, skill: 0 },
    findings: null, committed: true, files: [],
  })]);
  const allWin = await runReport(['--pr', '300'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(allWin.status, 0, allWin.stderr);
  assert.match(allWin.stdout, /^\s*no dated series$/m);
});

test('two PRs merged in one week lists the other PR in same-period PRs and omits the target PR; unmerged PR prints missing (not merged)', async () => {
  const bank = tmp();
  const prA = { number: 401, title: 'feat: first', headRefName: 'b-a', mergedAt: '2026-11-10T10:00:00Z', state: 'MERGED', files: [{ path: 'bin/a.mjs' }] };
  const prB = { number: 402, title: 'fix: second', headRefName: 'b-b', mergedAt: '2026-11-14T10:00:00Z', state: 'MERGED', files: [{ path: 'bin/b.mjs' }] };
  const gh = {
    /** @param {unknown} _cwd @param {number} n */
    prView: (_cwd, n) => (n === 401 ? prA : null),
    mergedPrs: () => [
      { number: 401, title: prA.title, mergedAt: prA.mergedAt },
      { number: 402, title: prB.title, mergedAt: prB.mergedAt },
    ],
  };
  const r = await runReport(['--pr', '401'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^same-period PRs: #402 fix: second \(2026-11-14\)$/m);
  assert.doesNotMatch(r.stdout, /same-period PRs:.*#401/);

  const openPr = { number: 403, title: 'feat: open', headRefName: 'b-c', mergedAt: null, state: 'OPEN', files: [{ path: 'bin/c.mjs' }] };
  put(bank, 'work/proj/backlog/open-item.md', '---\nkind: feat\n---\n# Open\nMeasure: session-cost-usd-per-week\nTodo:\n');
  writeLedger(bank, 'proj', '2026-11', [
    { t: '2026-11-11T09:00:00Z', cli: 'claude', session: 's1', actor: 't1', role: 'lead', branch: 'b-c', item: 'open-item', action: 'commit', detail: '' },
  ]);
  const unmerged = await runReport(['--pr', '403'], bank, { cwd: tmp(), project: 'proj', gh: { prView: () => openPr, mergedPrs: () => [] } });
  assert.equal(unmerged.status, 0, unmerged.stderr);
  assert.match(unmerged.stdout, /^merge date: missing \(not merged\)$/m);
  assert.match(unmerged.stdout, /^target measure: session-cost-usd-per-week\n {2}missing \(not merged\)$/m);
  assert.doesNotMatch(unmerged.stdout, /before:|after:/);
});

test('fix item with Cause: PR 642 cites PR 642 but not PR 64', async () => {
  const bank = tmp();
  put(bank, 'work/proj/backlog/fix-642-open.md', '---\nkind: fix\n---\n# F1\nCause: PR 642\nTodo:\n');
  put(bank, 'work/proj/backlog/done/fix-64-done-2026-11-12.md', '---\nkind: fix\n---\n# F2\nCause: PR #64\nTodo:\n');
  put(bank, 'work/proj/backlog/feat-not-fix.md', '---\nkind: feat\n---\n# F3\nCause: PR 64\nTodo:\n');
  const gh = {
    /** @param {unknown} _cwd @param {number} n */
    prView: (_cwd, n) => ({ number: n, title: `pr ${n}`, headRefName: `br-${n}`, mergedAt: '2026-11-12T10:00:00Z', state: 'MERGED', files: [] }),
    mergedPrs: () => [],
  };

  const r64 = await runReport(['--pr', '64'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(r64.status, 0, r64.stderr);
  assert.match(r64.stdout, /^fix items citing this PR: fix-64-done$/m);

  const r642 = await runReport(['--pr', '642'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(r642.status, 0, r642.stderr);
  assert.match(r642.stdout, /^fix items citing this PR: fix-642-open$/m);
});

test('agy session cost is printed with (estimated) and null cost prints unknown', async () => {
  const bank = tmp();
  const pr = { number: 500, title: 'feat: agy', headRefName: 'agy-br', mergedAt: '2026-11-12T10:00:00Z', state: 'MERGED', files: [{ path: 'hooks/hooks.json' }] };
  writeLedger(bank, 'proj', '2026-11', [
    { t: '2026-11-11T09:00:00Z', cli: 'agy', session: 'agy-s1', actor: 't1', role: 'implementer', branch: 'agy-br', item: 'agy-item', action: 'commit', detail: '' },
    { t: '2026-11-11T09:30:00Z', cli: 'agy', session: 'agy-s2', actor: 't2', role: 'reviewer', branch: 'agy-br', item: 'agy-item', action: 'commit', detail: '' },
    { t: '2026-11-11T10:00:00Z', cli: 'claude', session: 'cl-s1', actor: 't3', role: 'lead', branch: 'agy-br', item: 'agy-item', action: 'dispatch', detail: '' },
  ]);
  writeHistory(bank, [
    scRow('2026-W46', 'agy-s1', 0.5, 'agy', { key: 'agy|agy-s1', costEstimated: true }),
    scRow('2026-W46', 'agy-s2', 0.25, 'agy', { key: 'agy|agy-s2', costEstimated: true }),
    scRow('2026-W46', 'cl-s1', null, 'claude-code'),
  ]);
  const gh = { prView: () => pr, mergedPrs: () => [] };
  const r = await runReport(['--pr', '500'], bank, { cwd: tmp(), project: 'proj', gh });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^change type: code$/m);
  assert.match(r.stdout, /^session cost: .*agy: 0\.75 usd \(estimated\)/m);
  assert.match(r.stdout, /^session cost: .*claude-code: unknown/m);
});

test('usage errors for --pr exit 2 with usage on stderr', async () => {
  const bank = tmp();
  for (const args of [
    ['--pr'],
    ['--pr='],
    ['--pr', 'abc'],
    ['--pr', '0'],
    ['--pr', '-3'],
    ['--pr', '1.5'],
    ['--pr', '10', '--id', 'session-start-chars'],
    ['--pr', '10', '--all'],
  ]) {
    const r = await runReport(args, bank, { cwd: tmp(), project: 'proj', gh: { prView: () => null, mergedPrs: () => [] } });
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^usage:/);
  }
  const cli = runT(bank, 'audit', 'report', '--pr', 'abc');
  assert.equal(cli.status, 2);
  assert.match(cli.stderr, /^usage:/);
});

test('measure loader or compute error prints error under target measure instead of no dated series', async () => {
  const bank = tmp();
  writeLedger(bank, 'proj', '2026-11', [
    { t: '2026-11-11T09:00:00Z', cli: 'claude', session: 's1', actor: 't1', role: 'lead', branch: 'err-br', item: 'err-item', action: 'commit', detail: '' },
  ]);
  put(bank, 'work/proj/backlog/err-item.md', '---\nkind: feat\n---\n# Err\nMeasure: fix-prs-per-merged-pr\nTodo:\n');
  const pr = { number: 601, title: 'feat: err', headRefName: 'err-br', mergedAt: '2026-11-12T10:00:00Z', state: 'MERGED', files: [{ path: 'bin/a.mjs' }] };
  const r = await runReport(['--pr', '601'], bank, {
    cwd: tmp(),
    project: 'proj',
    gh: { prView: () => pr, mergedPrs: () => [] },
    runReport: async () => ({
      results: [{ id: 'fix-prs-per-merged-pr', period: null, value: null, n: 0, unit: 'ratio', missing: [], error: 'merged PRs unavailable' }],
      skippedRows: [],
      skippedMeasures: [],
    }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^target measure: fix-prs-per-merged-pr\n {2}error: merged PRs unavailable$/m);
  assert.doesNotMatch(r.stdout, /no dated series|before:|after:/);
});

test('in-progress current week is excluded from ended periods', async () => {
  const bank = tmp();
  writeLedger(bank, 'proj', '2026-11', [
    { t: '2026-11-05T09:00:00Z', cli: 'claude', session: 's1', actor: 't1', role: 'lead', branch: 'wk-br', item: 'wk-item', action: 'commit', detail: '' },
  ]);
  put(bank, 'work/proj/backlog/wk-item.md', '---\nkind: feat\n---\n# Wk\nMeasure: session-cost-usd-per-week\nTodo:\n');
  writeHistory(bank, [
    scRow('2026-W44', 's-before', 2, 'claude-code'),
    scRow('2026-W45', 's-merge', 3, 'claude-code'),
    scRow('2026-W46', 's-in-progress', 9, 'claude-code'),
  ]);
  const pr = { number: 602, title: 'feat: wk', headRefName: 'wk-br', mergedAt: '2026-11-05T10:00:00Z', state: 'MERGED', files: [{ path: 'bin/a.mjs' }] };
  const nowInW46 = Date.parse('2026-11-12T10:00:00Z');
  const r = await runReport(['--pr', '602'], bank, { cwd: tmp(), project: 'proj', now: nowInW46, gh: { prView: () => pr, mergedPrs: () => [] } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /before: \(1 ended\) 2026-W44 2 n=1 usd/);
  assert.match(r.stdout, /after: \(0 ended\) none/);
  assert.doesNotMatch(r.stdout, /2026-W46/);

  const bankOnlyCur = tmp();
  writeLedger(bankOnlyCur, 'proj', '2026-11', [
    { t: '2026-11-11T09:00:00Z', cli: 'claude', session: 's1', actor: 't1', role: 'lead', branch: 'wk-br', item: 'wk-item', action: 'commit', detail: '' },
  ]);
  put(bankOnlyCur, 'work/proj/backlog/wk-item.md', '---\nkind: feat\n---\n# Wk\nMeasure: session-cost-usd-per-week\nTodo:\n');
  writeHistory(bankOnlyCur, [scRow('2026-W46', 's-only', 9, 'claude-code')]);
  const r2 = await runReport(['--pr', '602'], bankOnlyCur, { cwd: tmp(), project: 'proj', now: nowInW46, gh: { prView: () => pr, mergedPrs: () => [] } });
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /^\s*no dated series$/m);
});

test('opencode parent session pulls child session costs and dedupes by row key', async () => {
  const bank = tmp();
  writeLedger(bank, 'proj', '2026-11', [
    { t: '2026-11-11T09:00:00Z', cli: 'opencode', session: 'ses_p', actor: 't1', role: 'lead', branch: 'oc-br', item: 'oc-item', action: 'commit', detail: '' },
    { t: '2026-11-11T09:05:00Z', cli: 'opencode', session: 'ses_c', actor: 't2', role: 'implementer', branch: 'oc-br', item: 'oc-item', action: 'commit', detail: '' },
  ]);
  writeHistory(bank, [
    scRow('2026-W45', 'ses_p', 0.5, 'opencode', { key: 'opencode|ses_p', parent: null }),
    scRow('2026-W45', 'ses_c', 0.3, 'opencode', { key: 'opencode|ses_c', parent: 'ses_p' }),
  ]);
  const pr = { number: 603, title: 'feat: oc', headRefName: 'oc-br', mergedAt: '2026-11-12T10:00:00Z', state: 'MERGED', files: [{ path: 'bin/a.mjs' }] };
  const r = await runReport(['--pr', '603'], bank, { cwd: tmp(), project: 'proj', gh: { prView: () => pr, mergedPrs: () => [] } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^session cost: opencode: 0\.8 usd$/m);

  const bankParentOnly = tmp();
  writeLedger(bankParentOnly, 'proj', '2026-11', [
    { t: '2026-11-11T09:00:00Z', cli: 'opencode', session: 'ses_p', actor: 't1', role: 'lead', branch: 'oc-br', item: 'oc-item', action: 'commit', detail: '' },
  ]);
  writeHistory(bankParentOnly, [
    scRow('2026-W45', 'ses_p', 0.5, 'opencode', { key: 'opencode|ses_p', parent: null }),
    scRow('2026-W45', 'ses_c', 0.3, 'opencode', { key: 'opencode|ses_c', parent: 'ses_p' }),
  ]);
  const r2 = await runReport(['--pr', '603'], bankParentOnly, { cwd: tmp(), project: 'proj', gh: { prView: () => pr, mergedPrs: () => [] } });
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /^session cost: opencode: 0\.8 usd$/m);
});

test('perDay measure rows with YYYY-MM-DD in id suffix compare before/after by day and exclude current day', async () => {
  const bank = tmp();
  writeLedger(bank, 'proj', '2026-02', [
    { t: '2026-02-10T09:00:00Z', cli: 'claude', session: 's1', actor: 't1', role: 'lead', branch: 'mo-br', item: 'mo-item', action: 'commit', detail: '' },
  ]);
  put(bank, 'work/proj/backlog/mo-item.md', '---\nkind: feat\n---\n# Mo\nMeasure: fix-prs-per-merged-pr\nTodo:\n');
  const pr = { number: 604, title: 'feat: mo', headRefName: 'mo-br', mergedAt: '2026-02-15T10:00:00Z', state: 'MERGED', files: [{ path: 'bin/a.mjs' }] };
  const syntheticPrs = [
    { mergedAt: '2026-01-10T00:00:00Z', title: 'fix: jan bug' },
    { mergedAt: '2026-01-20T00:00:00Z', title: 'feat: jan feat' },
    { mergedAt: '2026-02-15T10:00:00Z', title: 'feat: mo' },
    { mergedAt: '2026-03-05T00:00:00Z', title: 'fix: mar bug' },
    { mergedAt: '2026-04-10T00:00:00Z', title: 'fix: apr current' },
  ];
  const nowInApril = Date.parse('2026-04-10T00:00:00Z');
  const r = await runReport(['--pr', '604'], bank, {
    cwd: tmp(),
    project: 'proj',
    now: nowInApril,
    gh: {
      prView: () => pr,
      mergedPrs: () => [
        { number: 604, title: pr.title, mergedAt: pr.mergedAt },
        { number: 605, title: 'chore: same day', mergedAt: '2026-02-15T12:00:00Z' },
      ],
    },
    runReport: async () => ({
      results: runMeasure(fixPrsMeasure, {}, { now: nowInApril, forever: { prs: syntheticPrs } }),
      skippedRows: [],
      skippedMeasures: [],
    }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /series: fix-prs-per-merged-pr\n/);
  assert.match(r.stdout, /before: \(2 ended\) 2026-01-10 1 n=1 ratio; 2026-01-20 0 n=1 ratio/);
  assert.match(r.stdout, /merge period \(excluded\): 2026-02-15/);
  assert.match(r.stdout, /after: \(1 ended\) 2026-03-05 1 n=1 ratio/);
  assert.doesNotMatch(r.stdout, /2026-04-10/);
  assert.match(r.stdout, /^same-period PRs: #605 chore: same day \(2026-02-15\)$/m);
});

test('perLogMonth measure with current:true still yields ended monthly before/after series including platform splits', async () => {
  const bank = tmp();
  writeLedger(bank, 'proj', '2026-02', [
    { t: '2026-02-10T09:00:00Z', cli: 'opencode', session: 'ses_1', actor: 't1', role: 'lead', branch: 'cl-br', item: 'cl-item', action: 'commit', detail: '' },
  ]);
  put(bank, 'work/proj/backlog/cl-item.md', '---\nkind: feat\n---\n# Cl\nMeasure: corrects-lines-per-month\nTodo:\n');
  const pr = { number: 606, title: 'feat: cl', headRefName: 'cl-br', mergedAt: '2026-02-15T10:00:00Z', state: 'MERGED', files: [{ path: 'prompts/protocol/protocol.md' }] };
  const nowInApril = Date.parse('2026-04-10T00:00:00Z');
  const tree = {
    logs: [
      { name: 'a.md', date: '2026-01-10', platform: 'opencode', text: '- CORRECTS knowledge/p/a.md: x\n- CORRECTS knowledge/p/b.md: y\n' },
      { name: 'b.md', date: '2026-02-12', platform: 'opencode', text: '- CORRECTS knowledge/p/c.md: z\n' },
      { name: 'c.md', date: '2026-03-08', platform: 'opencode', text: '- CORRECTS knowledge/p/d.md: w\n' },
      { name: 'd.md', date: '2026-04-02', platform: 'opencode', text: '- CORRECTS knowledge/p/e.md: cur\n' },
    ],
    stubs: [],
  };
  const r = await runReport(['--pr', '606'], bank, {
    cwd: tmp(),
    project: 'proj',
    now: nowInApril,
    gh: { prView: () => pr, mergedPrs: () => [] },
    runReport: async () => ({
      results: runMeasure(correctsMeasure, {}, { now: nowInApril, forever: { 'bank-tree': tree } }),
      skippedRows: [],
      skippedMeasures: [],
    }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /series: corrects-lines-per-month\n/);
  assert.match(r.stdout, /series: corrects-lines-per-month\.opencode\n/);
  assert.match(r.stdout, /before: \(1 ended\) 2026-01 2 n=1 lines/);
  assert.match(r.stdout, /merge period \(excluded\): 2026-02/);
  assert.match(r.stdout, /after: \(1 ended\) 2026-03 1 n=1 lines/);
  assert.doesNotMatch(r.stdout, /2026-04/);
});

test('mixed week and day measure rows compare each row by its own kind and day measure excludes same-week other-day PRs', async () => {
  const bank = tmp();
  writeLedger(bank, 'proj', '2026-12', [
    { t: '2026-12-10T09:00:00Z', cli: 'claude', session: 's1', actor: 't1', role: 'lead', branch: 'mix-br', item: 'mix-item', action: 'commit', detail: '' },
  ]);
  put(bank, 'work/proj/backlog/mix-item.md', '---\nkind: feat\n---\n# Mix\nMeasure: session-cost-usd-per-week\nTodo:\n');
  const pr = { number: 700, title: 'feat: mix', headRefName: 'mix-br', mergedAt: '2026-12-10T10:00:00Z', state: 'MERGED', files: [{ path: 'bin/a.mjs' }] };
  const gh = {
    prView: () => pr,
    mergedPrs: () => [
      { number: 700, title: pr.title, mergedAt: pr.mergedAt },
      { number: 701, title: 'fix: same day', mergedAt: '2026-12-10T18:00:00Z' },
      { number: 702, title: 'fix: same week other day', mergedAt: '2026-12-09T12:00:00Z' },
    ],
  };
  const nowAfter = Date.parse('2026-12-15T00:00:00Z');
  const r = await runReport(['--pr', '700'], bank, {
    cwd: tmp(),
    project: 'proj',
    now: nowAfter,
    gh,
    runReport: async () => ({
      results: [
        { id: 'session-cost-usd-per-week.claude-code', period: '2026-12-09', value: 2, n: 1, unit: 'usd' },
        { id: 'session-cost-usd-per-week.claude-code', period: '2026-W48', value: 5, n: 2, unit: 'usd' },
        { id: 'session-cost-usd-per-week.claude-code', period: '2026-12-10', value: 4, n: 1, unit: 'usd' },
        { id: 'session-cost-usd-per-week.claude-code', period: '2026-12-11', value: 1, n: 1, unit: 'usd' },
      ],
      skippedRows: [],
      skippedMeasures: [],
    }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /before: \(2 ended\) 2026-W48 5 n=2 usd; 2026-12-09 2 n=1 usd/);
  assert.match(r.stdout, /merge period \(excluded\): 2026-12-10/);
  assert.match(r.stdout, /after: \(1 ended\) 2026-12-11 1 n=1 usd/);
  assert.match(r.stdout, /^same-period PRs: #701 fix: same day \(2026-12-10\)$/m);
  assert.doesNotMatch(r.stdout, /#702 fix: same week other day/);
});

test('same-period PRs read the merged-PRs cache once across runs and report --offline instead of calling gh', async () => {
  const { prImpact } = await import('./pr-impact.mjs');
  const bank = tmp();
  const pr = { number: 701, title: 'feat: x', headRefName: 'b-x', mergedAt: '2026-11-10T10:00:00Z', state: 'MERGED', files: [] };
  let calls = 0;
  const gh = { prView: () => pr, mergedPrs: () => { calls++; return [{ number: 702, title: 'fix: y', mergedAt: '2026-11-11T10:00:00Z' }]; } };
  const cwd = tmp();
  const first = /** @type {any} */ (await prImpact({ pr: 701, bank, cwd, project: 'proj', gh, runReport: async () => ({ skippedMeasures: [], results: [] }) }));
  const second = /** @type {any} */ (await prImpact({ pr: 701, bank, cwd, project: 'proj', gh, runReport: async () => ({ skippedMeasures: [], results: [] }) }));
  assert.equal(first.samePeriodPrs.prs.length, 1);
  assert.equal(second.samePeriodPrs.prs.length, 1);
  assert.equal(calls, 1);
  const off = /** @type {any} */ (await prImpact({ pr: 701, bank: tmp(), cwd: tmp(), project: 'proj', gh, offline: true, runReport: async () => ({ skippedMeasures: [], results: [] }) }));
  assert.deepEqual(off.samePeriodPrs, { status: 'missing', reason: '--offline', prs: [] });
  assert.equal(calls, 1);
});

test('same-period PRs cache is keyed by repo: another repo neither reads nor overwrites it', async () => {
  const { prImpact } = await import('./pr-impact.mjs');
  const bank = tmp();
  const pr = { number: 701, title: 'feat: x', headRefName: 'b-x', mergedAt: '2026-11-10T10:00:00Z', state: 'MERGED', files: [] };
  const ghFor = (/** @type {number} */ n) => ({ prView: () => pr, mergedPrs: () => [{ number: n, title: `pr ${n}`, mergedAt: '2026-11-11T10:00:00Z' }] });
  const run = async (/** @type {string} */ cwd, /** @type {number} */ n) => /** @type {any} */ (await prImpact({ pr: 701, bank, cwd, project: 'proj', gh: ghFor(n), runReport: async () => ({ skippedMeasures: [], results: [] }) }));
  const repoA = tmp(), repoB = tmp();
  assert.deepEqual((await run(repoA, 9001)).samePeriodPrs.prs.map((/** @type {any} */ p) => p.number), [9001]);
  assert.deepEqual((await run(repoB, 6)).samePeriodPrs.prs.map((/** @type {any} */ p) => p.number), [6]);
  assert.deepEqual((await run(repoB, 7)).samePeriodPrs.prs.map((/** @type {any} */ p) => p.number), [6], 'repo B reads its own fresh cache');
  assert.deepEqual((await run(repoA, 9002)).samePeriodPrs.prs.map((/** @type {any} */ p) => p.number), [9001], 'repo A entry survives the repo B write');
});
