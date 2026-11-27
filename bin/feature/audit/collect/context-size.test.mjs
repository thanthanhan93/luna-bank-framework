import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';

const bank = mkdtempSync(join(tmpdir(), 'context-size-test-'));
const claudeDir = mkdtempSync(join(tmpdir(), 'context-size-claude-'));
after(() => {
  rmSync(bank, { recursive: true, force: true });
  rmSync(claudeDir, { recursive: true, force: true });
});

process.env.BANK_GIT_TIMEOUT_MS ??= '60000';
process.env.BANK_ADAPTER_TIMEOUT_MS ??= '60000';
process.env.MEMORY_BANK = bank;
process.env.CLAUDE_CONFIG_DIR = claudeDir;
process.env.BANK_CTX_WARN_CHARS = '45000';

const { checkRow } = await import('../../../entity/audit-kinds.mjs');
const { appendRows, isoWeek, readHistory } = await import('../../../entity/audit-history.mjs');
const { default: collector } = await import('./context-size.mjs');

function put(rel, content) {
  const f = join(bank, rel);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, content);
}

test('context-size collect(): measures raw bank layer files per scope and emits schema-valid rows', async () => {
  put('rules/global/g-rule.md', '---\ntitle: g\n---\nAlways check facts.\n');
  put('rules/proj-alpha/p-rule.md', '---\ntitle: p\n---\nKeep imports layered.\n');
  put('knowledge/global/g-note.md', '---\nsource: docs/map.md\ncreated: 2026-01-01\nsummary: Global note summary\n---\nbody\n');
  put('knowledge/proj-alpha/p-note.md', '---\nsource: bin/bank.mjs\ncreated: 2026-01-01\nsummary: Project note summary\n---\nbody\n');
  put('skills/proj-alpha/my-skill/SKILL.md', '---\nname: my-skill\ndescription: "Run check. Use when checking."\nsource: user 2026-01-01 "x"\ncreated: 2026-01-01\n---\nsteps\n');
  put('work/proj-alpha/log/2026-11-10-1000-work.md', 'Done:\n- x\nFailures:\nLessons:\nFacts:\nOpen:\n');

  const rows = await collector.collect({ bank });
  const byScope = new Map(rows.map(r => [r.scope, r]));

  assert.deepEqual([...byScope.keys()].sort(), ['global', 'proj-alpha']);

  const g = byScope.get('global');
  assert.equal(g.kind, 'context-size');
  assert.equal(g.warn, 45000);
  assert.ok(g.index > 0);
  assert.equal(g.lines, 3);
  assert.equal(g.skills, 0);
  assert.ok(g.session > g.index);

  const p = byScope.get('proj-alpha');
  assert.equal(p.kind, 'context-size');
  assert.equal(p.warn, 45000);
  assert.ok(p.rules > g.rules);
  assert.ok(p.works > 0);
  assert.ok(p.index > g.index);
  assert.equal(p.lines, 5);
  assert.ok(p.skills > 0);
  assert.ok(p.session > g.session);

  for (const { kind, ...fields } of rows) {
    assert.deepEqual(checkRow('context-size', JSON.parse(JSON.stringify(fields))), []);
  }

  const now = new Date('2026-11-27T12:00:00Z');
  appendRows(bank, rows, now);
  const saved = readHistory(bank).filter(r => r.kind === 'context-size');
  assert.deepEqual(saved.map(r => r.key).sort(), [`${isoWeek(now)}|global`, `${isoWeek(now)}|proj-alpha`]);
});
