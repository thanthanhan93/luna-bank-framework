import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../testkit.mjs';
import { HISTORY_REL, readHistory } from '../../entity/audit-history.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { runMeasures } from './measure-run.mjs';
import { migrateCurateRunV4 } from './curate-run-v4-migrate.mjs';

const SNAPSHOT_AT = '2026-11-27T10:00:00.000Z';
const WITH_DIR = '20261110-100000-p', LEDGER_ONLY = '20261111-100000-p';

/** @param {string} run @param {string} state */
const v3 = (run, state) => ({ v: 3, kind: 'curate-run', key: `${run}|${state}`, week: '2026-W46', day: '2026-11-10', at: SNAPSHOT_AT, run, project: 'p', state, source: 'dir', step: null, class: null, costUsd: null, costUnknown: null, roleCosts: null, durationMs: 5, manual: null, drafts: null, newNotes: null, updates: null, applied: null, declined: null, vetoed: null, appliedByKind: null, declinedByKind: null, vetoedByKind: null, skippedByKind: null, findings: null, committed: false, files: [] });

/** @param {string} bank @param {string} rel @param {unknown} data */
const put = (bank, rel, data) => { const f = join(curateDir(bank), WITH_DIR, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, JSON.stringify(data)); };

function bankWithV3Rows() {
  const bank = tmp();
  mkdirSync(join(bank, 'audit'), { recursive: true });
  put(bank, 'claims-fact.json', [{}, {}, {}]);
  put(bank, 'claims-lesson.json', [{}, {}]);
  put(bank, 'write/manifest.json', [{ status: 'new', target: 'global/n1.md' }, { status: 'skip', target: 'p/n3.md' }]);
  put(bank, 'draft/drafts.json', [{ target: 'skills/p/b/SKILL.md' }]);
  put(bank, 'apply/apply.json', { applied: [{ target: 'skills/p/b/SKILL.md' }], declined: [], vetoed: [] });
  writeFileSync(join(bank, HISTORY_REL), [v3(WITH_DIR, 'ready'), v3(LEDGER_ONLY, 'failed')].map(r => JSON.stringify(r)).join('\n') + '\n');
  return bank;
}

const byRun = (/** @type {string} */ bank) => Object.fromEntries(readHistory(bank, { check: true }).map(r => [r.run, r]));

test('a stored v3 curate-run row whose run dir exists is re-filed as v4 with the dir fields and its stored identity kept', () => {
  const bank = bankWithV3Rows();
  assert.equal(migrateCurateRunV4(bank), 1);
  const r = byRun(bank)[WITH_DIR];
  assert.deepEqual([r.v, r.key, r.at, r.day, r.week, r.state], [4, `${WITH_DIR}|ready`, SNAPSHOT_AT, '2026-11-10', '2026-W46', 'ready']);
  assert.deepEqual([r.claimsFact, r.claimsLesson, r.draftedByKind], [3, 2, { note: 2, skill: 1, rule: 0 }]);
  assert.deepEqual(r.appliedByScope, { note: { project: 0, global: 1 }, skill: { project: 1, global: 0 }, rule: { project: 0, global: 0 } });
});

test('a stored row of a run with no dir stays as stored, and a rerun returns 0', () => {
  const bank = bankWithV3Rows();
  migrateCurateRunV4(bank);
  const ledger = byRun(bank)[LEDGER_ONLY];
  assert.deepEqual([ledger.v, ledger.claimsFact], [3, undefined]);
  assert.equal(migrateCurateRunV4(bank), 0);
});

test('after the migration the curate-funnel measure counts the migrated run', async () => {
  const bank = bankWithV3Rows();
  migrateCurateRunV4(bank);
  const { results } = await runMeasures({ bank, ids: ['curate-funnel'], now: Date.UTC(2026, 10, 27) });
  const claims = results.filter(x => x.id === 'curate-funnel.knowledge.claims' && x.period === '2026-11-10');
  assert.deepEqual(claims.map(x => x.value), [3]);
});
