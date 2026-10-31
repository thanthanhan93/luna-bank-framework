import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmp, jl } from './testkit.mjs';
import { writeJson } from './util.mjs';
import { parseTranscript, parseRun, routerDays, transcriptFiles, surfaceOf, ingest, PARSE_V } from './cost-ingest.mjs';
import { byOutput } from './router-usage.mjs';
import { readLedger, readSeen, writeSeen } from './cost-ledger.mjs';
import { appendAgentRow } from './curate-runs.mjs';

const T0 = Date.parse('2026-10-30T10:00:00Z');
const at = s => new Date(T0 + s * 1000).toISOString();
const asst = (id, s, usage, content = [], model = 'claude-opus-5-5') => ({ type: 'assistant', timestamp: at(s), cwd: '/gone/proj-a', message: { id, role: 'assistant', model, usage, content } });
const user = (s, content) => ({ type: 'user', timestamp: at(s), cwd: '/gone/proj-a', message: { role: 'user', content } });
const U = (i, o, cr = 0, cw = 0) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: cr, cache_creation_input_tokens: cw });
const ctx = (o = {}) => ({ session: 's1', agent: 'main', bankRoots: ['/bank'], idx: null, rate: () => null, ...o });
const usageRows = rows => rows.filter(r => r.k === 'usage');

test('surfaceOf: wrapped bank search/recent/context, note and log reads under the bank; others null', () => {
  const bash = c => ({ type: 'tool_use', name: 'Bash', input: { command: c } });
  const read = p => ({ type: 'tool_use', name: 'Read', input: { file_path: p } });
  assert.equal(surfaceOf(bash('cd /x && node "/f/bin/bank.mjs" search foo bar'), ['/bank']), 'search');
  assert.equal(surfaceOf(bash('node /f/bin/bank.mjs recent --days 3'), ['/bank']), 'recent');
  assert.equal(surfaceOf(bash('cd /r && bank search x'), ['/bank']), 'search');
  assert.equal(surfaceOf(bash('node "/f/bin/bank.mjs" context agent writer'), ['/bank']), 'context agent (bash)');
  assert.equal(surfaceOf(bash('rg bank search'), ['/bank']), null);
  assert.equal(surfaceOf(bash('node bin/bank.mjs context 2>/dev/null'), ['/bank']), null, 'a redirect is not a sub-command');
  assert.equal(surfaceOf(read('/bank/knowledge/p/n.md'), ['/bank']), 'note read');
  assert.equal(surfaceOf(read('/bank/work/p/log/2026-01-01-0000-x.md'), ['/bank']), 'log read');
  assert.equal(surfaceOf(read('/repo/knowledge/p/n.md'), ['/bank']), null);
});

test('parseTranscript: usage once per message id, priced by the 9router join, else estimated, else unpriced', () => {
  const recs = [
    asst('m1', 0, U(10, 5, 100, 20)), asst('m1', 0, U(10, 50, 100, 20)),
    asst('m2', 60, U(1, 7)),
    asst('m3', 61, U(1, 8), [], 'gemini-x'),
    asst('m4', 62, U(0, 0), [], '<synthetic>'),
  ];
  const idx = byOutput([{ ms: T0 + 1000, model: 'claude-opus-5-5', p: 130, c: 50, cost: 0.5 }]);
  const rate = m => m === 'claude-opus-5-5' ? 0.01 : null;
  const rows = usageRows(parseTranscript(jl(...recs), ctx({ idx, rate })));
  const opus = rows.find(r => r.model === 'claude-opus-5-5'), gem = rows.find(r => r.model === 'gemini-x');
  assert.deepEqual([opus.msgs, opus.in, opus.cw, opus.cr, opus.out], [2, 11, 20, 100, 57]);
  assert.equal(opus.usd, 0.5);
  assert.equal(Math.round(opus.usdEst * 100) / 100, 0.08, 'm2: 8 tokens x 0.01');
  assert.equal(gem.unpriced, 9);
  assert.equal(rows.some(r => r.model === '<synthetic>'), false);
  assert.equal(opus.project, 'proj-a');
  assert.equal(opus.day, '2026-10-30');
});

