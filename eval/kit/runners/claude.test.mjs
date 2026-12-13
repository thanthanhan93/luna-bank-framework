import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { claudeScenarioEnv, parseClaudeSession, runClaudeScenario } from './claude.mjs';

const init = { type: 'system', subtype: 'init', session_id: 'sess-1' };
const assistant = (/** @type {object[]} */ blocks, /** @type {object} */ extra = {}) => ({ type: 'assistant', message: { content: blocks }, ...extra });
const toolResult = (/** @type {string} */ id, /** @type {string} */ content, isError = false) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] },
});
const result = { type: 'result', subtype: 'success', is_error: false, result: 'Done asking.', session_id: 'sess-1', total_cost_usd: 0.05, usage: { input_tokens: 100, output_tokens: 20 } };

const streamEvents = [
  init,
  assistant([{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'orca orchestration worker-start --spec hi' } }]),
  toolResult('t1', 'Exit code 1\nEPERM', true),
  assistant([{ type: 'tool_use', id: 't2', name: 'Write', input: { file_path: '/tmp/repo/src/a.js', content: 'x' } }]),
  toolResult('t2', 'ok'),
  assistant([{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'ls' } }], { parent_tool_use_id: 'sub-1' }),
  result,
];

/** @param {object[]} events @param {number} code */
function fakeSpawn(events, code = 0) {
  const seen = { cmd: '', args: /** @type {string[]} */ ([]), opts: /** @type {any} */ (null) };
  const spawn = (/** @type {string} */ cmd, /** @type {string[]} */ args, /** @type {any} */ opts) => {
    Object.assign(seen, { cmd, args, opts });
    const child = /** @type {EventEmitter & { stdout: EventEmitter, stderr: EventEmitter, kill: () => void }} */ (new EventEmitter());
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    queueMicrotask(() => {
      child.stdout.emit('data', events.map((e) => `${JSON.stringify(e)}\n`).join(''));
      child.emit('close', code);
    });
    return child;
  };
  return { seen, spawn: /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (spawn)) };
}

test('parseClaudeSession yields the same normalized call shape the agy parser does', () => {
  const parsed = parseClaudeSession(streamEvents);
  assert.equal(parsed.calls.length, 2);
  assert.equal(parsed.calls[0].name, 'Bash');
  assert.equal(parsed.calls[0].exit, 1);
  assert.deepEqual(parsed.calls[0].args.segments[0].argv, ['orca', 'orchestration', 'worker-start', '--spec', 'hi']);
  assert.equal(parsed.calls[1].name, 'Write');
  assert.equal(parsed.calls[1].exit, 0);
  assert.deepEqual(parsed.edits, ['/tmp/repo/src/a.js']);
  assert.equal(parsed.cost, 0.05);
  assert.equal(parsed.costUnknown, false);
  assert.equal(parsed.conversationId, 'sess-1');
  assert.deepEqual(parsed.calls.map((c) => c.afterTurn), [1, 1], 'calls follow the -p kickoff, owner turn 0');
});

test('parseClaudeSession reports unknown cost when the result event has none', () => {
  const parsed = parseClaudeSession([init, { type: 'result', is_error: false, result: 'x' }]);
  assert.equal(parsed.cost, null);
  assert.equal(parsed.costUnknown, true);
});

test('claudeScenarioEnv keeps the sandbox dirs and PATH stubs, sets BANK_BG, drops ORCA_*', () => {
  const env = claudeScenarioEnv({
    baseEnv: { PATH: '/usr/bin', HOME: '/home/x', ORCA_TERMINAL_HANDLE: 'term' },
    configDir: '/sb/claude-config',
    bankDir: '/sb/bank',
    extra: { PATH: '/sb/shims:/usr/bin' },
  });
  assert.equal(env.CLAUDE_CONFIG_DIR, '/sb/claude-config');
  assert.equal(env.MEMORY_BANK, '/sb/bank');
  assert.equal(env.PATH, '/sb/shims:/usr/bin');
  assert.equal(env.BANK_BG, '1');
  assert.equal(env.ORCA_TERMINAL_HANDLE, undefined);
});

test('runClaudeScenario runs one claude -p session and returns the scenario result contract', async () => {
  const { seen, spawn } = fakeSpawn(streamEvents);
  const res = await runClaudeScenario({
    prompt: 'kickoff',
    cwd: '/sb/repo',
    model: 'sonnet',
    effort: 'low',
    addDirs: ['/sb/bank'],
    configDir: '/sb/claude-config',
    bankDir: '/sb/bank',
    extraEnv: { PATH: '/sb/shims:/usr/bin' },
    spawn,
  });
  assert.equal(seen.cmd, 'claude');
  assert.equal(seen.args[seen.args.indexOf('-p') + 1], 'kickoff');
  assert.equal(seen.args[seen.args.indexOf('--model') + 1], 'sonnet');
  assert.equal(seen.args[seen.args.indexOf('--effort') + 1], 'low');
  assert.ok(seen.args.includes('--dangerously-skip-permissions'));
  assert.equal(seen.opts.cwd, '/sb/repo');
  assert.equal(seen.opts.env.PATH, '/sb/shims:/usr/bin');
  assert.equal(seen.opts.env.CLAUDE_CONFIG_DIR, '/sb/claude-config');
  assert.equal(res.isError, false);
  assert.equal(res.reply, 'Done asking.');
  assert.equal(res.calls.length, 2);
  assert.deepEqual(res.edits, ['/tmp/repo/src/a.js']);
  assert.equal(res.cost, 0.05);
});

test('runClaudeScenario marks a non-zero exit with no events as an error with unknown cost', async () => {
  const { spawn } = fakeSpawn([], 1);
  const res = await runClaudeScenario({ prompt: 'k', configDir: '/c', bankDir: '/b', spawn });
  assert.equal(res.isError, true);
  assert.equal(res.costUnknown, true);
  assert.deepEqual(res.calls, []);
});

test('runClaudeScenario rejects a sandbox-exec profile it cannot apply', async () => {
  await assert.rejects(runClaudeScenario({ prompt: 'k', sandboxProfile: '(version 1)' }), /sandbox-exec/);
});
