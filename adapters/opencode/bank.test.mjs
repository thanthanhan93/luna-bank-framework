import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmp, mkbank, mkput, mkrepo, put as putBank, spawnBank } from '../../bin/testkit.mjs';
import { isStub, stubId } from '../../bin/entity/stub.mjs';
import { writeSessionHandle, writeSpawningMarker } from '../../bin/entity/role-map.mjs';
import { today } from '../../bin/infra/time.mjs';
import { REC_SID, ev, withEnv, pollUntil, createHarness } from './harness.mjs';

/** @param {string} dir @param {string} id */
const findStub = (dir, id) => (existsSync(dir) ? readdirSync(dir).find(f => isStub(f) && stubId(f) === id) : undefined);

const { t, repo, bank, put, withReal, withStubEnv, withCustom, spawnReal } = createHarness({ tmp, mkrepo, mkput, spawnBank, withDefaultBank: true });

let defaultSysPromise = null;
const getDefaultSys = () => (defaultSysPromise ??= withReal('context', async p => {
  const first = await p.system('s-default');
  const cached = await p.system('s-default');
  const cached2 = await p.system('s-default');
  await p.hooks.compaction({ sessionID: 's-default' });
  const afterCompact = await p.system('s-default');
  return { p, first, cached, cached2, afterCompact };
}, { env: { MEMORY_BANK: bank } }));

let missingSysPromise = null;
const getMissingSys = () => (missingSysPromise ??= withReal('context', async p => {
  const turns = [];
  for (let i = 0; i < 3; i++) turns.push(await p.system('nb1'));
  return turns;
}, { env: { MEMORY_BANK: join(t(), 'missing') } }));

let rulesInst = null;
const withRealRules = fn => withEnv({ BANK_STUB_REAL: 'context:rules', BANK_STUB_CUSTOM: undefined, BANK_STUB_LOG: undefined }, async () => {
  if (!rulesInst) await withReal('context:rules', async p => { rulesInst = p; });
  return fn(rulesInst);
});

let gitGuardInst = null;
const withGitGuard = fn => withEnv({ BANK_STUB_REAL: 'git-guard', BANK_STUB_CUSTOM: undefined, BANK_STUB_LOG: undefined }, async () => {
  if (!gitGuardInst) await withReal('git-guard', async p => { gitGuardInst = p; });
  return fn(gitGuardInst);
});

test('v2 default export: id + setup only', async () => {
  const { default: plugin } = await import('./bank.js');
  assert.deepEqual(Object.keys(plugin).sort(), ['id', 'setup']);
});

test('system prompt: global rules before the skills part', async () => {
  assert.match((await getDefaultSys()).first, /GLOBAL RULE[\s\S]*# SKILLS:/);
});

test('system prompt: global rules over 10k are not truncated', async () => {
  put('rules/global/big.md', 'y'.repeat(11000) + '\nTAIL MARK\n');
  let out;
  try { out = await withRealRules(p => p.system('s1')); }
  finally { rmSync(join(bank, 'rules/global/big.md'), { force: true }); }
  assert.ok(out.length > 10000); assert.match(out, /TAIL MARK/); assert.doesNotMatch(out, /truncated to output cap/);
});

test('system prompt: 30000-char global rule loads whole, no placeholder', async () => {
  put('rules/global/huge.md', '---\nsource: x\ncreated: 2026-01-01\n---\n' + 'z'.repeat(30000) + '\nTAIL MARK\n');
  let out;
  try { out = await withRealRules(p => p.system('s-huge')); }
  finally { rmSync(join(bank, 'rules/global/huge.md'), { force: true }); }
  assert.match(out, /TAIL MARK/); assert.doesNotMatch(out, /not loaded/); assert.doesNotMatch(out, /truncated to output cap/);
});

const count = (s, sub) => s.split(sub).length - 1;

test('system prompt: protocol heading once, before the rules part; again once after compaction; cached between', async () => {
  const { first: out, cached, afterCompact: again } = await getDefaultSys(), H = '# Memory bank protocol';
  assert.equal(count(out, H), 1); assert.ok(out.indexOf(H) < out.indexOf('GLOBAL RULE')); assert.ok(out.indexOf(H) < out.indexOf('# Bank rules'));
  assert.equal(count(cached, H), 1);
  assert.equal(count(again, H), 1); assert.ok(again.indexOf(H) < again.indexOf('GLOBAL RULE'));
});

test('system prompt: context sections inject in exact order glossary, protocol, rules, skills', async () => {
  const { first: out } = await getDefaultSys();
  const pos = ['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', '# SKILLS:'].map(x => out.indexOf(x));
  assert.ok(pos[0] >= 0, 'glossary present');
  for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `section ${i} after section ${i - 1}`);
});

test('system prompt: glossary once, right before the protocol; cached between; again after compaction', async () => {
  const { first: out, cached, afterCompact } = await getDefaultSys(), G = '# Bank glossary', H = '# Memory bank protocol';
  assert.equal(count(out, G), 1); assert.ok(out.startsWith(G)); assert.ok(out.indexOf(G) < out.indexOf(H)); assert.ok(out.indexOf(H) < out.indexOf('GLOBAL RULE'));
  assert.equal(count(cached, G), 1);
  assert.equal(count(afterCompact, G), 1);
});

