import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank } from '../../bin/testkit.mjs';
import { declProblems, writeGuard } from '../../bin/entity/guard-write.mjs';
import { runFixtures, decide } from '../../bin/feature/guard-check.mjs';
import { BLOCK_MESSAGE } from '../../bin/feature/tool-cap.mjs';

test('tool-call-cap declaration: valid frontmatter, witness, and passing fixtures with fixture env', async () => {
  const bank = mkbank();
  const raw = readFileSync(new URL('./declaration.json', import.meta.url), 'utf8');
  const decl = JSON.parse(raw);

  const problems = declProblems(decl);
  assert.deepEqual(problems.bad, []);

  const fw = join(import.meta.dirname, '..', '..');
  process.env.BANK_FRAMEWORK = fw;

  try {
    const { version, dir } = await writeGuard(decl, {
      bank,
      exclusive: true,
      verify: async g => {
        const res = await runFixtures(g);
        return res.pass ? [] : res.failed.map(f => `fixture ${f} failed`);
      },
    });
    assert.ok(version);
    assert.ok(dir);
  } finally {
    delete process.env.BANK_FRAMEWORK;
  }
});

test('tool-call-cap guard: sequential calls reach block with exact message', async () => {
  const bank = mkbank();
  const raw = readFileSync(new URL('./declaration.json', import.meta.url), 'utf8');
  const decl = JSON.parse(raw);

  const fw = join(import.meta.dirname, '..', '..');
  process.env.BANK_FRAMEWORK = fw;

  const capDir = tmp();
  const env = {
    BANK_TOOL_CAP_DIR: capDir,
    BANK_TOOL_CAP_TABLE: JSON.stringify({ 'probe-subagent': 2 }),
    BANK_FRAMEWORK: fw,
  };

  try {
    const { dir } = await writeGuard(decl, { bank, exclusive: true });
    const guard = { id: decl.id, scope: decl.scope, dir, fm: decl.fm };
    const agent_id = 'test-seq-agent';
    const agent_type = 'probe-subagent';

    const r1 = await decide(guard, {
      agent_id,
      agent_type,
      tool_use_id: 'call-1',
      tool_name: 'Bash',
      tool_input: { command: 'echo 1' },
    }, { env });
    assert.equal(r1.fire, false);

    const r2 = await decide(guard, {
      agent_id,
      agent_type,
      tool_use_id: 'call-2',
      tool_name: 'Bash',
      tool_input: { command: 'echo 2' },
    }, { env });
    assert.equal(r2.fire, true);
    assert.equal(r2.effect, 'block');
    assert.equal(r2.detail, BLOCK_MESSAGE);
    assert.equal(r2.detail, 'budget spent: report now, what is done and what remains');
  } finally {
    delete process.env.BANK_FRAMEWORK;
  }
});

test('tool-call-cap guard: main-session event returns fire false and creates no counter file', async () => {
  const bank = mkbank();
  const raw = readFileSync(new URL('./declaration.json', import.meta.url), 'utf8');
  const decl = JSON.parse(raw);

  const fw = join(import.meta.dirname, '..', '..');
  process.env.BANK_FRAMEWORK = fw;

  const capDir = join(tmp(), 'nested-dir');
  const env = {
    BANK_TOOL_CAP_DIR: capDir,
    BANK_FRAMEWORK: fw,
  };

  try {
    const { dir } = await writeGuard(decl, { bank, exclusive: true });
    const guard = { id: decl.id, scope: decl.scope, dir, fm: decl.fm };
    const res = await decide(guard, {
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
    }, { env });
    assert.equal(res.fire, false);
    assert.equal(existsSync(capDir), false);
  } finally {
    delete process.env.BANK_FRAMEWORK;
  }
});
