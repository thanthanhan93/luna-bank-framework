import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkput } from '../../bin/testkit.mjs';
import { t, REC_SID, ev, bank, put, repo, load, withMode, ctxCall, ctxCalls } from './testkit.mjs';

test('v2 default export: id + setup only', async () => {
  const { default: plugin } = await import('./bank.js');
  assert.deepEqual(Object.keys(plugin).sort(), ['id', 'setup']);
});

test('system prompt: global rules, state, INDEX from the session dir', async () => {
  const p = await load();
  assert.match(await p.system('s1'), /GLOBAL RULE[\s\S]*NOTE SUMMARY[\s\S]*STATE P4/);
});

test('system prompt: global rules over 10k are not truncated', async () => {
  put('rules/global/big.md', 'y'.repeat(11000) + '\nTAIL MARK\n');
  const p = await load(), out = await p.system('s1');
  rmSync(join(bank, 'rules/global/big.md'));
  assert.ok(out.length > 10000); assert.match(out, /TAIL MARK/); assert.doesNotMatch(out, /truncated to output cap/);
});

test('system prompt: 30000-char global rule loads whole, no placeholder', async () => {
  put('rules/global/huge.md', '---\nsource: x\ncreated: 2026-01-01\n---\n' + 'z'.repeat(30000) + '\nTAIL MARK\n');
  let out;
  try { out = await (await load()).system('s-huge'); }
  finally { rmSync(join(bank, 'rules/global/huge.md')); }
  assert.match(out, /TAIL MARK/); assert.doesNotMatch(out, /not loaded/); assert.doesNotMatch(out, /truncated to output cap/);
});

const count = (s, sub) => s.split(sub).length - 1;

test('system prompt: protocol heading once, before the rules part; again once after compaction; cached between', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), H = '# Memory bank protocol';
  const out = await p.system('sp1');
  assert.equal(count(out, H), 1); assert.ok(out.indexOf(H) < out.indexOf('GLOBAL RULE')); assert.ok(out.indexOf(H) < out.indexOf('# Bank rules'));
  assert.equal(count(await p.system('sp1'), H), 1); // cached text pushed once per call, not accumulated
  await p.hooks.compaction({ sessionID: 'sp1' });
  const again = await p.system('sp1');
  assert.equal(count(again, H), 1); assert.ok(again.indexOf(H) < again.indexOf('GLOBAL RULE'));
});

test('system prompt: works heading once, after the rules part, after INDEX; cached between', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), W = '# Bank works';
  const out = await p.system('sw1');
  assert.equal(count(out, W), 1); assert.match(out, /STATE P4/);
  assert.ok(out.indexOf('# Bank rules') < out.indexOf(W)); assert.ok(out.indexOf('# INDEX:') < out.indexOf(W));
  assert.equal(count(await p.system('sw1'), W), 1); // cached text pushed once per call, not accumulated
});

test('system prompt: context sections inject in exact order glossary, protocol, rules, skills, index, works', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load();
  const out = await p.system('sg-order');
  const pos = ['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', '# SKILLS:', '# INDEX:', '# Bank works'].map(x => out.indexOf(x));
  assert.ok(pos[0] >= 0, 'glossary present');
  for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `section ${i} after section ${i - 1}`);
});

test('system prompt: glossary once, right before the protocol; cached between; again after compaction', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), G = '# Bank glossary', H = '# Memory bank protocol';
  const out = await p.system('sg1');
  assert.equal(count(out, G), 1); assert.ok(out.startsWith(G)); assert.ok(out.indexOf(G) < out.indexOf(H)); assert.ok(out.indexOf(H) < out.indexOf('GLOBAL RULE'));
  assert.equal(count(await p.system('sg1'), G), 1);
  await p.hooks.compaction({ sessionID: 'sg1' });
  assert.equal(count(await p.system('sg1'), G), 1);
});

test('BANK_ADAPTER_TIMEOUT_MS is honoured: a 1 ms budget yields an empty system prompt, the default budget works', async () => {
  const prev = process.env.BANK_ADAPTER_TIMEOUT_MS;
  process.env.BANK_ADAPTER_TIMEOUT_MS = '1';
  try { assert.equal(await (await load()).system('to1'), ''); }
  finally { process.env.BANK_ADAPTER_TIMEOUT_MS = prev; }
  assert.match(await (await load()).system('to2'), /STATE P4/);
});