test('parseTranscript: subagent rows carry the run its first records name under the bank; another bank\'s run is no link', () => {
  const recs = [user(0, 'bank=/bank\nout=/bank/.cache/curate/20261030-100000-proj-a/batch-1.json'), asst('m1', 1, U(1, 2))];
  const [u] = usageRows(parseTranscript(jl(...recs), ctx({ agent: 'curate-extractor' })));
  assert.equal(u.run, '20261030-100000-proj-a');
  assert.equal(u.agent, 'curate-extractor');
  assert.equal(usageRows(parseTranscript(jl(...recs), ctx({ agent: 'curate-extractor', bankRoots: ['/bank/'] })))[0].run, '20261030-100000-proj-a', 'a trailing slash on the bank root still links');
  const smoke = [user(0, 'bank=/tmp/smoke\nout=/tmp/smoke/.cache/curate/20261030-100000-proj-a/batch-1.json'), asst('m1', 1, U(1, 2))];
  assert.equal(usageRows(parseTranscript(jl(...smoke), ctx({ agent: 'general-purpose' })))[0].run, '');
  assert.equal(usageRows(parseTranscript(jl(...recs), ctx({ agent: 'general-purpose' })))[0].run, '', 'only a curate agent links: a measurement agent naming a run dir is no curate cost');
  assert.equal(usageRows(parseTranscript(jl(...recs), ctx({ agent: 'curate-dedup' })))[0].run, '20261030-100000-proj-a', 'a retired curate agent still links its old runs');
});

test('parseTranscript: orchestrator window from the prep line to the last record naming the run; outside stays main', () => {
  const recs = [
    asst('m0', 0, U(1, 1)),
    { type: 'queue-operation', content: 'run 20261030-999999-proj-a proj-a: 1 units in 1 batches' },
    user(1, [{ type: 'tool_result', tool_use_id: 't', content: 'sid\nrun 20261030-100000-proj-a proj-a: 4 units in 2 batches' }]),
    asst('m1', 2, U(1, 2)),
    user(3, 'commit .cache/curate/20261030-100000-proj-a/ done'),
    asst('m2', 4, U(1, 3)),
  ];
  const rows = usageRows(parseTranscript(jl(...recs), ctx()));
  const orch = rows.find(r => r.agent === 'orchestrator'), main = rows.find(r => r.agent === 'main');
  assert.equal(orch.run, '20261030-100000-proj-a');
  assert.equal(orch.msgs, 1);
  assert.equal(main.msgs, 2);
});

test('parseTranscript: retrieval rows per surface with tokens, carried until the compact boundary, read-through', () => {
  const idxText = '# INDEX\n## p\n- alpha: a note ~10t\n- beta: b note ~10t\n';
  const recs = [
    { type: 'attachment', timestamp: at(0), cwd: '/gone/proj-a', attachment: { type: 'hook_success', hookEvent: 'SessionStart', command: 'node "/f/bin/bank.mjs" context index', stdout: idxText } },
    asst('m1', 1, U(1, 1), [{ type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/bank/knowledge/p/alpha.md' } }]),
    user(2, [{ type: 'tool_result', tool_use_id: 'r1', content: 'x'.repeat(40) }]),
    { type: 'api-request-blob', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'r1', content: 'x'.repeat(40) }] } },
    asst('m2', 3, U(1, 1)),
    { type: 'system', subtype: 'compact_boundary', timestamp: at(4) },
    asst('m3', 5, U(1, 1)),
  ];
  const rows = parseTranscript(jl(...recs), ctx()).filter(r => r.k === 'retrieval');
  const ix = rows.find(r => r.surface === 'context index'), nr = rows.find(r => r.surface === 'note read');
  assert.equal(ix.n, 1);
  assert.equal(ix.tok, Math.ceil(Buffer.byteLength(idxText) / 4));
  assert.equal(ix.carried, ix.tok * 2, 'm1 and m2 carry it; m3 is after the compact boundary');
  assert.equal(ix.shown, 2);
  assert.equal(ix.readThrough, 1);
  assert.equal(nr.tok, 10);
  assert.equal(nr.n, 1, 'an api-request-blob repeat is not counted');
  assert.equal(rows.some(r => r.day === '?'), false);
  const bash = [
    asst('b1', 0, U(1, 1), [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'node /f/bin/bank.mjs context index' } }]),
    user(1, [{ type: 'tool_result', tool_use_id: 'c1', content: idxText }]),
  ];
  assert.equal(parseTranscript(jl(...bash), ctx()).find(r => r.k === 'retrieval').shown, 2, 'a Bash context index lists its shown notes too');
});

test('parseRun: curate counts plus one usage row per background agent; no-result calls are unknown with a budget bound', () => {
  const d = join(tmp(), '20261030-100000-proj-a');
  mkdirSync(d);
  writeJson(join(d, 'units.json'), { project: 'proj-a', started: T0, units: [{ log: 'a.md', stub: null }] });
  appendAgentRow(d, { role: 'extractor', ok: false, ms: 20, model: null, in: null, cw: null, cr: null, out: null, reportedUsd: null, error: 'timeout' });
  appendAgentRow(d, { role: 'extractor', ok: true, ms: 10, model: 'haiku', in: 1, cw: 2, cr: 3, out: 4, reportedUsd: 0.01 });
  const rows = parseRun(d, m => m === 'haiku' ? 0.5 : null);
  const c = rows.find(r => r.k === 'curate'), u = rows.find(r => r.k === 'usage');
  assert.equal(c.run, '20261030-100000-proj-a');
  assert.equal(c.units, 1);
  assert.deepEqual([u.agent, u.model, u.calls, u.failed, u.unknown, u.budgetBound, u.out, u.usdEst, u.bg], ['curate-extractor', 'haiku', 2, 1, 1, 0.5, 4, 5, true], 'a failed first call (model null) still prices the role at the requested model');
});

