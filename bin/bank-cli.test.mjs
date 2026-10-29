import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp, mkbank, mkrepo, run, runT } from './testkit.mjs';

const EXPECTED_USAGE = 'usage: bank.mjs context rules [--global] | context index | context glossary | context protocol | log-stub < hook.json | log-close <file> | context-guard < hook.json | git-guard < hook.json | check | backlog list|add|claim|release|drop|done [--project p] | recent [--days N] | curate prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>] | curate validate|verify|todos|apply|commit --run <id> | search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty) | search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2) | sync [--msg <file>] [--bg] | ui [port] [--no-open] | setup [--dry] | uninstall [--dry]\n';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('bank.mjs --help and -h print exact USAGE to stdout and exit 0', () => {
  for (const flag of ['--help', '-h']) {
    const r = runT(tmp(), flag);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, EXPECTED_USAGE);
    assert.equal(r.stderr, '');
  }
});

test('bank.mjs unknown or missing command prints exact USAGE to stderr and exits 2', () => {
  for (const args of [[], ['nonexistent-cmd']]) {
    const r = runT(tmp(), ...args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, EXPECTED_USAGE);
  }
});

test('bank.mjs NO_BANK exit codes and byte-identical output per command', () => {
  const missing = join(tmp(), 'no-such-bank');
  const expectedNoBank = `bank: no bank at ${missing}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${REPO_ROOT}/bin/bank.mjs setup\n`;
  const c1 = runT(missing, 'check');
  assert.equal(c1.status, 1);
  assert.equal(c1.stderr, expectedNoBank);

  for (const cmd of [['backlog', 'list', '--project', 'p'], ['recent'], ['curate', 'prep'], ['search', 'term']]) {
    const r = runT(missing, ...cmd);
    assert.equal(r.status, 2, `expected exit 2 for ${cmd[0]}`);
    assert.equal(r.stderr, expectedNoBank);
  }

  const sBadK = runT(missing, 'search', '--k', 'bad', 'term');
  assert.equal(sBadK.status, 2);
  assert.equal(sBadK.stderr, `bank: search: --k needs an integer >= 1 (got bad); using 5\n${expectedNoBank}`);

  const ctxRules = runT(missing, 'context', 'rules');
  assert.equal(ctxRules.status, 0);
  assert.equal(ctxRules.stdout, expectedNoBank);

  for (const sub of ['protocol', 'glossary']) {
    const r = runT(missing, 'context', sub);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
});

test('bank.mjs usage errors and happy paths for context, log-close, recent, backlog, sync', () => {
  const b = mkbank();
  const repo = mkrepo('proj');
  const missing = join(tmp(), 'no-such-bank');

  const ctxBad = run(b, repo, 'context', 'bad');
  assert.equal(ctxBad.status, 0);
  assert.equal(ctxBad.stderr, 'usage: bank context <rules [--global] | index | glossary | protocol>\n');

  const lcBad = run(b, repo, 'log-close');
  assert.equal(lcBad.status, 0);
  assert.equal(lcBad.stderr, 'usage: bank.mjs log-close <file>\n');

  const logFile = join(b, 'work/proj/log/2026-01-01-0100-x.md');
  const lcOk = run(b, repo, 'log-close', logFile);
  assert.equal(lcOk.status, 0);

  const recBadMissingBank = runT(missing, 'recent', '--days', '0');
  assert.equal(recBadMissingBank.status, 2);
  assert.equal(recBadMissingBank.stderr, 'usage: bank.mjs recent [--days N]\n');

  const recBad = run(b, repo, 'recent', '--days', '0');
  assert.equal(recBad.status, 2);
  assert.equal(recBad.stderr, 'usage: bank.mjs recent [--days N]\n');

  const recOk = run(b, repo, 'recent', '--days', '1');
  assert.equal(recOk.status, 0);

  const blBad = run(b, repo, 'backlog', 'invalid-verb');
  assert.equal(blBad.status, 2);
  assert.equal(blBad.stderr, 'usage: bank backlog <list|add|claim|done|release|drop> [args]\n');

  const syncBad = run(b, repo, 'sync', '--msg');
  assert.equal(syncBad.status, 1);
  assert.equal(syncBad.stderr, 'bank sync: cannot read --msg file: missing path\n');

  const syncBg = runT(missing, 'sync', '--bg');
  assert.equal(syncBg.status, 0);
});

test('bin/registry.mjs exports COMMANDS with 14 descriptors in exact USAGE order and byte-identical NO_BANK', async () => {
  const mod = await import('./registry.mjs').catch(() => null);
  assert.ok(mod && Array.isArray(mod.COMMANDS), 'bin/registry.mjs must export COMMANDS');
  assert.equal(mod.COMMANDS.length, 14);
  assert.equal(typeof mod.NO_BANK, 'string');
  const ctx = mod.COMMANDS.find(c => c.name === 'context');
  assert.deepEqual(ctx && { name: ctx.name, help: ctx.help, needsBank: ctx.needsBank, stdin: ctx.stdin }, {
    name: 'context',
    help: ['context rules [--global]', 'context index', 'context glossary', 'context protocol'],
    needsBank: false,
    stdin: false,
  });
  assert.equal(typeof ctx.run, 'function');
});

test('bin/cmd/<name>.mjs default-exports the descriptor matching its COMMANDS entry', async () => {
  const reg = await import('./registry.mjs');
  for (const name of ['check', 'log-stub', 'context-guard', 'git-guard', 'log-close', 'context', 'backlog', 'recent', 'curate', 'search', 'sync']) {
    const mod = await import(`./cmd/${name}.mjs`).catch(() => null);
    assert.ok(mod && mod.default, `bin/cmd/${name}.mjs must default-export descriptor`);
    const entry = reg.COMMANDS.find(c => c.name === name);
    assert.equal(mod.default, entry, `bin/cmd/${name}.mjs default export equals COMMANDS entry`);
    assert.deepEqual({ name: mod.default.name, help: mod.default.help, needsBank: mod.default.needsBank, stdin: mod.default.stdin },
      { name: entry.name, help: entry.help, needsBank: entry.needsBank, stdin: entry.stdin }, `bin/cmd/${name}.mjs descriptor`);
    assert.equal(typeof mod.default.run, 'function', `bin/cmd/${name}.mjs run`);
  }
  const curateSrc = readFileSync(new URL('./cmd/curate.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(curateSrc, /^import .*curate\.mjs/m);
  const searchSrc = readFileSync(new URL('./cmd/search.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(searchSrc, /^import .*search\.mjs/m);
  const fresh = spawnSync(process.execPath, ['-e', "import('./bin/cmd/context.mjs').then(m=>console.log(typeof m.default.run))"], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.stdout.trim(), 'function');
});

