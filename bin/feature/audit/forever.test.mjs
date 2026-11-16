import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FOREVER } from './forever.mjs';
import { runMeasures } from './measure-run.mjs';

test('bank tree exposes current notes and logs', () => {
  const bank = mkdtempSync(join(tmpdir(), 'audit-forever-'));
  try {
    mkdirSync(join(bank, 'knowledge', 'global'), { recursive: true });
    mkdirSync(join(bank, 'work', 'global', 'log'), { recursive: true });
    writeFileSync(join(bank, 'knowledge', 'global', 'a.md'), '---\ncreated: 2026-01-01\nsummary: Test\n---\n');
    writeFileSync(join(bank, 'work', 'global', 'log', '2026-01-01-1200-test.md'), 'test');
    const tree = FOREVER['bank-tree']({ bank });
    assert.equal(tree.notes[0].rel, 'knowledge/global/a.md');
    assert.equal(tree.logs[0].text, 'test');
  } finally { rmSync(bank, { recursive: true, force: true }); }
});

test('offline skips measures requiring merged PRs', async () => {
  const list = [{ name: 'example', load: async () => ({ default: { id: 'example', inputs: { kinds: {}, forever: ['prs'] } } }) }];
  const result = await runMeasures({ bank: tmpdir(), offline: true, list });
  assert.deepEqual(result.skippedMeasures, ['example']);
});

test('repo loader reads the committed orchestrate tree', () => {
  assert.match(FOREVER.repo({}).orchestrateTree, /orchestrate\//);
});
