import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkrepo } from '../testkit.mjs';
import { graphifyNames, graphNodeSearches } from './graphify-use.mjs';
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
