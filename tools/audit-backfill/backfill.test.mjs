import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmp } from '../../bin/testkit.mjs';

const SCRIPT = fileURLToPath(new URL('./backfill.mjs', import.meta.url));
const SID = '11111111-aaaa-bbbb-cccc-000000000001', SID2 = '22222222-aaaa-bbbb-cccc-000000000002';

const stage = () => {
  const bank = tmp('bf-bank-'), root = tmp('bf-proj-'), bin = tmp('bf-bin-');
  mkdirSync(join(bank, 'work', 'demo'), { recursive: true });
  mkdirSync(join(bank, 'skills', 'global', 'learned-one'), { recursive: true });
  writeFileSync(join(bank, 'skills', 'global', 'learned-one', 'SKILL.md'), 'x');
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nprintf \'{"state":"MERGED","mergedAt":"2026-11-02T10:00:00Z","headRefOid":"abc123"}\'\n');
  chmodSync(join(bin, 'gh'), 0o755);
  const dir = join(root, '-w-demo'); mkdirSync(dir);
  const cwd = '/w/demo';
  const base = { cwd, gitBranch: 'feat-x', isSidechain: false };
  const user = (t, text, extra = {}) => ({ ...base, type: 'user', timestamp: t, origin: { kind: 'human' }, message: { role: 'user', content: text }, ...extra });
  const asst = (t, content, model = 'claude-opus-5-5') => ({ ...base, type: 'assistant', timestamp: t, message: { role: 'assistant', model, content } });
  const recs = [
    user('2026-11-01T08:00:00.000Z', '<command-message>orchestrate</command-message>\n<command-name>/orchestrate</command-name>\n<command-args>do x</command-args>'),
    asst('2026-11-01T08:00:05.000Z', [{ type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: join(bank, 'rules', 'global', 'a.md') } }]),
    asst('2026-11-01T08:00:06.000Z', [{ type: 'tool_use', id: 'r2', name: 'Read', input: { file_path: join(bank, 'work', 'demo', 'log', 'x.md') } }]),
    asst('2026-11-01T08:00:07.000Z', [{ type: 'tool_use', id: 'sk', name: 'Skill', input: { skill: 'learned-one' } }]),
    asst('2026-11-01T08:00:08.000Z', [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'bank search "q"' } }]),
    { ...base, type: 'user', timestamp: '2026-11-01T08:00:09.000Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'b1', content: `knowledge/bank/overview.md\tscore\nnoise line` }] } },
    asst('2026-11-01T08:00:10.000Z', [{ type: 'text', text: 'done' }], 'claude-sonnet-5-5'),
    asst('2026-11-01T08:00:11.000Z', [{ type: 'text', text: 'done' }]),
    user('2026-11-01T09:00:00.000Z', 'again, orchestrate this'),
    asst('2026-11-01T09:00:01.000Z', [{ type: 'tool_use', id: 'o2', name: 'Skill', input: { skill: 'orchestration' } }]),
    { type: 'pr-link', sessionId: SID, prNumber: 7, prRepository: 'o/r', timestamp: '2026-11-01T09:10:00.000Z' },
    asst('2026-11-01T09:30:00.000Z', [{ type: 'text', text: 'end' }]),
  ];
  writeFileSync(join(dir, `${SID}.jsonl`), recs.map(r => JSON.stringify(r)).join('\n'));
  const plain = [user('2026-11-05T08:00:00.000Z', 'hi'), asst('2026-11-05T08:00:01.000Z', [{ type: 'tool_use', id: 'p', name: 'Read', input: { file_path: join(bank, 'rules', 'global', 'b.md') } }])];
  writeFileSync(join(dir, `${SID2}.jsonl`), plain.map(r => JSON.stringify(r)).join('\n'));
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, '--root', root, ...a], { encoding: 'utf8', env: { ...process.env, MEMORY_BANK: bank, PATH: `${bin}:${process.env.PATH}` } });
  return { bank, root, run };
};
const records = bank => readdirSync(join(bank, 'work', 'demo', 'runs')).sort().map(f => JSON.parse(readFileSync(join(bank, 'work', 'demo', 'runs', f), 'utf8')));
const rows = bank => readFileSync(join(bank, 'work', 'global', 'audit', 'items-used-backfill.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));

test('--dry prints counts and writes nothing', () => {
  const { bank, run } = stage();
  const r = run('--dry');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /runs seen 2, new 2.*item rows seen 2, new 2.*dry/);
  assert.equal(existsSync(join(bank, 'work', 'demo', 'runs')), false);
  assert.equal(existsSync(join(bank, 'work', 'global', 'audit')), false);
});

test('writes one record per orchestrate run in the run-record format, marked backfilled', () => {
  const { bank, run } = stage();
  assert.equal(run().status, 0);
  const [a, b] = records(bank);
  assert.equal(a.session, SID);
  assert.equal(a.started, '2026-11-01T08:00:00.000Z');
  assert.equal(a.ended, '2026-11-01T09:00:00.000Z', 'run 1 ends at the last record before the next invocation');
  assert.equal(a.model, 'claude-opus-5-5', 'most frequent assistant model');
  assert.equal(a.platform, 'claude');
  assert.equal(a.branch, 'feat-x');
  assert.equal(a.backfilled, true);
  assert.equal(a.pr, null);
  assert.ok(a.missing.includes('pr') && a.missing.includes('head') && a.missing.includes('accepted'));
  assert.equal(a.accepted, null);
  assert.equal(b.started, '2026-11-01T09:00:01.000Z', 'Skill tool_use orchestration opens a run');
  assert.equal(b.requested, '2026-11-01T09:00:00.000Z', 'requested = last human turn');
  assert.equal(b.ended, '2026-11-01T09:30:00.000Z');
  assert.match(a.run, /^20261101-080000-feat-x$/);
});

test('pr-link inside a run gives the PR; gh gives head and mergedAt', () => {
  const { bank, run } = stage();
  run();
  const [a, b] = records(bank);
  assert.equal(a.pr, null);
  assert.equal(b.pr, 7);
  assert.equal(b.head, 'abc123');
  assert.equal(b.mergedAt, '2026-11-02T10:00:00Z');
  assert.equal(b.missing.includes('head'), false);
});

test('rows list rule, learned skill and search hits per session; non-item reads are ignored', () => {
  const { bank, run } = stage();
  run();
  const r = rows(bank);
  assert.equal(r.length, 2);
  const s1 = r.find(x => x.session === SID);
  assert.equal(s1.project, 'demo');
  assert.equal(s1.at, '2026-11-01T08:00:00.000Z');
  assert.deepEqual(s1.items, [
    { item: 'knowledge/bank/overview', uses: ['search'] },
    { item: 'rules/global/a', uses: ['read'] },
    { item: 'skills/global/learned-one', uses: ['skill'] },
  ]);
  assert.deepEqual(r.find(x => x.session === SID2).items, [{ item: 'rules/global/b', uses: ['read'] }]);
});

test('rerun writes nothing new', () => {
  const { bank, run } = stage();
  run();
  const before = [readFileSync(join(bank, 'work', 'global', 'audit', 'items-used-backfill.jsonl'), 'utf8'), readdirSync(join(bank, 'work', 'demo', 'runs'))];
  const r = run();
  assert.match(r.stdout, /runs seen 2, new 0.*item rows seen 2, new 0/);
  assert.deepEqual([readFileSync(join(bank, 'work', 'global', 'audit', 'items-used-backfill.jsonl'), 'utf8'), readdirSync(join(bank, 'work', 'demo', 'runs'))], before);
});

test('--since drops runs and sessions that started earlier', () => {
  const { bank, run } = stage();
  const r = run('--since', '2026-11-03');
  assert.match(r.stdout, /runs seen 0.*item rows seen 1, new 1/);
  assert.equal(rows(bank).length, 1);
});

test('a transcript whose project has no bank work dir is skipped and counted', () => {
  const { root, run } = stage();
  const dir = join(root, '-w-nobank'); mkdirSync(dir);
  const o = { type: 'user', cwd: '/w/nobank', timestamp: '2026-11-06T08:00:00.000Z', origin: { kind: 'human' }, message: { role: 'user', content: '<command-name>/orchestrate</command-name>' } };
  writeFileSync(join(dir, 'sess-nobank-0001.jsonl'), JSON.stringify(o));
  assert.match(run('--dry').stdout, /runs seen 2, new 2, skipped without bank project 1/);
});

test('an unknown argument exits 1 with the usage', () => {
  const { run } = stage();
  const r = run('--bogus');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown or incomplete argument --bogus/);
});

