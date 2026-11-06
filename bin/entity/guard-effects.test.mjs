import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS, EFFECTS, CLIS } from './guard.mjs';
import { effectPath } from './guard-effects.mjs';

// Independent copy of the trimmed table in guard-effects.mjs: only block and inject have cells.
const TABLE = {
  claude: {
    'prompt-submit': 'block inject',
    'before-tool': 'block inject:late',
    'after-tool': 'inject block:late',
    'turn-end': '',
    'pre-compact': 'block',
  },
  // adapters/opencode/bank.js routes only before-tool: block (throw); it has no prompt channel to queue on.
  opencode: {
    'prompt-submit': '',
    'before-tool': 'block',
    'after-tool': '',
    'turn-end': '',
    'pre-compact': '',
  },
  pi: {
    'prompt-submit': 'block inject',
    'before-tool': 'block',
    'after-tool': 'inject',
    'turn-end': '',
    'pre-compact': 'block',
  },
};

test('effectPath: every cell of the table', () => {
  for (const [cli, moments] of Object.entries(TABLE)) {
    for (const [event, cell] of Object.entries(moments)) {
      const want = Object.fromEntries(cell.split(' ').map(e => e.split(':')).map(([n, late]) => [n, late ? 'late' : 'ok']));
      for (const effect of ['block', 'inject']) {
        assert.equal(effectPath(event, effect, cli), want[effect] ?? 'none', `${cli} ${event} ${effect}`);
      }
    }
  }
});

test('effectPath: inject routes per CLI', () => {
  // pi routes inject at prompt-submit (input transform) and after-tool (tool_result text block); not at before-tool or turn-end.
  assert.equal(effectPath('prompt-submit', 'inject', 'pi'), 'ok');
  assert.equal(effectPath('after-tool', 'inject', 'pi'), 'ok');
  assert.equal(effectPath('before-tool', 'inject', 'pi'), 'none');
  assert.equal(effectPath('turn-end', 'inject', 'pi'), 'none');
  // opencode has no inject route at any moment.
  for (const event of EVENTS) assert.equal(effectPath(event, 'inject', 'opencode'), 'none', `opencode ${event} inject`);
  // turn-end never gets inject on a routing CLI; it queues.
  for (const cli of ['claude', 'pi']) assert.equal(effectPath('turn-end', 'inject', cli), 'none', `${cli} turn-end inject`);
});

test('effectPath: unknown event, effect or cli is none', () => {
  const odd = ['x', '', undefined, '__proto__', 'constructor', 'toString'];
  assert.equal(effectPath('x', 'block', 'claude'), 'none');
  assert.equal(effectPath('before-tool', 'x', 'claude'), 'none');
  assert.equal(effectPath('before-tool', 'block', 'vim'), 'none');
  for (const v of odd) {
    assert.equal(effectPath(v, 'block', 'claude'), 'none', `event ${v}`);
    assert.equal(effectPath('before-tool', v, 'claude'), 'none', `effect ${v}`);
    assert.equal(effectPath('before-tool', 'block', v), 'none', `cli ${v}`);
  }
});

test('effectPath: every event, effect and cli name returns a known value', () => {
  const seen = { cli: new Set() };
  for (const event of EVENTS) for (const effect of EFFECTS) for (const cli of CLIS) {
    const v = effectPath(event, effect, cli);
    assert.ok(['ok', 'late', 'none'].includes(v), `${cli} ${event} ${effect}: ${v}`);
    if (v === 'ok') seen.cli.add(cli);
  }
  assert.deepEqual([...seen.cli].sort(), [...CLIS].sort());
});
