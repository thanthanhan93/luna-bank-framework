import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdirSync, copyFileSync, writeFileSync, chmodSync } from 'node:fs';
import { mkbank, put, note, g, tmp } from '../bin/testkit.mjs';

const SCRIPT = fileURLToPath(new URL('./token-count.mjs', import.meta.url));
const FRAMEWORK = path.resolve(path.dirname(SCRIPT), '..');
const BEFORE_RESUME = 6440; // arbitrary pre-change resume cost in tokens; only the saving formula is asserted

const runTc = (bank, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
const table = r => Object.fromEntries(r.stdout.trim().split('\n').map(l => l.split('\t')));
// bank with one note and one global rule, plus extra files `{ relpath: content }`, committed
const seed = (files = {}) => {
  const b = mkbank();
  put(b, 'knowledge/global/a.md', note('retrieval memory bank note'));
  put(b, 'rules/global/r.md', '---\nsummary: a rule\n---\nAlways write tests.\n');
  for (const [rel, c] of Object.entries(files)) put(b, rel, c);
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  return b;
};

test('token-count: table rows in order, startup is the sum of its context outputs, resume equals rules', () => {
  const r = runTc(seed(), '--framework', FRAMEWORK);
  assert.equal(r.status, 0, r.stderr);
  const t = table(r);
  assert.deepEqual(Object.keys(t).slice(0, 7), ['glossary', 'protocol', 'rules', 'index', 'search', 'startup|clear|compact', 'resume']);
  for (const v of Object.values(t).slice(0, 7)) assert.match(v, /^\d+$/);
  assert.equal(+t['startup|clear|compact'], +t.glossary + +t.protocol + +t.rules + +t.index);
  assert.equal(+t.resume, +t.rules);
});

test('token-count infers resume events from session ids repeated across recent logs and prices the saving', () => {
  const b = seed({ 'work/p/log/s1-1.md': '---\nsession: s1\n---\nentry 1\n', 'work/p/log/s1-2.md': '---\nsession: s1\n---\nentry 2\n', 'work/p/log/s1-3.md': '---\nsession: s1\n---\nentry 3\n', 'work/p/log/s2-1.md': '---\nsession: s2\n---\nentry\n' });
  const r = runTc(b, '--framework', FRAMEWORK, '--days', '30', '--before-resume', String(BEFORE_RESUME));
  assert.equal(r.status, 0, r.stderr);
  const t = table(r);
  assert.equal(t['resume-events'], '2');
  assert.ok(t['resume-rule'], 'resume-rule line present');
  assert.equal(+t['resume-saving'], 2 * (BEFORE_RESUME - +t.resume));
});

const resumeEvents = files => {
  const b = seed(Object.fromEntries(Object.entries(files).map(([name, id]) => [`work/p/log/${name}`, `---\nsession: ${id}\n---\nentry\n`])));
  const r = runTc(b, '--framework', FRAMEWORK);
  assert.equal(r.status, 0, r.stderr);
  return table(r)['resume-events'];
};

test('token-count: a log and its own stub sharing a session id are not a resume', () => {
  assert.equal(resumeEvents({ '2026-10-24-0747-memory-layers-eval-pr.md': 'abc', '2026-10-24-1006-stub-04946e61.md': 'abc' }), '0');
});

test('token-count: two logs sharing a session id are one resume', () => {
  assert.equal(resumeEvents({ '2026-10-24-0747-one.md': 'abc', '2026-10-24-0900-two.md': 'abc' }), '1');
});

test('token-count: a framework whose bank.mjs fails exits 2 with stderr', () => {
  const fw = tmp('tc-fw-'); mkdirSync(path.join(fw, 'hooks')); // hooks.json present, bin/bank.mjs missing
  copyFileSync(path.join(FRAMEWORK, 'hooks/hooks.json'), path.join(fw, 'hooks/hooks.json'));
  const r = runTc(mkbank(), '--framework', fw);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.length > 0);
  assert.doesNotMatch(r.stderr, /TypeError/);
});

test('token-count: unset MEMORY_BANK falls back to $HOME/bank and exits 0', () => {
  const env = { ...process.env }; delete env.MEMORY_BANK;
  const home = tmp('tc-home-'); mkdirSync(path.join(home, 'bank')); // default bank = $HOME/bank
  const r = spawnSync(process.execPath, [SCRIPT, '--framework', FRAMEWORK], { env: { ...env, HOME: home }, encoding: 'utf8' });
  assert.doesNotMatch(r.stderr, /TypeError/);
  assert.equal(r.status, 0, r.stderr);
});

test('token-count: an unreadable log file is skipped, not a crash', { skip: process.getuid?.() === 0 }, () => {
  const b = seed({ 'work/p/log/a.md': '---\nsession: s1\n---\nx\n', 'work/p/log/b.md': '---\nsession: s1\n---\nx\n' });
  const bad = path.join(b, 'work/p/log/b.md'); chmodSync(bad, 0);
  try {
    const r = runTc(b, '--framework', FRAMEWORK);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^resume-events\t0$/m);
  } finally { chmodSync(bad, 0o644); }
});

test('token-count: --days and --before-resume must be numbers >= 0, else exit 2', () => {
  for (const args of [['--days', 'abc'], ['--days', '-1'], ['--before-resume', 'x'], ['--before-resume', '-5']]) {
    const r = runTc(mkbank(), '--framework', FRAMEWORK, ...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, new RegExp(args[0]));
  }
});

test('token-count: a hook command with extra args after the context word still counts', () => {
  const fw = tmp('tc-fw-'); mkdirSync(path.join(fw, 'hooks')); mkdirSync(path.join(fw, 'bin'));
  writeFileSync(path.join(fw, 'bin/bank.mjs'), "process.stdout.write('x'.repeat(40));\n"); // every output = 10 tokens
  writeFileSync(path.join(fw, 'hooks/hooks.json'), JSON.stringify({ hooks: { SessionStart: [{ matcher: 'startup|resume', hooks: [{ command: 'node "$B" context rules --global' }] }] } }));
  const r = runTc(mkbank(), '--framework', fw);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(table(r).resume, '10');
});

test('token-count: a nonexistent --framework exits 2 with a stderr message, no stack trace', () => {
  const r = runTc(mkbank(), '--framework', '/nonexistent');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /hooks\.json/);
  assert.doesNotMatch(r.stderr, /at .*token-count\.mjs|ENOENT.*\n\s+at /);
});

test('token-count: the startup row label is the matcher from hooks.json', () => {
  const fw = tmp('tc-fw-'); mkdirSync(path.join(fw, 'hooks')); mkdirSync(path.join(fw, 'bin'));
  writeFileSync(path.join(fw, 'bin/bank.mjs'), "process.stdout.write('x'.repeat(40));\n");
  writeFileSync(path.join(fw, 'hooks/hooks.json'), JSON.stringify({ hooks: { SessionStart: [{ matcher: 'startup|clear', hooks: [{ command: 'node "$B" context rules' }] }] } }));
  const r = runTc(mkbank(), '--framework', fw);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(table(r)['startup|clear'], '10');
  assert.ok(!('startup|clear|compact' in table(r)));
});
