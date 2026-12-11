import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkrepo } from '../testkit.mjs';
import { graphifyNames, graphNodeSearches, collectGraphifyEvents } from './graphify-use.mjs';
import { graphifyNames as guardGraphifyNames, graphNodeSearches as guardGraphNodeSearches } from '../../guards/global/graphify-search-nudge/check.mjs';

test('parity: bin/source/graphify-use matches guards/global/graphify-search-nudge/check.mjs', () => {
  const repo = mkrepo('graphify-parity');
  mkdirSync(join(repo, 'graphify-out'), { recursive: true });
  writeFileSync(join(repo, 'graphify-out', 'graph.json'), JSON.stringify({
    nodes: [
      { id: '1', label: 'matchCommand()', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
      { id: '2', label: 'parse_tokens()', file_type: 'code', _origin: 'ast', source_file: 'services/handler.py' },
      { id: '3', label: 'docHeading', file_type: 'document', _origin: 'semantic', source_file: 'docs/guide.md' },
    ],
    links: [],
  }));

  const commands = [
    'graphify affected matchCommand',
    'graphify explain pkg/core.mjs::matchCommand',
    'graphify path matchCommand parse_tokens',
    'graphify query "unrelated"',
    'rg matchCommand pkg/',
    'graphify affected matchCommand 2>&1 | head -20',
    'graphify path matchCommand parse_tokens >/dev/null 2>/dev/null',
    'graphify explain pkg/core.mjs::matchCommand > out.txt 2>&1',
  ];
  for (const cmd of commands) {
    assert.deepEqual(graphifyNames(cmd), guardGraphifyNames(cmd), cmd);
  }

  const events = [
    { tool_name: 'Bash', tool_input: { command: 'rg matchCommand pkg/' }, cwd: repo },
    { tool_name: 'Bash', tool_input: { command: 'grep -rn parse_tokens services/' }, cwd: repo },
    { tool_name: 'Bash', tool_input: { command: 'cd services && rg parse_tokens' }, cwd: repo },
    { tool_name: 'Bash', tool_input: { command: 'rg matchCommand docs/' }, cwd: repo },
    { tool_name: 'Grep', tool_input: { pattern: 'matchCommand', path: 'pkg' }, cwd: repo },
    { tool_name: 'Grep', tool_input: { pattern: 'unknownSym' }, cwd: repo },
  ];
  const srcCache = new Map();
  const guardCache = new Map();
  for (const ev of events) {
    assert.deepEqual(
      graphNodeSearches(ev, srcCache),
      guardGraphNodeSearches(ev, guardCache),
      JSON.stringify(ev.tool_input),
    );
  }
});

test('collectGraphifyEvents: a block counts only for a Bash or Grep call with a real graphify-search-nudge hook denial', () => {
  const nudge = (tool, name) => `PreToolUse:${tool} hook error: graphify-search-nudge: This name is a node in the code graph.\nBlocked once: "${name}" is a graph node.`;
  const quoted = 'Blocked once: "quoted" is a graph node.';
  const calls = [
    { name: 'Bash', at: '2026-01-01T00:00:01Z', args: { command: 'rg alpha src/' }, output: nudge('Bash', 'alpha') },
    { name: 'Grep', at: '2026-01-01T00:00:02Z', args: { pattern: 'beta' }, output: nudge('Grep', 'beta') },
    { name: 'Bash', at: '2026-01-01T00:00:03Z', args: { command: 'rg gamma src/' }, output: `tool call denied by pre-tool hook: graphify-search-nudge: x\nBlocked once: "gamma" is a graph node.` },
    { name: 'Read', at: '2026-01-01T00:00:04Z', args: { file_path: '/x' }, output: quoted },
    { name: 'Bash', at: '2026-01-01T00:00:05Z', args: { command: 'cat notes.md' }, output: quoted },
    { name: 'Bash', at: '2026-01-01T00:00:06Z', args: { command: 'echo hi' }, output: 'PreToolUse:Bash hook error: other-guard: no\nBlocked once: "other" is a graph node.' },
  ];
  const blocks = collectGraphifyEvents(calls, { graphCache: new Map() }).filter(e => e.kind === 'block').map(e => e.name);
  assert.deepEqual(blocks, ['alpha', 'beta', 'gamma']);
});

test('collectGraphifyEvents: one graphify event per command segment, redirects are not node names', () => {
  const run = command => collectGraphifyEvents([{ name: 'Bash', at: '2026-01-01T00:00:01Z', args: { command } }], { graphCache: new Map() });
  const graphifyEvents = command => run(command).filter(e => e.kind === 'graphify');

  assert.equal(graphifyEvents('graphify affected matchCommand 2>&1 | head -20').length, 1);
  assert.equal(graphifyEvents('graphify path matchCommand parse_tokens >/dev/null 2>/dev/null').length, 1);
  assert.equal(graphifyEvents('graphify explain pkg/core.mjs::matchCommand > out.txt 2>&1').length, 1);
  assert.equal(graphifyEvents('graphify affected matchCommand &> out.txt').length, 1);
  assert.equal(graphifyEvents('FOO=1 graphify affected a && graphify explain b; graphify path c d').length, 3);
  assert.equal(graphifyEvents('graphify affected 2>&1').length, 1);
  assert.equal(graphifyEvents('graphify query "x" 2>&1').length, 0);
  assert.equal(graphifyEvents('echo graphify affected a').length, 0);
});

test('graphifyNames: redirect tokens and their targets are not node names', () => {
  assert.deepEqual(graphifyNames('graphify affected matchCommand 2>&1 | head'), ['matchCommand']);
  assert.deepEqual(graphifyNames('graphify path a b >/dev/null 2>/dev/null'), ['a', 'b']);
  assert.deepEqual(graphifyNames('graphify explain pkg/core.mjs::f > out.txt 2>&1'), ['f']);
  assert.deepEqual(graphifyNames('graphify affected a 2> err.txt >> out.txt < in.txt'), ['a']);
});

test('collectGraphifyEvents: a segment covering a blocked name counts one graphify event and one followed', () => {
  const calls = [
    { name: 'Bash', at: '2026-01-01T00:00:01Z', args: { command: 'rg alpha src/' }, output: 'PreToolUse:Bash hook error: graphify-search-nudge: x\nBlocked once: "alpha" is a graph node.' },
    { name: 'Bash', at: '2026-01-01T00:00:02Z', args: { command: 'graphify path alpha beta 2>&1' } },
  ];
  const events = collectGraphifyEvents(calls, { graphCache: new Map() });
  assert.equal(events.filter(e => e.kind === 'graphify').length, 1);
  assert.deepEqual(events.filter(e => e.kind === 'followed').map(e => e.name), ['alpha']);
});
