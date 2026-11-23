import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, cpSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp, mkbank, mkrepo, run, runT, put, SCRIPT } from './testkit.mjs';
import { today } from './infra/time.mjs';

const EXPECTED_USAGE = 'usage: bank.mjs context rules [--global] | context works | context index | context skills | context glossary | context protocol | context agent <role> | context off|on [--subagent] [rules|works|index|skills ...] | context subagent --cli <claude|opencode> | context status | log-stub < hook.json | log-sweep [--bg] | log-close <file> | context-check < hook.json | git-guard < hook.json | agent-isolation < hook.json | guard run <moment> --cli <claude|opencode> < hook.json | guard list | guard show <id> | check | backlog list|show <id>|add --kind <kind> [--parent <id>] [--intent <s>]|status <id> <status>|assign <id> <agent>|comment <id> "<text>"|todo <id> (--add "<text>" | --done <n> | --replace <n> "<text>")|claim [--branch <b> --checkout <dir>]|release|drop|done|sync [--bg] [--project p] | recent [--days N | --file <path>] | curate prep [--project p|--all] [--batch N] [--budget N] [--latest N] [--one-batch] [--skip-session <id>] | curate validate|verify|repair|grep|inputs|apply|commit --run <id> | curate runs [n] (last n run ends from the ledger: time, run, state, step, class, cost, duration) | curate ready (ready runs, oldest first: `<run> <project>` per line) | curate-bg [--quiet] [--project p] (background curate trigger; `curate --bg` is a manual alias) | curate-bg --off|--on (pause or resume background curate) | audit snapshot [--due] [--bg] (weekly rows into the audit history: curate runs, guard counts, context sizes) | audit report [--id x] [--all] [--json] [--offline] (audit measures computed from the history) | search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty) | search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2) | sync [--msg <file>] [--bg] | skills-sync | ui [port] [--no-open] | setup [--dry] | uninstall [--dry]\n';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const guardRun = (bank, args, input) => spawnSync('node', [SCRIPT, 'guard', 'run', ...args], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), input, encoding: 'utf8' });
const signals = b => existsSync(join(b, '.cache', 'guards')) ? readdirSync(join(b, '.cache', 'guards'), { recursive: true }).filter(f => String(f).endsWith('.jsonl')) : [];
const blockBank = () => { const b = mkbank(); const d = 'guards/global/no-rm/'; put(b, d + 'GUARD.md', `---\nid: no-rm\nbehaviour: never rm -rf\nfact: the shell command\nparent: user order\nsource: user order\ncreated: ${today()}\nevent: before-tool\neffect: block\n---\nKhông chạy rm -rf "x"\nthứ hai é\n`); put(b, d + 'check.mjs', 'export default () => true;\n'); return b; };
const PRE = JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'sess-0001', cwd: '/tmp', tool_name: 'Bash', tool_input: { command: 'rm -rf x' } });
const GUARD_USAGE = 'usage: bank.mjs guard run <moment> --cli <claude|opencode> | list | show <id>\n';
const STOP = JSON.stringify({ hook_event_name: 'Stop', session_id: 'sess-0001', cwd: '/tmp' });
const staleBank = () => { const b = mkbank(); const d = 'guards/global/late-note/'; put(b, d + 'GUARD.md', `---\nid: late-note\nbehaviour: remind at turn end\nfact: the turn end\nsource: user order\ncreated: ${today()}\nevent: turn-end\neffect: inject\nmatch-tool: Bash\n---\nlater\n`); put(b, d + 'check.mjs', 'export default () => true;\n'); return b; };
const silent = r => { assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.equal(r.stderr, ''); };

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

test('bank.mjs usage errors and happy paths for context, log-close, recent, backlog, sync', () => {
  const b = mkbank();
  const repo = mkrepo('proj');
  const missing = join(tmp(), 'no-such-bank');

  const lcBad = run(b, repo, 'log-close');
  assert.equal(lcBad.status, 0);
  assert.equal(lcBad.stderr, 'usage: bank.mjs log-close <file>\n');

  const logFile = join(b, 'work/proj/log/2026-01-01-0100-x.md');
  const lcOk = run(b, repo, 'log-close', logFile);
  assert.equal(lcOk.status, 0);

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
  for (const args of [['guard'], ['guard', 'bogus'], ['guard', 'add'], ['guard', 'edit', 'x'], ['guard', 'remove', 'x']]) {
    const r = run(mkbank(), tmp(), ...args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, GUARD_USAGE);
  }
});

