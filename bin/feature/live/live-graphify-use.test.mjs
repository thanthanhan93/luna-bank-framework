import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeSession } from '../audit/role-normalize.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readGraphifyUse, rulesWindowBounds } from './live-graphify-use.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GRAPH_FILE = join(HERE, '..', '..', '..', 'tools', 'graphify-use-measure', 'fixtures', 'graphify-use', 'graph.json');

/** @param {string} file @param {Array<Record<string, any>>} records */
function writeJsonl(file, records) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, records.map(r => JSON.stringify(r)).join('\n') + '\n');
}

test('readGraphifyUse aggregates per-role counts, blocks.followed, window cuts, skipped.opencode, and caches unchanged files', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-graphify-'));
  const prevGraph = process.env.BANK_GRAPHIFY_GRAPH_FILE;
  process.env.BANK_GRAPHIFY_GRAPH_FILE = GRAPH_FILE;
  try {
    const bank = join(root, 'bank');
    const claudeRoot = join(root, 'claude-projects');
    const projDir = join(claudeRoot, '-Users-test-luna-bank-framework');
    const now = Date.now();
    const { curStart, prevStart } = rulesWindowBounds('today', now);
    const inCur = new Date(curStart + 60_000).toISOString();
    const inPrev = new Date(prevStart + 60_000).toISOString();
    const beforePrev = new Date(prevStart - 60_000).toISOString();

    mkdirSync(join(bank, '.cache'), { recursive: true });
    writeFileSync(
      join(bank, '.cache', 'role-map-worker-sessions'),
      'impl-1\timplementer\nses_oc_1\treviewer\n',
    );

    writeJsonl(join(projDir, 'impl-1.jsonl'), [
      { type: 'assistant', sessionId: 'impl-1', timestamp: beforePrev, cwd: '/repo', message: { content: [{ type: 'tool_use', id: 'old', name: 'Bash', input: { command: 'rg matchCommand src/' } }] } },
      { type: 'assistant', sessionId: 'impl-1', timestamp: inPrev, cwd: '/repo', message: { content: [{ type: 'tool_use', id: 'p1', name: 'Bash', input: { command: 'rg matchCommand src/' } }] } },
      { type: 'user', sessionId: 'impl-1', timestamp: inPrev, cwd: '/repo', message: { content: [{ type: 'tool_result', tool_use_id: 'p1', is_error: true, content: 'PreToolUse:Bash hook error: graphify-search-nudge: x\nBlocked once: "matchCommand" is a graph node.' }] } },
      { type: 'assistant', sessionId: 'impl-1', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'graphify affected "matchCommand"' } }] } },
      { type: 'user', sessionId: 'impl-1', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_result', tool_use_id: 'c1', is_error: false, content: 'ok' }] } },
      { type: 'assistant', sessionId: 'impl-1', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_use', id: 'c2', name: 'Grep', input: { pattern: 'parse_tokens', path: 'lib' } }] } },
      { type: 'user', sessionId: 'impl-1', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_result', tool_use_id: 'c2', is_error: true, content: 'PreToolUse:Grep hook error: graphify-search-nudge: x\nBlocked once: "parse_tokens" is a graph node.' }] } },
      { type: 'assistant', sessionId: 'impl-1', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_use', id: 'c3', name: 'Bash', input: { command: 'graphify explain lib/parser.py::parse_tokens' } }] } },
      { type: 'user', sessionId: 'impl-1', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_result', tool_use_id: 'c3', is_error: false, content: 'ok' }] } },
    ]);

    writeJsonl(join(projDir, 'impl-1', 'subagents', 'agent-1.jsonl'), [
      { type: 'assistant', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_use', id: 's1', name: 'Bash', input: { command: 'rg \'dispatch(\' src/' } }] } },
      { type: 'user', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_result', tool_use_id: 's1', is_error: false, content: '' }] } },
    ]);

    writeJsonl(join(projDir, 'unmapped-1.jsonl'), [
      { type: 'assistant', sessionId: 'unmapped-1', timestamp: inCur, cwd: '/repo', message: { content: [{ type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'graphify affected "dispatch"' } }] } },
    ]);

    const opencodeDb = join(root, 'opencode.db');
    const oc = new DatabaseSync(opencodeDb);
    oc.exec('CREATE TABLE session (id text PRIMARY KEY, parent_id text, directory text, time_updated integer)');
    oc.prepare('INSERT INTO session VALUES (?, NULL, ?, ?)').run('ses_oc_1', '/repo', curStart + 60_000);
    oc.prepare('INSERT INTO session VALUES (?, NULL, ?, ?)').run('ses_oc_old', '/repo', curStart - 60_000);
    oc.close();
    writeFileSync(join(bank, '.cache', 'role-map-worker-sessions'), 'impl-1\timplementer\nses_oc_1\treviewer\nses_oc_old\treviewer\n');

    let normalizeCalls = 0;
    /** @param {any} entry */
    const spyNormalize = (entry) => {
      normalizeCalls++;
      return normalizeSession(entry);
    };
    const cache = new Map();
    const opts = {
      bank,
      win: 'today',
      now,
      claudeRoot,
      opencodeDb,
      agyRoot: join(root, 'missing-agy'),
      normalize: spyNormalize,
      cache,
    };

    const first = readGraphifyUse(opts);
    assert.equal(normalizeCalls, 3);
    assert.deepEqual(first.total, { graphify: 3, grep: 2 });
    assert.deepEqual(first.blocks, { total: 1, followed: 2 });
    assert.deepEqual(first.prev, { graphify: 0, grep: 1, blocks: 1, followed: 0 });
    assert.deepEqual(first.skipped, { opencode: 1 });
    assert.deepEqual(first.roles, [
      { role: 'implementer', graphify: 2, grep: 1 },
      { role: 'subagent', graphify: 0, grep: 1 },
      { role: 'unmapped', graphify: 1, grep: 0 },
    ]);

    normalizeCalls = 0;
    const second = readGraphifyUse(opts);
    assert.equal(normalizeCalls, 0);
    assert.deepEqual(second, first);
  } finally {
    if (prevGraph === undefined) delete process.env.BANK_GRAPHIFY_GRAPH_FILE;
    else process.env.BANK_GRAPHIFY_GRAPH_FILE = prevGraph;
    rmSync(root, { recursive: true, force: true });
  }
});

