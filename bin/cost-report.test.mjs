import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { tmp, runEnv, mkEnv, mkput } from './testkit.mjs';
import { appendGen } from './cost-ledger.mjs';
import { windowRows, aggregate, tables, renderText, renderHtml, parseArgs, fromDay, projectsOf, snapshot, cost, ALL } from './cost-report.mjs';

const U = o => ({ k: 'usage', day: '2026-10-30', project: 'p', session: 's1', agent: 'main', model: 'claude-opus-5-5', run: '', msgs: 1, joined: 0, in: 1, cw: 0, cr: 0, out: 1, usd: 0, usdEst: 0, unpriced: 0, ...o });
const RUN = '20261030-100000-p';
const rows = () => [
  U({ msgs: 2, joined: 2, usd: 1 }),
  U({ agent: 'curate-extractor', model: 'haiku', run: RUN, bg: true, calls: 3, unknown: 1, budgetBound: 0.5, usdEst: 0.2, project: '?' }),
  U({ agent: 'orchestrator', run: RUN, usd: 5 }),
  U({ day: '2026-09-01', usd: 100 }),
  { k: 'curate', day: '2026-10-30', run: RUN, project: 'p', mode: 'background', units: 4, notesNew: 1, notesUpdated: 1, rulesApplied: 1, committed: true, partial: false },
  { k: 'retrieval', day: '2026-10-30', project: 'p', surface: 'context index', n: 2, tok: 100, carried: 1000, shown: 10, readThrough: 2 },
  { k: 'usd-day', day: '2026-10-30', model: 'claude-opus-5-5', cost: 8, tokens: 10, requests: 3 },
  { k: 'none', day: '2026-10-30' },
];

test('fromDay and parseArgs', () => {
  assert.equal(fromDay(1, new Date(2026, 9, 30)), '2026-10-30');
  assert.equal(fromDay(30, new Date(2026, 9, 30)), '2026-10-01');
  assert.deepEqual(parseArgs(['--days', '7', '--html', '--out', 'x.html']), { days: 7, project: '', html: true, out: 'x.html', json: false, ingestOnly: false, noIngest: false });
  for (const bad of [['--days', '0'], ['--project'], ['--out', 'x'], ['--nope']]) assert.equal(parseArgs(bad), null);
});

test('windowRows drops old rows and tombstones; a run usage row takes the run project', () => {
  const w = windowRows(rows(), '2026-10-01');
  assert.equal(w.some(r => r.day === '2026-09-01' || r.k === 'none'), false);
  assert.equal(windowRows([U({ day: '?' })], '2026-10-01').length, 0, 'a row with no day is outside every window');
  assert.equal(windowRows([U({ run: 'gone' })], '2026-10-01')[0].run, '', 'a run with no run dir in this bank is no run');
  assert.equal(w.find(r => r.agent === 'curate-extractor').project, 'p');
  assert.deepEqual(projectsOf(w), [ALL, 'p']);
});

test('aggregate: run USD excludes the orchestrator; per-note and per-rule; totals split curate vs other; joined share per day', () => {
  const A = aggregate(windowRows(rows(), '2026-10-01'));
  const r = A.runs[0];
  assert.equal(r.agentsUsd, 0.2);
  assert.equal(r.usdPerNote, 0.1);
  assert.equal(r.usdPerRule, 0.2);
  assert.equal(r.unknown, 1);
  assert.deepEqual(A.totals.map(t => [t.scope, t.msgs]), [['all', 4], ['curate runs', 2], ['other sessions', 2]]);
  assert.equal(A.byDay[0].joinedShare, 6 / 8);
  assert.equal(A.earliestPriced, '2026-10-30');
  const bare = aggregate([{ k: 'curate', day: '2026-10-30', run: 'r2', project: 'p', notesNew: 2, rulesApplied: 1 }]).runs[0];
  assert.deepEqual([bare.seen, bare.usdPerNote, bare.usdPerRule], [false, null, null], 'a run with no usage rows has no ratios');
  const row = tables({ ...aggregate([]), runs: [bare] }).find(t => t.id === 'runs').rows[0];
  assert.equal(row[20].t, '-', 'a run with no usage shows - for unknown, not 0');
  const w = aggregate(windowRows(rows().filter(r => r.k !== 'usd-day'), '2026-10-01'), ALL, '2026-09-15');
  assert.deepEqual([w.priced, w.earliestPriced], [true, '2026-09-15'], 'price history comes from the whole ledger, not the window');
  const p = aggregate(windowRows(rows(), '2026-10-01'), 'other');
  assert.equal(p.runs.length, 0);
});

test('aggregate folds model names by family: a background haiku row and a transcript claude-haiku row are one model', () => {
  const A = aggregate([U({ model: 'claude-haiku-5-5', agent: 'x' }), U({ model: 'haiku', agent: 'x', bg: true }), U({ model: 'claude-opus-5-5-low', agent: 'x' })]);
  assert.deepEqual(A.byAgentModel.map(r => [r.model, r.msgs]).sort(), [['claude-opus-5-5-low', 1], ['haiku', 2]]);
});

