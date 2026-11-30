import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { agyHooksFile, agyHookSpec, AGY_HOOK_KEY } from './agy-hooks.mjs';

test('agyHooksFile resolves <home>/.gemini/config/hooks.json', () => {
  assert.equal(agyHooksFile('/home/u'), join('/home/u', '.gemini', 'config', 'hooks.json'));
});

test('agyHookSpec returns flat lists for untargeted events and wildcard matcher groups for tool events', () => {
  const spec = agyHookSpec();
  const cmd = 'node "${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/adapters/agy/bank.mjs"';
  const expectedHandler = { type: 'command', command: cmd };
  assert.deepEqual(spec, {
    SessionStart: [expectedHandler],
    PreInvocation: [expectedHandler],
    Stop: [expectedHandler],
    PreToolUse: [{ matcher: '*', hooks: [expectedHandler] }],
    PostToolUse: [{ matcher: '*', hooks: [expectedHandler] }],
  });
});

test('AGY_HOOK_KEY is pinned to luna-bank', () => {
  assert.equal(AGY_HOOK_KEY, 'luna-bank');
});