test('bin/cmd/guard.mjs imports nothing relative statically', () => {
  const src = readFileSync(new URL('./cmd/guard.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /^import .*['"]\./m);
  assert.match(src, /await import\('\.\.\/feature\/guard-dispatch\.mjs'\)/);
});

test('bin/registry.mjs exports COMMANDS with 20 entries in exact USAGE order', async () => {
  const mod = await import('./registry.mjs').catch(() => null);
  assert.ok(mod && Array.isArray(mod.COMMANDS), 'bin/registry.mjs must export COMMANDS');
  assert.equal(mod.COMMANDS.length, 20);
  assert.deepEqual(mod.COMMANDS.map(c => c.name), ['context', 'log-stub', 'log-sweep', 'log-close', 'context-check', 'git-guard', 'agent-isolation', 'guard', 'check', 'backlog', 'recent', 'curate', 'curate-bg', 'audit', 'search', 'sync', 'skills-sync', 'ui', 'setup', 'uninstall']);
  const ctx = mod.COMMANDS.find(c => c.name === 'context');
  assert.deepEqual(ctx.help, ['context rules [--global]', 'context works', 'context index', 'context skills', 'context glossary', 'context protocol', 'context agent <role>', 'context off|on [--subagent] [rules|works|index|skills ...]', 'context subagent --cli <claude|opencode>', 'context status']);
  assert.equal(typeof ctx.load, 'function');
});

test('bank.mjs context-check runs the context hook; the alias context-guard runs the same descriptor, exits 0 and is not in USAGE', async () => {
  const { ALIASES } = await import('./registry.mjs'); // dynamic: a static import of a missing export would fail the whole file, not this test
  assert.equal(ALIASES?.['context-guard'], 'context-check');
  const b = mkbank();
  const ok = spawnSync('node', [SCRIPT, 'context-check'], { env: { ...process.env, MEMORY_BANK: b }, cwd: tmp(), input: '', encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout, '');
  const old = spawnSync('node', [SCRIPT, 'context-guard'], { env: { ...process.env, MEMORY_BANK: b }, cwd: tmp(), input: '', encoding: 'utf8' });
  assert.equal(old.status, 0);
  assert.equal(old.stdout, '');
  assert.ok(!EXPECTED_USAGE.includes('context-guard'));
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
  rmSync(join(missingDispatchFw, 'bin/feature/guard-dispatch.mjs'));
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

const hangTimeoutMs = () => {
  const n = Number(process.env.BANK_GUARD_TEST_HANG_MS ?? '5000');
  return Number.isInteger(n) && n > 0 ? n : 5000;
};

test('bank guard run: hanging check times out, delivers no blocking effect and does not repeat claimed notice', () => {
  const b = mkbank(), td = tmp();
  const d = 'guards/global/slow/';
  put(b, d + 'GUARD.md', `---\nid: slow\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: before-tool\neffect: block\n---\nmsg\n`);
  put(b, d + 'check.mjs', 'export default () => new Promise(() => setInterval(() => {}, 1000));\n');
  const budgetMs = hangTimeoutMs();
  const env = { ...process.env, MEMORY_BANK: b, TMPDIR: td, BANK_GUARD_DISPATCH_TIMEOUT_MS: String(budgetMs) };
  const r1 = spawnSync('node', [SCRIPT, 'guard', 'run', 'before-tool', '--cli', 'claude'], { env, cwd: tmp(), input: PRE, encoding: 'utf8', timeout: budgetMs * 3 });
  assert.equal(r1.status, 0, r1.stderr);
  const j1 = JSON.parse(r1.stdout);
  assert.equal(j1.hookSpecificOutput, undefined);
  assert.equal(j1.decision, undefined);
  assert.match(j1.systemMessage, /timeout/);
  assert.match(j1.systemMessage, /failed open/);
  assert.ok(readdirSync(td).some(f => f.startsWith('bank-guard-error-sess-0001-')));
  const recs = signals(b).flatMap(f => readFileSync(join(b, '.cache', 'guards', f), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)));
  assert.equal(recs.some(r => r.kind === 'fire'), false);
  assert.ok(recs.some(r => (r.kind === 'error' && r.detail === 'check: timeout') || (r.kind === 'dispatcher' && r.detail === 'timeout')));

  const r2 = spawnSync('node', [SCRIPT, 'guard', 'run', 'before-tool', '--cli', 'claude'], { env, cwd: tmp(), input: PRE, encoding: 'utf8', timeout: budgetMs * 3 });
  assert.equal(r2.status, 0, r2.stderr);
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
