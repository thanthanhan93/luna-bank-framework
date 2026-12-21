import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, cpSync, mkdirSync, writeFileSync, rmSync, watch } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp, mkbank, mkrepo, run, runT, put, SCRIPT, spawnBank } from './testkit.mjs';
import { spawnProc } from './testkit/proc.mjs';
import { today } from './infra/time.mjs';
import { cfg } from './infra/config.mjs';
import { hostTimedLabel, killedCli } from './infra/host-timed.mjs';

import { COMMANDS } from './registry.mjs';

const EXPECTED_SEARCH_HELP = [
  'usage: bank search <subcommand> [flags]',
  '  <terms...> [--k N] [--fts-only|--sem-only] [--json]   search notes and bank docs (N >= 1; requires non-operator terms; usage error exits 0, error exits 2)',
  '  --index                                              build full search index (no embed budget)',
  '',
].join('\n');
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const guardRun = (bank, args, input) => spawnSync('node', [SCRIPT, 'guard', 'run', ...args], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), input, encoding: 'utf8' });
const signals = b => existsSync(join(b, '.cache', 'guards')) ? readdirSync(join(b, '.cache', 'guards'), { recursive: true }).filter(f => String(f).endsWith('.jsonl')) : [];
const blockBank = () => { const b = mkbank(); const d = 'guards/global/no-rm/'; put(b, d + 'GUARD.md', `---\nid: no-rm\nbehaviour: never rm -rf\nfact: the shell command\nparent: user order\nsource: user order\ncreated: ${today()}\nevent: before-tool\neffect: block\n---\nKhông chạy rm -rf "x"\nthứ hai é\n`); put(b, d + 'check.mjs', 'export default () => true;\n'); return b; };
const PRE = JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'sess-0001', cwd: '/tmp', tool_name: 'Bash', tool_input: { command: 'rm -rf x' } });
const STOP = JSON.stringify({ hook_event_name: 'Stop', session_id: 'sess-0001', cwd: '/tmp' });
const staleBank = () => { const b = mkbank(); const d = 'guards/global/late-note/'; put(b, d + 'GUARD.md', `---\nid: late-note\nbehaviour: remind at turn end\nfact: the turn end\nsource: user order\ncreated: ${today()}\nevent: turn-end\neffect: inject\nmatch-tool: Bash\n---\nlater\n`); put(b, d + 'check.mjs', 'export default () => true;\n'); return b; };
const silent = r => { assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.equal(r.stderr, ''); };

test('bank.mjs --help and -h print grouped top-level usage to stdout and exit 0', () => {
  const first = runT(tmp(), '--help');
  for (const flag of ['--help', '-h']) {
    const r = runT(tmp(), flag);
    assert.equal(r.status, 0);
    assert.equal(r.stderr, '');
    assert.equal(r.stdout, first.stdout);
  }
  const out = first.stdout;
  assert.ok(Buffer.byteLength(out, 'utf8') < 2537, `top-level help must be < 2537 bytes (got ${Buffer.byteLength(out, 'utf8')})`);
  const headings = ['agent:', 'admin:', 'hooks (internal, read hook JSON on stdin):'];
  let pos = -1;
  for (const h of headings) {
    const idx = out.indexOf(`\n${h}\n`);
    assert.ok(idx > pos, `heading out of order or missing: ${h}`);
    pos = idx;
  }
  const cmdLines = out.split('\n').filter(l => /^ {2}[a-z]/.test(l));
  assert.equal(cmdLines.length, COMMANDS.length);
  for (const c of COMMANDS) {
    assert.ok(cmdLines.some(l => l.startsWith(`  ${c.name} `) && l.includes(c.summary)), `missing or malformed line for ${c.name}`);
  }
});

test('bank.mjs <cmd> --help and -h print per-command help to stdout and exit 0', () => {
  const searchHelp = runT(tmp(), 'search', '--help');
  assert.equal(searchHelp.status, 0);
  assert.equal(searchHelp.stderr, '');
  assert.equal(searchHelp.stdout, EXPECTED_SEARCH_HELP);
  for (const c of COMMANDS) {
    for (const flag of ['--help', '-h']) {
      const r = runT(tmp(), c.name, flag);
      assert.equal(r.status, 0, `${c.name} ${flag}`);
      assert.equal(r.stderr, '', `${c.name} ${flag}`);
      assert.ok(r.stdout.length > 0, `${c.name} ${flag} empty stdout`);
      assert.ok(r.stdout.includes(c.name), `${c.name} ${flag} missing command name`);
    }
  }
});

