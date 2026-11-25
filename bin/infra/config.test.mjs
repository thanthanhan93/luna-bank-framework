import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cfg, cfgDefault, DAY_MS } from './config.mjs';

const FILE = new URL('../../config/defaults.json', import.meta.url);
const read = () => JSON.parse(readFileSync(FILE, 'utf8'));
// key -> [env, default]: the proposal key table, docs/proposals/2026-11-08-central-config-defaults.md.
const KEYS = {
  'audit.snapshot_days': ['BANK_AUDIT_SNAPSHOT_DAYS', 7],
  'knowledge.note_warn_chars': ['BANK_NOTE_WARN_CHARS', 8000],
  'context.warn_tokens': ['BANK_CTX_WARN_TOKENS', 185000],
  'context.turn_nudge_turns': ['BANK_TURN_NUDGE_TURNS', 10],
  'timeouts.git_ms': ['BANK_GIT_TIMEOUT_MS', 2000],
  'timeouts.git_long_ms': ['BANK_GIT_LONG_TIMEOUT_MS', 60000],
  'timeouts.gh_ms': ['BANK_GH_TIMEOUT_MS', 5000],
  'timeouts.gh_long_ms': ['BANK_GH_LONG_TIMEOUT_MS', 120000],
  'timeouts.opencode_ms': ['BANK_OPENCODE_TIMEOUT_MS', 10000],
  'timeouts.grep_ms': ['BANK_GREP_TIMEOUT_MS', 10000],
  'timeouts.embed_budget_ms': ['BANK_EMBED_BUDGET_MS', 5000],
  'timeouts.embed_index_ms': ['BANK_EMBED_INDEX_TIMEOUT_MS', 120000],
  'timeouts.guard_dispatch_ms': ['BANK_GUARD_DISPATCH_TIMEOUT_MS', 4000],
  'timeouts.guard_check_ms': ['BANK_GUARD_CHECK_TIMEOUT_MS', 2000],
  'timeouts.adapter_ms': ['BANK_ADAPTER_TIMEOUT_MS', 5000],
  'timeouts.fetch_skill_ms': ['BANK_FETCH_SKILL_TIMEOUT_MS', 5000],
  'timeouts.sweep_lock_stale_ms': ['BANK_SWEEP_LOCK_STALE_MS', 600000],
  'timeouts.ledger_lock_wait_ms': ['BANK_LEDGER_LOCK_WAIT_MS', 10000],
  'timeouts.ledger_lock_stale_ms': ['BANK_LEDGER_LOCK_STALE_MS', 60000],
  'timeouts.ledger_lock_poll_ms': ['BANK_LEDGER_LOCK_POLL_MS', 20],
  'timeouts.backlog_lock_wait_ms': ['BANK_BACKLOG_LOCK_WAIT_MS', 10000],
  'timeouts.backlog_lock_stale_ms': ['BANK_BACKLOG_LOCK_STALE_MS', 60000],
  'timeouts.backlog_lock_poll_ms': ['BANK_BACKLOG_LOCK_POLL_MS', 20],
  'timeouts.sqlite_busy_ms': ['BANK_SQLITE_BUSY_MS', 5000],
  'timeouts.curate_start_ms': ['BANK_CURATE_START_MS', 30000],
  'timeouts.curate_poll_ms': ['BANK_CURATE_POLL_MS', 5000],
  'timeouts.curate_kill_grace_ms': ['BANK_CURATE_KILL_GRACE_MS', 2000],
  'timeouts.router_ping_ms': ['BANK_ROUTER_PING_MS', 2000],
  'timeouts.curate_preflight_ms': ['BANK_CURATE_PREFLIGHT_TIMEOUT_MS', 30000],
  'timeouts.bg_spawn_ms': ['BANK_BG_SPAWN_MS', 200],
  'timeouts.bg_settle_ms': ['BANK_BG_SETTLE_MS', 50],
  'timeouts.search_busy_retry_ms': ['BANK_SEARCH_BUSY_RETRY_MS', 100],
  'timeouts.curate_spin_ms': ['BANK_CURATE_SPIN_MS', 25],
  'timeouts.curate_extractor_ms': ['BANK_CURATE_EXTRACTOR_TIMEOUT_MS', 600000],
  'timeouts.curate_writer_ms': ['BANK_CURATE_WRITER_TIMEOUT_MS', 900000],
  'timeouts.curate_drafter_ms': ['BANK_CURATE_DRAFTER_TIMEOUT_MS', 1500000],
  'timeouts.curate_api_timeout_ms': ['BANK_CURATE_API_TIMEOUT_MS', 180000],
  'timeouts.curate_stream_idle_ms': ['BANK_CURATE_STREAM_IDLE_MS', 120000],
  'timeouts.curate_cli_ms': ['BANK_CURATE_CLI_TIMEOUT_MS', 300000],
  'timeouts.role_map_wait_ms': ['BANK_ROLE_MAP_WAIT_MS', 5000],
  'timeouts.role_map_poll_ms': ['BANK_ROLE_MAP_POLL_MS', 50],
  'timeouts.test_lock_wait_ms': ['BANK_TEST_LOCK_WAIT_MS', 300000],
  'timeouts.test_lock_poll_ms': ['BANK_TEST_LOCK_POLL_MS', 250],
  'context.curate_stuck_turns': ['BANK_CURATE_STUCK_TURNS', 5],
  'windows.slice_days': ['BANK_SLICE_DAYS', 90],
  'windows.log_fresh_ms': ['BANK_LOG_FRESH_MS', 3600000],
  'windows.transcript_fresh_ms': ['BANK_TRANSCRIPT_FRESH_MS', 7200000],
  'windows.sweep_days': ['BANK_SWEEP_DAYS', 7],
  'windows.sweep_cap_sessions': ['BANK_SWEEP_CAP', 20],
  'windows.signal_days': ['BANK_SIGNAL_DAYS', 30],
  'windows.skill_use_days': ['BANK_SKILL_USE_DAYS', 30],
  'windows.unread_days': ['BANK_UNREAD_DAYS', 90],
  'idle.amber_days': ['BANK_IDLE_AMBER_DAYS', 7],
  'idle.orange_days': ['BANK_IDLE_ORANGE_DAYS', 14],
  'idle.red_days': ['BANK_IDLE_RED_DAYS', 30],
  'paths.memory_bank': ['MEMORY_BANK', ''],
  'paths.ollama_host': ['OLLAMA_HOST', 'http://127.0.0.1:11434'],
  'paths.embed_model': ['BANK_EMBED_MODEL', 'bge-m3'],
  'paths.git_hooks_dir': ['BANK_GIT_HOOKS_DIR', ''],
  'paths.claude_config_dir': ['CLAUDE_CONFIG_DIR', ''],
  'paths.opencode_db': ['BANK_OPENCODE_DB', ''],
  'paths.trash_dir': ['BANK_TRASH', ''],
  'paths.test_lock_name': ['BANK_TEST_LOCK_NAME', 'luna-bank-test-lock'],
  'paths.test_lock_dir': ['BANK_TEST_LOCK_DIR', ''],
  'paths.router_haiku_model': ['ANTHROPIC_DEFAULT_HAIKU_MODEL', 'role-fast'],
  'paths.router_sonnet_model': ['ANTHROPIC_DEFAULT_SONNET_MODEL', 'role-strong[1m]'],
  'paths.router_opus_model': ['ANTHROPIC_DEFAULT_OPUS_MODEL', 'role-specialist[1m]'],
  'trash.max_age_days': ['BANK_TRASH_MAX_AGE_DAYS', 30],
  'test.reporter_top_files': ['BANK_TEST_REPORTER_TOP_FILES', 15],
};
const flat = () => Object.entries(read()).flatMap(([g, ks]) => Object.entries(ks).map(([k, v]) => [`${g}.${k}`, v]));

