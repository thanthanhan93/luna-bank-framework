import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { buildClaudeArgs, parseStream, runClaude } from './claude.mjs';

test('parseStream extracts total_cost_usd, toolUses, final text, and isError', () => {
  const fixture = [
    JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1' }),
    JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: 'Let me load that skill.' },
          { type: 'tool_use', id: 'tu1', name: 'Skill', input: { skill: 'evaluate-prompt-change' } },
        ],
      },
    }),
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      is_error: false,
      total_cost_usd: 0.0123,
      result: 'Final answer here.',
    }),
  ].join('\n');

  const parsed = parseStream(fixture);
  assert.equal(parsed.cost, 0.0123);
  assert.deepEqual(parsed.toolUses, [{ name: 'Skill', input: { skill: 'evaluate-prompt-change' } }]);
  assert.equal(parsed.text, 'Final answer here.');
  assert.equal(parsed.isError, false);
});

test('parseStream marks missing result or error event as isError', () => {
  assert.equal(parseStream('').isError, true);
  assert.equal(parseStream(JSON.stringify({ type: 'error', error: 'boom' })).isError, true);
  assert.equal(parseStream(JSON.stringify({ type: 'result', is_error: true, total_cost_usd: 0.01 })).isError, true);
});

test('buildClaudeArgs includes --dangerously-skip-permissions only when sandboxed is true', () => {
  const plain = buildClaudeArgs({ prompt: 'hi', model: 'role-fast', tools: '' });
  assert.equal(plain.includes('--dangerously-skip-permissions'), false);
  assert.deepEqual(plain.slice(-2), ['--tools', '']);

  const sandboxed = buildClaudeArgs({ prompt: 'hi', sandboxed: true, maxBudgetUsd: 0.5, maxTurns: 3 });
  assert.equal(sandboxed.includes('--dangerously-skip-permissions'), true);
  assert.equal(sandboxed.includes('--max-budget-usd'), true);
  assert.equal(sandboxed.includes('--max-turns'), true);
});

test('runClaude uses injected spawn with env allowlist and parses stream output', async () => {
  let seenOpts = null;
  const fakeSpawn = (_cmd, _args, opts) => {
    seenOpts = opts;
    const child = /** @type {import('node:events').EventEmitter & { stdout: import('node:events').EventEmitter, stderr: import('node:events').EventEmitter, kill: () => void }} */ (new EventEmitter());
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    queueMicrotask(() => {
      child.stdout.emit('data', `${JSON.stringify({ type: 'result', is_error: false, total_cost_usd: 0.02, result: 'ok' })}\n`);
      child.emit('close', 0);
    });
    return child;
  };

  const res = await runClaude({
    prompt: 'test',
    configDir: '/tmp/c',
    bankDir: '/tmp/b',
    settingsPath: '/nonexistent/settings.json',
    spawn: /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (fakeSpawn)),
  });

  assert.equal(res.isError, false);
  assert.equal(res.cost, 0.02);
  assert.equal(res.text, 'ok');
  assert.equal(seenOpts.env.CLAUDE_CONFIG_DIR, '/tmp/c');
  assert.equal(seenOpts.env.MEMORY_BANK, '/tmp/b');
  assert.equal(seenOpts.stdio[0], 'ignore');
});

test('buildClaudeArgs supports stdin mode (no prompt), outputFormat: null, allowedTools, and addDirs', () => {
  const judgeArgs = buildClaudeArgs({ prompt: 'grade', model: 'haiku', outputFormat: null });
  assert.equal(judgeArgs.includes('--output-format'), false);
  assert.deepEqual(judgeArgs, ['-p', 'grade', '--model', 'haiku']);

  const curateArgs = buildClaudeArgs({
    model: 'sonnet',
    systemPromptFile: '/tmp/sys.md',
    allowedTools: ['Read', 'Write'],
    disableSlashCommands: true,
    noSessionPersistence: true,
    addDirs: ['/tmp/bank', '/tmp/repo'],
  });
  assert.deepEqual(curateArgs, [
    '-p', '--model', 'sonnet', '--system-prompt-file', '/tmp/sys.md',
    '--output-format', 'stream-json', '--verbose',
    '--allowedTools', 'Read', 'Write',
    '--disable-slash-commands', '--no-session-persistence',
    '--add-dir', '/tmp/bank', '--add-dir', '/tmp/repo',
  ]);
});
