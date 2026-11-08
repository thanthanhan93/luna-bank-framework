import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const FILE = new URL('../../config/defaults.json', import.meta.url);
const read = () => JSON.parse(readFileSync(FILE, 'utf8'));
// key -> [env, default]: the proposal key table (lines 85-112), defaults unchanged by this work.
const KEYS = {
  'context.warn_tokens': ['BANK_CTX_WARN_TOKENS', 185000],
  'context.turn_nudge_turns': ['BANK_TURN_NUDGE_TURNS', 10],
  'timeouts.git_ms': ['BANK_GIT_TIMEOUT_MS', 2000],
  'timeouts.git_long_ms': ['BANK_GIT_LONG_TIMEOUT_MS', 60000],
  'timeouts.gh_ms': ['BANK_GH_TIMEOUT_MS', 5000],
  'timeouts.opencode_ms': ['BANK_OPENCODE_TIMEOUT_MS', 10000],
  'timeouts.grep_ms': ['BANK_GREP_TIMEOUT_MS', 10000],
  'timeouts.embed_budget_ms': ['BANK_EMBED_BUDGET_MS', 5000],
  'timeouts.embed_index_ms': ['BANK_EMBED_INDEX_TIMEOUT_MS', 120000],
  'timeouts.guard_dispatch_ms': ['BANK_GUARD_DISPATCH_TIMEOUT_MS', 4000],
  'timeouts.guard_check_ms': ['BANK_GUARD_CHECK_TIMEOUT_MS', 2000],
  'timeouts.adapter_ms': ['BANK_ADAPTER_TIMEOUT_MS', 5000],
  'timeouts.sweep_lock_stale_ms': ['BANK_SWEEP_LOCK_STALE_MS', 600000],
  'timeouts.sqlite_busy_ms': ['BANK_SQLITE_BUSY_MS', 5000],
  'windows.slice_days': ['BANK_SLICE_DAYS', 90],
  'windows.log_fresh_ms': ['BANK_LOG_FRESH_MS', 2700000],
  'windows.transcript_fresh_ms': ['BANK_TRANSCRIPT_FRESH_MS', 3600000],
  'windows.sweep_days': ['BANK_SWEEP_DAYS', 7],
  'windows.sweep_cap_sessions': ['BANK_SWEEP_CAP', 20],
  'paths.memory_bank': ['MEMORY_BANK', ''],
  'paths.ollama_host': ['OLLAMA_HOST', 'http://127.0.0.1:11434'],
  'paths.embed_model': ['BANK_EMBED_MODEL', 'bge-m3'],
  'paths.git_hooks_dir': ['BANK_GIT_HOOKS_DIR', ''],
  'paths.dump_events_dir': ['BANK_DUMP_EVENTS', ''],
  'paths.claude_config_dir': ['CLAUDE_CONFIG_DIR', ''],
  'paths.trash_dir': ['BANK_TRASH', ''],
};
const flat = () => Object.entries(read()).flatMap(([g, ks]) => Object.entries(ks).map(([k, v]) => [`${g}.${k}`, v]));

test('defaults.json: groups in order, exactly the 26 keys, each with its env name and unchanged default', () => {
  assert.deepEqual(Object.keys(read()), ['context', 'timeouts', 'windows', 'paths']);
  assert.deepEqual(Object.fromEntries(flat().map(([k, v]) => [k, [v.env, v.default]])), KEYS);
});

test('defaults.json: numeric keys are positive integers with a unit suffix, string keys are strings', () => {
  for (const [key, v] of flat()) {
    if (typeof v.default === 'number') {
      assert.ok(Number.isInteger(v.default) && v.default > 0, `${key} default must be a positive integer`);
      assert.ok(/_(ms|days|tokens|turns|sessions)$/.test(key), `${key} must end with a unit suffix`);
    } else {
      assert.equal(typeof v.default, 'string', `${key} default must be a number or string`);
    }
  }
});

test('defaults.json: no env name appears twice', () => {
  assert.equal(new Set(flat().map(([, v]) => v.env)).size, flat().length);
});
