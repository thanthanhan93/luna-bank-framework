import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeRecords } from '../../bin/feature/audit/role-normalize.mjs';
import { collectGraphifyEvents, summarizeGraphifyEvents } from '../../bin/source/graphify-use.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, 'graphify-use-measure.mjs');
const FIX_DIR = join(HERE, 'fixtures', 'graphify-use');
const GRAPH_FILE = join(FIX_DIR, 'graph.json');
const PROJECTS_DIR = join(FIX_DIR, 'projects');

test('graphify-use-measure CLI counts graphify, graph-node grep, blocks, and blocksFollowed per main and subagent', () => {
  const stdout = execFileSync('node', [SCRIPT, '--days', '36500', '--projects', PROJECTS_DIR], {
    encoding: 'utf8',
    env: { ...process.env, BANK_GRAPHIFY_GRAPH_FILE: GRAPH_FILE },
  });
  const out = JSON.parse(stdout);
  assert.equal(out.main.sessions, 1);
  assert.equal(out.main.used, 1);
  assert.equal(out.main.graphify, 2);
  assert.equal(out.main.grep, 3);
  assert.equal(out.main.blocks, 2);
  assert.equal(out.main.blocksFollowed, 1);

  assert.equal(out.subagent.sessions, 1);
  assert.equal(out.subagent.used, 1);
  assert.equal(out.subagent.graphify, 1);
  assert.equal(out.subagent.grep, 1);
  assert.equal(out.subagent.blocks, 0);
  assert.equal(out.subagent.blocksFollowed, 0);
});

test('collectGraphifyEvents handles agy-shaped normalizeRecords output with null cwd', () => {
  const prevGraph = process.env.BANK_GRAPHIFY_GRAPH_FILE;
  process.env.BANK_GRAPHIFY_GRAPH_FILE = GRAPH_FILE;
  try {
    const ts = new Date().toISOString();
    const session = normalizeRecords({ cli: 'agy', role: 'implementer', sessionId: 'agy-1' }, [
      { type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_use', id: 'a1', name: 'Bash', input: { command: 'rg matchCommand src/' } }] } },
      { type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: 'a1', is_error: true, content: 'PreToolUse:Bash hook error: graphify-search-nudge: x\nBlocked once: "matchCommand" is a graph node.' }] } },
      { type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_use', id: 'a2', name: 'Bash', input: { command: 'graphify affected "matchCommand"' } }] } },
      { type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: 'a2', is_error: false, content: 'ok' }] } },
    ]);
    assert.equal(session.toolCalls[0].cwd, null);
    const counts = summarizeGraphifyEvents(collectGraphifyEvents(session.toolCalls));
    assert.deepEqual(counts, { graphify: 1, grep: 1, blocks: 1, blocksFollowed: 1 });
  } finally {
    if (prevGraph === undefined) delete process.env.BANK_GRAPHIFY_GRAPH_FILE;
    else process.env.BANK_GRAPHIFY_GRAPH_FILE = prevGraph;
  }
});