test('defaults.json: groups in order, every key with its env name and unchanged default', () => {
  assert.deepEqual(Object.keys(read()), ['audit', 'knowledge', 'context', 'timeouts', 'windows', 'idle', 'paths', 'trash', 'test']);
  assert.deepEqual(Object.fromEntries(flat().map(([k, v]) => [k, [v.env, v.default]])), KEYS);
});

test('defaults.json: numeric keys are positive integers with a unit suffix, string keys are strings', () => {
  for (const [key, v] of flat()) {
    if (typeof v.default === 'number') {
      assert.ok(Number.isInteger(v.default) && v.default > 0, `${key} default must be a positive integer`);
      assert.ok(/_(ms|days|tokens|turns|sessions|cents|bytes|chars|files)$/.test(key), `${key} must end with a unit suffix`);
    } else {
      assert.equal(typeof v.default, 'string', `${key} default must be a number or string`);
    }
  }
});

test('defaults.json: no env name appears twice', () => {
  assert.equal(new Set(flat().map(([, v]) => v.env)).size, flat().length);
});

// Temp tree with a copy of the real module and config/defaults.json holding fileText (no file when undefined).
// Each call uses a new dir, so the module cache never shares state between tests.
const MODULE = new URL('./config.mjs', import.meta.url);
const copyTree = (fileText) => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-config-'));
  mkdirSync(join(dir, 'bin/infra'), { recursive: true });
  copyFileSync(MODULE, join(dir, 'bin/infra/config.mjs'));
  if (fileText !== undefined) {
    mkdirSync(join(dir, 'config'));
    writeFileSync(join(dir, 'config/defaults.json'), fileText);
  }
  return { dir, load: () => import(pathToFileURL(join(dir, 'bin/infra/config.mjs')).href) };
};

