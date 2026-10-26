import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { collect, render, forkGuard, collectForks, renderForks } from './session-audit.mjs';

// Teardown: fixture dirs are removed after this file's run; they used to pile up in tmpdir.
const made = [];
const tdir = pre => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), pre))); made.push(d); return d; };
after(() => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });
const root = tdir('sa-');
const proj = path.join(root, '-x-proj'); fs.mkdirSync(proj, { recursive: true });
const big = path.join(root, 'big.txt'); fs.writeFileSync(big, 'x\n'.repeat(400));
const T = m => new Date(Date.UTC(2026, 9, 18, 12, m)).toISOString().replace('Z', '');
const ts = m => new Date(2026, 9, 18, 12, m).toISOString();
const asst = (id, m, u, content = [], model = 'claude-opus-5-5') => ({ timestamp: ts(m), message: { id, role: 'assistant', model, usage: u, content } });
const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const res = (id, text) => ({ timestamp: ts(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const U = (i, cw, cr, out) => ({ input_tokens: i, cache_creation_input_tokens: cw, cache_read_input_tokens: cr, output_tokens: out });
const w = (f, recs) => fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n'));

w(path.join(proj, 's1.jsonl'), [
  asst('m1', 0, U(10, 1000, 0, 5), [use('t1', 'Read', { file_path: big }), use('a1', 'Agent', { description: 'd' })]),
  asst('m1', 0, U(10, 1000, 0, 50), [use('t1', 'Read', { file_path: big }), use('a1', 'Agent', { description: 'd' })]),
  res('t1', 'y'.repeat(4000)),
  asst('m2', 1, U(10, 100, 2000, 20), [use('t2', 'Bash', { command: 'cd /x && rtk bypass grep -n foo' })]),
  res('t2', 'ok'),
  asst('m3', 30, U(10, 40000, 2000, 10), []),
  { timestamp: ts(31), subtype: 'compact_boundary', compactMetadata: { trigger: 'manual', preTokens: 90000 } },
  asst('m4', 32, U(10, 500, 0, 10), []),
]);
w(path.join(proj, 's2.jsonl'), [
  asst('n1', 0, U(5, 800, 0, 7), [use('t3', 'Read', { file_path: big })]),
  res('t3', 'z'),
  { timestamp: ts(2), type: 'system', compactMetadata: { trigger: 'auto', preTokens: 150000 } },
  asst('n2', 3, U(5, 0, 900, 7), []),
]);
const sd = path.join(proj, 's1', 'subagents'); fs.mkdirSync(sd, { recursive: true });
w(path.join(sd, 'agent-a.jsonl'), [asst('s1', 0, U(0, 0, 500, 9), [], 'gemini-3.8-flash')]);
fs.writeFileSync(path.join(sd, 'agent-a.meta.json'), JSON.stringify({ agentType: 'critic', description: 'rev', model: 'sonnet' }));

const R = collect({ root, since: '2026-10-18', until: '2026-10-18', routerDb: '/nonexistent' });

test('output tokens: max per message id', () => {
  const t = R.totals.main['claude-opus-5-5'];
  assert.equal(t.output, 50 + 20 + 10 + 10 + 7 + 7);
  assert.equal(t.turns, 6);
});
test('agent spawns deduped by tool_use id', () => assert.equal(R.waste.spawns, 1));
test('rtk bypass counted', () => assert.equal(R.waste.bypass, 1));
test('compactions manual vs auto', () => {
  assert.equal(R.compactions.manual, 1);
  assert.equal(R.compactions.auto, 1);
});
test('big Read without range flagged once per call id, re-read counted', () => {
  assert.equal(R.waste.readBig, 2);
  assert.equal(R.waste.dupReads, 0);
});
test('cache rebuild bucketed by gap', () => {
  assert.equal(R.rebuilds['5-60m'].n, 1);
  assert.equal(R.rebuilds['5-60m'].tokens, 40000);
});
test('subagent grouped by type, requested and actual model', () => {
  assert.equal(R.subagents.groups[0].key, 'critic | sonnet -> gemini-3.8-flash');
  assert.equal(R.totals.sub['gemini-3.8-flash'].cacheRead, 500);
});
test('growth: base share and sources attributed, no negative', () => {
  assert.ok(R.growth.baseTokenTurns > 0);
  assert.ok(R.growth.sources.every(s => s.pct >= 0));
  assert.ok(R.growth.sources.some(s => s.source.startsWith('assistant output')));
  assert.equal(R.cost, null);
  assert.match(render(R), /raw tokens only/);
});

// fork guard: a dead fork copy shares the first conversation record but stops earlier
// (the 40c6bbdd / c861dd71 trap, audit 2026-10-22 item 4). Fixtures only; never real transcripts.
const froot = tdir('saf-');
const fp = path.join(froot, '-x-fproj'); fs.mkdirSync(fp, { recursive: true });
const TF = m => new Date(Date.UTC(2026, 9, 21, 20, m)).toISOString(); // minute 113 rolls over to 21:53Z
const fmsg = (uuid, m, extra = {}) => ({ timestamp: TF(m), uuid, type: 'user', message: { role: 'user', content: 'hi' }, ...extra });
const fam = (id, m) => ({ timestamp: TF(m), uuid: id + '-u', type: 'assistant', message: { id, role: 'assistant', model: 'claude-opus-5-5', usage: U(10, 0, 0, 5), content: [] } });
w(path.join(fp, 'dead1111.jsonl'), [fmsg('u1', 0), fam('m1', 30)]); // stops at 20:30Z
w(path.join(fp, 'live2222.jsonl'), [ // same first record, forkedFrom the dead copy, continues to 21:53Z
  fmsg('u1', 0, { forkedFrom: { sessionId: 'dead1111', messageUuid: 'u1' } }), fam('m1', 30), fam('m2', 113)]);
w(path.join(fp, 'solo3333.jsonl'), [fmsg('u9', 0), fam('m3', 30)]); // unrelated session: never paired

test('forkGuard: detects the dead fork copy, picks the transcript that continues later', () => {
  const g = forkGuard([path.join(fp, 'dead1111.jsonl'), path.join(fp, 'live2222.jsonl'), path.join(fp, 'solo3333.jsonl')]);
  assert.equal(g.families.length, 1); // solo3333 has a different first record: no pair
  const f = g.families[0];
  assert.equal(f.key, 'u1');
  assert.equal(path.basename(f.pick.file), 'live2222.jsonl');
  assert.deepEqual(f.dead.map(d => path.basename(d.file)), ['dead1111.jsonl']);
  assert.equal(f.warn, '');
});

test('collect: dead fork copy skipped (shared prefix not counted twice), rendered as fork section', () => {
  const R2 = collect({ root: froot, since: '2026-10-21', until: '2026-10-21', routerDb: '/nonexistent' });
  assert.equal(R2.mainSessions, 2); // live2222 + solo3333; dead1111 dropped
  assert.equal(R2.totals.main['claude-opus-5-5'].turns, 3); // m1 once (live copy only) + m2 + m3
  assert.match(render(R2), /dead copies skipped: 1/);
  assert.match(render(R2), /skipped dead1111\.jsonl/);
});

// ambiguity: both copies continue to the same moment
const froot2 = tdir('saf-');
const fp2 = path.join(froot2, '-x-fp2'); fs.mkdirSync(fp2, { recursive: true });
const TG = m => new Date(Date.UTC(2026, 9, 21, 21, m)).toISOString();
const gmsg = (uuid, m) => ({ timestamp: TG(m), uuid, type: 'user', message: { role: 'user', content: 'x' } });
w(path.join(fp2, 'ambA.jsonl'), [gmsg('v1', 0), gmsg('v2', 30)]);
w(path.join(fp2, 'ambB.jsonl'), [gmsg('v1', 0), gmsg('v2', 30)]); // same last ts, same length
w(path.join(fp2, 'tieA.jsonl'), [gmsg('w1', 0), gmsg('w2', 30)]);
w(path.join(fp2, 'tieB.jsonl'), [gmsg('w1', 0), gmsg('w2', 30), gmsg('w2b', 30)]); // same last ts, longer
w(path.join(fp2, 'noid.jsonl'), [ // no uuid anywhere: adopted via forkedFrom into the parent family
  { timestamp: TG(50), type: 'user', message: { role: 'user', content: 'x' }, forkedFrom: { sessionId: 'tieA', messageUuid: 'w1' } }]);

test('forkGuard: ambiguity warns - same last timestamp and length means the pick is arbitrary', () => {
  const g = forkGuard([path.join(fp2, 'ambA.jsonl'), path.join(fp2, 'ambB.jsonl')]);
  assert.equal(g.families.length, 1);
  assert.match(g.families[0].warn, /identical last timestamp and length; pick is arbitrary/);
});

test('forkGuard: same last timestamp but longer history wins, with a warning left', () => {
  const g = forkGuard([path.join(fp2, 'tieA.jsonl'), path.join(fp2, 'tieB.jsonl')]);
  const f = g.families[0];
  assert.equal(path.basename(f.pick.file), 'tieB.jsonl');
  assert.match(f.warn, /same last timestamp; picked by record count/);
});

test('forkGuard: forkedFrom adopts a uuid-less copy into the parent family', () => {
  const g = forkGuard([path.join(fp2, 'tieA.jsonl'), path.join(fp2, 'noid.jsonl')]);
  assert.equal(g.families.length, 1);
  assert.equal(g.families[0].members.length, 2);
});

test('CLI --forks: dead id resolves to the live copy, live id confirmed, stand-alone id untouched', () => {
  const SCRIPT = fileURLToPath(new URL('./session-audit.mjs', import.meta.url));
  const run = args => spawnSync(process.execPath, [SCRIPT, '--forks', '--root', froot, ...args], { encoding: 'utf8' });
  const dead = run(['--session', 'dead1111']);
  assert.equal(dead.status, 0);
  assert.match(dead.stdout, /dead1111: dead fork copy - read live2222 instead \(continues to 2026-10-21T21:53:00Z\)/);
  assert.match(dead.stdout, /pick live2222\.jsonl/);
  const live = run(['--session', 'live2222']);
  assert.match(live.stdout, /live2222: live copy of family u1/);
  assert.doesNotMatch(live.stdout, /dead1111: dead/); // --session narrows the report, not the pairing
  const solo = run(['--session', 'solo3333']);
  assert.match(solo.stdout, /no fork pair involves solo3333/);
  const all = run([]);
  assert.match(all.stdout, /1 famil/);
  assert.match(all.stdout, /dead dead1111\.jsonl/);
  assert.doesNotMatch(all.stdout, /solo3333/);
});

test('collectForks/renderForks: direct use pairs families across a root', () => {
  const F = collectForks({ root: froot });
  assert.equal(F.families.length, 1);
  assert.match(renderForks(F, { root: froot }), /family u1 \(2 copies\)/);
});
