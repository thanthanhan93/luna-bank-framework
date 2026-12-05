import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../bin/testkit.mjs';
import { readSessionHandle, sessionHandlePath } from '../../../bin/entity/role-map.mjs';
import { withEnv } from '../harness.mjs';
import plugin from './tui.js';

const fakeCtx = () => {
  const listeners = [];
  let unsubscribed = false;
  return {
    ctx: {
      data: {
        listen(cb) {
          listeners.push(cb);
          return () => { unsubscribed = true; };
        },
      },
    },
    emit(ev) { for (const cb of listeners) cb(ev); },
    get listenerCount() { return listeners.length; },
    get unsubscribed() { return unsubscribed; },
  };
};

test('tui plugin export shape: { id: "bank-session-handle", setup }', () => {
  assert.equal(plugin.id, 'bank-session-handle');
  assert.equal(typeof plugin.setup, 'function');
});

test('tui plugin: empty ORCA_TERMINAL_HANDLE registers no listener and writes nothing', async () => {
  const bank = tmp();
  await withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: '' }, async () => {
    const f = fakeCtx();
    const dispose = plugin.setup(f.ctx);
    assert.equal(typeof dispose, 'function');
    assert.equal(f.listenerCount, 0);
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_empty_h1' } } });
    assert.equal(existsSync(sessionHandlePath('ses_empty_h1', bank)), false);
    dispose();
  });
});

test('tui plugin: writes handle once per sid on first event with data.sessionID, skips bad sids, ignores after dispose', async () => {
  const bank = tmp();
  await withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_tui_1' }, async () => {
    const f = fakeCtx();
    const dispose = plugin.setup(f.ctx);
    assert.equal(f.listenerCount, 1);

    f.emit({ details: { type: 'server.connected', data: {} } });
    f.emit({ details: { type: 'session.created', data: { sessionID: '../bad' } } });

    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_tui_a' } } });
    const pA = sessionHandlePath('ses_tui_a', bank);
    assert.equal(existsSync(pA), true);
    assert.equal(readSessionHandle('ses_tui_a', bank), 'term_tui_1');
    assert.equal(readFileSync(join(bank, '.cache/.gitignore'), 'utf8'), '*\n');
    const ino1 = statSync(pA).ino;

    f.emit({ details: { type: 'session.execution.started', data: { sessionID: 'ses_tui_a' } } });
    assert.equal(statSync(pA).ino, ino1, 'must write only once per sid');

    f.emit({ details: { type: 'session.inbox.enqueued', data: { sessionID: 'ses_tui_b' } } });
    assert.equal(readSessionHandle('ses_tui_b', bank), 'term_tui_1');

    dispose();
    assert.equal(f.unsubscribed, true);
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_tui_after' } } });
    assert.equal(existsSync(sessionHandlePath('ses_tui_after', bank)), false);
  });
});

test('tui plugin: resolves bank via ~/.config/luna-bank/bank symlink when MEMORY_BANK is unset, and never throws', async () => {
  const home = tmp(), realBank = tmp();
  mkdirSync(join(home, '.config', 'luna-bank'), { recursive: true });
  symlinkSync(realBank, join(home, '.config', 'luna-bank', 'bank'));

  await withEnv({ MEMORY_BANK: undefined, HOME: home, ORCA_TERMINAL_HANDLE: 'term_tui_sym' }, async () => {
    const f = fakeCtx();
    const dispose = plugin.setup(f.ctx);
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_tui_sym1' } } });
    assert.equal(readSessionHandle('ses_tui_sym1', realBank), 'term_tui_sym');
    dispose();
  });

  await withEnv({ MEMORY_BANK: join(tmp(), 'missing-bank'), ORCA_TERMINAL_HANDLE: 'term_tui_err' }, async () => {
    assert.doesNotThrow(() => {
      const dispose1 = plugin.setup(null);
      dispose1();
      const f = fakeCtx();
      const dispose2 = plugin.setup(f.ctx);
      f.emit(null);
      f.emit({ details: null });
      f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_no_bank' } } });
      dispose2();
    });
    const dispose3 = plugin.setup({ data: { listen() { throw new Error('boom'); } } });
    dispose3();
  });
});