test('cfg: numeric key, positive integer env wins, junk falls back to the file default', () => {
  assert.equal(cfg('timeouts.git_ms', { BANK_GIT_TIMEOUT_MS: '7' }), 7);
  for (const v of ['', 'abc', '0', '-3', '-2', '2.5', 'x']) {
    assert.equal(cfg('timeouts.git_ms', { BANK_GIT_TIMEOUT_MS: v }), 2000, `env ${JSON.stringify(v)}`);
  }
  assert.equal(cfg('timeouts.git_ms', {}), 2000);
});

test('cfg: string key, non-empty env wins, empty falls back', () => {
  assert.equal(cfg('paths.ollama_host', { OLLAMA_HOST: 'http://h:1' }), 'http://h:1');
  assert.equal(cfg('paths.ollama_host', { OLLAMA_HOST: '' }), 'http://127.0.0.1:11434');
  assert.equal(cfg('paths.ollama_host', {}), 'http://127.0.0.1:11434');
  assert.equal(cfg('paths.trash_dir', {}), '');
});

test('cfg: env defaults to process.env and is read on every call', () => {
  const prior = process.env.BANK_GIT_TIMEOUT_MS;
  try {
    process.env.BANK_GIT_TIMEOUT_MS = '1500';
    assert.equal(cfg('timeouts.git_ms'), 1500);
    process.env.BANK_GIT_TIMEOUT_MS = '1600';
    assert.equal(cfg('timeouts.git_ms'), 1600);
    delete process.env.BANK_GIT_TIMEOUT_MS;
    assert.equal(cfg('timeouts.git_ms'), 2000);
  } finally {
    if (prior === undefined) delete process.env.BANK_GIT_TIMEOUT_MS;
    else process.env.BANK_GIT_TIMEOUT_MS = prior;
  }
});

test('cfgDefault: file value, env ignored', () => {
  const prior = process.env.BANK_GIT_TIMEOUT_MS;
  try {
    process.env.BANK_GIT_TIMEOUT_MS = '1500';
    assert.equal(cfgDefault('timeouts.git_ms'), 2000);
  } finally {
    if (prior === undefined) delete process.env.BANK_GIT_TIMEOUT_MS;
    else process.env.BANK_GIT_TIMEOUT_MS = prior;
  }
});

test('cfg: unknown key throws one line naming the key', () => {
  for (const k of ['nope.x', 'timeouts', 'timeouts.constructor', '__proto__.x']) {
    assert.throws(() => cfg(k), (e) => e.message === `bank: config: unknown key ${k}`);
  }
  assert.throws(() => cfgDefault('nope.x'), (e) => e.message === 'bank: config: unknown key nope.x');
});

test('DAY_MS: 864e5', () => {
  assert.equal(DAY_MS, 864e5);
});

test('config.mjs: file parsed once per process, at the first call', async () => {
  const { dir, load } = copyTree(readFileSync(FILE, 'utf8'));
  const m = await load();
  assert.equal(m.cfg('timeouts.git_ms', {}), 2000);
  const changed = read();
  changed.timeouts.git_ms.default = 9;
  writeFileSync(join(dir, 'config/defaults.json'), JSON.stringify(changed));
  assert.equal(m.cfg('timeouts.git_ms', {}), 2000);
});

test('config.mjs: missing or unparsable file throws one line naming the file, only at the call', async () => {
  for (const text of [undefined, '{not json']) {
    const m = await copyTree(text).load();
    assert.throws(
      () => m.cfg('timeouts.git_ms'),
      (e) => /^bank: config\/defaults\.json missing or unparsable: [^\n]+$/.test(e.message),
    );
  }
});

test('config.mjs: imports node builtins only', () => {
  const src = readFileSync(MODULE, 'utf8');
  const specs = [...src.matchAll(/from\s+'([^']+)'/g), ...src.matchAll(/import\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(specs.length > 0, 'no import found: regex guard');
  for (const s of specs) assert.ok(s.startsWith('node:'), `non-builtin import ${s}`);
});

test('hooks.json: guard run hooks equal adapter_ms and every timeout is at least adapter_ms', () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8'));
  const allHooks = Object.values(hooksJson.hooks).flatMap((groups) => groups.flatMap((g) => g.hooks || []));
  const withTimeout = allHooks.filter((h) => h.timeout !== undefined);
  const guardHooks = allHooks.filter((h) => /\bguard run\b/.test(h.command || ''));
  assert.ok(withTimeout.length > 0, 'expected hooks with timeout');
  assert.ok(guardHooks.length > 0, 'expected guard run hooks');
  const adapterMs = cfgDefault('timeouts.adapter_ms');
  for (const h of guardHooks) {
    assert.equal(h.timeout * 1000, adapterMs, `guard run hook timeout (${h.timeout}s) must equal timeouts.adapter_ms (${adapterMs}ms)`);
  }
  for (const h of withTimeout) {
    assert.ok(h.timeout * 1000 >= adapterMs, `hook timeout (${h.timeout}s) must be >= timeouts.adapter_ms (${adapterMs}ms)`);
  }
});

