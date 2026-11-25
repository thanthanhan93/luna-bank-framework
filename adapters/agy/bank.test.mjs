import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const bank = mkdtempSync(join(tmpdir(), 'agy-bank-test-'));
const fixture = name => JSON.parse(readFileSync(join(here, 'fixtures', `${name}.json`), 'utf8'));
function invoke(event) {
  const p = spawnSync(process.execPath, [join(here, 'bank.mjs')], { input: JSON.stringify(event), encoding: 'utf8', env: { ...process.env, MEMORY_BANK: bank, BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_ADAPTER_TIMEOUT_MS || '30000' }, timeout: Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || 30000 });
  assert.equal(p.status, 0, p.stderr);
  return JSON.parse(p.stdout);
}
test('SessionStart delivers bank context', () => {
  const r = invoke(fixture('SessionStart'));
  assert.ok(r.injectSteps.some(x => x.systemMessage.systemMessage.includes('Memory bank protocol')));
});
test('recorded PreToolUse blocks only matching commands', () => {
  const dir = join(bank, 'guards/global/no-probe'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'GUARD.md'), '---\nid: no-probe\nbehaviour: probe\nfact: probe\nparent: user order\nsource: user order\ncreated: 2026-11-25\nevent: before-tool\neffect: block\nmatch-tool: Bash\nmatch-command: adapter_probe\n---\nprobe denied\n');
  const e = fixture('PreToolUse');
  assert.equal(invoke(e).decision, 'deny');
  e.toolCall.args.CommandLine = 'printf harmless';
  assert.notEqual(invoke(e).decision, 'deny');
});
