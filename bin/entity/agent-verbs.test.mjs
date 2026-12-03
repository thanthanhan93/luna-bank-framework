import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_VERBS, agentArgv } from './agent-verbs.mjs';

test('agentArgv maps every bank agent verb to its orca argv and passes rest through', () => {
  const expected = {
    run: ['orchestration', 'run-create'],
    start: ['orchestration', 'worker-start'],
    send: ['orchestration', 'send'],
    check: ['orchestration', 'check'],
    inbox: ['orchestration', 'inbox'],
    list: ['orchestration', 'worker-list'],
    show: ['orchestration', 'worker-show'],
    tasks: ['orchestration', 'task-list'],
    tabs: ['terminal', 'list'],
    rename: ['terminal', 'rename'],
    'worktree-set': ['worktree', 'set'],
    'account-list': ['account', 'list'],
    'account-select': ['account', 'select'],
    projects: ['repo', 'list'],
    'bot-run': ['automations', 'create', '--once'],
  };
  assert.deepEqual(Object.keys(AGENT_VERBS), Object.keys(expected));
  for (const [verb, prefix] of Object.entries(expected)) {
    assert.deepEqual(agentArgv(verb, ['--json', '--flag', 'val']), [...prefix, '--json', '--flag', 'val']);
    assert.deepEqual(agentArgv(verb), prefix);
  }
});

test('agentArgv returns null for unknown or prototype verbs', () => {
  assert.equal(agentArgv('unknown'), null);
  assert.equal(agentArgv(''), null);
  assert.equal(agentArgv('toString'), null);
});
