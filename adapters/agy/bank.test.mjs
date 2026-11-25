// agy adapter: replays payloads recorded from agy cli-1.5.16 (BANK_DUMP_EVENTS, adapters/agy/fixtures/) through the real script and bin/bank.mjs.
// Every event the adapter routes has a recorded fixture; none is unrecorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const ms = Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || 30000;
const fresh = () => mkdtempSync(join(tmpdir(), 'agy-adapter-'));
const fixture = (name, cwd) => ({ ...JSON.parse(readFileSync(join(here, 'fixtures', `${name}.json`), 'utf8')), cwd });

// -> raw stdout; agy reads an empty stdout as "no reply".
function invoke(bank, event) {
  const p = spawnSync(process.execPath, [join(here, 'bank.mjs')], { input: JSON.stringify(event), encoding: 'utf8', env: { ...process.env, MEMORY_BANK: bank, BANK_ADAPTER_TIMEOUT_MS: String(ms) }, timeout: ms * 3 });
  assert.equal(p.status, 0, p.stderr);
  return p.stdout;
}
function guard(bank, id, fm, check) {
  const d = join(bank, 'guards/global', id); mkdirSync(d, { recursive: true });
  const head = Object.entries({ id, behaviour: 'b', fact: 'f', parent: 'user order', source: 'user order', created: '2026-11-25', ...fm }).map(([k, v]) => `${k}: ${v}`).join('\n');
  writeFileSync(join(d, 'GUARD.md'), `---\n${head}\n---\n${id} says no\n`);
  if (check) writeFileSync(join(d, 'check.mjs'), check);
}

test('SessionStart: bank context comes back as injectSteps system messages', () => {
  const out = JSON.parse(invoke(fresh(), fixture('SessionStart', fresh())));
  const texts = out.injectSteps.map(s => s.systemMessage.systemMessage);
  assert.ok(texts.some(t => t.includes('# Memory bank protocol')), texts.join('\n---\n').slice(0, 300));
});

test('PreToolUse run_command: a matching before-tool guard denies; a non-matching call gets no reply, so agy proceeds', () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-probe', { event: 'before-tool', effect: 'block', 'match-tool': 'Bash', 'match-command': 'adapter_probe' });
  assert.deepEqual(JSON.parse(invoke(bank, fixture('PreToolUse-run_command', cwd))), { decision: 'deny', reason: 'no-probe: no-probe says no' });
  const ok = fixture('PreToolUse-run_command', cwd); ok.toolCall.args.CommandLine = 'printf harmless';
  assert.equal(invoke(bank, ok), '');
});

test('PreToolUse write_file and edit_file map to Write and Edit with file_path, so match-tool and match-path guards fire', () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-write', { event: 'before-tool', effect: 'block', 'match-tool': 'Write', 'match-path': '**/notes.txt' });
  guard(bank, 'no-edit', { event: 'before-tool', effect: 'block', 'match-tool': 'Edit', 'match-content': '^beta$' });
  assert.match(JSON.parse(invoke(bank, fixture('PreToolUse-write_file', cwd))).reason, /^no-write:/);
  assert.match(JSON.parse(invoke(bank, fixture('PreToolUse-edit_file', cwd))).reason, /^no-edit:/);
  assert.equal(invoke(fresh(), fixture('PreToolUse-write_file', cwd)), '');
});

test('PreInvocation: a prompt-submit block terminates invocation 0; later invocations run no prompt guard', () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-prompt', { event: 'prompt-submit', effect: 'block', 'match-content': 'write_file' });
  assert.deepEqual(JSON.parse(invoke(bank, fixture('PreInvocation-0', cwd))), { terminationBehavior: 'terminate', injectSteps: [{ errorMessage: { userMessage: 'no-prompt: no-prompt says no' } }] });
  assert.equal(invoke(bank, fixture('PreInvocation-1', cwd)), '');
});

test('PostToolUse: runs the after-tool guard and replies {} (agy has no inject channel there)', () => {
  const bank = fresh(), cwd = fresh(), mark = join(fresh(), 'ran');
  guard(bank, 'after', { event: 'after-tool', effect: 'inject' }, `import { writeFileSync } from 'node:fs';\nexport default () => { writeFileSync(${JSON.stringify(mark)}, 'x'); return { fire: false }; };\n`);
  assert.equal(invoke(bank, fixture('PostToolUse-edit_file', cwd)), '{}');
  assert.ok(existsSync(mark), 'after-tool guard check did not run');
});

test('Stop: no reply and exit 0', () => {
  assert.equal(invoke(fresh(), fixture('Stop', fresh())), '');
});
