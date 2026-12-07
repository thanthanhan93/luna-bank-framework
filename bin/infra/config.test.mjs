import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cfg, cfgDefault } from './config.mjs';

const FILE = new URL('../../config/defaults.json', import.meta.url);
const read = () => JSON.parse(readFileSync(FILE, 'utf8'));
const flat = () => Object.entries(read()).flatMap(([g, ks]) => Object.entries(ks).map(([k, v]) => [`${g}.${k}`, v]));

const FLOAT_SUFFIX = /_(fraction|similarity)$/;

test('defaults.json: numeric keys are positive numbers with a unit suffix, string keys are strings', () => {
  for (const [key, v] of flat()) {
    if (typeof v.default === 'number') {
      assert.ok(/_(ms|days|weeks|tokens|turns|sessions|cents|bytes|chars|files|lines|count|percent|port|fraction|similarity)$/.test(key), `${key} must end with a unit suffix`);
      if (FLOAT_SUFFIX.test(key)) {
        assert.ok(Number.isFinite(v.default) && v.default > 0, `${key} default must be a positive finite number`);
      } else {
        assert.ok(Number.isInteger(v.default) && v.default > 0, `${key} default must be a positive integer`);
      }
    } else {
      assert.equal(typeof v.default, 'string', `${key} default must be a number or string`);
    }
  }
});

test('defaults.json: new env names are unique, BANK_ prefixed, and match BANK_<KEY> style', () => {
  const entries = flat();
  assert.equal(new Set(entries.map(([, v]) => v.env)).size, entries.length);
  // Foreign-tool / pre-existing env names (Ollama reads OLLAMA_HOST; Claude Code / 9router reads ANTHROPIC_DEFAULT_* and CLAUDE_CONFIG_DIR; MEMORY_BANK is the bank root env; SA_HIGH_CTX is the pre-existing session-analysis env) keep their external names instead of BANK_*.
  const FOREIGN_OR_LEGACY_ENVS = new Set([
    'MEMORY_BANK', 'OLLAMA_HOST', 'CLAUDE_CONFIG_DIR', 'SA_HIGH_CTX',
    'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL',
  ]);
  for (const [key, v] of entries) {
    assert.equal(typeof v.env, 'string', `${key} env must be a string`);
    if (!FOREIGN_OR_LEGACY_ENVS.has(v.env)) assert.match(v.env, /^BANK_[A-Z0-9_]+$/, `${key} env must match BANK_<KEY>`);
  }
});

const MODULE = new URL('./config.mjs', import.meta.url);
/** @param {string} [fileText] */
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

test('cfg: float key, positive finite env wins, junk/zero/negative falls back to default', async () => {
  const { load } = copyTree(JSON.stringify({
    budgets: { guard_check_budget_fraction: { default: 0.75, env: 'BANK_GUARD_CHECK_BUDGET_FRACTION' } },
  }));
  const m = await load();
  assert.equal(m.cfg('budgets.guard_check_budget_fraction', { BANK_GUARD_CHECK_BUDGET_FRACTION: '0.5' }), 0.5);
  assert.equal(m.cfg('budgets.guard_check_budget_fraction', { BANK_GUARD_CHECK_BUDGET_FRACTION: '1' }), 1);
  for (const v of ['', '   ', 'abc', '0', '-0.5', 'NaN', 'Infinity', '-Infinity']) {
    assert.equal(m.cfg('budgets.guard_check_budget_fraction', { BANK_GUARD_CHECK_BUDGET_FRACTION: v }), 0.75, `env ${JSON.stringify(v)}`);
  }
  assert.equal(m.cfg('budgets.guard_check_budget_fraction', {}), 0.75);
});

