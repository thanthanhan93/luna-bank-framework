// agy adapter: replays payloads recorded from agy cli-1.5.16 (BANK_DUMP_EVENTS, adapters/agy/fixtures/) through the real script and bin/bank.mjs.
// Every event the adapter routes has a recorded fixture; none is unrecorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp } from '../../bin/testkit.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const ms = Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || 30000;
const fresh = () => tmp('agy-adapter-');
// Isolate HOME, opencode DB, and fake opencode binary so SessionStart's log-sweep/skills-sync never scan the real machine.
const home = tmp('agy-home-');
const fakeBin = tmp('agy-bin-');
writeFileSync(join(fakeBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
const baseEnv = {
  ...process.env,
  HOME: home,
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
  BANK_OPENCODE_DB: join(home, 'none.db'),
  PATH: `${fakeBin}:${process.env.PATH}`,
  BANK_ADAPTER_TIMEOUT_MS: String(ms),
};
const fxCache = new Map();
const fixture = (name, cwd) => {
  let raw = fxCache.get(name);
  if (!raw) { raw = JSON.parse(readFileSync(join(here, 'fixtures', `${name}.json`), 'utf8')); fxCache.set(name, raw); }
  return { ...structuredClone(raw), cwd };
};

// -> raw stdout; agy reads an empty stdout as "no reply".
function invoke(bank, event) {
  return new Promise((ok, no) => {
    const c = execFile(process.execPath, [join(here, 'bank.mjs')], { encoding: 'utf8', env: { ...baseEnv, MEMORY_BANK: bank }, timeout: ms * 3 }, (err, stdout, stderr) => {
      if (err) return no(new Error(`exit ${err.code}: ${stderr || err.message}`));
      ok(stdout);
    });
    c.stdin.on('error', () => {});
    c.stdin.end(JSON.stringify(event));
  });
}
function guard(bank, id, fm, check) {
  const d = join(bank, 'guards/global', id); mkdirSync(d, { recursive: true });
  const head = Object.entries({ id, behaviour: 'b', fact: 'f', parent: 'user order', source: 'user order', created: '2026-11-25', ...fm }).map(([k, v]) => `${k}: ${v}`).join('\n');
  writeFileSync(join(d, 'GUARD.md'), `---\n${head}\n---\n${id} says no\n`);
  if (check) writeFileSync(join(d, 'check.mjs'), check);
}

test('SessionStart: bank context comes back as injectSteps system messages', async () => {
  const out = JSON.parse(await invoke(fresh(), fixture('SessionStart', fresh())));
  const texts = out.injectSteps.map(s => s.systemMessage.systemMessage);
  assert.ok(texts.some(t => t.includes('# Memory bank protocol')), texts.join('\n---\n').slice(0, 300));
});

test('PreToolUse run_command: a matching before-tool guard denies; a non-matching call gets no reply, so agy proceeds', async () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-probe', { event: 'before-tool', effect: 'block', 'match-tool': 'Bash', 'match-command': 'adapter_probe' });
  const ok = fixture('PreToolUse-run_command', cwd); ok.toolCall.args.CommandLine = 'printf harmless';
  const [denied, allowed] = await Promise.all([invoke(bank, fixture('PreToolUse-run_command', cwd)), invoke(bank, ok)]);
  assert.deepEqual(JSON.parse(denied), { decision: 'deny', reason: 'no-probe: no-probe says no' });
  assert.equal(allowed, '');
});

test('PreToolUse write_file and edit_file map to Write and Edit with file_path, so match-tool and match-path guards fire', async () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-write', { event: 'before-tool', effect: 'block', 'match-tool': 'Write', 'match-path': '**/notes.txt' });
  guard(bank, 'no-edit', { event: 'before-tool', effect: 'block', 'match-tool': 'Edit', 'match-content': '^beta$' });
  const [wOut, eOut, emptyOut] = await Promise.all([
    invoke(bank, fixture('PreToolUse-write_file', cwd)),
    invoke(bank, fixture('PreToolUse-edit_file', cwd)),
    invoke(fresh(), fixture('PreToolUse-write_file', cwd)),
  ]);
  assert.match(JSON.parse(wOut).reason, /^no-write:/);
  assert.match(JSON.parse(eOut).reason, /^no-edit:/);
  assert.equal(emptyOut, '');
});

test('PreInvocation: a prompt-submit block terminates invocation 0; later invocations run no prompt guard', async () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-prompt', { event: 'prompt-submit', effect: 'block', 'match-content': 'write_file' });
  const [r0, r1] = await Promise.all([invoke(bank, fixture('PreInvocation-0', cwd)), invoke(bank, fixture('PreInvocation-1', cwd))]);
  assert.deepEqual(JSON.parse(r0), { terminationBehavior: 'terminate', injectSteps: [{ errorMessage: { userMessage: 'no-prompt: no-prompt says no' } }] });
  assert.equal(r1, '');
});

test('PostToolUse: runs the after-tool guard and replies {} (agy has no inject channel there)', async () => {
  const bank = fresh(), cwd = fresh(), mark = join(fresh(), 'ran');
  guard(bank, 'after', { event: 'after-tool', effect: 'inject' }, `import { writeFileSync } from 'node:fs';\nexport default () => { writeFileSync(${JSON.stringify(mark)}, 'x'); return { fire: false }; };\n`);
  assert.equal(await invoke(bank, fixture('PostToolUse-edit_file', cwd)), '{}');
  assert.ok(existsSync(mark), 'after-tool guard check did not run');
});

test('Stop: no reply and exit 0', async () => {
  assert.equal(await invoke(fresh(), fixture('Stop', fresh())), '');
});
