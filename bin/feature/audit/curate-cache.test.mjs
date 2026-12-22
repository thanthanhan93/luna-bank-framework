import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCurateCache } from './curate-cache.mjs';

const NOW_MS = new Date(2026, 10, 25, 12, 0, 0).getTime();

test('readCurateCache returns empty structure when .cache/curate is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'curate-cache-empty-'));
  try {
    const c = readCurateCache(root, NOW_MS);
    assert.equal(c.totalRuns, 0);
    assert.equal(c.roleCalls, 0);
    assert.ok(c.failClasses instanceof Map);
    assert.ok(c.retryByRole instanceof Map);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readCurateCache aggregates runs, role retries, funnels, scopeCounts, and findings', () => {
  const root = mkdtempSync(join(tmpdir(), 'curate-cache-full-'));
  try {
    const curateRoot = join(root, '.cache', 'curate');
    const r1 = join(curateRoot, '20261124-120000-proj');
    mkdirSync(join(r1, 'validate'), { recursive: true });
    mkdirSync(join(r1, 'write'), { recursive: true });
    mkdirSync(join(r1, 'draft'), { recursive: true });
    mkdirSync(join(r1, 'apply'), { recursive: true });

    const day24 = new Date(2026, 10, 24, 10, 0, 0).getTime();
    writeFileSync(join(curateRoot, 'runs.jsonl'), [
      { run: '20261124-120000-proj', state: 'ready', manual: true, costUsd: 1.2, durationMs: 60000, at: day24 },
      { run: '20261124-123000-proj', state: 'closed', costUsd: 0.2, durationMs: 10000, at: day24 },
      { run: '20261124-130000-proj', state: 'failed', class: 'timeout', step: 'draft', costUsd: 0.5, durationMs: 30000, at: day24 },
    ].map((r) => JSON.stringify(r)).join('\n') + '\n');

    writeFileSync(join(r1, 'roles.jsonl'), [
      { role: 'extractor', attempt: 1, ok: true, costUsd: 0.4, at: day24 },
      { role: 'drafter', attempt: 2, ok: true, costUsd: 0.3, at: day24 },
      { kind: 'verify', attempt: 1, ok: false, at: day24 },
    ].map((r) => JSON.stringify(r)).join('\n') + '\n');

    writeFileSync(join(r1, 'validate', 'claims-fact.json'), JSON.stringify([{ id: 1 }, { id: 2 }]));
    writeFileSync(join(r1, 'validate', 'claims-lesson.json'), JSON.stringify([{ id: 3 }]));
    writeFileSync(join(r1, 'write', 'manifest.json'), JSON.stringify([
      { status: 'new', scope: 'project' },
      { status: 'updated', scope: 'global' },
      { status: 'skip', scope: 'project' },
    ]));
    writeFileSync(join(r1, 'draft', 'drafts.json'), JSON.stringify([
      { kind: 'skill' },
      { kind: 'rule', skip: true },
    ]));
    writeFileSync(join(r1, 'apply', 'apply.json'), JSON.stringify([
      { outcome: 'applied', kind: 'skill', target: 'global/s1.md' },
      { outcome: 'declined', kind: 'rule', reason: 'too specific' },
    ]));
    writeFileSync(join(r1, 'findings.jsonl'), JSON.stringify({ step: 'verify', severity: 'fail', message: 'verify failed' }) + '\n');

    const c = readCurateCache(root, NOW_MS);
    assert.equal(c.totalRuns, 3);
    assert.equal(c.okRuns, 2);
    assert.equal(c.failRuns, 1);
    assert.equal(c.manualRuns, 1);
    assert.equal(c.failedCost, 0.5);
    assert.equal(c.failClasses.get('timeout'), 1);
    assert.equal(c.failClasses.get('unknown'), undefined);
    assert.equal(c.roleCalls, 2);
    assert.equal(c.retryCalls, 1);
    assert.equal(c.retryByRole.get('drafter'), 1);
    assert.equal(c.retryCostByRole.get('drafter'), 0.3);
    assert.equal(c.claimsFact, 2);
    assert.equal(c.claimsLesson, 1);
    assert.equal(c.notesNew, 1);
    assert.equal(c.notesUpdated, 1);
    assert.equal(c.notesSkip, 1);
    assert.equal(c.draftsTotal, 2);
    assert.equal(c.draftsSkill, 1);
    assert.equal(c.draftsRule, 1);
    assert.equal(c.appliedCount, 1);
    assert.equal(c.appliedSkill, 1);
    assert.equal(c.declinedCount, 1);
    assert.deepEqual(c.scopeCounts.note, { project: 1, global: 1 });
    assert.deepEqual(c.scopeCounts.skill, { project: 0, global: 1 });
    assert.equal(c.findingsSev.get('fail'), 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
