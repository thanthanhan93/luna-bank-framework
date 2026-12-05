import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../bin/testkit.mjs';
import { readSessionHandle, sessionHandlePath, writeSessionHandle } from '../../../bin/entity/role-map.mjs';
import { pollUntil, withEnv } from '../harness.mjs';
import * as mod from './tui.js';
const plugin = /** @type {{ id: string, setup: (ctx: any) => () => void }} */ (/** @type {unknown} */ (mod.default));

const fakeCtx = (initialRoute = { type: 'home' }, extraData = {}) => {
  const listeners = [];
  let route = initialRoute;
  let unsubscribed = false;
  return {
    ctx: {
      ui: { router: { current: () => route } },
      data: {
        listen(/** @type {(ev: any) => void} */ cb) {
          listeners.push(cb);
          return () => { unsubscribed = true; };
        },
        ...extraData,
      },
    },
    setRoute(/** @type {any} */ next) { route = next; },
    emit(/** @type {any} */ ev) { for (const cb of listeners) cb(ev); },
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
    const f = fakeCtx({ type: 'session', sessionID: 'ses_empty_h1' });
    const dispose = plugin.setup(f.ctx);
    assert.equal(typeof dispose, 'function');
    assert.equal(f.listenerCount, 0);
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_empty_h1' } } });
    assert.equal(existsSync(sessionHandlePath('ses_empty_h1', bank)), false);
    dispose();
  });
});

test('tui plugin: binds only the active session route, ignores foreign events, writes once, and skips after dispose', async () => {
  const bank = tmp();
  await withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_tui_1' }, async () => {
    const f = fakeCtx({ type: 'home' });
    const dispose = plugin.setup(f.ctx);
    assert.equal(f.listenerCount, 1);

    f.emit({ details: { type: 'server.connected', data: {} } });
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_foreign_home' } } });
    assert.equal(existsSync(sessionHandlePath('ses_foreign_home', bank)), false);

    f.setRoute({ type: 'session', sessionID: 'ses_tui_a' });
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_foreign_other' } } });
    assert.equal(existsSync(sessionHandlePath('ses_foreign_other', bank)), false);

    const pA = sessionHandlePath('ses_tui_a', bank);
    assert.equal(existsSync(pA), true);
    assert.equal(readSessionHandle('ses_tui_a', bank), 'term_tui_1');
    assert.equal(readFileSync(join(bank, '.cache/.gitignore'), 'utf8'), '*\n');
    const ino1 = statSync(pA).ino;

    f.emit({ details: { type: 'session.execution.started', data: { sessionID: 'ses_tui_a' } } });
    assert.equal(statSync(pA).ino, ino1, 'must write only once per sid');

    f.setRoute({ type: 'session', sessionID: '../bad' });
    f.emit({ details: { type: 'session.execution.started', data: { sessionID: '../bad' } } });

    dispose();
    assert.equal(f.unsubscribed, true);
    f.setRoute({ type: 'session', sessionID: 'ses_tui_after' });
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_tui_after' } } });
    assert.equal(existsSync(sessionHandlePath('ses_tui_after', bank)), false);
  });
});

test('tui plugin: interval tick binds a session opened from home route without needing another event', async () => {
  const bank = tmp();
  await withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_tui_tick', BANK_TUI_TICK_MS: '15' }, async () => {
    const f = fakeCtx({ type: 'home' });
    const dispose = plugin.setup(f.ctx);
    assert.equal(existsSync(sessionHandlePath('ses_nav_1', bank)), false);
    f.setRoute({ type: 'session', sessionID: 'ses_nav_1' });
    const written = await pollUntil(() => readSessionHandle('ses_nav_1', bank) === 'term_tui_tick', { timeoutMs: 2000 });
    assert.equal(written, true);
    dispose();
  });
});

test('tui plugin: never overwrites an existing map file and skips child sessions', async () => {
  const bank = tmp();
  writeSessionHandle('ses_existing', 'term_original', { bank });
  const existingPath = sessionHandlePath('ses_existing', bank);
  const existingIno = statSync(existingPath).ino;
  const existingRaw = readFileSync(existingPath, 'utf8');

  await withEnv({ MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_other_tab' }, async () => {
    const f = fakeCtx({ type: 'session', sessionID: 'ses_existing' }, {
      root: (/** @type {string} */ sid) => (sid === 'ses_child_route' ? 'ses_parent_route' : sid),
    });
    const dispose = plugin.setup(f.ctx);
    f.emit({ details: { type: 'session.execution.started', data: { sessionID: 'ses_existing' } } });
    assert.equal(statSync(existingPath).ino, existingIno);
    assert.equal(readFileSync(existingPath, 'utf8'), existingRaw);
    assert.equal(readSessionHandle('ses_existing', bank), 'term_original');

    f.setRoute({ type: 'session', sessionID: 'ses_child_ev' });
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_child_ev', parentID: 'ses_parent_ev' } } });
    assert.equal(existsSync(sessionHandlePath('ses_child_ev', bank)), false);

    f.setRoute({ type: 'session', sessionID: 'ses_child_route' });
    f.emit({ details: { type: 'session.execution.started', data: { sessionID: 'ses_child_route' } } });
    assert.equal(existsSync(sessionHandlePath('ses_child_route', bank)), false);
    dispose();
  });
});

test('tui plugin: resolves bank via ~/.config/luna-bank/bank symlink when MEMORY_BANK is unset, and never throws', async () => {
  const home = tmp(), realBank = tmp();
  mkdirSync(join(home, '.config', 'luna-bank'), { recursive: true });
  symlinkSync(realBank, join(home, '.config', 'luna-bank', 'bank'));

  await withEnv({ MEMORY_BANK: undefined, HOME: home, ORCA_TERMINAL_HANDLE: 'term_tui_sym' }, async () => {
    const f = fakeCtx({ type: 'session', sessionID: 'ses_tui_sym1' });
    const dispose = plugin.setup(f.ctx);
    f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_tui_sym1' } } });
    assert.equal(readSessionHandle('ses_tui_sym1', realBank), 'term_tui_sym');
    dispose();
  });

  await withEnv({ MEMORY_BANK: join(tmp(), 'missing-bank'), ORCA_TERMINAL_HANDLE: 'term_tui_err' }, async () => {
    assert.doesNotThrow(() => {
      const dispose1 = plugin.setup(null);
      dispose1();
      const f = fakeCtx({ type: 'session', sessionID: 'ses_no_bank' });
      const dispose2 = plugin.setup(f.ctx);
      f.emit(null);
      f.emit({ details: null });
      f.emit({ details: { type: 'session.created', data: { sessionID: 'ses_no_bank' } } });
      dispose2();
    });
    const dispose3 = plugin.setup({ ui: { router: { current: () => ({ type: 'home' }) } }, data: { listen() { throw new Error('boom'); } } });
    dispose3();
  });
});
