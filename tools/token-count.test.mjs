import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { mkbank, put, note, g } from '../bin/testkit.mjs';

const SCRIPT = fileURLToPath(new URL('./token-count.mjs', import.meta.url));
const FRAMEWORK = path.resolve(path.dirname(SCRIPT), '..');

test('token-count: table rows in order, startup is the sum of its context outputs, resume equals rules', () => {
  const b = mkbank();
  put(b, 'knowledge/global/a.md', note('retrieval memory bank note'));
  put(b, 'rules/global/r.md', '---\nsummary: a rule\n---\nAlways write tests.\n');
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const r = spawnSync('node', [SCRIPT, '--framework', FRAMEWORK], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const t = Object.fromEntries(r.stdout.trim().split('\n').map(l => l.split('\t')));
  assert.deepEqual(Object.keys(t).slice(0, 7), ['glossary', 'protocol', 'rules', 'index', 'search', 'startup|clear|compact', 'resume']);
  for (const v of Object.values(t).slice(0, 7)) assert.match(v, /^\d+$/);
  assert.equal(+t['startup|clear|compact'], +t.glossary + +t.protocol + +t.rules + +t.index);
  assert.equal(+t.resume, +t.rules);
});

test('token-count infers resume events from session ids repeated across recent logs and prices the saving', () => {
  const b = mkbank();
  put(b, 'knowledge/global/a.md', note('retrieval memory bank note'));
  put(b, 'rules/global/r.md', '---\nsummary: a rule\n---\nAlways write tests.\n');
  for (const n of [1, 2, 3]) put(b, `work/p/log/s1-${n}.md`, `---\nsession: s1\n---\nentry ${n}\n`);
  put(b, 'work/p/log/s2-1.md', '---\nsession: s2\n---\nentry\n');
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const r = spawnSync('node', [SCRIPT, '--framework', FRAMEWORK, '--days', '30', '--before-resume', '6440'], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const t = Object.fromEntries(r.stdout.trim().split('\n').map(l => l.split('\t')));
  assert.equal(t['resume-events'], '2');
  assert.ok(t['resume-rule'], 'resume-rule line present');
  assert.equal(+t['resume-saving'], 2 * (6440 - +t.resume));
});

const resumeEvents = files => {
  const b = mkbank();
  put(b, 'knowledge/global/a.md', note('retrieval memory bank note'));
  put(b, 'rules/global/r.md', '---\nsummary: a rule\n---\nAlways write tests.\n');
  for (const [name, id] of Object.entries(files)) put(b, `work/p/log/${name}`, `---\nsession: ${id}\n---\nentry\n`);
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const r = spawnSync('node', [SCRIPT, '--framework', FRAMEWORK], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return Object.fromEntries(r.stdout.trim().split('\n').map(l => l.split('\t')))['resume-events'];
};

test('token-count: a log and its own stub sharing a session id are not a resume', () => {
  assert.equal(resumeEvents({ '2026-10-24-0747-memory-layers-eval-pr.md': 'abc', '2026-10-24-1006-stub-04946e61.md': 'abc' }), '0');
});

test('token-count: two logs sharing a session id are one resume', () => {
  assert.equal(resumeEvents({ '2026-10-24-0747-one.md': 'abc', '2026-10-24-0900-two.md': 'abc' }), '1');
});

test('token-count: a framework whose bank.mjs fails exits 2 with stderr', () => {
  const fw = mkdtempSync(path.join(tmpdir(), 'tc-fw-')); mkdirSync(path.join(fw, 'hooks')); // hooks.json present, bin/bank.mjs missing
  copyFileSync(path.join(FRAMEWORK, 'hooks/hooks.json'), path.join(fw, 'hooks/hooks.json'));
  const r = spawnSync('node', [SCRIPT, '--framework', fw], { env: { ...process.env, MEMORY_BANK: mkbank() }, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.ok(r.stderr.length > 0);
  assert.doesNotMatch(r.stderr, /TypeError/);
});

test('token-count: unset MEMORY_BANK falls back to $HOME/bank and exits 0', () => {
  const env = { ...process.env }; delete env.MEMORY_BANK;
  const home = mkdtempSync(path.join(tmpdir(), 'tc-home-')); mkdirSync(path.join(home, 'bank')); // default bank = $HOME/bank
  const r = spawnSync('node', [SCRIPT, '--framework', FRAMEWORK], { env: { ...env, HOME: home }, encoding: 'utf8' });
  assert.doesNotMatch(r.stderr, /TypeError/);
  assert.equal(r.status, 0, r.stderr);
});

test('token-count: an unreadable log file is skipped, not a crash', () => {
  const b = mkbank();
  put(b, 'work/p/log/a.md', '---\nsession: s1\n---\nx\n');
  put(b, 'work/p/log/b.md', '---\nsession: s1\n---\nx\n');
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const bad = path.join(b, 'work/p/log/b.md'); chmodSync(bad, 0);
  try {
    const r = spawnSync('node', [SCRIPT, '--framework', FRAMEWORK], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^resume-events\t0$/m);
  } finally { chmodSync(bad, 0o644); }
});

test('token-count: --days and --before-resume must be numbers >= 0, else exit 2', () => {
  for (const args of [['--days', 'abc'], ['--days', '-1'], ['--before-resume', 'x'], ['--before-resume', '-5']]) {
    const r = spawnSync('node', [SCRIPT, '--framework', FRAMEWORK, ...args], { env: { ...process.env, MEMORY_BANK: mkbank() }, encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, new RegExp(args[0]));
  }
});

test('token-count: a hook command with extra args after the context word still counts', () => {
  const fw = mkdtempSync(path.join(tmpdir(), 'tc-fw-')); mkdirSync(path.join(fw, 'hooks')); mkdirSync(path.join(fw, 'bin'));
  writeFileSync(path.join(fw, 'bin/bank.mjs'), "process.stdout.write('x'.repeat(40));\n"); // every output = 10 tokens
  writeFileSync(path.join(fw, 'hooks/hooks.json'), JSON.stringify({ hooks: { SessionStart: [{ matcher: 'startup|resume', hooks: [{ command: 'node "$B" context rules --global' }] }] } }));
  const r = spawnSync('node', [SCRIPT, '--framework', fw], { env: { ...process.env, MEMORY_BANK: mkbank() }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const t = Object.fromEntries(r.stdout.trim().split('\n').map(l => l.split('\t')));
  assert.equal(t.resume, '10');
});
