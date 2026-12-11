import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp, runT } from '../../testkit.mjs';
import { today } from '../../infra/time.mjs';
import { HISTORY_REL, readHistory } from '../../entity/audit-history.mjs';
import { isoWeek } from '../../entity/period.mjs';

const fakeBin = tmp();
writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\nexit 1\n');
chmodSync(join(fakeBin, 'gh'), 0o755);
process.env.PATH = `${fakeBin}:${process.env.PATH}`;
process.env.CLAUDE_CONFIG_DIR = tmp();
process.env.SA_ROUTER_DB = join(tmp(), 'absent.sqlite');
process.env.BANK_OPENCODE_DB = join(tmp(), 'absent.db');
process.env.BANK_AGY_DIR = join(tmp(), 'absent-agy');

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), 'snapshot.golden.jsonl');
/** @param {string} b @param {string} rel @param {unknown} s */
const put = (b, rel, s) => { const f = join(b, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, typeof s === 'string' ? s : JSON.stringify(s)); };

function fixtureBank() {
  const b = tmp();
  mkdirSync(join(b, 'work', 'p'), { recursive: true });
  const R1 = '20261020-101010-p', R2 = '20261021-101010-p';
  put(b, `.cache/curate/${R1}/drafts.json`, [{ target: 'rules/global/a.md' }, { target: 'skills/global/s/SKILL.md', skip: 'x' }]);
  put(b, `.cache/curate/${R1}/apply.json`, { applied: [{ target: 'rules/global/a.md', kind: 'rule' }], declined: [{ target: 'skills/global/s/SKILL.md' }], vetoed: [] });
  put(b, `.cache/curate/${R1}/committed.txt`, 'abc\n');
  put(b, `.cache/curate/${R2}/status.json`, { state: 'ready', project: 'p', counts: { drafts: 3, newNotes: 1, updates: 0 }, costUsd: 1.5, costUnknown: 0, roleCosts: { drafter: 1.5 }, at: 1 });
  appendFileSync(join(b, '.cache', 'curate', 'runs.jsonl'), JSON.stringify({ run: '20261001-000000-p', project: 'p', state: 'failed', step: 'verify', class: 'content', costUsd: 0.5, costUnknown: 0, durationMs: 9, at: 1 }) + '\n');
  return b;
}

/** @param {string} b */
const normalized = b => {
  const hist = readHistory(b).filter(r => r.kind !== 'measure');
  const snap = hist.find(r => r.kind === 'snapshot');
  const day = typeof snap?.at === 'string' ? snap.at.slice(0, 10) : '';
  const wk = isoWeek(new Date(today() + 'T12:00:00'));
  return hist
    .map(row => {
      if (row.kind === 'context-size') return { kind: row.kind, key: row.key };
      const r = { ...row }; delete r.at; return r;
    })
    .map(r => {
      let s = JSON.stringify(r).replaceAll(wk, '<current>');
      if (day) s = s.replaceAll(day, '<day>');
      return s;
    }).sort().join('\n') + '\n';
};

test('audit snapshot on a fixture bank writes the golden rows, and a rerun appends nothing', () => {
  const b = fixtureBank();
  const r1 = runT(b, 'audit', 'snapshot');
  assert.equal(r1.status, 0, r1.stderr);
  const got = normalized(b);
  if (process.env.UPDATE_GOLDEN) writeFileSync(GOLDEN, got);
  assert.equal(got, readFileSync(GOLDEN, 'utf8'));
  const before = readFileSync(join(b, HISTORY_REL), 'utf8');
  assert.equal(runT(b, 'audit', 'snapshot').status, 0);
  assert.equal(readFileSync(join(b, HISTORY_REL), 'utf8'), before);
});