test('routerDays sums cost, tokens and requests per local day and model', () => {
  const d = routerDays([{ ms: T0, model: 'a', p: 10, c: 1, cost: 0.1 }, { ms: T0 + 1, model: 'a', p: 5, c: 1, cost: 0.2 }]);
  assert.equal(d.length, 1);
  assert.deepEqual([d[0].tokens, d[0].requests, Math.round(d[0].cost * 10) / 10], [17, 2, 0.3]);
});

const mkProjects = () => {
  const root = join(tmp(), 'projects'), pd = join(root, '-gone-proj-a');
  mkdirSync(join(pd, 's1', 'subagents'), { recursive: true });
  writeFileSync(join(pd, 's1.jsonl'), jl(asst('m1', 0, U(1, 2))));
  writeFileSync(join(pd, 's1', 'subagents', 'agent-x.jsonl'), jl(asst('m2', 1, U(1, 3))));
  writeFileSync(join(pd, 's1', 'subagents', 'agent-x.meta.json'), JSON.stringify({ agentType: 'luna-bank:critic' }));
  return { root, pd };
};

test('transcriptFiles lists main and subagent transcripts with agent labels', () => {
  const { root } = mkProjects();
  const f = transcriptFiles(root).map(t => [t.session, t.agent]);
  assert.deepEqual(f.sort(), [['s1', 'critic'], ['s1', 'main']]);
});

test('ingest: incremental, re-parses a grown transcript as a new generation, reads run dirs and 9router; no db is fine', async () => {
  const { root, pd } = mkProjects(), bank = tmp(), home = join(root, '..');
  const db = join(tmp(), 'r.sqlite'), h = new DatabaseSync(db);
  h.exec('CREATE TABLE usageHistory (timestamp TEXT, model TEXT, promptTokens INTEGER, completionTokens INTEGER, cost REAL)');
  h.prepare('INSERT INTO usageHistory VALUES (?, ?, ?, ?, ?)').run(at(0), 'claude-opus-5-5', 1, 2, 0.25);
  h.close();
  const run = join(bank, '.cache', 'curate', '20261030-100000-proj-a');
  mkdirSync(run, { recursive: true });
  writeJson(join(run, 'units.json'), { project: 'proj-a', units: [] });
  const env = { HOME: home, CLAUDE_CONFIG_DIR: home, COST_ROUTER_DB: db };
  assert.deepEqual(await ingest({ bank, env, now: 1 }), { transcripts: 2, runs: 1, routerDays: 1 });
  let rows = readLedger(bank);
  assert.equal(rows.find(r => r.k === 'usage' && r.agent === 'main').usd, 0.25, 'joined');
  assert.equal(rows.filter(r => r.k === 'curate').length, 1);
  assert.deepEqual(await ingest({ bank, env, now: 2 }), { transcripts: 0, runs: 0, routerDays: 1 }, 'unchanged sources are skipped; the last 9router day is re-read');
  writeFileSync(join(pd, 's1.jsonl'), jl(asst('m1', 0, U(1, 2)), asst('m9', 5, U(1, 9))));
  await ingest({ bank, env, now: 3 });
  rows = readLedger(bank);
  assert.equal(rows.filter(r => r.k === 'usage' && r.agent === 'main').reduce((a, r) => a + r.msgs, 0), 2, 'new generation replaces the old one');
  writeSeen(bank, { ...readSeen(bank), files: { ...readSeen(bank).files, '/gone.jsonl': '1:1' } });
  await ingest({ bank, env, now: 3.5 });
  assert.equal('/gone.jsonl' in readSeen(bank).files, false, 'a deleted transcript leaves seen.json');
  await ingest({ bank, env: { ...env, CLAUDE_CONFIG_DIR: tmp() }, now: 3.7 });
  assert.ok(Object.keys(readSeen(bank).files).length > 0, 'an ingest that lists no transcript (another config dir) keeps seen.json');
  writeSeen(bank, { ...readSeen(bank), v: PARSE_V - 1 });
  assert.equal((await ingest({ bank, env, now: 5 })).transcripts, 2, 'a parse-rule change re-reads every source');
  assert.ok(await ingest({ bank: tmp(), env: { HOME: home, CLAUDE_CONFIG_DIR: home, COST_ROUTER_DB: join(tmp(), 'none') }, now: 4 }));
});
