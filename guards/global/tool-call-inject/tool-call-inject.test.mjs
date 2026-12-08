import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const repoFW = resolve(HERE, '../../..');
const FW = process.env.BANK_FRAMEWORK || (existsSync(join(repoFW, 'bin/bank.mjs')) ? repoFW : join(homedir(), '.config/luna-bank/framework'));
const { runFixtures } = await import(pathToFileURL(join(FW, 'bin/feature/guard/guard-check.mjs')).href);
const ENV = 'BANK_TOOL_CAP_TABLE';

const run = async (event, table) => {
  const old = process.env[ENV];
  if (table === undefined) delete process.env[ENV]; else process.env[ENV] = table;
  try { return (await import('./check.mjs')).default(event); }
  finally { if (old === undefined) delete process.env[ENV]; else process.env[ENV] = old; }
};
const ev = (agent_id, agent_type) => ({ hook_event_name: 'SubagentStart', session_id: 's1', ...(agent_id ? { agent_id } : {}), ...(agent_type ? { agent_type } : {}) });

test('fixtures pass', async () => {
  const r = await runFixtures({ id: 'tool-call-inject', scope: 'global', dir: HERE, fm: { event: 'subagent-start', effect: 'inject' } });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('cap table: each type gets its own budget, same as tool-cap-block', async () => {
  const want = {
    critic: 50, 'luna-bank:critic': 50,
    researcher: 50, 'luna-bank:researcher': 50, Explore: 50,
    implementer: 60, 'luna-bank:implementer': 60,
    'general-purpose': 80,
    'curate-drafter': 60, 'curate-extractor': 60, 'curate-writer': 100,
    'poteto-agent': 80, 'pstack:poteto-agent': 80, 'luna-bank:poteto-agent': 80,
    reviewer: 50, 'luna-bank:reviewer': 50,
    thinker: 50, 'luna-bank:thinker': 50,
    dumbee: 50, 'luna-bank:dumbee': 50,
    'comment-sicko': 50, 'pstack:comment-sicko': 50, 'luna-bank:comment-sicko': 50,
    'thermo-nuclear-reviewer': 50, 'luna-bank:thermo-nuclear-reviewer': 50,
    'thermo-nuclear-review-subagent': 50, 'pstack:thermo-nuclear-review-subagent': 50,
    'thermo-nuclear-code-quality-review-subagent': 50, 'pstack:thermo-nuclear-code-quality-review-subagent': 50,
  };
  for (const [type, cap] of Object.entries(want)) assert.match((await run(ev('a', type))).detail, new RegExp(`Budget: ${cap} tool calls`), type);
});

test('unknown type: default 120; env table overrides', async () => {
  assert.match((await run(ev('a', 'mystery'))).detail, /Budget: 120 /);
  assert.match((await run(ev('a', 'external:mystery'))).detail, /Budget: 120 /);
  assert.match((await run(ev('a', 'mystery'), '{"mystery":9}')).detail, /Budget: 9 /);
});

test('main session (no agent_id) never fires', async () => {
  assert.deepEqual(await run(ev(null, 'implementer')), { fire: false });
});
