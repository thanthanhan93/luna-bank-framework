import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { agyEnvAllowlist, buildAgyArgs, parseAgyStream, runAgy } from './agy.mjs';

test('parseAgyStream extracts normalized toolCalls, edits, reply, and cost', () => {
  const fixture = [
    JSON.stringify({ event: 'init', conversation_id: 'conv-1', init: { model: 'gemini' } }),
    JSON.stringify({
      event: 'step_update',
      step_update: {
        step_index: 1,
        state: 'RUNNING',
        step_type: 'tool',
        tool_name: 'run_command',
        tool_info: { name: 'run_command', parameters: { CommandLine: 'orca orchestration worker-start --spec hi' } },
      },
    }),
    JSON.stringify({
      event: 'step_update',
      step_update: {
        step_index: 1,
        state: 'ERROR',
        step_type: 'tool',
        tool_name: 'run_command',
        error: 'Command exited with code 1: EPERM',
        tool_info: { name: 'run_command', parameters: { CommandLine: 'orca orchestration worker-start --spec hi' } },
      },
    }),
    JSON.stringify({
      event: 'step_update',
      step_update: {
        step_index: 2,
        state: 'DONE',
        step_type: 'tool',
        tool_name: 'write_file',
        tool_info: { name: 'write_file', parameters: { Path: '/tmp/repo/src/a.js', Content: 'x' } },
      },
    }),
    JSON.stringify({
      event: 'result',
      result: {
        conversation_id: 'conv-1',
        status: 'SUCCESS',
        response: 'Done asking.',
        cost: 0.05,
        usage: { input_tokens: 100, output_tokens: 20 },
      },
    }),
  ].join('\n');

  const parsed = parseAgyStream(fixture);
  assert.equal(parsed.isError, false);
  assert.equal(parsed.reply, 'Done asking.');
  assert.equal(parsed.cost, 0.05);
  assert.equal(parsed.calls.length, 2);
  assert.equal(parsed.calls[0].name, 'Bash');
  assert.equal(parsed.calls[0].exit, 1);
  assert.deepEqual(parsed.calls[0].args.segments[0].argv, ['orca', 'orchestration', 'worker-start', '--spec', 'hi']);
  assert.equal(parsed.calls[1].name, 'Write');
  assert.equal(parsed.calls[1].args.file_path, '/tmp/repo/src/a.js');
  assert.deepEqual(parsed.edits, ['/tmp/repo/src/a.js']);
});

test('parseAgyStream marks missing result or non-SUCCESS status as isError', () => {
  assert.equal(parseAgyStream('').isError, true);
  assert.equal(parseAgyStream(JSON.stringify({ event: 'result', result: { status: 'ERROR', response: 'fail' } })).isError, true);
});

test('parseAgyStream surfaces usage tokens and marks costUnknown when no USD cost is present', () => {
  const fixture = JSON.stringify({
    event: 'result',
    result: {
      conversation_id: 'conv-usage',
      status: 'SUCCESS',
      response: 'ok',
      usage: {
        input_tokens: 25927,
        output_tokens: 254,
        thinking_tokens: 102,
        cache_read_tokens: 21580,
        total_tokens: 26181,
      },
    },
  });

  const parsed = parseAgyStream(fixture);
  assert.equal(parsed.isError, false);
  assert.equal(parsed.cost, null);
  assert.equal(parsed.costUnknown, true);
  assert.deepEqual(parsed.usage, {
    input_tokens: 25927,
    output_tokens: 254,
    thinking_tokens: 102,
    cache_read_tokens: 21580,
    total_tokens: 26181,
  });
});

test('agyEnvAllowlist keeps real HOME, sets MEMORY_BANK, and drops ORCA_* vars', () => {
  const env = agyEnvAllowlist({
    baseEnv: {
      PATH: '/usr/bin',
      HOME: '/Users/real',
      TMPDIR: '/tmp',
      ORCA_TERMINAL_HANDLE: 'term_123',
      ORCA_AGENT_LAUNCH: '1',
      CLAUDE_CONFIG_DIR: '/Users/real/.claude',
    },
    bankDir: '/tmp/sandbox-bank',
    extra: { PATH: '/tmp/stubs:/usr/bin' },
  });

  assert.equal(env.HOME, '/Users/real');
  assert.equal(env.MEMORY_BANK, '/tmp/sandbox-bank');
  assert.equal(env.PATH, '/tmp/stubs:/usr/bin');
  assert.equal(env.ORCA_TERMINAL_HANDLE, undefined);
  assert.equal(env.ORCA_AGENT_LAUNCH, undefined);
  assert.equal(env.CLAUDE_CONFIG_DIR, undefined);
});

test('agyEnvAllowlist sets BANK_BG=1 even when the base env has none', () => {
  const env = agyEnvAllowlist({ baseEnv: { PATH: '/usr/bin', HOME: '/Users/real' }, bankDir: '/tmp/b' });
  assert.equal(env.BANK_BG, '1');
});

test('buildAgyArgs includes --dangerously-skip-permissions and --output-format stream-json', () => {
  const args = buildAgyArgs({ prompt: 'hello', model: 'm1', addDirs: ['/tmp/bank'] });
  assert.deepEqual(args, [
    '-p', 'hello',
    '--dangerously-skip-permissions',
    '--output-format', 'stream-json',
    '--model', 'm1',
    '--add-dir', '/tmp/bank',
  ]);
});

test('runAgy spawns agy with allowlisted env and parses stream output', async () => {
  let seenCmd = null;
  let seenOpts = null;
  const fakeSpawn = (cmd, _args, opts) => {
    seenCmd = cmd;
    seenOpts = opts;
    const child = /** @type {any} */ (new EventEmitter());
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    queueMicrotask(() => {
      child.stdout.emit('data', `${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'ok' } })}\n`);
      child.emit('close', 0);
    });
    return child;
  };

  const res = await runAgy({
    prompt: 'test',
    bankDir: '/tmp/sb-bank',
    extraEnv: { ORCA_FOO: 'leak', PATH: '/tmp/stubs:/usr/bin' },
    spawn: /** @type {any} */ (fakeSpawn),
  });

  assert.equal(seenCmd, 'agy');
  assert.equal(res.isError, false);
  assert.equal(res.reply, 'ok');
  assert.equal(seenOpts.env.MEMORY_BANK, '/tmp/sb-bank');
  assert.equal(seenOpts.env.ORCA_FOO, undefined);
  assert.equal(seenOpts.stdio[0], 'ignore');
});
