import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runMeasure } from './measure-run.mjs';
import { line, reportMain } from './report.mjs';
import measure from './measure/orchestrate-skill-bytes.mjs';

test('current tree measure marks its result and report line', () => {
  const [result] = runMeasure(measure, {}, { now: 0, forever: { repo: { orchestrateTree: '100644 blob abc 42\tarchive/agent-skills/orchestration/orchestrate/SKILL.md' } } });
  assert.equal(result.current, true);
  assert.match(line(result), /\(current\)$/);
});

test('JSON report names offline skipped measures', async () => {
  const old = console.log, lines = [];
  console.log = x => lines.push(x);
  try {
    assert.equal(await reportMain(['--json', '--all', '--offline'], '/nonexistent'), 0);
    const output = JSON.parse(lines.join(''));
    assert.ok(Array.isArray(output.results));
    assert.deepEqual(output.skipped, ['hq-no-rework-share-proxy', 'pr-open-to-merge-hours-median-proxy', 'fix-prs-per-merged-pr', 'curate-fix-prs-per-month'].sort());
  } finally { console.log = old; }
});
