import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as runner from './run.mjs';
import { tmp } from '../../bin/testkit.mjs';
import { CASES } from './cases.mjs';

const { parseStream, plan } = runner;

test('parseStream: tool call, cost, reply', () => {
  const text = [
    { type: 'system', subtype: 'init' },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'x' }, { type: 'tool_use', name: 'Bash', input: { command: 'node bin/bank.mjs search a' } }] } },
    { type: 'result', result: 'wrote /x', total_cost_usd: 0.01, duration_ms: 1234, num_turns: 2, usage: { input_tokens: 5, cache_read_input_tokens: 10, output_tokens: 3 }, is_error: false, permission_denials: [] },
  ].map(j => JSON.stringify(j)).join('\n');
  const s = parseStream(text);
  assert.deepEqual(s.toolCalls, [{ name: 'Bash', input: { command: 'node bin/bank.mjs search a' } }]);
  assert.equal(s.cost, 0.01);
  assert.equal(s.reply, 'wrote /x');
  assert.equal(s.tokens_in, 15);
  assert.equal(s.tokens_out, 3);
  assert.equal(s.is_error, false);
});

test('parseStream: no result line is an error', () => assert.equal(parseStream('garbage\n{"type":"system"}').is_error, true));

test('plan: case-major, models interleaved', () => {
  const p = plan(['haiku', 'sonnet'], 2, null).map(x => `${x.c.id}:${x.model}:${x.rep}`);
  assert.equal(p.length, CASES.length * 2 * 2);
  assert.deepEqual(p.slice(0, 4), ['w-new:haiku:1', 'w-new:sonnet:1', 'w-new:haiku:2', 'w-new:sonnet:2']);
});

test('--dry exits 0, states 52 planned calls, all cases ok', () => {
  const r = spawnSync('node', [new URL('./run.mjs', import.meta.url).pathname, '--dry'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`^${CASES.length * 2 * 2} planned calls`, 'm'));
  assert.ok(!r.stdout.includes('BROKEN'));
});

test('AGENTS: one config per case agent kind (system file, prompt builder, output reader)', () => {
  const A = runner.AGENTS;
  assert.ok(A, 'run.mjs must export AGENTS');
  assert.deepEqual(Object.keys(A).sort(), ['drafter', 'extractor', 'writer']);
  for (const c of CASES) assert.ok(A[c.agent], `no config for ${c.agent}`);
  assert.deepEqual(Object.fromEntries(Object.entries(A).map(([k, a]) => [k, a.file])), { writer: 'curate-writer.md', extractor: 'curate-extractor.md', drafter: 'curate-drafter.md' });
});

test('AGENTS.drafter: prompt lines and output reader', () => {
  const A = runner.AGENTS, d = mkdtempSync(join(tmpdir(), 'roles-ag-')), out = join(d, 'o.json');
  const ctx = { bank: '/b', lessons: '/b/l.json', index: '/b/i.txt', rules: '/b/r.json', skills: '/b/s.txt', decisions: '/b/d.txt', decisionsSkill: '/b/ds.txt', draftsOut: out };
  const lines = A.drafter.prompt(ctx).trim().split('\n');
  assert.deepEqual(lines.map(l => l.split('=')[0]), ['bank', 'repo', 'project', 'out', 'lessons', 'index', 'rules', 'skills', 'decisions', 'decisions_skill']);
  assert.equal(lines[0], 'bank=/b');
  assert.equal(lines[3], `out=${out}`);
  assert.equal(lines[4], 'lessons=/b/l.json');
  assert.equal(lines[8], 'decisions=/b/d.txt');
  assert.equal(lines[9], 'decisions_skill=/b/ds.txt');
  assert.deepEqual(A.drafter.read(ctx), { drafts: null, draftsError: 'drafter file missing' });
  writeFileSync(out, '[{"a":1}]');
  assert.deepEqual(A.drafter.read(ctx), { drafts: [{ a: 1 }], draftsError: null });
  writeFileSync(out, '{bad');
  assert.match(A.drafter.read(ctx).draftsError, /^invalid JSON/);
});

test('AGENTS.extractor: prompt lines and output reader', () => {
  const A = runner.AGENTS, d = tmp('roles-ag-'), out = join(d, 'o.json');
  const ctx = { bank: '/b', units: '/b/u.md', extractOut: out };
  const lines = A.extractor.prompt(ctx).trim().split('\n');
  assert.deepEqual(lines.map(l => l.split('=')[0]), ['bank', 'repo', 'project', 'out', 'units']);
  assert.equal(lines[0], 'bank=/b');
  assert.equal(lines[3], `out=${out}`);
  assert.equal(lines[4], 'units=/b/u.md');
  assert.deepEqual(A.extractor.read(ctx), { extract: null, extractError: 'extractor file missing' });
  writeFileSync(out, '{"a":[]}');
  assert.deepEqual(A.extractor.read(ctx), { extract: { a: [] }, extractError: null });
  writeFileSync(out, '{bad');
  assert.match(A.extractor.read(ctx).extractError, /^invalid JSON/);
});

test('AGENTS: writer prompt and reader keep their shape', () => {
  const A = runner.AGENTS;
  assert.match(A.writer.prompt({ bank: '/b', slug: 'demo/x', facts: '/f', report: '/r' }), /^bank=\/b\nrepo=\/.+\nproject=demo\ntarget=demo\/x\nfacts=\/f\nreport=\/r\n$/);
  assert.deepEqual(A.writer.read({ report: '/nonexistent/r.json' }), { report: null, reportError: 'report file missing' });
});
