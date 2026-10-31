import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCRIPT, tmp, mkbank, mkrepo, run, runT, g } from './testkit.mjs';

const EXPECTED_USAGE = 'usage: bank.mjs context rules [--global] | context index | context glossary | context protocol | context agent <role> | log-stub < hook.json | log-close <file> | context-guard < hook.json | git-guard < hook.json | check | backlog list|add|claim|release|drop|done [--project p] | recent [--days N] | curate prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>] [--stage] | curate validate|verify|grep|inputs|apply|commit --run <id> | curate --bg [--project p] [--quiet] | search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary, ~Nt; `# no matches` when empty) | search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2) | sync [--msg <file>] [--bg] | cost [--days N] [--project p] [--html [--out <file>]] [--json] [--ingest [--bg]] [--no-ingest] | ui [port] [--no-open] | setup [--dry] | uninstall [--dry]\n';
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
  assert.equal(ctxBad.stderr, 'usage: bank context <rules [--global] | index | glossary | protocol | agent <role>>\n');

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

test('bin/registry.mjs exports COMMANDS with 15 descriptors in exact USAGE order', async () => {
  const mod = await import('./registry.mjs').catch(() => null);
  assert.ok(mod && Array.isArray(mod.COMMANDS), 'bin/registry.mjs must export COMMANDS');
  assert.equal(mod.COMMANDS.length, 15);
  const ctx = mod.COMMANDS.find(c => c.name === 'context');
  assert.deepEqual(ctx && { name: ctx.name, help: ctx.help, needsBank: ctx.needsBank, stdin: ctx.stdin }, {
    name: 'context',
    help: ['context rules [--global]', 'context index', 'context glossary', 'context protocol', 'context agent <role>'],
    needsBank: false,
    stdin: false,
  });
  assert.equal(typeof ctx.run, 'function');
});

test('bin/cmd/<name>.mjs default-exports the descriptor matching its COMMANDS entry', async () => {
  const reg = await import('./registry.mjs');
  for (const entry of reg.COMMANDS) {
    const { name } = entry;
    const mod = await import(`./cmd/${name}.mjs`).catch(() => null);
    assert.ok(mod && mod.default, `bin/cmd/${name}.mjs must default-export descriptor`);
    assert.equal(mod.default, entry, `bin/cmd/${name}.mjs default export equals COMMANDS entry`);
    assert.deepEqual({ name: mod.default.name, help: mod.default.help, needsBank: mod.default.needsBank, stdin: mod.default.stdin },
      { name: entry.name, help: entry.help, needsBank: entry.needsBank, stdin: entry.stdin }, `bin/cmd/${name}.mjs descriptor`);
    assert.equal(typeof mod.default.run, 'function', `bin/cmd/${name}.mjs run`);
  }
  for (const [cmd, target] of [['curate', 'curate\\.mjs'], ['search', 'search\\.mjs'], ['ui', '\\.\\./serve\\.mjs'], ['setup', '\\.\\./setup\\.mjs'], ['uninstall', '\\.\\./uninstall\\.mjs']]) {
    const src = readFileSync(new URL(`./cmd/${cmd}.mjs`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, new RegExp(`^import .*${target}`, 'm'));
  }
  const fresh = spawnSync(process.execPath, ['-e', "import('./bin/cmd/context.mjs').then(m=>console.log(typeof m.default.run))"], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.stdout.trim(), 'function');
});

test('bin/paths.mjs exports NO_BANK matching CLI missing-bank output and cmd files do not import registry.mjs', async () => {
  const missing = join(tmp(), 'no-such-bank');
  const mod = await import('./paths.mjs');
  assert.equal(typeof mod.NO_BANK, 'string');
  const sub = spawnSync(process.execPath, ['-e', "import('./bin/paths.mjs').then(m=>process.stdout.write(m.NO_BANK + '\\n'))"], {
    cwd: REPO_ROOT,
    env: { ...process.env, MEMORY_BANK: missing },
    encoding: 'utf8',
  });
  assert.equal(sub.status, 0, sub.stderr);
  const cli = runT(missing, 'backlog', 'list');
  assert.equal(cli.status, 2);
  assert.equal(cli.stderr, sub.stdout);
  for (const cmd of ['context', 'recent', 'search']) {
    const src = readFileSync(new URL(`./cmd/${cmd}.mjs`, import.meta.url), 'utf8');
    assert.ok(!src.includes("import('../registry.mjs')"), `bin/cmd/${cmd}.mjs must not import ../registry.mjs`);
  }
});



test('log-stub and sync are no-ops under BANK_BG=1 and work without it', () => {
  const bank = mkbank(), repo = mkrepo('pbg'), logDir = join(bank, 'work/pbg/log');
  const tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n');
  const hook = JSON.stringify({ session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' });
  const call = (env, ...a) => spawnSync(process.execPath, [SCRIPT, ...a], { env: { ...process.env, MEMORY_BANK: bank, ...env }, cwd: tmp(), input: hook, encoding: 'utf8' });
  const stubs = () => existsSync(logDir) ? readdirSync(logDir).length : 0;
  const commits = () => Number(g(bank, 'rev-list', '--count', 'HEAD').trim());

  const bg = call({ BANK_BG: '1' }, 'log-stub');
  assert.equal(bg.status, 0);
  assert.equal(stubs(), 0, 'no stub under BANK_BG');
  assert.equal(call({ BANK_BG: '0' }, 'log-stub').status, 0);
  assert.equal(stubs(), 1, 'stub written without BANK_BG');

  const before = commits();
  writeFileSync(join(bank, 'dirty.md'), 'x\n');
  assert.equal(call({ BANK_BG: '1' }, 'sync').status, 0);
  assert.equal(commits(), before, 'no commit under BANK_BG');
  assert.equal(call({ BANK_BG: '1' }, 'sync', '--bg').status, 0);
  assert.equal(commits(), before, 'no commit under BANK_BG --bg');
  assert.equal(call({ BANK_BG: '0' }, 'sync').status, 0);
  assert.equal(commits(), before + 1, 'commit without BANK_BG');
});

test('hooks.json SessionEnd runs log-stub, sync --bg, curate --bg --quiet, cost --ingest --bg; no other event curates', () => {
  const hooks = JSON.parse(readFileSync(join(REPO_ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const cmds = hooks.SessionEnd[0].hooks.map(h => h.command);
  assert.equal(cmds.length, 4);
  assert.ok(cmds[0].endsWith('log-stub'));
  assert.ok(cmds[1].endsWith('sync --bg'));
  assert.ok(cmds[2].endsWith('curate --bg --quiet || true'));
  assert.ok(cmds[3].endsWith('cost --ingest --bg || true'));
  for (const [event, groups] of Object.entries(hooks)) {
    if (event === 'SessionEnd') continue;
    assert.ok(!JSON.stringify(groups).includes('curate'), `${event} must not curate`);
  }
});