test('cfg: string key, non-empty env wins, empty falls back', () => {
  const defaults = JSON.parse(readFileSync(new URL('../../config/defaults.json', import.meta.url), 'utf8'));
  assert.equal(cfg('external.ollama_host', { OLLAMA_HOST: 'http://h:1' }), 'http://h:1');
  assert.equal(cfg('external.ollama_host', { OLLAMA_HOST: '' }), defaults.external.ollama_host.default);
  assert.equal(cfg('external.ollama_host', {}), defaults.external.ollama_host.default);
  assert.equal(cfg('external.embed_model', { BANK_EMBED_MODEL: 'custom-embed' }), 'custom-embed');
  assert.equal(cfg('external.embed_model', { BANK_EMBED_MODEL: '' }), defaults.external.embed_model.default);
  assert.equal(cfg('paths.trash_dir', {}), '');
  assert.equal(cfg('paths.trash_dir', { BANK_TRASH: '/tmp/trash' }), '/tmp/trash');
  assert.equal(cfg('audit.judge_model', { BANK_AUDIT_JUDGE_MODEL: 'gemini-4-argon-low' }), 'gemini-4-argon-low');
  assert.equal(cfg('audit.judge_model', { BANK_AUDIT_JUDGE_MODEL: '' }), defaults.audit.judge_model.default);
  assert.equal(cfg('paths.agy_bin', { BANK_AGY_BIN: '/tmp/agy' }), '/tmp/agy');
  assert.equal(cfg('timeouts.agy_ms', { BANK_AGY_TIMEOUT_MS: '5000' }), 5000);
  assert.equal(cfg('serve.worker_cache_ttl_ms', { BANK_SERVE_WORKER_CACHE_TTL_MS: '1000' }), 1000);
  assert.equal(cfg('serve.worker_cache_ttl_ms', {}), defaults.serve.worker_cache_ttl_ms.default);
  assert.equal(cfg('curate.backend', { BANK_CURATE_BACKEND: 'agy' }), 'agy');
  assert.equal(cfg('curate.backend', { BANK_CURATE_BACKEND: '' }), defaults.curate.backend.default);
  assert.equal(cfg('curate.backend', {}), defaults.curate.backend.default);
  assert.equal(cfg('curate.agy_extractor_model', { BANK_CURATE_AGY_EXTRACTOR_MODEL: 'custom-model' }), 'custom-model');
  assert.equal(cfg('curate.agy_extractor_model', { BANK_CURATE_AGY_EXTRACTOR_MODEL: '' }), defaults.curate.agy_extractor_model.default);
  assert.equal(cfg('windows.tool_event_days', {}), 40);
  assert.equal(cfg('windows.tool_event_days', { BANK_TOOL_EVENT_DAYS: '14' }), 14);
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
    assert.throws(() => cfg(k), (/** @type {Error} */ e) => e.message === `bank: config: unknown key ${k}`);
  }
  assert.throws(() => cfgDefault('nope.x'), (/** @type {Error} */ e) => e.message === 'bank: config: unknown key nope.x');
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
      (/** @type {Error} */ e) => /^bank: config\/defaults\.json missing or unparsable: [^\n]+$/.test(e.message),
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
  const hooksJson = /** @type {{ hooks: Record<string, { hooks?: { timeout?: number, command?: string }[] }[]> }} */ (JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')));
  const allHooks = Object.values(hooksJson.hooks).flatMap((groups) => groups.flatMap((g) => g.hooks || []));
  const withTimeout = allHooks.filter((h) => h.timeout !== undefined);
  const guardHooks = allHooks.filter((h) => /\bguard run\b/.test(h.command || ''));
  assert.ok(withTimeout.length > 0, 'expected hooks with timeout');
  assert.ok(guardHooks.length > 0, 'expected guard run hooks');
  const adapterMs = cfgDefault('timeouts.adapter_ms');
  for (const h of guardHooks) {
    assert.ok(h.timeout !== undefined, 'guard run hook has a timeout');
    assert.equal(h.timeout * 1000, adapterMs, `guard run hook timeout (${h.timeout}s) must equal timeouts.adapter_ms (${adapterMs}ms)`);
  }
  for (const h of withTimeout) {
    assert.ok(h.timeout !== undefined, 'hook has a timeout');
    assert.ok(h.timeout * 1000 >= adapterMs, `hook timeout (${h.timeout}s) must be >= timeouts.adapter_ms (${adapterMs}ms)`);
  }
});