test('copies match their owners: layer folders and run id stamp', async () => {
  const { LAYER_DIRS, runStamp } = await import('./backfill.mjs');
  const { layerDirs } = await import('../../bin/entity/layers.mjs');
  const { runStamp: ownerStamp } = await import('../../bin/entity/run.mjs');
  assert.deepEqual(LAYER_DIRS, layerDirs());
  for (const d of ['2026-11-15T08:09:10.123Z', '2026-01-02T00:00:00.000Z']) assert.equal(runStamp(new Date(d)), ownerStamp(new Date(d)));
});

test('a transcript written in the last 30 minutes is skipped as live', () => {
  const bank = tmp('bf-bank-'), root = tmp('bf-proj-');
  mkdirSync(join(bank, 'work', 'demo'), { recursive: true });
  const dir = join(root, '-w-demo'); mkdirSync(dir);
  const t = new Date(Date.now() - 6e4).toISOString();
  const base = { cwd: '/w/demo', gitBranch: 'feat-x', isSidechain: false };
  writeFileSync(join(dir, `${SID}.jsonl`), [
    { ...base, type: 'user', timestamp: t, origin: { kind: 'human' }, message: { role: 'user', content: '<command-name>/orchestrate</command-name>' } },
    { ...base, type: 'assistant', timestamp: t, message: { role: 'assistant', model: 'm', content: [{ type: 'tool_use', id: 'r', name: 'Read', input: { file_path: join(bank, 'rules', 'global', 'a.md') } }] } },
  ].map(o => JSON.stringify(o)).join('\n') + '\n');
  const r = spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8', env: { ...process.env, MEMORY_BANK: bank } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /live skipped 1;/);
  assert.equal(existsSync(join(bank, 'work', 'demo', 'runs')), false);
  assert.equal(existsSync(join(bank, 'work', 'global', 'audit')), false);
});

test('--root defaults to the projects folder under CLAUDE_CONFIG_DIR', () => {
  const bank = tmp('bf-bank-'), cfgDir = tmp('bf-cfg-');
  mkdirSync(join(cfgDir, 'projects'));
  const r = spawnSync(process.execPath, [SCRIPT, '--dry'], { encoding: 'utf8', env: { ...process.env, MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfgDir } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^transcripts 0, live skipped 0;/);
});