test('BANK_ADAPTER_TIMEOUT_MS is honoured: a 1 ms budget yields an empty system prompt, the default budget works', async () => {
  await withReal('context:skills', async p => {
    assert.equal(await p.system('to1'), '');
  }, { env: { BANK_ADAPTER_TIMEOUT_MS: '1' } });
  assert.match((await getDefaultSys()).first, /P4 test skill/);
});

test('system prompt: no bank leaves no protocol block (no empty header)', async () => {
  const [out] = await getMissingSys();
  assert.doesNotMatch(out, /# Memory bank protocol|# Bank glossary/); assert.doesNotMatch(out, /^\s/); assert.doesNotMatch(out, /\n{3}/);
});

test('no bank: three turns inject nothing (no NO_BANK text); with a bank all three turns carry context', async () => {
  const missing = await getMissingSys();
  for (let i = 0; i < 3; i++) assert.equal(missing[i], '', `turn ${i + 1}`);
  const { first, cached, cached2 } = await getDefaultSys();
  for (const [i, out] of [first, cached, cached2].entries()) assert.match(out, /GLOBAL RULE/, `turn ${i + 1}`);
});

test('no read hook: the only tool hooks are execute.before and execute.after, so reading a file triggers no context call', async () => {
  const { p } = await getDefaultSys();
  assert.deepEqual(Object.keys(p.hooks).sort(), ['compaction', 'context', 'prompt']);
  assert.deepEqual(p.toolHooks, ['execute.before', 'execute.after']);
  assert.deepEqual(Object.keys(p.perms), ['evaluate']);
});

const guardRun = async (p, tool, command, sessionID = 'ses_guard1') => {
  const f = p.tools['execute.before'];
  assert.ok(f, 'execute.before hook registered');
  return f({ tool, sessionID, input: { command } });
};
const SWITCH = 'git checkout -b feature-x';

test('git-guard: a branch switch in the main checkout is blocked (throws the guard reason), for shell and bash', () => withGitGuard(p => Promise.all([
  assert.rejects(guardRun(p, 'shell', SWITCH, 'ses_gg1'), /git-guard: main checkout stays on main/),
  assert.rejects(guardRun(p, 'Bash', 'git switch -c feature-y', 'ses_gg2'), /Use a worktree/),
])));

test('git-guard: an allowed command passes', () => withGitGuard(p => Promise.all([
  guardRun(p, 'shell', 'git status', 'ses_gg3'),
  guardRun(p, 'shell', 'ls -la', 'ses_gg4'),
])));

test('git-guard: a non-bash tool skips the guard', () => withGitGuard(p => Promise.all([
  guardRun(p, 'read', SWITCH, 'ses_gg5'),
  guardRun(p, 'edit', SWITCH, 'ses_gg6'),
])));

test('git-guard: a guard failure (timeout) does not block', () => withGitGuard(async p => {
  await assert.rejects(guardRun(p, 'shell', SWITCH, 'ses_gg7'));
  await withEnv({ BANK_ADAPTER_TIMEOUT_MS: '1' }, () => guardRun(p, 'shell', SWITCH, 'ses_gg8'));
}));

test('system prompt: rule with legacy paths: frontmatter loads as a plain rule', async () => {
  const { first: out } = await getDefaultSys();
  assert.match(out, /SRC LESSON/); assert.match(out, /GO LESSON/);
});

test('session lookup failure: falls back to ctx.location, does not cache', () => withReal('context:skills', async p => {
  assert.match(await p.system('s4'), /P4 test skill/);
  put('skills/p4/sk1/SKILL.md', '---\nname: sk1\ndescription: P4 test skill NEW\nsource: test:1\ncreated: 2026-01-01\n---\nbody\n'); p.opt.getFails = false;
  assert.match(await p.system('s4'), /P4 test skill NEW/);
  assert.match(await p.system('s4'), /P4 test skill NEW/);
  put('skills/p4/sk1/SKILL.md', '---\nname: sk1\ndescription: P4 test skill description\nsource: test:1\ncreated: 2026-01-01\n---\nbody\n');
  assert.match(await p.system('s4'), /P4 test skill NEW/);
  await p.hooks.compaction({ sessionID: 's4' });
  assert.match(await p.system('s4'), /P4 test skill(?! NEW)/);
}, { getFails: true }));

const skillMd = d => `---\nname: x\ndescription: ${d}\nsource: user 2026-10-31 "q"\ncreated: 2026-10-31\n---\nbody\n`;

test('context hook links global skills once and injects the project index', async () => {
  const home = t(), cfg = t(), b = t();
  mkput(0)(b, 'skills/global/gsk/SKILL.md', skillMd('GLOBAL SKILL DESC'));
  mkput(0)(b, 'skills/p4/psk/SKILL.md', skillMd('PROJECT SKILL DESC'));
  await withReal('skills-sync,context:skills', async p => {
    const link = join(cfg, 'skills', 'gsk');
    const out = await p.system('sk1');
    assert.ok(lstatSync(link).isSymbolicLink()); assert.equal(realpathSync(link), join(realpathSync(b), 'skills/global/gsk'));
    assert.match(out, /# SKILLS:/); assert.match(out, /psk: PROJECT SKILL DESC/);
    assert.doesNotMatch(out, /created gsk|created:? .*gsk/);
    rmSync(link);
    await p.system('sk1');
    assert.equal(existsSync(link), false);
  }, { env: { HOME: home, CLAUDE_CONFIG_DIR: cfg, MEMORY_BANK: b } });
});

test('BANK_DUMP_EVENTS: hook inputs, session.get replies and stream events are written as <n>-<kind>.json', async () => {
  const dir = join(t(), 'd');
  const code = `import { existsSync, readdirSync } from 'node:fs';
    import p from ${JSON.stringify(new URL('./bank.js', import.meta.url).href)};
    const q = [{ type: 'session.execution.failed', data: { sessionID: 'ses_dump0001' } }], hooks = {};
    await p.setup({ location: { directory: process.cwd() }, session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: process.cwd() } }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () { yield* q; } } });
    await hooks.context({ sessionID: 'ses_dump0001', system: [] });
    const dir = process.env.BANK_DUMP_EVENTS;
    for (const end = Date.now() + 30000; Date.now() < end && (!existsSync(dir) || readdirSync(dir).length < 3);) await new Promise(f => setTimeout(f, 10));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, MEMORY_BANK: join(t(), 'missing'), BANK_DISPATCH: '1', BANK_DUMP_EVENTS: dir }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const kinds = readdirSync(dir).map(f => f.replace(/^\d+-|\.json$/g, '')).sort();
  assert.deepEqual(kinds, ['event.session.execution.failed', 'hook.context', 'session.get']);
});

test('plugin setup spawns log-sweep --bg: an idle transcript under HOME gets a stub, setup does not wait for it', async () => {
  const b = t(), r = mkrepo('px'), home = t(), dir = join(home, '.claude', 'projects', 'p'), tr = join(dir, 'sweep123-aaaa.jsonl');
  mkdirSync(dir, { recursive: true });
  const rec = (type, ts, text) => JSON.stringify({ type, sessionId: 'sweep123-aaaa', cwd: r, gitBranch: 'main', timestamp: ts, message: { content: text } }) + '\n';
  writeFileSync(tr, rec('user', '2026-01-01T00:00:00Z', 'hello') + rec('user', '2026-01-01T00:10:00Z', 'again'));
  const old = (Date.now() - 3 * 3600e3) / 1000; utimesSync(tr, old, old);
  await withEnv({ MEMORY_BANK: b, HOME: home }, async () => {
    const { default: plugin } = /** @type {{ default: { setup: (ctx: Record<string, unknown>) => Promise<void> } }} */ (/** @type {unknown} */ (await import('./bank.js')));
    await plugin.setup({ location: { directory: r }, session: { hook() {}, get: async () => ({ location: { directory: r } }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
  });
  const d = join(b, 'work/px/log');
  const f = await pollUntil(() => findStub(d, 'sweep123'));
  assert.ok(f, 'sweep wrote the stub');
  assert.match(readFileSync(join(d, f), 'utf8'), /^closed: 2026-01-01T00:10:00.000Z$/m);
});

test('findStub: ignores transient .tmp stub file until atomic rename completes', async () => {
  const d = join(t(), 'work/px/log');
  mkdirSync(d, { recursive: true });
  const name = '2026-01-01-0000-stub-reg12345.md';
  const tmpFile = join(d, `.${name}.99999.tmp`);
  writeFileSync(tmpFile, 'partial');
  assert.equal(findStub(d, 'reg12345'), undefined);
  let polls = 0;
  const f = await pollUntil(() => {
    if (++polls === 2) renameSync(tmpFile, join(d, name));
    return findStub(d, 'reg12345');
  });
  assert.equal(f, name);
});

test('config: broken or missing defaults.json spawns nothing and logs one error', async () => {
  for (const mode of ['missing', 'malformed']) {
    const root = t();
    mkdirSync(join(root, 'adapters/opencode'), { recursive: true }); mkdirSync(join(root, 'bin/infra'), { recursive: true }); copyFileSync(new URL('../../bin/infra/detach.mjs', import.meta.url), join(root, 'bin/infra/detach.mjs'));
    copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
    const marker = join(root, 'spawned.log');
    writeFileSync(join(root, 'bin/bank.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(marker)}, process.argv.slice(2).join(' ') + '\\n');\n`);
    if (mode === 'malformed') {
      mkdirSync(join(root, 'config'), { recursive: true });
      writeFileSync(join(root, 'config/defaults.json'), '{');
    }
    const errs = [];
    const origError = console.error;
    console.error = (...a) => errs.push(a.join(' '));
    try {
      const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
      const hooks = {}, tools = {}, perms = {}, subs = [];
      let drained;
      const onDrained = new Promise(r => (drained = r));
      const subscribe = () => {
        const sub = { q: [], wake: null, pushed: false };
        subs.push(sub);
        return {
          async *[Symbol.asyncIterator]() {
            for (;;) {
              while (sub.q.length) yield sub.q.shift();
              if (sub.pushed) drained();
              await new Promise(f => (sub.wake = f));
            }
          },
        };
      };
      await plugin.setup({ location: { directory: repo }, session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: repo } }) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe } });
      assert.equal(typeof hooks.context, 'function', `${mode}: context hook must be registered`);
      assert.equal(typeof hooks.prompt, 'function', `${mode}: prompt hook must be registered`);
      assert.equal(typeof hooks.compaction, 'function', `${mode}: compaction hook must be registered`);
      assert.equal(typeof tools['execute.before'], 'function', `${mode}: execute.before hook must be registered`);
      const ctxEv = { sessionID: REC_SID, system: [] };
      await hooks.context(ctxEv);
      assert.deepEqual(ctxEv.system, []);
      await hooks.prompt({ sessionID: REC_SID, messageID: 'm1', prompt: { text: 'hello' }, metadata: {}, delivery: 'immediate' });
      await tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'ls' } });
      await hooks.compaction({ sessionID: REC_SID });
      for (const sub of subs) {
        sub.q.push(ev('session.step.ended', REC_SID, { tokens: { input: 999999 } }), ev('session.execution.succeeded', REC_SID));
        sub.pushed = true;
        sub.wake?.();
      }
      await onDrained;
      assert.equal(existsSync(marker), false, `${mode}: marker log must not exist`);
      const cfgErrs = errs.filter(x => x.startsWith('bank: config:'));
      assert.equal(cfgErrs.length, 1, `${mode}: expected 1 config error, got ${JSON.stringify(errs)}`);
    } finally {
      console.error = origError;
    }
  }
});