test('tables render text with every section; no 9router means USD n/a', () => {
  const t = renderText(tables(aggregate(windowRows(rows(), '2026-10-01')), [{ project: 'p', notes: 3, rules: 1, logs: 2, stubs: 0 }]));
  for (const s of ['curate runs = agents + orchestrator', 'curate USD = agents + orchestrator', '## Totals', '## Curate runs: outcomes and cost', '## Agent x model', '## Retrieval by surface', '## 9router by model', '## Bank snapshot', 'curate-extractor', '1 (<=$0.500)', '20%']) assert.ok(t.includes(s), s);
  const n = renderText(tables(aggregate(windowRows(rows().filter(r => r.k !== 'usd-day'), '2026-10-01'))));
  assert.ok(n.includes('No 9router db: USD n/a.') && n.includes('n/a'));
});

test('snapshot counts valid notes, rules, uncurated logs and stubs of the given bank', () => {
  const bank = tmp(), put = mkput(0);
  put(bank, 'knowledge/p/a.md', '---\nsummary: a\n---\nx\n');
  put(bank, 'knowledge/p/b.md', '---\ninvalid_at: 2026-10-01\n---\nx\n');
  put(bank, 'rules/p/r.md', 'x\n');
  put(bank, 'work/p/log/2026-10-30-0900-a.md', 'x\n');
  put(bank, 'work/p/log/2026-10-30-0901-stub-abcd1234.md', 'x\n');
  put(bank, 'work/p/log/2026-10-30-0902-done.md', '---\ncurated: 20261030-100000-p\n---\nx\n');
  assert.deepEqual(snapshot(bank), [{ project: 'p', notes: 1, rules: 1, logs: 1, stubs: 1 }]);
});

test('renderHtml escapes < in the embedded data and draws with textContent only', () => {
  const T = tables(aggregate([U({ model: '</script><img src=x onerror=alert(1)>' })]));
  const h = renderHtml({ [ALL]: T }, ['head']);
  assert.equal(h.includes('</script><img'), false);
  assert.ok(h.includes('\\u003c/script>'));
  assert.equal(/innerHTML|fetch\(|http/.test(h.replace(/<meta[^>]*>/, '')), false);
});

test('cost: renders from the ledger with --no-ingest; usage error exits 2; --html writes the file', async () => {
  const bank = tmp();
  appendGen(bank, { a: rows().filter(r => r.k !== 'none') }, 1);
  let o = '', e = '';
  const io = { bank, now: new Date(2026, 9, 31), out: s => { o += s; }, err: s => { e += s; } };
  assert.equal(await cost(['--no-ingest'], io), 0);
  assert.ok(o.includes('## Totals') && o.includes('bank cost 2026-10-02..2026-10-31'));
  assert.equal(await cost(['--bad'], io), 2);
  assert.ok(e.startsWith('usage: bank.mjs cost'));
  o = '';
  const f = join(tmp(), 'd.html');
  assert.equal(await cost(['--no-ingest', '--html', '--out', f], io), 0);
  assert.equal(o, f + '\n');
  assert.ok(readFileSync(f, 'utf8').startsWith('<!doctype html>'));
  o = '';
  assert.equal(await cost(['--no-ingest', '--json', '--project', 'p'], io), 0);
  assert.equal(JSON.parse(o).project, 'p');
  const fresh = tmp();
  o = '';
  assert.equal(await cost(['--no-ingest', '--html'], { ...io, bank: fresh }), 0, 'an empty bank still writes the dashboard');
  assert.ok(existsSync(join(fresh, '.cache', 'cost', 'dashboard.html')));
  appendGen(bank, { r: [{ k: 'usd-day', day: '2026-09-01', model: 'm', cost: 1, tokens: 1, requests: 1 }] }, 2);
  o = '';
  await cost(['--no-ingest', '--days', '3'], io);
  assert.ok(o.includes('9router priced from 2026-09-01'), 'the earliest priced day of the whole ledger');
});

test('bank.mjs cost --ingest ingests into the bank cache; --bg under BANK_BG is a no-op', () => {
  const home = tmp(), bank = tmp();
  const env = mkEnv(home, { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: home, COST_ROUTER_DB: join(home, 'none') });
  const r = runEnv(env, 'cost', '--ingest');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /cost: ingested 0 transcripts, 0 runs, 0 9router days/);
  assert.ok(existsSync(join(bank, '.cache', '.gitignore')));
  const b = runEnv({ ...env, BANK_BG: '1' }, 'cost', '--ingest', '--bg');
  assert.equal(b.status, 0);
  assert.equal(runEnv(env, 'cost', '--bg').status, 2);
});
