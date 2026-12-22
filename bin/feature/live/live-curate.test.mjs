import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLiveCurate } from './live-curate.mjs';

/** @param {string} p @param {unknown} v */
const wjson = (p, v) => writeFileSync(p, JSON.stringify(v));

test('readLiveCurate reads in-flight run, funnel, extractor batch times, and windowed runs', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-curate-'));
  const bank = join(root, 'bank');
  const cache = join(bank, '.cache', 'curate');
  try {
    const now = Date.parse('2026-12-08T12:00:00.000Z');
    const r1 = '20261208-090000-alpha';
    const r2 = '20261208-115500-alpha';
    const rOld = '20261125-100000-alpha';

    mkdirSync(join(cache, r1, 'apply'), { recursive: true });
    mkdirSync(join(cache, r1, 'validate'), { recursive: true });
    wjson(join(cache, r1, 'status.json'), { state: 'ready', step: 'verify', costUsd: 0.35, at: now - 3_600_000 });
    wjson(join(cache, r1, 'apply', 'apply.json'), { applied: [{ target: 'rules/a.md' }, { target: 'skills/b.md' }], declined: [], vetoed: [] });

    mkdirSync(join(cache, r2, 'validate'), { recursive: true });
    mkdirSync(join(cache, r2, 'write'), { recursive: true });
    mkdirSync(join(cache, r2, 'draft'), { recursive: true });
    mkdirSync(join(cache, r2, 'apply'), { recursive: true });
    wjson(join(cache, r2, 'status.json'), { state: 'running', step: 'extract', costUsd: 0.12, at: now - 30_000 });
    wjson(join(cache, r2, 'validate', 'claims-fact.json'), [{ id: 1 }, { id: 2 }]);
    wjson(join(cache, r2, 'validate', 'claims-lesson.json'), [{ id: 3 }]);
    wjson(join(cache, r2, 'write', 'manifest.json'), [{ status: 'new', target: 'knowledge/a.md' }, { status: 'skip', target: 'knowledge/b.md' }]);
    wjson(join(cache, r2, 'draft', 'drafts.json'), [{ kind: 'rule', target: 'rules/x.md', skip: false }, { kind: 'skill', target: 'skills/y.md', skip: true }]);
    wjson(join(cache, r2, 'apply', 'apply.json'), { applied: [{ target: 'rules/x.md' }], declined: [], vetoed: [] });
    writeFileSync(
      join(cache, r2, 'roles.jsonl'),
      [
        JSON.stringify({ role: 'extractor', attempt: 1, ok: true, durationMs: 52_000 }),
        JSON.stringify({ role: 'extractor', attempt: 2, ok: true, durationMs: 95_000 }),
        JSON.stringify({ role: 'writer', attempt: 1, ok: true, durationMs: 20_000 }),
      ].join('\n') + '\n',
    );

    const oldAt = now - 13 * 86_400_000;
    const prevAt = now - 86_400_000;
    writeFileSync(
      join(cache, 'runs.jsonl'),
      [
        JSON.stringify({ run: rOld, project: 'alpha', state: 'failed', step: 'extract', class: 'timeout', costUsd: 0.5, durationMs: 600_000, at: oldAt }),
        JSON.stringify({ run: '20261207-100000-alpha', project: 'alpha', state: 'failed', step: 'verify', class: 'content', costUsd: 0.2, durationMs: 180_000, at: prevAt }),
        JSON.stringify({ run: r1, project: 'alpha', state: 'ready', costUsd: 0.35, durationMs: 240_000, at: now - 3_600_000 }),
      ].join('\n') + '\n',
    );

    const res = readLiveCurate({ bank, win: 'today', now });
    assert.equal(res.win, 'today');
    assert.equal(res.inFlight?.run, r2);
    assert.equal(res.inFlight?.stepKey, 'extract');
    assert.equal(res.inFlight?.elapsedMs, 300_000);
    assert.equal(res.inFlight?.costUsd, 0.12);

    assert.equal(res.summary.runs, 1);
    assert.equal(res.summary.failed, 0);
    assert.equal(res.summary.prevRuns, 1);
    assert.equal(res.summary.prevFailed, 1);
    assert.equal(res.summary.spendUsd, 0.35);
    assert.equal(res.summary.accepted, 2);
    assert.equal(res.summary.acceptedPerRun, 2);

    assert.deepEqual(res.funnel, { run: r2, claims: 3, grouped: 4, drafts: 2, applied: 2, committed: 0 });
    assert.equal(res.batches.length, 3);
    assert.equal(res.batches[0].durationMs, 52_000);
    assert.equal(res.batches[1].durationMs, 95_000);
    assert.equal(res.batches[2].running, true);
    assert.equal(res.runs.length, 1);

    const monthRes = readLiveCurate({ bank, win: '1m', now });
    assert.equal(monthRes.summary.runs, 3);
    assert.equal(monthRes.summary.failed, 2);
    assert.equal(monthRes.runs.length, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readLiveCurate treats stale running status as idle and maps ground/draft/write/verify steps', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-curate-idle-'));
  const bank = join(root, 'bank');
  const cache = join(bank, '.cache', 'curate');
  try {
    const now = Date.parse('2026-12-08T12:00:00.000Z');
    const r1 = '20261208-080000-alpha';
    mkdirSync(join(cache, r1, 'apply'), { recursive: true });
    wjson(join(cache, r1, 'status.json'), { state: 'running', step: 'validate', costUsd: 0.1, at: now - 12_000_000 });
    wjson(join(cache, r1, 'apply', 'apply.json'), { applied: [{ target: 'rules/a.md' }], declined: [], vetoed: [] });
    writeFileSync(join(cache, r1, 'committed.txt'), 'ok\n');
    writeFileSync(
      join(cache, 'runs.jsonl'),
      JSON.stringify({ run: r1, project: 'alpha', state: 'failed', step: 'validate', class: 'timeout', costUsd: 0.1, durationMs: 120_000, at: now - 3_600_000 }) + '\n',
    );

    const idleRes = readLiveCurate({ bank, win: 'today', now });
    assert.equal(idleRes.inFlight, null);
    assert.equal(idleRes.lastRun?.run, r1);
    assert.equal(idleRes.lastRun?.state, 'failed');
    assert.equal(idleRes.funnel.committed, 1);

    const r2 = '20261208-115800-alpha';
    mkdirSync(join(cache, r2), { recursive: true });
    wjson(join(cache, r2, 'status.json'), { state: 'running', step: 'inputs', at: now - 5_000 });
    assert.equal(readLiveCurate({ bank, win: 'today', now }).inFlight?.stepKey, 'ground');

    wjson(join(cache, r2, 'status.json'), { state: 'running', step: 'write', at: now - 5_000 });
    assert.equal(readLiveCurate({ bank, win: 'today', now }).inFlight?.stepKey, 'write');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readLiveCurate counts a closed run as ok (not failed)', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-curate-closed-'));
  const bank = join(root, 'bank');
  const cache = join(bank, '.cache', 'curate');
  try {
    const now = Date.parse('2026-12-08T12:00:00.000Z');
    const r = '20261208-100000-alpha';
    mkdirSync(join(cache, r), { recursive: true });
    wjson(join(cache, r, 'status.json'), { state: 'closed', at: now - 60_000 });
    writeFileSync(join(cache, 'runs.jsonl'), JSON.stringify({ run: r, project: 'alpha', state: 'closed', costUsd: 0.05, durationMs: 1000, at: now - 60_000 }) + '\n');
    const res = readLiveCurate({ bank, win: 'today', now });
    assert.equal(res.summary.runs, 1);
    assert.equal(res.summary.failed, 0);
    assert.equal(res.runs[0].ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readLiveCurate counts a run id once when runs.jsonl repeats it, keeping the latest row', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-curate-dedupe-'));
  const bank = join(root, 'bank');
  const cache = join(bank, '.cache', 'curate');
  try {
    const now = Date.parse('2026-12-08T12:00:00.000Z');
    const dup = '20261208-090000-alpha';
    mkdirSync(join(cache, dup), { recursive: true });
    writeFileSync(
      join(cache, 'runs.jsonl'),
      [
        JSON.stringify({ run: dup, project: 'alpha', state: 'failed', step: 'verify', class: 'timeout', costUsd: 0.4, durationMs: 1000, at: now - 7_200_000 }),
        JSON.stringify({ run: dup, project: 'alpha', state: 'ready', costUsd: 0.5, durationMs: 2000, at: now - 3_600_000 }),
        JSON.stringify({ run: '20261208-100000-alpha', project: 'alpha', state: 'ready', costUsd: 0.1, durationMs: 1000, at: now - 1_800_000 }),
      ].join('\n') + '\n',
    );
    const res = readLiveCurate({ bank, win: 'today', now });
    assert.equal(res.summary.runs, 2);
    assert.equal(res.summary.failed, 0);
    assert.equal(res.summary.spendUsd, 0.6);
    assert.equal(res.runs.length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readLiveCurate funnel counts drafts, applied and committed in one unit: rules, skills and notes', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-curate-unit-'));
  const bank = join(root, 'bank');
  const cache = join(bank, '.cache', 'curate');
  try {
    const now = Date.parse('2026-12-08T12:00:00.000Z');
    const r = '20261208-102435-alpha';
    for (const d of ['write', 'draft', 'apply']) mkdirSync(join(cache, r, d), { recursive: true });
    wjson(join(cache, r, 'status.json'), { state: 'ready', step: 'verify', at: now - 60_000 });
    wjson(join(cache, r, 'write', 'manifest.json'), [{ status: 'new', target: 'knowledge/a.md' }, { status: 'updated', target: 'knowledge/b.md' }, { status: 'skip', target: 'knowledge/c.md' }]);
    wjson(join(cache, r, 'draft', 'drafts.json'), [{ kind: 'rule', target: 'rules/x.md' }, { kind: 'skill', target: 'skills/y.md' }, { kind: 'rule', target: 'rules/z.md', skip: true }]);
    wjson(join(cache, r, 'apply', 'apply.json'), { applied: [{ target: 'rules/x.md' }, { target: 'skills/y.md' }], declined: [], vetoed: [] });
    writeFileSync(join(cache, r, 'committed.txt'), 'ok\n');
    writeFileSync(join(cache, 'runs.jsonl'), JSON.stringify({ run: r, project: 'alpha', state: 'ready', costUsd: 0.1, durationMs: 1000, at: now - 60_000 }) + '\n');
    const f = readLiveCurate({ bank, win: 'today', now }).funnel;
    assert.equal(f.drafts, 4);
    assert.equal(f.applied, 4);
    assert.equal(f.committed, 4);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