test('config: adapter timeout comes from config/defaults.json', async () => {
  const saved = process.env.BANK_ADAPTER_TIMEOUT_MS;
  try {
    delete process.env.BANK_ADAPTER_TIMEOUT_MS;
    const root = t();
    mkdirSync(join(root, 'adapters/opencode'), { recursive: true }); mkdirSync(join(root, 'bin/infra'), { recursive: true }); copyFileSync(new URL('../../bin/infra/detach.mjs', import.meta.url), join(root, 'bin/infra/detach.mjs')); mkdirSync(join(root, 'config'), { recursive: true });
    copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
    const defaults = JSON.parse(readFileSync(new URL('../../config/defaults.json', import.meta.url), 'utf8'));
    defaults.timeouts.adapter_ms.default = 200;
    writeFileSync(join(root, 'config/defaults.json'), JSON.stringify(defaults));
    writeFileSync(join(root, 'bin/bank.mjs'), "import { readFileSync } from 'node:fs'; readFileSync(0); if (process.argv[2] === 'guard' && process.argv[3] === 'run') setInterval(() => {}, 1000);\n");
    const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
    const tools = {};
    await plugin.setup({ location: { directory: repo }, session: { hook() {}, get: async () => ({ location: { directory: repo } }) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
    const t0 = Date.now();
    await tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'ls' } });
    assert.ok(Date.now() - t0 < 2500, 'should timeout well under the 5s default using config default 200ms');
  } finally {
    if (saved === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = saved;
  }
});

test('opencode main session: joins glossary, protocol, global and project rules and skills in order and caches per session', async () => {
  put('rules/p4/proj-order.md', '---\nsource: x\ncreated: 2026-01-01\n---\nPROJECT ORDER RULE\n');
  try {
    await withReal('context', async p => {
      const out1 = await p.system('ses_order_cache');
      const markers = ['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', 'PROJECT ORDER RULE', '# SKILLS:'];
      const pos = markers.map(m => out1.indexOf(m));
      assert.ok(pos[0] >= 0, 'glossary present');
      for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `${markers[i]} after ${markers[i - 1]}`);
      put('rules/p4/proj-order.md', '---\nsource: x\ncreated: 2026-01-01\n---\nCHANGED PROJECT RULE\n');
      const out2 = await p.system('ses_order_cache');
      assert.equal(out2, out1);
      assert.doesNotMatch(out2, /CHANGED PROJECT RULE/);
    }, { env: { MEMORY_BANK: bank } });
  } finally { rmSync(join(bank, 'rules/p4/proj-order.md'), { force: true }); }
});