test('system prompt: no bank leaves no protocol block (no empty header)', async () => {
  const prev = process.env.MEMORY_BANK;
  process.env.MEMORY_BANK = join(t(), 'missing');
  try {
    const out = await (await load()).system('sp2');
    assert.doesNotMatch(out, /# Memory bank protocol|# Bank glossary/); assert.doesNotMatch(out, /^\s/); assert.doesNotMatch(out, /\n{3}/);
  } finally { process.env.MEMORY_BANK = prev; }
});

test('no bank: three turns inject nothing (no NO_BANK text); with a bank all three turns carry context', async () => {
  const prev = process.env.MEMORY_BANK;
  try {
    process.env.MEMORY_BANK = join(t(), 'missing');
    const p = await load();
    for (let i = 0; i < 3; i++) assert.equal(await p.system('nb1'), '', `turn ${i + 1}`);
    process.env.MEMORY_BANK = bank;
    const q = await load();
    for (let i = 0; i < 3; i++) assert.match(await q.system('nb2'), /GLOBAL RULE/, `turn ${i + 1}`);
  } finally { process.env.MEMORY_BANK = prev; }
});

test('no read hook: the only tool hooks are execute.before and execute.after, so reading a file triggers no context call', async () => {
  const p = await load();
  assert.deepEqual(Object.keys(p.hooks).sort(), ['compaction', 'context', 'prompt']);
  assert.deepEqual(p.toolHooks, ['execute.before', 'execute.after']);
  assert.deepEqual(Object.keys(p.perms), ['evaluate']);
});

// git-guard (PAR-01): tool.hook('execute.before', e) with e = { tool, sessionID, input }; throwing blocks the call.
// opencode 2.1.0 names the bash tool `shell` (bank knowledge harness-hook-events); a recorded payload of this hook is not in fixtures/ yet.
// `repo` is a main checkout, so a branch switch there is denied.
const guardRun = async (p, tool, command, sessionID = 'ses_guard1') => {
  const f = p.tools['execute.before'];
  assert.ok(f, 'execute.before hook registered');
  return f({ tool, sessionID, input: { command } });
};
const SWITCH = 'git checkout -b feature-x';

test('git-guard: a branch switch in the main checkout is blocked (throws the guard reason), for shell and bash', async () => {
  const p = await load();
  await assert.rejects(guardRun(p, 'shell', SWITCH), /git-guard: main checkout stays on/);
  await assert.rejects(guardRun(p, 'Bash', 'git switch -c feature-y'), /Use a worktree/);
});

test('git-guard: an allowed command passes', async () => {
  const p = await load();
  await guardRun(p, 'shell', 'git status');
  await guardRun(p, 'shell', 'ls -la');
});

test('git-guard: a non-bash tool skips the guard', async () => {
  const p = await load();
  await guardRun(p, 'read', SWITCH);
  await guardRun(p, 'edit', SWITCH);
});

test('git-guard: a guard failure (timeout) does not block', async () => {
  const p = await load(), prev = process.env.BANK_ADAPTER_TIMEOUT_MS;
  await assert.rejects(guardRun(p, 'shell', SWITCH)); // blocks at the default budget
  process.env.BANK_ADAPTER_TIMEOUT_MS = '1';
  try { await guardRun(p, 'shell', SWITCH); }
  finally { process.env.BANK_ADAPTER_TIMEOUT_MS = prev; }
});

test('system prompt: rule with legacy paths: frontmatter loads as a plain rule', async () => {
  const out = await (await load()).system('s2');
  assert.match(out, /SRC LESSON/); assert.match(out, /GO LESSON/);
});

test('session lookup failure: falls back to ctx.location, does not cache', async () => {
  const p = await load({ getFails: true });
  assert.match(await p.system('s4'), /STATE P4/);
  put('work/p4/backlog/p4-item.md', '# STATE P4 NEW\n'); p.opt.getFails = false;
  assert.match(await p.system('s4'), /STATE P4 NEW/); // failed lookup was not cached
  assert.match(await p.system('s4'), /STATE P4 NEW/);
  put('work/p4/backlog/p4-item.md', '# STATE P4\n');
  assert.match(await p.system('s4'), /STATE P4 NEW/); // cached
  await p.hooks.compaction({ sessionID: 's4' });
  assert.match(await p.system('s4'), /STATE P4(?! NEW)/); // compaction re-reads the backlog
});

const skillMd = d => `---\nname: x\ndescription: ${d}\nsource: user 2026-10-31 "q"\ncreated: 2026-10-31\n---\nbody\n`;

test('context hook links global skills once and injects the project index', async () => {
  const keep = { HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, MEMORY_BANK: process.env.MEMORY_BANK };
  const home = t(), cfg = t(), b = t();
  process.env.HOME = home; process.env.CLAUDE_CONFIG_DIR = cfg; process.env.MEMORY_BANK = b;
  try {
    mkput(0)(b, 'skills/global/gsk/SKILL.md', skillMd('GLOBAL SKILL DESC'));
    mkput(0)(b, 'skills/p4/psk/SKILL.md', skillMd('PROJECT SKILL DESC'));
    const p = await load(), link = join(cfg, 'skills', 'gsk');
    const out = await p.system('sk1');
    assert.ok(lstatSync(link).isSymbolicLink()); assert.equal(realpathSync(link), join(realpathSync(b), 'skills/global/gsk'));
    assert.match(out, /# SKILLS:/); assert.match(out, /psk: PROJECT SKILL DESC/);
    assert.doesNotMatch(out, /created gsk|created:? .*gsk/); // skills-sync output is not injected
    rmSync(link);
    await p.system('sk1');
    assert.equal(existsSync(link), false); // sync ran once per session
  } finally { for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});

test('config: broken or missing defaults.json spawns nothing and logs one error', async () => {
  for (const mode of ['missing', 'malformed']) {
    const root = t();
    mkdirSync(join(root, 'adapters/opencode'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true });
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
      const hooks = {}, tools = {}, perms = {}, q = []; let wake;
      const events = { async *[Symbol.asyncIterator]() { for (;;) { while (q.length) yield q.shift(); await new Promise(f => (wake = f)); } } };
      await plugin.setup({ location: { directory: repo }, session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: repo } }) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe: () => events } });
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
      q.push(ev('session.step.ended', REC_SID, { tokens: { input: 999999 } }), ev('session.execution.succeeded', REC_SID));
      wake?.();
      await new Promise(r => setTimeout(r, 150));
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
    mkdirSync(join(root, 'adapters/opencode'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true }); mkdirSync(join(root, 'config'), { recursive: true });
    copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
    const defaults = JSON.parse(readFileSync(new URL('../../config/defaults.json', import.meta.url), 'utf8'));
    defaults.timeouts.adapter_ms.default = 200;
    writeFileSync(join(root, 'config/defaults.json'), JSON.stringify(defaults));
    writeFileSync(join(root, 'bin/bank.mjs'), "import { readFileSync } from 'node:fs'; readFileSync(0); if (process.argv[2] === 'guard') setInterval(() => {}, 1000);\n");
    const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
    const tools = {};
    await plugin.setup({ location: { directory: repo }, session: { hook() {}, get: async () => ({ location: { directory: repo } }) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
    const t0 = Date.now();
    await tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'ls' } });
    assert.ok(Date.now() - t0 < 1000, 'should timeout in <1s using config default 200ms');
  } finally {
    if (saved === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = saved;
  }
});

// Context policy: a child session gets rules only; the main session keeps all six parts plus skills-sync (proposal 2026-11-08-subagent-bank-context-policy).
test('context policy: a child session first context call runs one `context subagent --cli opencode`, no skills-sync', () => withMode('allow', async p => {
  await ctxCall(p, 'ses_child_a');
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
}));
test('context policy: the main session runs the six context commands plus skills-sync', () => withMode('allow', async p => {
  await ctxCall(p, REC_SID);
  const got = ctxCalls(p).map(a => a.join(' ')).sort();
  assert.deepEqual(got, ['context glossary', 'context index', 'context protocol', 'context rules --global', 'context skills', 'context works', 'skills-sync']);
}));