test('bank.mjs unknown or missing command prints grouped top-level usage to stderr and exits 2', () => {
  const expected = runT(tmp(), '--help').stdout;
  for (const args of [[], ['nonexistent-cmd']]) {
    const r = runT(tmp(), ...args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, expected);
  }
});

test('backlog sync --bg without a bank fails open: exit 0, no output; other backlog verbs still exit 2', () => {
  const missing = join(tmp(), 'no-such-bank');
  const r = runT(missing, 'backlog', 'sync', '--bg');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
  assert.equal(runT(missing, 'backlog', 'list', '--project', 'p').status, 2);
  assert.equal(runT(missing, 'backlog', 'sync', '--project', 'p').status, 2);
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
  assert.equal(ctxRules.stdout, '');
  assert.equal(ctxRules.stderr, expectedNoBank);

  for (const sub of ['protocol', 'glossary']) {
    const r = runT(missing, 'context', sub);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
});

test('bank.mjs search: an unexpected error prints bank: search: <msg> on stderr and exits 2', () => {
  const b = tmp();
  mkdirSync(join(b, 'knowledge/p'), { recursive: true });
  writeFileSync(join(b, 'knowledge/p/a.md'), '---\nsource: s\ncreated: 2026-01-01\nsummary: a\n---\nalpha\n');
  writeFileSync(join(b, '.cache'), 'not a directory');
  const r = spawnSync(process.execPath, [SCRIPT, 'search', 'alpha'], { env: { ...process.env, MEMORY_BANK: b, OLLAMA_HOST: '127.0.0.1:1' }, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^bank: search: EEXIST: .*\.cache/m);
  const noSqlite = spawnSync(process.execPath, ['--no-experimental-sqlite', SCRIPT, 'search', 'alpha'], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(noSqlite.status, 2);
  assert.equal(noSqlite.stdout, '');
  assert.match(noSqlite.stderr, /^bank: search: .*node:sqlite/m);
});

test('bank.mjs usage errors and happy paths for context, log-close, recent, backlog, sync', () => {
  const b = mkbank();
  const repo = mkrepo('proj');
  const missing = join(tmp(), 'no-such-bank');

  const lcBad = run(b, repo, 'log-close');
  assert.equal(lcBad.status, 0);
  assert.equal(lcBad.stderr, runT(tmp(), 'log-close', '--help').stdout);

  const logFile = join(b, 'work/proj/log/2026-01-01-0100-x.md');
  const lcMissing = run(b, repo, 'log-close', logFile);
  assert.equal(lcMissing.status, 0);
  assert.equal(existsSync(logFile), false);
  assert.match(lcMissing.stderr, /^bank: log-close: file not found/m);

  const recBadMissingBank = runT(missing, 'recent', '--days', '0');
  assert.equal(recBadMissingBank.status, 2);
  assert.equal(recBadMissingBank.stderr, 'usage: bank.mjs recent [--days N | --file <path>]\n');

  const recBad = run(b, repo, 'recent', '--days', '0');
  assert.equal(recBad.status, 2);
  assert.equal(recBad.stderr, 'usage: bank.mjs recent [--days N | --file <path>]\n');

  const recOk = run(b, repo, 'recent', '--days', '1');
  assert.equal(recOk.status, 0);

  const syncBg = runT(missing, 'sync', '--bg');
  assert.equal(syncBg.status, 0);
});

const assertDeny = r => {
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.ok(r.stdout.endsWith('\n') && !r.stdout.slice(0, -1).includes('\n'));
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, 'deny');
  assert.ok(out.permissionDecisionReason.includes('no-rm'));
  assert.ok(out.permissionDecisionReason.includes('Không chạy'));
};

test('bank guard run before-tool prints the block reply with the guard id, exits 0 and records a signal', () => {
  const b = blockBank();
  assertDeny(guardRun(b, ['before-tool', '--cli', 'claude'], PRE));
  assert.ok(signals(b).length >= 1);
});

test('bank.mjs guard run turn-end (stale plugin cache): exit 0, no output, nothing written even when a guard declares turn-end', () => {
  const b = staleBank();
  silent(guardRun(b, ['turn-end', '--cli', 'claude'], STOP));
  assert.deepEqual(signals(b), []);
  assert.equal(existsSync(join(b, 'work')), false);
});

const hostKilled = b => signals(b).flatMap(f => readFileSync(join(b, '.cache', 'guards', String(f)), 'utf8').split('\n').filter(l => l.includes('host-killed')));
const HANG_READY = 'hang-ready';
const hangBank = () => { const b = blockBank(); put(b, 'guards/global/no-rm/check.mjs', `import { writeFileSync } from 'node:fs';\nconst parent = process.ppid;\nexport default () => new Promise(() => { writeFileSync('${HANG_READY}', ''); setInterval(() => { if (process.ppid !== parent) process.exit(0); }, 50); });\n`); return b; };
const spawnGuardRun = (b, t, cli = 'claude') => spawnProc('node', [SCRIPT, 'guard', 'run', 'before-tool', '--cli', cli], { env: { ...process.env, MEMORY_BANK: b, BANK_GUARD_CHECK_TIMEOUT_MS: '600000', BANK_GUARD_DISPATCH_TIMEOUT_MS: '600000' }, cwd: tmp(), stdio: ['pipe', 'pipe', 'pipe'], t });
/** Resolves once the hanging check writes HANG_READY in its guard dir: the dispatcher is then past stdin parsing, so SIGTERM meets the installed handler and the event session id. */
const hangReady = (b, c) => new Promise((res, rej) => {
  const dir = join(b, 'guards', 'global', 'no-rm');
  const file = join(dir, HANG_READY);
  const w = watch(dir, () => { if (existsSync(file)) { w.close(); res(undefined); } });
  c.done.then(() => { w.close(); rej(new Error(`guard run exited before the check started: ${c.out()}${c.err()}`)); });
  if (existsSync(file)) { w.close(); res(undefined); }
});

test('hooks.json: every entry with a timeout leaves at least twice the guard dispatch deadline', () => {
  const hooks = JSON.parse(readFileSync(join(REPO_ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const timed = Object.values(hooks).flat().flatMap(g => g.hooks).filter(h => h.timeout !== undefined);
  assert.ok(timed.length > 0);
  for (const h of timed) {
    assert.ok(h.timeout * 1000 >= 2 * cfg('timeouts.guard_dispatch_ms', {}), `${h.command}: timeout ${h.timeout}s`);
    for (const part of h.command.split(';')) {
      const args = part.split('bank.mjs"')[1]?.trim().split(/\s+/);
      assert.ok(args && hostTimedLabel(args), `${part}: a hook with a timeout must record host-killed`);
    }
  }
});

test('hooks.json: every entry sets a timeout except the recorded git-guard and agent-isolation exceptions', () => {
  const hooks = JSON.parse(readFileSync(join(REPO_ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const untimed = Object.values(hooks).flat().flatMap(g => g.hooks).filter(h => h.timeout === undefined).map(h => h.command.split('bank.mjs"')[1]?.trim());
  assert.deepEqual(untimed.sort(), ['agent-isolation', 'git-guard']);
});

test('bank guard run: SIGTERM from the host records one host-killed signal and exits 143', async t => {
  const b = hangBank();
  const c = spawnGuardRun(b, t);
  c.stdin.end(PRE);
  await hangReady(b, c);
  c.kill('SIGTERM');
  const { code } = await c.done;
  assert.equal(code, 143);
  const rows = hostKilled(b);
  assert.equal(rows.length, 1);
  assert.match(rows[0], /host-killed: guard run before-tool/);
  assert.equal(JSON.parse(rows[0]).kind, 'dispatcher');
  assert.ok(signals(b).some(f => String(f).includes('sess0001')), 'record is filed under the event session id');
});

test('bank guard run: SIGTERM under another CLI is recorded under that CLI, not claude', async t => {
  const b = hangBank();
  const c = spawnGuardRun(b, t, 'opencode');
  c.stdin.end(PRE);
  await hangReady(b, c);
  c.kill('SIGTERM');
  const { code } = await c.done;
  assert.equal(code, 143);
  const rows = hostKilled(b);
  assert.equal(rows.length, 1);
  assert.equal(JSON.parse(rows[0]).cli, 'opencode');
});

test('killedCli: --cli value in both forms, else claude only inside a Claude Code hook', () => {
  assert.equal(killedCli(['guard', 'run', 'before-tool', '--cli', 'agy'], {}), 'agy');
  assert.equal(killedCli(['tool-event', '--cli=opencode'], { CLAUDECODE: '1' }), 'opencode');
  assert.equal(killedCli(['log-stub'], { CLAUDECODE: '1' }), 'claude');
  assert.equal(killedCli(['log-stub'], {}), undefined);
});

test('bank guard run: normal completion records no host-killed signal', () => {
  const b = blockBank();
  assertDeny(guardRun(b, ['before-tool', '--cli', 'claude'], PRE));
  assert.equal(hostKilled(b).length, 0);
});

test('bank guard run: argument order is free', () => {
  assertDeny(guardRun(blockBank(), ['--cli', 'claude', 'before-tool'], PRE));
});

test('bank guard run: no guard declared prints nothing and writes nothing', () => {
  const b = mkbank();
  silent(guardRun(b, ['before-tool', '--cli', 'claude'], PRE));
  assert.equal(existsSync(join(b, 'work')), false);
});

test('bank guard run: a moment no guard targets prints nothing', () => {
  silent(guardRun(blockBank(), ['prompt-submit', '--cli', 'claude'], PRE));
});

test('bank guard run: empty, blank or bad stdin is silent exit 0', () => {
  for (const input of ['', '   \n', 'not json', '{"a":', '{"command":"é\\n"']) {
    const b = blockBank();
    silent(guardRun(b, ['before-tool', '--cli', 'claude'], input));
    assert.deepEqual(signals(b), [], JSON.stringify(input));
  }
});

test('bank guard run: JSON that is not an object is silent exit 0', () => {
  for (const input of ['null', '[]', '"x"', '42']) {
    const b = blockBank();
    silent(guardRun(b, ['before-tool', '--cli', 'claude'], input));
    assert.deepEqual(signals(b), [], input);
  }
});

test('bank guard run: unknown or missing moment or cli is silent exit 0', () => {
  for (const args of [['nope', '--cli', 'claude'], ['before-tool', '--cli', 'bogus'], ['before-tool'], ['before-tool', '--cli'], ['before-tool', '--cli', '--x'], []]) {
    const b = blockBank();
    silent(guardRun(b, args, PRE));
    assert.deepEqual(signals(b), [], JSON.stringify(args));
  }
});

test('bank guard run: missing bank is silent exit 0', () => {
  silent(guardRun(join(tmp(), 'no-such-bank'), ['before-tool', '--cli', 'claude'], PRE));
});

test('bank guard: no sub or an unknown sub prints router usage to stderr and exits 2', () => {
  const expected = runT(tmp(), 'guard', '--help').stdout;
  for (const args of [['guard'], ['guard', 'bogus'], ['guard', 'add'], ['guard', 'edit', 'x'], ['guard', 'remove', 'x']]) {
    const r = run(mkbank(), tmp(), ...args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, expected);
  }
});

test('bank.mjs context-check runs the context hook; the alias context-guard runs the same descriptor, exits 0 and is not in USAGE', async () => {
  const { ALIASES } = await import('./registry.mjs');
  assert.equal(ALIASES?.['context-guard'], 'context-check');
  const b = mkbank();
  const ok = spawnSync('node', [SCRIPT, 'context-check'], { env: { ...process.env, MEMORY_BANK: b }, cwd: tmp(), input: '', encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout, '');
  const old = spawnSync('node', [SCRIPT, 'context-guard'], { env: { ...process.env, MEMORY_BANK: b }, cwd: tmp(), input: '', encoding: 'utf8' });
  assert.equal(old.status, 0);
  assert.equal(old.stdout, '');
  const topHelp = runT(tmp(), '--help');
  assert.ok(!topHelp.stdout.includes('context-guard'));
  const aliasHelp = runT(tmp(), 'context-guard', '--help');
  assert.equal(aliasHelp.status, 0);
  assert.equal(aliasHelp.stdout, runT(tmp(), 'context-check', '--help').stdout);
  assert.ok(existsSync(new URL('./cmd/context-check.mjs', import.meta.url)));
});

test('bin/cmd/<name>.mjs default-exports a descriptor {needsBank, stdin, run}; name and help live only in the registry', async () => {
  const reg = await import('./registry.mjs');
  for (const entry of reg.COMMANDS) {
    const { name } = entry;
    const mod = await entry.load();
    assert.ok(mod && mod.default, `bin/cmd/${name}.mjs must default-export descriptor`);
    assert.deepEqual(Object.keys(mod.default).sort(), ['needsBank', 'run', 'stdin'], `bin/cmd/${name}.mjs descriptor keys (name and help are owned by bin/registry.mjs)`);
    assert.ok([false, 1, 2].includes(mod.default.needsBank), `bin/cmd/${name}.mjs needsBank`);
    assert.equal(typeof mod.default.stdin, 'boolean', `bin/cmd/${name}.mjs stdin`);
    assert.equal(typeof mod.default.run, 'function', `bin/cmd/${name}.mjs run`);
  }
  assert.equal(readdirSync(new URL('./cmd/', import.meta.url)).length, reg.COMMANDS.length, 'every bin/cmd file has a registry entry');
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

test('bin/infra/roots.mjs exports NO_BANK matching CLI missing-bank output and cmd files do not import registry.mjs', async () => {
  const missing = join(tmp(), 'no-such-bank');
  const mod = await import('./infra/roots.mjs');
  assert.equal(typeof mod.NO_BANK, 'string');
  const sub = spawnSync(process.execPath, ['-e', "import('./bin/infra/roots.mjs').then(m=>process.stdout.write(m.NO_BANK + '\\n'))"], {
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



const brokenFw = fileText => {
  const fw = tmp();
  cpSync(join(REPO_ROOT, 'bin'), join(fw, 'bin'), { recursive: true });
  if (fileText !== undefined) { mkdirSync(join(fw, 'config')); writeFileSync(join(fw, 'config/defaults.json'), fileText); }
  return fw;
};
const brokenCtx = fw => spawnSync('node', [join(fw, 'bin/bank.mjs'), 'context', 'rules'], { env: { ...process.env, MEMORY_BANK: tmp() }, cwd: tmp(), encoding: 'utf8' });

test('bank context exits non-zero when config/defaults.json is missing', () => {
  const r = brokenCtx(brokenFw());
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^bank: config\/defaults\.json missing or unparsable: [^\n]+\n$/);
});

test('bank context exits non-zero when config/defaults.json is unparsable', () => {
  const r = brokenCtx(brokenFw('{not json'));
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^bank: config\/defaults\.json missing or unparsable: [^\n]+\n$/);
});

test('bin/infra/git.mjs fails at import with the config message when config/defaults.json is missing', () => {
  const fw = brokenFw();
  const code = `import(${JSON.stringify(join(fw, 'bin/infra/git.mjs'))}).then(m => process.stdout.write(m.branch('/tmp')), e => { console.error(e.message); process.exit(3); })`;
  const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /^bank: config\/defaults\.json missing/);
});

test('bank guard run: when dispatcher cannot start, no blocking decision is emitted', () => {
  const missingCfgFw = brokenFw();
  const r1 = spawnSync('node', [join(missingCfgFw, 'bin/bank.mjs'), 'guard', 'run', 'before-tool', '--cli', 'claude'], { env: { ...process.env, MEMORY_BANK: blockBank() }, cwd: tmp(), input: PRE, encoding: 'utf8' });
  assert.equal(r1.status, 1);
  assert.equal(r1.stdout, '');
  assert.match(r1.stderr, /^bank: config\/defaults\.json missing/);

  const missingDispatchFw = brokenFw(readFileSync(join(REPO_ROOT, 'config/defaults.json'), 'utf8'));
  rmSync(join(missingDispatchFw, 'bin/feature/guard/guard-dispatch.mjs'));
  const r2 = spawnSync('node', [join(missingDispatchFw, 'bin/bank.mjs'), 'guard', 'run', 'before-tool', '--cli', 'claude'], { env: { ...process.env, MEMORY_BANK: blockBank() }, cwd: tmp(), input: PRE, encoding: 'utf8' });
  assert.equal(r2.status, 0);
  assert.equal(r2.stdout, '');
});

test('bank guard run: first error in session prints user notice and claims marker after stdout accepts it', () => {
  const b = mkbank(), td = tmp();
  const d = 'guards/global/bad/';
  put(b, d + 'GUARD.md', `---\nid: bad\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: before-tool\neffect: block\n---\nmsg\n`);
  put(b, d + 'check.mjs', 'export default () => { throw new Error("boom"); };\n');
  const env = { ...process.env, MEMORY_BANK: b, TMPDIR: td };
  const r1 = spawnSync('node', [SCRIPT, 'guard', 'run', 'before-tool', '--cli', 'claude'], { env, cwd: tmp(), input: PRE, encoding: 'utf8' });
  assert.equal(r1.status, 0);
  const j1 = JSON.parse(r1.stdout);
  assert.match(j1.systemMessage, /guard bad: check: throw: boom/);
  assert.ok(readdirSync(td).some(f => f.startsWith('bank-guard-error-sess-0001-bad')));
  const r2 = spawnSync('node', [SCRIPT, 'guard', 'run', 'before-tool', '--cli', 'claude'], { env, cwd: tmp(), input: PRE, encoding: 'utf8' });
  assert.equal(r2.status, 0);
  assert.equal(r2.stdout, '');
});

test('bank guard list and guard show on missing bank report NO_BANK and exit 2', () => {
  const missing = join(tmp(), 'no-such-bank');
  for (const args of [['guard', 'list'], ['guard', 'show', 'g1']]) {
    const r = runT(missing, ...args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^bank: no bank at /);
  }
});

test('bank.mjs hook command with TTY stdin prints usage to stderr and exits 2', { skip: process.platform === 'win32' }, () => {
  const py = [
    'import json, os, pty, subprocess, sys',
    'm, s = pty.openpty()',
    'p = subprocess.run(["node", sys.argv[1], sys.argv[2]], stdin=s, stdout=subprocess.PIPE, stderr=subprocess.PIPE)',
    'os.close(s); os.close(m)',
    'print(json.dumps({"rc": p.returncode, "out": p.stdout.decode(), "err": p.stderr.decode()}))',
  ].join('\n');
  for (const cmd of ['log-stub', 'git-guard', 'context-check', 'agent-isolation']) {
    const r = spawnSync('python3', ['-c', py, SCRIPT, cmd], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const res = JSON.parse(r.stdout);
    assert.equal(res.rc, 2, cmd);
    assert.equal(res.out, '', cmd);
    assert.equal(res.err, `usage: bank ${cmd} (reads JSON from stdin)\n`, cmd);
  }
});

test('bank guard signal records adapter error signal end-to-end and surfaces in adapterStatus', async () => {
  const b = mkbank();
  const r = run(b, b, 'guard', 'signal', '--cli', 'agy', '--kind', 'error', '--event', 'PreToolUse', '--sid', 'conv-e2e', '--detail', 'bank: timeout');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  const { readSignals } = await import('./entity/guard-signal.mjs');
  const recs = readSignals(b);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].cli, 'agy');
  assert.equal(recs[0].kind, 'error');
  assert.equal(recs[0].guard, '-');
  assert.equal(recs[0].event, 'PreToolUse');
  assert.equal(recs[0].detail, 'bank: timeout');
  const { adapterStatus } = await import('./feature/live/adapter-status.mjs');
  const st = adapterStatus(b, { now: new Date(Date.parse(recs[0].ts) + 1000) });
  assert.equal(st.errors.total, 1);
  assert.equal(st.errors.byCli.agy, 1);
  assert.equal(st.errors.recent[0].detail, 'bank: timeout');
});

test('bank --help lists top-level command groups and summaries', () => {
  const r = spawnBank(['--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /usage: bank <command> \[args\]/);
  assert.match(r.stdout, /agent:/);
  assert.match(r.stdout, /admin:/);
  assert.match(r.stdout, /hooks \(internal, read hook JSON on stdin\):/);
});

test('audited non-backlog commands expose required args, valid values, and prerequisites in --help', () => {
  /** @type {Array<[string, RegExp[]]>} */
  const cases = [
    ['search', [/--fts-only\|--sem-only/, /N >= 1/, /requires non-operator terms/]],
    ['recent', [/N >= 1, default 2/, /mutually exclusive with --file/, /requires git repo/]],
    ['handoff', [/no whitespace in <log-path>/, /list \[--project <p>\]/]],
    ['ledger', [/--since <YYYY-MM-DD\|Nd\|ISO>/, /requires git repo or --project/, /\[--actor <h>\] \[--role <r>\]/, /--action required/]],
    ['log-close', [/missing or omitted file exits 0/]],
    ['check', [/\(no args\)/, /requires bank/]],
    ['project', [/requires ORCA_AGENT_SESSION_ID/, /name from list/]],
    ['question', [/\[--session <id>\] \[--project <p>\]/, />=2 --opt and --rec required/, /rejects items with ## Skipped until unskip/, /\[--by <author>\]/, /X skips; --by defaults to user/, /unskip <id\|key> \[--session <id>\]/]],
    ['dispatcher', [/requires git repo or --project/, /--address or ORCA_TERMINAL_HANDLE or bot cwd/]],
    ['sync', [/\[--msg <file>\] \[--bg\]/, /commit and push bank changes$/m]],
    ['skills-sync', [/\[--hook\]/, /SessionStart reloadSkills JSON/]],
    ['curate', [/apply --run <id>.*requires ready state/, /commit --run <id>.*requires ready or reviewed state/]],
    ['context', [/agent <extractor\|writer\|drafter>/]],
    ['guard', [/run <prompt-submit\|before-tool\|after-tool\|pre-compact\|subagent-start> --cli <claude\|opencode>/, /\[--guard <g>\].*\[--detail <d>\].*\[--sid <id>\] \[--cwd <dir>\]/]],
    ['curate-bg', [/\[--quiet\] \[--project <p>\]/, /exits 0 without bank/, /--off/, /--on/]],
    ['audit', [/snapshot \[--due\] \[--bg\]/, /requires bank unless --bg/, /report \[--id <x>\] \[--all\] \[--json\] \[--offline\]/, /report --pr <n> \[--offline\] \[--json\]/, /<n> >= 1; incompatible with --id\/--all/, /skill-idle \[--weeks <n>\] \[--bank <dir>\] \[--json\] {3}per-skill idle weeks, misses and status$/m]],
    ['ui', [/\[port\] \[--no-open\]/, /requires bank/]],
    ['setup', [/\[--dry\]/]],
    ['uninstall', [/\[--dry\]/]],
    ['ledger-hook', [/\[--cli <claude\|opencode\|agy>\] < hook\.json/, /silent exit 0 on empty\/invalid stdin/]],
    ['tool-event', [/\[--cli <claude\|opencode\|agy>\] \[--scan-transcript\] < hook\.json/, /defaults to claude; fail-open exit 0/]],
  ];

  for (const [cmd, patterns] of cases) {
    const r = spawnBank([cmd, '--help']);
    assert.equal(r.status, 0, `${cmd} --help failed: ${r.stderr}`);
    for (const pattern of patterns) {
      assert.match(r.stdout, pattern, `${cmd} --help missing ${pattern}`);
    }
  }

  const backlogHelp = spawnBank(['backlog', '--help']);
  assert.equal(backlogHelp.status, 0, backlogHelp.stderr);
  assert.match(backlogHelp.stdout, /omitting <status> edits --intent\/--waits-on\/--measure\/--cause\/--catchable and re-derives triage\/todo\/ready \(preserving running\/review\/blocked\)/);
  assert.match(backlogHelp.stdout, /without --project, backlog\/question\/handoff target the cwd repo first or the session project \(bank project add\)/);
});