test('opencode session lookup: empty directory falls back to ctx.location and main-session treatment, uncached, retries next call', async () => {
  let reply = { parentID: 'ses_parent' };
  await withReal('context:protocol,context:skills,context:subagent', async p => {
    const first = await p.system('ses_nodir1');
    assert.match(first, /# Memory bank protocol/);
    assert.match(first, /P4 test skill/);
    reply = { location: { directory: repo }, parentID: 'ses_parent' };
    const second = await p.system('ses_nodir1');
    assert.doesNotMatch(second, /# Memory bank protocol/);
    assert.match(second, /GLOBAL RULE/);
  }, { env: { MEMORY_BANK: bank }, get: async () => reply });
});

test('context command failure: failed context command omits only that block in opencode; context-building exception prints an error line', async () => {
  const script = `
    const a = process.argv.slice(2);
    if (a[0] === 'context' && a[1] === 'skills') process.exit(1);
    if (a[0] === 'context') process.stdout.write('BLOCK:' + a[1] + '\\n');
  `;
  await withCustom(script, async p => {
    const e = { sessionID: 'ses_failblk', system: [] };
    await p.hooks.context(e);
    const joined = e.system.map(x => x.text).join('\n');
    for (const b of ['glossary', 'protocol', 'rules']) assert.match(joined, new RegExp(`BLOCK:${b}`));
    assert.doesNotMatch(joined, /BLOCK:skills/);
  });

  const bErr = t(), rErr = mkrepo('ctxerr');
  mkdirSync(join(bErr, 'rules'), { recursive: true });
  writeFileSync(join(bErr, 'rules/ctxerr'), 'file-not-dir');
  const cli = spawnReal(bErr, rErr, ['context', 'rules']);
  assert.equal(cli.status, 0);
  assert.match(cli.stdout, /^bank: context rules failed: /);
});

test('role map: ORCA_TERMINAL_HANDLE splits lead from worker role and fails open on miss', async () => {
  const b = mkbank(), rDir = mkrepo('oc-role');
  putBank(b, 'rules/global/g.md', '---\nsource: x\ncreated: 2026-01-01\n---\nOC GLOBAL RULE\n');
  putBank(b, 'rules/oc-role/r.md', '---\nsource: x\ncreated: 2026-01-01\n---\nOC PROJ RULE\n');
  putBank(b, 'guards/global/inj/GUARD.md', `---\nid: inj\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: subagent-start\neffect: inject\n---\nrole guard\n`);
  putBank(b, 'guards/global/inj/check.mjs', 'export default e => ({ fire: !!e.agent_id, detail: String(e.agent_type || "") + ":" + String(!!e.top_level_worker) });\n');
  assert.equal(spawnReal(b, rDir, ['role-register', '--terminal', 'term_oc_lead', '--role', 'lead']).status, 0);
  assert.equal(spawnReal(b, rDir, ['role-register', '--terminal', 'term_oc_rev', '--role', 'reviewer']).status, 0);

  await withReal('context:role,context:glossary,context:protocol,context:subagent,guard:run:subagent-start', async p => {
    const runCase = (handle, sid, extraEnv = {}) => withEnv({
      MEMORY_BANK: b,
      ORCA_TERMINAL_HANDLE: handle,
      BANK_DISPATCH: undefined,
      ORCA_AGENT_LAUNCH: undefined,
      BANK_ROLE_MAP_WAIT_MS: undefined,
      BANK_ROLE_MAP_POLL_MS: undefined,
      ...extraEnv,
    }, async () => {
      const e = { sessionID: sid, system: [] };
      await p.hooks.context(e);
      await p.tools['execute.before']({ tool: 'shell', sessionID: sid, input: { command: 'ls' } });
      return { system: e.system.map(x => x.text).join('\n') };
    });

    const lead = await runCase('term_oc_lead', 'ses_oc_lead1', { BANK_DISPATCH: '1' });
    assert.match(lead.system, /# Bank glossary/);
    assert.match(lead.system, /# Memory bank protocol/);
    assert.doesNotMatch(lead.system, /role guard/);

    const worker = await runCase('term_oc_rev', 'ses_oc_rev1');
    assert.doesNotMatch(worker.system, /# Bank glossary|# Memory bank protocol/);
    assert.match(worker.system, /OC GLOBAL RULE/);
    assert.match(worker.system, /OC PROJ RULE/);
    assert.match(worker.system, /inj: role guard\nreviewer:true/);

    writeSpawningMarker({ bank: b });
    const miss = await runCase('term_oc_miss', 'ses_oc_miss1', { ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '60', BANK_ROLE_MAP_POLL_MS: '15' });
    assert.match(miss.system, /# Bank glossary/);
    assert.doesNotMatch(miss.system, /role guard/);
    assert.match(readFileSync(join(b, '.cache/role-map-misses.jsonl'), 'utf8'), /term_oc_miss/);
  }, { dir: rDir });
});

test('role map: lead handle with legacy BANK_DISPATCH=1 keeps main session: main context, turn stub, backlog sync, curate-bg and audit', async () => {
  const b = mkbank(), log = join(t(), 'lead-bg.log');
  assert.equal(spawnReal(b, repo, ['role-register', '--terminal', 'term_oc_lead_bg', '--role', 'lead']).status, 0);
  const script = `
    import { appendFileSync } from 'node:fs';
    const a = process.argv.slice(2);
    if (a[0] === 'context' && a[1] === 'role') await import(${JSON.stringify(new URL('../../bin/bank.mjs', import.meta.url).href)});
    else appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');
  `;
  await withEnv({ MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: 'term_oc_lead_bg', BANK_DISPATCH: '1', ORCA_AGENT_SESSION_ID: undefined, ORCA_AGENT_LAUNCH: undefined }, async () => {
    await withCustom(script, async p => {
      await p.hooks.context({ sessionID: 'ses_oc_lead_bg', system: [] });
      p.emit(ev('session.execution.succeeded', 'ses_oc_lead_bg'));
      const want = ['log-stub', 'backlog sync', 'curate-bg', 'audit snapshot'];
      const cmds = await pollUntil(() => {
        if (!existsSync(log)) return null;
        const seen = new Set(readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).flatMap(a => [a[0], a.slice(0, 2).join(' ')]));
        return want.every(c => seen.has(c)) ? seen : null;
      });
      assert.ok(cmds, `expected ${want.join(', ')} spawns for the lead session`);
      assert.ok(cmds.has('context glossary') && cmds.has('context protocol'), 'lead gets the main context set');
      assert.equal(cmds.has('context subagent'), false, 'lead gets no subagent context');
    });
  });
});

test('role map under opencode serve: role comes from the session-handle map, never server env or prompt text; missing map keeps main', async () => {
  const b = mkbank(), rDir = mkrepo('oc-serve-role');
  putBank(b, 'rules/global/g.md', '---\nsource: x\ncreated: 2026-01-01\n---\nOC SERVE RULE\n');
  assert.equal(spawnReal(b, rDir, ['role-register', '--terminal', 'term_oc_srv_rev', '--role', 'reviewer']).status, 0);
  assert.equal(spawnReal(b, rDir, ['role-register', '--terminal', 'term_oc_srv_lead', '--role', 'lead']).status, 0);
  assert.equal(spawnReal(b, rDir, ['role-register', '--terminal', 'term_oc_srv_stale', '--role', 'reviewer']).status, 0);
  writeSessionHandle('ses_srv_rev1', 'term_oc_srv_rev', { bank: b });
  writeSessionHandle('ses_srv_lead1', 'term_oc_srv_lead', { bank: b });
  const argv = process.argv;
  process.argv = [...argv, 'serve', '--service'];
  try {
    await withReal('context:role,context:glossary,context:protocol,context:subagent', async p => {
      await withEnv({ MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: 'term_oc_srv_stale', ORCA_AGENT_SESSION_ID: 'agent_oc_srv_stale', BANK_DISPATCH: undefined, ORCA_AGENT_LAUNCH: undefined }, async () => {
        const turn = async (sid, text) => {
          if (text) await p.hooks.prompt({ sessionID: sid, messageID: 'm1', prompt: { text }, metadata: {}, delivery: 'immediate' });
          const e = { sessionID: sid, system: [] };
          await p.hooks.context(e);
          return e.system.map(x => x.text).join('\n');
        };
        const worker = await turn('ses_srv_rev1', 'hello');
        assert.doesNotMatch(worker, /# Bank glossary|# Memory bank protocol/);
        assert.match(worker, /OC SERVE RULE/);

        const lead = await turn('ses_srv_lead1', 'hello');
        assert.match(lead, /# Bank glossary/);
        assert.match(lead, /# Memory bank protocol/);

        const unmapped = await turn('ses_srv_main1', 'orca orchestration send --from term_oc_srv_rev --type worker_done');
        assert.match(unmapped, /# Bank glossary/);
        assert.match(unmapped, /# Memory bank protocol/);
      });
    }, { dir: rDir });
  } finally { process.argv = argv; }
});

test('role map under opencode serve: map file written after first W.session (session.created or context) invalidates cache and resolves worker role', async () => {
  const b = mkbank(), rDir = mkrepo('oc-serve-late');
  putBank(b, 'rules/global/g.md', '---\nsource: x\ncreated: 2026-01-01\n---\nOC LATE RULE\n');
  assert.equal(spawnReal(b, rDir, ['role-register', '--terminal', 'term_late_rev', '--role', 'reviewer']).status, 0);
  const argv = process.argv;
  process.argv = [...argv, 'serve', '--service'];
  try {
    await withReal('context:role,context:glossary,context:protocol,context:subagent', async p => {
      await withEnv({ MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: undefined, BANK_DISPATCH: undefined, ORCA_AGENT_LAUNCH: undefined }, async () => {
        const first = await p.system('ses_srv_late_ctx');
        assert.match(first, /# Bank glossary/);
        assert.match(first, /# Memory bank protocol/);

        writeSessionHandle('ses_srv_late_ctx', 'term_late_rev', { bank: b });
        const second = await p.system('ses_srv_late_ctx');
        assert.doesNotMatch(second, /# Bank glossary|# Memory bank protocol/);
        assert.match(second, /OC LATE RULE/);
      });
    }, { dir: rDir });

    await withStubEnv('context:role,context:glossary,context:protocol,context:subagent', async p => {
      const envBank = process.env.MEMORY_BANK;
      putBank(envBank, 'rules/global/g.md', '---\nsource: x\ncreated: 2026-01-01\n---\nOC LATE STREAM RULE\n');
      assert.equal(spawnReal(envBank, p.r, ['role-register', '--terminal', 'term_late_rev2', '--role', 'reviewer']).status, 0);
      p.emit(ev('session.created', 'ses_srv_late_evt'));
      const pidFile = join(envBank, '.cache/opencode-sessions', `${process.pid}.json`);
      await pollUntil(() => existsSync(pidFile) && JSON.parse(readFileSync(pidFile, 'utf8')).sessionId === 'ses_srv_late_evt');

      writeSessionHandle('ses_srv_late_evt', 'term_late_rev2', { bank: envBank });
      const out = await p.system('ses_srv_late_evt');
      assert.doesNotMatch(out, /# Bank glossary|# Memory bank protocol/);
      assert.match(out, /OC LATE STREAM RULE/);
    });
  } finally { process.argv = argv; }
});

test('bot home session: Reviewer bot gets subagent context + guard; project bot gets context: list; checkout keeps main set', async () => {
  const b = mkbank(), home = t(), repo = t();
  const revDir = join(home, '.orca', 'bots', 'Reviewer');
  const projBotDir = join(home, '.orca', 'bots', 'Orcafy');
  mkdirSync(revDir, { recursive: true });
  mkdirSync(projBotDir, { recursive: true });
  writeFileSync(join(projBotDir, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: [repo], preset: 'cheap' }));
  putBank(b, 'rules/global/g.md', '---\nsource: x\ncreated: 2026-01-01\n---\nOC BOT GLOBAL\n');
  putBank(b, 'guards/global/inj/GUARD.md', `---\nid: inj\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: subagent-start\neffect: inject\n---\nrole guard\n`);
  putBank(b, 'guards/global/inj/check.mjs', 'export default e => ({ fire: !!e.agent_id, detail: String(e.agent_type || "") + ":" + String(!!e.top_level_worker) });\n');

  await withReal('context:role,context:glossary,context:protocol,context:rules,context:skills,context:subagent,guard:run:subagent-start', async p => {
    await withEnv({ MEMORY_BANK: b, HOME: home, ORCA_TERMINAL_HANDLE: undefined, ORCA_AGENT_SESSION_ID: 'bot_oc_rev', BANK_DISPATCH: undefined }, async () => {
      const e = { sessionID: 'ses_bot_rev1', system: [] };
      await p.hooks.context(e);
      const text = e.system.map(x => x.text).join('\n');
      assert.doesNotMatch(text, /# Bank glossary|# Memory bank protocol/);
      assert.match(text, /OC BOT GLOBAL/);
      assert.match(text, /inj: role guard\nreviewer:true/);
    });
  }, { dir: revDir });

  await withReal('context:role,context:glossary,context:protocol,context:rules,context:skills,context:subagent,guard:run:subagent-start', async p => {
    await withEnv({ MEMORY_BANK: b, HOME: home, ORCA_TERMINAL_HANDLE: undefined, ORCA_AGENT_SESSION_ID: 'bot_oc_proj', BANK_DISPATCH: undefined }, async () => {
      const e = { sessionID: 'ses_bot_proj1', system: [] };
      await p.hooks.context(e);
      const text = e.system.map(x => x.text).join('\n');
      assert.match(text, /# Bank glossary/);
      assert.match(text, /# Memory bank protocol/);
      assert.match(text, /OC BOT GLOBAL/);
      assert.doesNotMatch(text, /role guard/);
    });
  }, { dir: projBotDir });

  await withReal('context:role,context:glossary,context:protocol,context:rules,context:skills,context:subagent,guard:run:subagent-start', async p => {
    await withEnv({ MEMORY_BANK: b, HOME: home, ORCA_TERMINAL_HANDLE: undefined, ORCA_AGENT_SESSION_ID: 'bot_oc_repo', BANK_DISPATCH: undefined }, async () => {
      const e = { sessionID: 'ses_bot_repo1', system: [] };
      await p.hooks.context(e);
      const text = e.system.map(x => x.text).join('\n');
      assert.match(text, /# Bank glossary/);
      assert.match(text, /# Memory bank protocol/);
      assert.match(text, /OC BOT GLOBAL/);
    });
  }, { dir: repo });
});

test('group memory project bot session: calls context glossary --inbox and injects me.md, guide and inbox', async () => {
  const base = t(), home = join(base, 'home'), b = join(base, 'bank'), repo = t(), botDir = join(home, '.orca', 'bots', 'Orcafy');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  mkdirSync(botDir, { recursive: true });
  writeFileSync(join(botDir, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: [repo], preset: 'cheap' }));
  putBank(b, 'me.md', 'ME_BOT_GROUP\n');
  putBank(b, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [botDir] }));
  putBank(b, 'groups/cds/guide.md', 'GUIDE_BOT_GROUP\n');
  writeFileSync(join(b, 'groups/cds/inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_BOT_GROUP' }) + '\n');
  const log = join(t(), 'calls.log');
  const script = `import { appendFileSync } from 'node:fs';
const a = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');
if (a[0] === 'context') await import(${JSON.stringify(new URL('../../bin/bank.mjs', import.meta.url).href)});`;
  await withEnv({ MEMORY_BANK: b, HOME: home, ORCA_TERMINAL_HANDLE: undefined, ORCA_AGENT_SESSION_ID: 'bot_oc_group', BANK_DISPATCH: undefined }, async () => {
    await withCustom(script, async p => {
      const e = { sessionID: 'ses_bot_group1', system: [] };
      await p.hooks.context(e);
      const out = e.system.map(x => x.text).join('\n');
      assert.match(out, /ME_BOT_GROUP/);
      assert.match(out, /GUIDE_BOT_GROUP/);
      assert.match(out, /INBOX_BOT_GROUP/);
    }, async () => ({ location: { directory: botDir } }));
  });
  const calls = readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.ok(calls.some(a => a.join(' ') === 'context glossary --inbox'), JSON.stringify(calls));
});

test('session: handles null resolveRole with BANK_DISPATCH=1 and ORCA_AGENT_SESSION_ID without crashing', async () => {
  const b = mkbank(), repo = t();
  putBank(b, 'guards/global/inj/GUARD.md', `---\nid: inj\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: subagent-start\neffect: inject\n---\nrole guard\n`);
  putBank(b, 'guards/global/inj/check.mjs', 'export default e => ({ fire: !!e.agent_id, detail: String(!!e.top_level_worker) });\n');

  await withReal('context:subagent,guard:run:subagent-start', async p => {
    await withEnv({ MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: undefined, ORCA_AGENT_SESSION_ID: 'sess_null_role', BANK_DISPATCH: '1' }, async () => {
      const e = { sessionID: 'ses_null_1', system: [] };
      await p.hooks.context(e);
      const text = e.system.map(x => x.text).join('\n');
      assert.match(text, /inj: role guard\ntrue/);
    });
  }, { dir: repo });
});

test('opencode serve detached spawns: background jobs carry session handle and drop ORCA_AGENT_SESSION_ID; log-sweep and END drop both', async () => {
  const b = mkbank(), log = join(t(), 'srv-detach.log');
  writeSessionHandle('ses_srv_bg1', 'term_srv_sess1', { bank: b });
  const script = `
    import { appendFileSync } from 'node:fs';
    const a = process.argv.slice(2);
    appendFileSync(${JSON.stringify(log)}, JSON.stringify({
      a,
      handle: process.env.ORCA_TERMINAL_HANDLE ?? null,
      agentSid: process.env.ORCA_AGENT_SESSION_ID ?? null,
    }) + '\\n');
    if (a[0] === 'context' && a[1] === 'role') {
      process.stdout.write(JSON.stringify({ hit: true, role: 'lead', mode: 'main' }));
    }
  `;
  const argv = process.argv;
  process.argv = [...argv, 'serve', '--service'];
  try {
    await withEnv({ MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: 'term_srv_stale', ORCA_AGENT_SESSION_ID: 'agent_srv_stale' }, async () => {
      await withCustom(script, async p => {
        await p.hooks.context({ sessionID: 'ses_srv_bg1', system: [] });
        p.emit(ev('session.execution.succeeded', 'ses_srv_bg1'));
        p.emit({ type: 'location.shutdown', data: {} });
        const entries = await pollUntil(() => {
          if (!existsSync(log)) return null;
          const rows = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
          const cmds = new Set(rows.map(r => r.a[0]));
          return ['log-sweep', 'backlog', 'curate-bg', 'audit', 'sync'].every(c => cmds.has(c)) ? rows : null;
        });
        assert.ok(entries, 'expected log-sweep, backlog, curate-bg, audit and sync spawns');
        const byCmd = cmd => entries.find(r => r.a[0] === cmd);
        for (const cmd of ['backlog', 'curate-bg', 'audit']) {
          assert.equal(byCmd(cmd).handle, 'term_srv_sess1', `${cmd} handle`);
          assert.equal(byCmd(cmd).agentSid, null, `${cmd} agentSid deleted`);
        }
        for (const cmd of ['log-sweep', 'sync']) {
          assert.equal(byCmd(cmd).handle, null, `${cmd} handle cleared`);
          assert.equal(byCmd(cmd).agentSid, null, `${cmd} agentSid cleared`);
        }
      });
    });
  } finally { process.argv = argv; }
});

test('opencode subagent execute.after and session.inbox.enqueued record dispatch and unit:done with parent session, child_session and role', async () => {
  const b = mkbank(), r = mkrepo('oc-sub-ledger');
  const afterFx = JSON.parse(readFileSync(new URL('./fixtures/hook.tool.execute.after-subagent.json', import.meta.url), 'utf8')).data;
  const inboxFx = JSON.parse(readFileSync(new URL('./fixtures/event.session.inbox.enqueued-subagent.json', import.meta.url), 'utf8')).data;
  const { default: plugin } = /** @type {{ default: { setup: (ctx: Record<string, unknown>) => Promise<void> } }} */ (/** @type {unknown} */ (await import('./bank.js')));
  const tools = {};
  let pushEv;
  const queue = [];
  const emit = e => { if (pushEv) { const fn = pushEv; pushEv = null; fn({ value: e, done: false }); } else queue.push(e); };
  const subscribe = async function* () {
    for (;;) yield queue.length ? queue.shift() : await new Promise(ok => { pushEv = x => ok(x.value); });
  };
  await withEnv({ MEMORY_BANK: b }, async () => {
    await plugin.setup({
      location: { directory: r },
      session: { hook() {}, get: async () => ({ location: { directory: r } }) },
      tool: { hook: (n, f) => { tools[n] = f; } },
      permission: { hook() {} },
      event: { subscribe },
    });
    await tools['execute.after']({
      ...afterFx,
      input: { ...afterFx.input, prompt: 'Read prompts/agents/implementer.md' },
    });
    emit(inboxFx);
    const rows = await pollUntil(() => {
      const res = spawnBank(['ledger', '--project', 'oc-sub-ledger'], { env: { ...process.env, MEMORY_BANK: b }, cwd: r });
      return res.status === 0 && /unit:done/.test(res.stdout) ? res.stdout : null;
    });
    assert.ok(rows, 'expected dispatch and unit:done rows in opencode ledger');
    assert.match(rows, /opencode\s+ses_ddd7\s+\?\s+implementer\s+-\s+dispatch\s+via=subagent role=implementer.*child=ses_ddd750006ffeOPbQnoBMBJAnDD/);
    assert.match(rows, /opencode\s+ses_ddd7\s+\?\s+implementer\s+-\s+unit:done\s+child=ses_ddd750006ffeOPbQnoBMBJAnDD role=implementer status=completed/);
  });
});

test('opencode subagent execute.after: a result with only the recorded content text still yields the child session id from its "(sessionID: ses_...)" line', async () => {
  const b = mkbank(), r = mkrepo('oc-sub-regex');
  const afterFx = JSON.parse(readFileSync(new URL('./fixtures/hook.tool.execute.after-subagent.json', import.meta.url), 'utf8')).data;
  const { default: plugin } = /** @type {{ default: { setup: (ctx: Record<string, unknown>) => Promise<void> } }} */ (/** @type {unknown} */ (await import('./bank.js')));
  const tools = {};
  await withEnv({ MEMORY_BANK: b }, async () => {
    await plugin.setup({
      location: { directory: r },
      session: { hook() {}, get: async () => ({ location: { directory: r } }) },
      tool: { hook: (n, f) => { tools[n] = f; } },
      permission: { hook() {} },
      event: { subscribe: async function* () {} },
    });
    await tools['execute.after']({ ...afterFx, input: { ...afterFx.input, prompt: 'Read prompts/agents/implementer.md' }, result: { content: afterFx.result.content } });
    const rows = await pollUntil(() => {
      const res = spawnBank(['ledger', '--project', 'oc-sub-regex'], { env: { ...process.env, MEMORY_BANK: b }, cwd: r });
      return res.status === 0 && /dispatch/.test(res.stdout) ? res.stdout : null;
    });
    assert.match(rows ?? '', /dispatch\s+via=subagent role=implementer.*child=ses_ddd750006ffeOPbQnoBMBJAnDD/);
  });
});
