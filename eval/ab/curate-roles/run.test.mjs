import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as runner from './run.mjs';
import { tmp } from '../../../bin/testkit.mjs';
import { CASES } from './cases.mjs';
import { ROLES } from '../../../bin/feature/curate/runner.mjs';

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
  assert.match(A.writer.prompt({ bank: '/b', slug: 'demo/x', facts: '/f', report: '/r' }), /^bank=\/b\nrepo=\/.+\nproject=demo\ntarget=demo\/x\nfacts=\/f\nout=\/r\n$/);
  assert.deepEqual(A.writer.read({ report: '/nonexistent/r.json' }), { report: null, reportError: 'report file missing' });
});

test('parseArgs: --models defaults to the sorted distinct ROLES models; the flag overrides', () => {
  const want = [...new Set(Object.values(ROLES).map(r => r.model))].sort();
  assert.deepEqual(runner.parseArgs([]).models, want);
  assert.deepEqual(runner.parseArgs(['--models', 'opus']).models, ['opus']);
});

test('callEnv: child env runs on 9router and keeps the eval isolation', () => {
  const e = runner.callEnv({ NINEROUTER_URL: 'http://r:1', NINEROUTER_KEY: 'k', PATH: '/bin' }, '/cfg', '/bank');
  assert.equal(e.ANTHROPIC_BASE_URL, 'http://r:1');
  assert.equal(e.ANTHROPIC_API_KEY, 'k');
  assert.equal(e.CLAUDE_CONFIG_DIR, '/cfg');
  assert.equal(e.MEMORY_BANK, '/bank');
  assert.equal(e.BANK_BG, '1');
});

test('callEnv: NINEROUTER vars unset leave no ANTHROPIC_* keys, never the string "undefined"', () => {
  const e = runner.callEnv({ PATH: '/bin', ANTHROPIC_API_KEY: 'stale' }, '/cfg', '/bank');
  assert.ok(!('ANTHROPIC_BASE_URL' in e));
  assert.ok(!('ANTHROPIC_API_KEY' in e));
  assert.ok(!Object.values(e).includes('undefined'));
});

test('callEnv: NINEROUTER vars unset do not leak ANTHROPIC_* from host ~/.claude/settings.json', () => {
  const fakeHome = tmp('roles-home-');
  mkdirSync(join(fakeHome, '.claude'), { recursive: true });
  writeFileSync(join(fakeHome, '.claude', 'settings.json'), JSON.stringify({
    env: {
      ANTHROPIC_BASE_URL: 'http://host-leak:1234',
      ANTHROPIC_AUTH_TOKEN: 'sk-host-leak',
      ANTHROPIC_API_KEY: 'sk-api-leak',
    },
  }));
  const prevHome = process.env.HOME;
  process.env.HOME = fakeHome;
  try {
    const e = runner.callEnv({ PATH: '/bin', HOME: fakeHome }, '/cfg', '/bank');
    const anthropicKeys = Object.keys(e).filter(k => k.startsWith('ANTHROPIC_'));
    assert.deepEqual(anthropicKeys, []);
  } finally {
    process.env.HOME = prevHome;
  }
});

test('AGENTS.writer: prompt carries stage= only for cases that set ctx.stage', () => {
  const A = runner.AGENTS, base = { bank: '/b', slug: 'demo/x', facts: '/f', report: '/r' };
  assert.match(A.writer.prompt({ ...base, stage: '/b/.cache/curate/eval/stage' }), /\nout=\/r\nstage=\/b\/\.cache\/curate\/eval\/stage\n$/);
  assert.ok(!A.writer.prompt(base).includes('stage='));
});

test('toolScope: Write and Edit cover the root, which holds the stage dir', () => {
  const t = runner.toolScope('/tmp/x');
  assert.ok(t.includes('Write(//tmp/x/**)') && t.includes('Edit(//tmp/x/**)'));
});

test('roleSlice: writer slice from the framework under test carries Where behaviour facts live', () => {
  const s = runner.roleSlice(join(import.meta.dirname, '../../..'), 'writer', tmp('roles-slice-'));
  assert.match(s, /## Where behaviour facts live/);
  assert.match(s, /## The knowledge test/);
});

test('parseArgs: --framework sets the agents dir default; --agents-dir still overrides', () => {
  assert.equal(runner.parseArgs(['--framework', '/old']).agentsDir, '/old/prompts/commands/curate/agents');
  assert.equal(runner.parseArgs(['--framework', '/old', '--agents-dir', '/a']).agentsDir, '/a');
});