test('readGraphifyUse counts one event per graphify segment, including an agy session no role map names', () => {
  const root = mkdtempSync(join(tmpdir(), 'lbf-live-graphify-agy-'));
  try {
    const bank = join(root, 'bank');
    mkdirSync(bank, { recursive: true });
    const now = Date.now();
    const at = new Date(now - 60_000).toISOString();
    const agyRoot = join(root, 'agy');
    const step = (/** @type {number} */ i, /** @type {string} */ CommandLine) => ({ step_index: i, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: at, tool_calls: [{ name: 'run_command', args: { CommandLine } }] });
    writeJsonl(join(agyRoot, 'brain', 'agy-unmapped-1', '.system_generated', 'logs', 'transcript_full.jsonl'), [
      step(1, 'graphify affected matchCommand 2>&1 | head -20'),
      step(2, 'graphify path matchCommand parse_tokens >/dev/null 2>/dev/null'),
      step(3, 'graphify explain a/b.mjs::matchCommand && graphify affected parse_tokens 2>&1'),
    ]);
    const result = readGraphifyUse({ bank, win: 'today', now, claudeRoot: join(root, 'missing-claude'), opencodeDb: join(root, 'missing.db'), agyRoot, cache: new Map() });
    assert.deepEqual(result.total, { graphify: 4, grep: 0 });
    assert.deepEqual(result.roles, [{ role: 'unmapped', graphify: 4, grep: 0 }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
