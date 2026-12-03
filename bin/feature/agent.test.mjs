import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_VERBS } from '../entity/agent-verbs.mjs';
import { agentMain } from './agent.mjs';

test('agentMain maps verb, passes rest args unchanged to run, and returns run exit code', () => {
  /** @type {string[][]} */
  const calls = [];
  const code = agentMain(['start', '--agent', 'claude', '--spec-file', '/tmp/s.md', '--json'], {
    run(argv) {
      calls.push(argv);
      return 7;
    },
  });
  assert.equal(code, 7);
  assert.deepEqual(calls, [['orchestration', 'worker-start', '--agent', 'claude', '--spec-file', '/tmp/s.md', '--json']]);
});

test('agentMain returns 2 and prints usage listing verbs to stderr on no args or unknown verb', (t) => {
  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', (/** @type {unknown[]} */ ...args) => errs.push(args.join(' ')));
  let called = false;
  const run = () => { called = true; return 0; };

  assert.equal(agentMain([], { run }), 2);
  assert.equal(agentMain(['not-a-verb'], { run }), 2);
  assert.equal(called, false);
  assert.equal(errs.length, 2);
  for (const verb of Object.keys(AGENT_VERBS)) {
    assert.ok(errs[0].includes(verb), `usage missing verb ${verb}`);
    assert.ok(errs[1].includes(verb), `usage missing verb ${verb}`);
  }
});

test('agentMain returns 0 and prints usage listing verbs to stdout on --help', (t) => {
  /** @type {string[]} */
  const out = [];
  t.mock.method(console, 'log', (/** @type {unknown[]} */ ...args) => out.push(args.join(' ')));
  let called = false;
  const run = () => { called = true; return 0; };

  assert.equal(agentMain(['--help'], { run }), 0);
  assert.equal(called, false);
  assert.equal(out.length, 1);
  for (const verb of Object.keys(AGENT_VERBS)) {
    assert.ok(out[0].includes(verb), `help missing verb ${verb}`);
  }
});
