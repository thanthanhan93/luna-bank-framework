import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, utimesSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, put, g, runT as run, mkbank, LOG, stub, runDir, runId, prepBank, SCRIPT, putIn } from '../../testkit.mjs';
import { readStatus } from '../../entity/run-state.mjs';
import { extractSignals, stubNoise } from '../../entity/stub.mjs';
import { runFiles } from '../../entity/run.mjs';

test('prep: pairing, orphan, noise, curated and fresh skip, no git change', () => {
  const b = prepBank(), head = g(b, 'rev-parse', 'HEAD'), before = g(b, 'status', '--porcelain');
  const r = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^run \d{8}-\d{6}-p p: 3 units in 1 batches, 1 noise, dir /m);
  const d = runDir(b, 'p'), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [{ log: '2026-01-01-0100-a.md', stub: '2026-01-01-0101-stub-aaaa1111.md' }, { log: '2026-01-01-0200-b.md', stub: null }, { log: '2026-01-01-0300-c.md', stub: null }]);
  assert.deepEqual(u.noise, ['2026-01-01-0400-stub-dddd4444.md']);
  assert.equal(u.batch, null); assert.equal(u.budget, 40000); assert.equal(u.project, 'p');
  const pr = readFileSync(runFiles(d).prepPrompt(1), 'utf8');
  assert.match(pr, /=== UNIT 2026-01-01-0100-a\.md ===\n--- log 2026-01-01-0100-a\.md \(line-numbered\) ---\n6: Failures:\n7: Lessons:\n8: Facts:\n9: - a fact\n/);
  assert.doesNotMatch(pr, /--- stub|signals:/);
  assert.doesNotMatch(pr, /0500-done|0600-fresh|dddd4444/);
  assert.ok(Number.isFinite(u.started) && u.started <= Date.now()); assert.ok(!existsSync(join(d, 'baseline.txt')) && !existsSync(join(d, 'baseline-hash.json')));
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(g(b, 'status', '--porcelain'), before);
  assert.equal(g(b, 'status', '--porcelain', '-uall'), before);
});

test('prep: units.json records startCommit = bank HEAD', () => {
  const b = prepBank();
  const r = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.match(u.startCommit, /^[0-9a-f]{40}$/);
  assert.equal(u.startCommit, g(b, 'rev-parse', 'HEAD').trim());
});

test('prep: unit whose extract sections slice blank routes to noise (orphan stub, sectionless log)', () => {
  const b = mkbank(), L = 'work/p/log/';
  const S = '2026-01-01-0100-stub-nosig1234.md', A = '2026-01-01-0200-a.md';
  put(b, L + S, '# Log stub (SessionEnd): session left no log\n\nsession: nosig1234\ntranscript: /tmp/x.jsonl\nuser turns: 3\ntool uses: 2\nuser:\n- L1: hello\n');
  put(b, L + A, '---\nsession: sess-a9\n---\nDone:\n- stuff\nOpen:\n- next\n');
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units, []);
  assert.deepEqual(u.noise, [S, A]);
  assert.match(r.stdout, /0 units in 0 batches, 2 noise/);
});

test('prep: signal-less stub with files and item: lines is noise, its sliced text is empty', () => {
  const b = mkbank(), L = 'work/p/log/', S = '2026-01-01-0100-stub-files123.md';
  put(b, L + S, '# Log stub (SessionEnd): session left no log\n\nsession: files123\ntranscript: /tmp/x.jsonl\ncwd: /w\nbranch: b\nitem: t-item\nuser turns: 1\ntool uses: 0\nuser:\n- L1: hi\nfiles modified:\n- /r/a.ts t1 L3\nfiles read:\n- /r/b.ts\n\nCurator: triage\n');
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units, []); assert.deepEqual(u.noise, [S]);
});

test('prep: log whose sections are all `- none` routes to noise, not a batch', () => {
  const b = mkbank(), L = 'work/p/log/', A = '2026-01-01-0200-a.md';
  put(b, L + A, '---\nsession: sess-a9\n---\nDone:\n- stuff\nFailures:\n- none\nLessons:\n- None.\nFacts:\n- NONE\nOpen:\n- next\n');
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units, []);
  assert.deepEqual(u.noise, [A]);
  assert.match(r.stdout, /0 units in 0 batches, 1 noise/);
});

test('prep: log with one real fact line among `- none` sections stays a unit', () => {
  const b = mkbank(), L = 'work/p/log/', A = '2026-01-01-0200-a.md';
  put(b, L + A, '---\nsession: sess-a9\n---\nDone:\n- stuff\nFailures:\n- none\nLessons:\n- none\nFacts:\n- real fact (source: x:1)\nOpen:\n- none\n');
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [{ log: A, stub: null }]);
  assert.deepEqual(u.noise, []);
  assert.match(r.stdout, /1 units in 1 batches, 0 noise/);
});

test('prep: an orphan stub with signals is noise, sent to no extractor; a paired stub rides with its log and the unit text holds no stub block', () => {
  const b = mkbank(), L = 'work/p/log/', O = '2026-01-01-0100-stub-eeee5555.md', P = '2026-01-01-0300-stub-aaaa1111.md';
  put(b, L + O, stub('eeee5555', 1, 32) + 'signals:\n- deployed to staging\n');
  put(b, L + '2026-01-01-0200-a.md', LOG('sess-a1'));
  put(b, L + P, stub('sess-a1') + 'signals:\n- tool errors: 1\n');
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const d = runDir(b, 'p'), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [{ log: '2026-01-01-0200-a.md', stub: P }]);
  assert.deepEqual(u.noise, [O]);
  const text = readFileSync(runFiles(d).prepPrompt(1), 'utf8');
  assert.doesNotMatch(text, /--- stub|signals|deployed to staging|tool errors|eeee5555/);
  assert.match(text, /=== UNIT 2026-01-01-0200-a\.md ===\n--- log /);
});

test('prep: --batch splits, empty project prints nothing to curate, bad batch exits 2', () => {
  const b = prepBank();
  assert.match(run(b, 'curate', 'prep', '--project', 'p', '--batch', '2').stdout, /3 units in 2 batches/);
  assert.match(run(b, 'curate', 'prep', '--project', 'nope').stdout, /nothing to curate/);
  assert.equal(run(b, 'curate', 'prep', '--project', 'p', '--batch', '0').status, 2);
});

const A0 = '2026-01-01-0100-a.md', B0 = '2026-01-01-0200-b.md', C0 = '2026-01-01-0300-c.md';
/** @param {string} b mark every run of the bank failed, so a later prep takes its logs again */
const freeRuns = b => {
  const root = join(b, '.cache/curate');
  for (const x of readdirSync(root).filter(n => /^\d{8}-/.test(n))) putIn(join(root, x, 'status.json'), JSON.stringify({ state: 'failed', project: 'p', step: 'extract', at: Date.now() }));
};
/** @param {string} d @param {number} k */
const batchText = (d, k) => readFileSync(runFiles(d).prepPrompt(k), 'utf8');

test('prep --budget: packs units in time order, splits when the next unit would exceed the budget', () => {
  const b = prepBank();
  const r1 = run(b, 'curate', 'prep', '--project', 'p', '--budget', '1'); assert.equal(r1.status, 0, r1.stderr);
  assert.match(r1.stdout, /3 units in 3 batches/);
  const d1 = runDir(b, 'p'), len = [1, 2, 3].map(k => batchText(d1, k).length);
  freeRuns(b);
  const r = run(b, 'curate', 'prep', '--project', 'p', '--budget', String(len[0] + len[1])); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /3 units in 2 batches/);
  const d = runDir(b, 'p'), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.equal(u.budget, len[0] + len[1]); assert.equal(u.batch, null);
  const b1 = batchText(d, 1), b2 = batchText(d, 2);
  assert.match(b1, new RegExp(`=== UNIT ${A0}`)); assert.match(b1, new RegExp(`=== UNIT ${B0}`)); assert.doesNotMatch(b1, /0300-c/);
  assert.match(b2, new RegExp(`=== UNIT ${C0}`)); assert.doesNotMatch(b2, /0100-a|0200-b/);
});

test('prep --budget: a unit larger than the budget goes alone in its own batch', () => {
  const b = mkbank(), L = 'work/p/log/', big = 'x'.repeat(300);
  put(b, L + '2026-01-01-0100-a.md', LOG('sess-a1'));
  put(b, L + '2026-01-01-0200-b.md', LOG('sess-b2').replace('- a fact', `- ${big}`));
  put(b, L + '2026-01-01-0300-c.md', LOG('sess-c3'));
  const r = run(b, 'curate', 'prep', '--project', 'p', '--budget', '250'); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /3 units in 3 batches/);
  const d = runDir(b, 'p');
  assert.match(batchText(d, 1), /UNIT 2026-01-01-0100-a/);
  assert.match(batchText(d, 2), /UNIT 2026-01-01-0200-b/); assert.match(batchText(d, 2), /xxx/); assert.doesNotMatch(batchText(d, 2), /UNIT 2026-01-01-0[13]00/);
  assert.match(batchText(d, 3), /UNIT 2026-01-01-0300-c/);
});

test('prep --batch with --budget caps units per batch; bad --budget exits 2', () => {
  const b = prepBank();
  assert.match(run(b, 'curate', 'prep', '--project', 'p', '--batch', '1').stdout, /3 units in 3 batches/);
  assert.equal(JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8')).batch, 1);
  for (const v of ['0', 'x', '1.5']) {
    const r = run(b, 'curate', 'prep', '--project', 'p', '--budget', v);
    assert.equal(r.status, 2); assert.match(r.stderr, /--budget needs an integer >= 1/);
  }
});

test('prep --all: runs every project dir under work/ in name order, ignoring --project', () => {
  const b = prepBank(), L = 'work/q/log/';
  put(b, L + '2026-01-01-0100-q.md', LOG('sess-q1'));
  put(b, 'work/z/log/archive/2026-01-01-0100-done.md', `Done:\n`);
  put(b, 'work/stray.md', 'not a project dir\n');
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'more');
  const r = run(b, 'curate', 'prep', '--all', '--project', 'nope'); assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.trim().split('\n');
  assert.equal(out.length, 3, r.stdout);
  assert.match(out[0], /^run \S+ p: 3 units in 1 batches, 1 noise/);
  assert.match(out[1], /^run \S+ q: 1 units in 1 batches, 0 noise/);
  assert.equal(out[2], 'z: nothing to curate');
  assert.doesNotMatch(r.stdout, /nope|stray/);
});

test('prep: no --project and cwd outside a git repo exits 2 with a message naming --project and --all', () => {
  const b = prepBank(), r = run(b, 'curate', 'prep');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /bank: curate prep needs a project \(git repo or --project <name>\) or --all/);
  assert.equal(r.stdout, '');
  assert.equal(run(b, 'curate', 'prep', '--project', 'bad name').status, 2);
});

test('prep: closed log within tolerance skips the 2h wait, edited >5s after closed stays open', () => {
  const b = mkbank(), L = 'work/p/log/', mt = Math.floor(Date.now() / 1000) - 60, iso = (/** @type {number} */ d) => new Date((mt - d) * 1000).toISOString();
  const A = '2026-01-01-0001.md', B = '2026-01-01-0002.md';
  put(b, L + A, `---\nclosed: ${iso(2)}\n---\nDone:\nx\nFacts:\n- a\n`, 60);
  put(b, L + B, `---\nclosed: ${iso(10)}\n---\nDone:\nx\nFacts:\n- b\n`, 60);
  for (const f of [A, B]) utimesSync(join(b, L + f), mt, mt);
  const r = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [{ log: A, stub: null }]);
  assert.deepEqual(u.noise, []);
});

test('prep: all logs of a live session are held', () => {
  const b = mkbank(), home = tmp(), L = 'work/p/log/', sid = 'live1234-session';
  put(home, `.claude/sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: sid, cwd: '/w' }), 0);
  put(b, L + '2026-01-01-0100-a.md', LOG(sid), 3 * 3600);
  put(b, L + '2026-01-01-0200-b.md', LOG(sid), 3 * 3600);
  put(b, L + '2026-01-01-0300-stub-live1234.md', `session: ${sid}\ntranscript: /tmp/x.jsonl\nsignals:\n- work\n`, 3 * 3600);
  put(b, L + '2026-01-01-0400-other.md', LOG('other-session'), 3 * 3600);
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, HOME: home, MEMORY_BANK: b };
  delete env.CLAUDE_CONFIG_DIR;
  const r = spawnSync('node', [SCRIPT, 'curate', 'prep', '--project', 'p'], { env, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map((/** @type {{ log: string }} */ x) => x.log), ['2026-01-01-0400-other.md']);
  assert.deepEqual(u.noise, []);
});

test('prep: stub with closed skips the 2h wait', () => {
  const b = mkbank(), L = 'work/p/log/', mt = Math.floor(Date.now() / 1000) - 10 * 60;
  const body = `# Log stub (SessionEnd): session left no log\n\nsession: cls1234\ntranscript: /tmp/x.jsonl\ncwd: /tmp\nbranch: main\nuser turns: 1\ntool uses: 0\nuser:\n- L1: hi\nCurator: triage\n`;
  const S = '2026-01-01-0100-stub-cls1234.md', O = '2026-01-01-0200-stub-opn5678.md';
  put(b, L + S, `---\nclosed: ${new Date(mt * 1000).toISOString()}\n---\n${body}`, 10 * 60);
  put(b, L + O, body.replace('cls1234', 'opn5678'), 10 * 60);
  utimesSync(join(b, L + S), mt, mt);
  const r = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.noise, [S]);
  assert.deepEqual(u.units, []);
});

test('prep: ignores unknown flags like --units and runs normally', () => {
  const r = run(prepBank(), 'curate', 'prep', '--units', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /--units was removed/);
  assert.match(r.stdout, /^run \S+ p: 3 units in 1 batches, 1 noise/m);
});

test('prep --skip-session: matching old log and stub leave units; commit does not stamp them', () => {
  const SID = 'skipsess-1234-5678', L = 'work/p/log/', SL = '2026-01-01-0800-own.md', SS = '2026-01-01-0801-stub-skipsess.md';
  const b = prepBank(); put(b, L + SL, LOG(SID)); put(b, L + SS, stub(SID)); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'own');
  const r = run(b, 'curate', 'prep', '--project', 'p', '--skip-session', SID.slice(0, 8) + '-1234');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^skip session skipsess-1234: 2 files$/m);
  assert.match(r.stdout, /^run \S+ p: 3 units in 1 batches, 1 noise/m);
  const d = runDir(b, 'p'), id = runId(r.stdout), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.ok(!u.units.some((/** @type {{ log: string, stub: string | null }} */ x) => [SL, SS].includes(x.log) || [SL, SS].includes(/** @type {string} */ (x.stub))));
  assert.ok(u.units.some((/** @type {{ log: string }} */ x) => x.log === '2026-01-01-0200-b.md') && u.units.some((/** @type {{ log: string }} */ x) => x.log === '2026-01-01-0100-a.md'));
  assert.ok(!('files' in u));
  assert.doesNotMatch(readFileSync(runFiles(d).prepPrompt(1), 'utf8'), /skipsess/);
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-c.md';
  /** @param {string} log @param {Record<string, unknown>} [o] */
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', scope: 'p', section: 's', ...o });
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A, { line: 9, scope: 'ghost' })], [B]: [c(B, { line: 9, scope: 'ghost' })], [C]: [c(C, { line: 9, scope: 'ghost' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.equal(run(b, 'curate', 'verify', '--run', id).status, 0);
  setStatus(d, { state: 'ready', project: 'p', at: Date.now() });
  putIn(runFiles(d).apply, JSON.stringify({ applied: [], declined: [], vetoed: [] }));
  const cm = run(b, 'curate', 'commit', '--run', id); assert.equal(cm.status, 0, cm.stderr + cm.stdout);
  for (const f of [SL, SS]) assert.ok(existsSync(join(b, L, f)));
  assert.ok(!existsSync(join(b, L, B)));
  assert.ok(existsSync(join(b, L, 'archive', B)));
});

test('prep --skip-session: no match prints no skip line; sid8 of stub name matches; id shorter than 8 chars exits 2', () => {
  const b = prepBank();
  assert.doesNotMatch(run(b, 'curate', 'prep', '--project', 'p', '--skip-session', 'nomatch-0000').stdout, /skip session/);
  freeRuns(b);
  const r = run(b, 'curate', 'prep', '--project', 'p', '--skip-session', 'cccc3333-ffff');
  assert.match(r.stdout, /^skip session cccc3333-ffff: 1 files$/m); assert.match(r.stdout, /2 units/);
  assert.equal(run(b, 'curate', 'prep', '--project', 'p', '--skip-session', 'sess-b2').status, 2);
});

test('prep --skip-session: an own live log without a `session:` line is not skipped, only the stub is', () => {
  const SID = 'ownsess-1234-5678', L = 'work/p/log/', NS = '2026-01-01-0800-nosession.md', SS = '2026-01-01-0801-stub-ownsess-.md';
  const b = mkbank();
  put(b, L + NS, '---\nbranch: main\n---\nDone:\nx\nFacts:\n- own fact\n');
  put(b, L + SS, stub(SID) + 'signals:\n- own work\n');
  const r = run(b, 'curate', 'prep', '--project', 'p', '--skip-session', SID); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^skip session ownsess-1234-5678: 1 files$/m);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [{ log: NS, stub: null }]);
  assert.ok(!u.noise.includes(SS));
});

test('prep --latest: keeps the newest N units, older stay uncurated, bad value exits 2', () => {
  const b = prepBank();
  const r = run(b, 'curate', 'prep', '--project', 'p', '--latest', '2'); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /2 units in 1 batches, 1 noise/);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map((/** @type {{ log: string }} */ x) => x.log), ['2026-01-01-0200-b.md', '2026-01-01-0300-c.md']);
  assert.match(run(prepBank(), 'curate', 'prep', '--project', 'p', '--latest', '9').stdout, /3 units/);
  assert.equal(run(b, 'curate', 'prep', '--project', 'p', '--latest', 'x').status, 2);
});

test('prep --latest: 0 and negative values are refused, exit 2', () => {
  const b = prepBank();
  for (const v of ['0', '-1']) {
    const r = run(b, 'curate', 'prep', '--project', 'p', '--latest', v);
    assert.equal(r.status, 2); assert.match(r.stderr, /--latest needs an integer >= 1/);
  }
});

test('prep --latest: orphan stubs are noise, never counted toward the newest N', () => {
  const b = mkbank(), L = 'work/p/log/';
  put(b, L + '2026-01-01-0050-stub-eeee5555.md', stub('sess-e5') + 'signals:\n- old orphan work\n');
  put(b, L + '2026-01-01-0100-a.md', LOG('sess-a1'));
  put(b, L + '2026-01-01-0101-stub-aaaa1111.md', stub('sess-a1'));
  put(b, L + '2026-01-01-0200-b.md', LOG('sess-b2'));
  put(b, L + '2026-01-01-0300-stub-cccc3333.md', stub('sess-c3') + 'signals:\n- new orphan work\n');
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const r = run(b, 'curate', 'prep', '--project', 'p', '--latest', '1'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map((/** @type {{ log: string }} */ x) => x.log), ['2026-01-01-0200-b.md']);
  assert.deepEqual(u.noise, ['2026-01-01-0050-stub-eeee5555.md', '2026-01-01-0300-stub-cccc3333.md']);
});

test('prep --one-batch: keeps only the oldest units that fit one budget, later ones stay uncurated; without it the bank splits', () => {
  const b = prepBank();
  run(b, 'curate', 'prep', '--project', 'p', '--budget', '1');
  const len = [1, 2, 3].map(k => batchText(runDir(b, 'p'), k).length), budget = String(len[0] + len[1]);
  freeRuns(b);
  assert.match(run(b, 'curate', 'prep', '--project', 'p', '--budget', budget).stdout, /3 units in 2 batches/);
  freeRuns(b);
  const r = run(b, 'curate', 'prep', '--project', 'p', '--budget', budget, '--one-batch'); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^run \S+ p: 2 units in 1 batches, 1 noise/m);
  assert.match(r.stdout, /^left for a later run: 1 units$/m);
  const d = runDir(b, 'p'), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map((/** @type {{ log: string }} */ x) => x.log), [A0, B0]);
  assert.deepEqual(u.batches, [[0, 1]]);
  assert.ok(!existsSync(runFiles(d).prepPrompt(2))); assert.doesNotMatch(batchText(d, 1), /cccc3333/);
  assert.deepEqual(u.noise, ['2026-01-01-0400-stub-dddd4444.md']);
});

test('prep --one-batch: an oversize first unit alone makes the one batch', () => {
  const b = prepBank();
  const r = run(b, 'curate', 'prep', '--project', 'p', '--budget', '1', '--one-batch'); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 units in 1 batches/); assert.match(r.stdout, /^left for a later run: 2 units$/m);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map((/** @type {{ log: string }} */ x) => x.log), [A0]);
});

test('prep --one-batch --json: prints {run, dir, units, batches: 1} with kept counts only, no left line', () => {
  const b = prepBank();
  const r = run(b, 'curate', 'prep', '--project', 'p', '--budget', '1', '--one-batch', '--json'); assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual([j.units, j.batches, typeof j.run, typeof j.dir], [1, 1, 'string', 'string']);
  assert.doesNotMatch(r.stdout, /left for a later run/);
});

test('prep: an orphan old-format stub (no user turns counter) is noise, not a unit', () => {
  const b = mkbank(), L = 'work/p/log/';
  put(b, L + '2026-01-01-0300-stub-eeee5555.md', '# Log stub (SessionEnd): session left no log\n\nsession: sess-e5\ntranscript: /tmp/x.jsonl\nuser:\n- L1: hi\nsignals:\n- ran checks\n');
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.match(r.stdout, /0 units in 0 batches, 1 noise/);
});

test('signals: old-format and new-format stubs both read as signals, not noise', () => {
  const head = '# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: sess-f6\ntranscript: /tmp/x.jsonl\n';
  const oldS = head + 'signals:\n- repeated 3x: `git status`\n- classifier outage: 0\n- denials: 0\n- tool errors: 1\n  - No such tool available: ExitPlanMode\n- interrupts: 0\n- longest tool wait: 5s\n';
  const newS = head + 'signals:\n- tool errors: 1\n  - No such tool available: ExitPlanMode\n';
  for (const c of [oldS, newS]) {
    const s = extractSignals(c);
    assert.notEqual(s, ''); assert.match(s, /tool errors: 1/); assert.match(s, /No such tool available: ExitPlanMode/);
    assert.equal(stubNoise(c), false);
  }
});

test('unitText: slices the log to EXTRACT_SECTIONS, adds no stub block, handles inline log', async () => {
  const { unitText } = await import('../../infra/sections.mjs');
  const logWithAll = [
    '---',
    'session: sess-1',
    '---',
    'Done:',
    '- done task 1',
    'Failures:',
    '- failed step A',
    'Lessons:',
    '- learned thing B',
    'Facts:',
    '- fact C',
    'Open:',
    '- open item D',
  ].join('\n');
  const uPaired = { log: '2026-01-01-0100-log.md', stub: '2026-01-01-0101-stub.md' };
  const textPaired = unitText(uPaired, logWithAll);

  assert.match(textPaired, /^=== UNIT 2026-01-01-0100-log\.md ===\n/);
  assert.match(textPaired, /--- log 2026-01-01-0100-log\.md \(line-numbered\) ---\n/);
  assert.match(textPaired, /\n6: Failures:\n7: - failed step A\n8: Lessons:\n9: - learned thing B\n10: Facts:\n11: - fact C\n/);
  assert.doesNotMatch(textPaired, /--- stub|signals|ran tests|fixed bug/);

  assert.doesNotMatch(textPaired, /Done:/);
  assert.doesNotMatch(textPaired, /done task 1/);
  assert.doesNotMatch(textPaired, /Open:/);
  assert.doesNotMatch(textPaired, /open item D/);
  assert.doesNotMatch(textPaired, /session: sess-1/);
  assert.doesNotMatch(textPaired, /user turns:/);
  assert.doesNotMatch(textPaired, /user:/);
  assert.doesNotMatch(textPaired, /hello/);
  assert.doesNotMatch(textPaired, /bank writes:/);

  const inlineLog = [
    'Done: x',
    'Failures: none',
    'Lessons:',
    '- lesson 1',
  ].join('\n');
  const uInline = { log: '2026-01-01-0300-inline.md', stub: null };
  const textInline = unitText(uInline, inlineLog);
  assert.equal(
    textInline,
    '=== UNIT 2026-01-01-0300-inline.md ===\n' +
    '--- log 2026-01-01-0300-inline.md (line-numbered) ---\n' +
    '2: Failures: none\n' +
    '3: Lessons:\n' +
    '4: - lesson 1\n'
  );
  assert.doesNotMatch(textInline, /Done: x/);
});

/** @param {string} b */
const runsOf = b => existsSync(join(b, '.cache/curate')) ? readdirSync(join(b, '.cache/curate')).filter(x => /^\d{8}-/.test(x)) : [];
/** @param {string} d @param {Record<string, unknown>} s */
const setStatus = (d, s) => putIn(runFiles(d).status, JSON.stringify(s));

test('prep: units.json holds the run fields, status running with project and no manual', () => {
  const b = prepBank();
  const r = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  const d = runDir(b, 'p'), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8')), s = readStatus(d);
  assert.deepEqual(Object.keys(u), ['project', 'run', 'batch', 'budget', 'batches', 'units', 'noise', 'started', 'startCommit']);
  assert.equal(s.state, 'running'); assert.equal(s.project, 'p'); assert.ok(!('manual' in s));
});

test('prep --manual: status carries manual:true', () => {
  const b = prepBank();
  assert.equal(run(b, 'curate', 'prep', '--project', 'p', '--manual').status, 0);
  assert.equal(readStatus(runDir(b, 'p')).manual, true);
});

test('prep: logs held by a running run are excluded from a second prep', () => {
  const b = prepBank();
  assert.equal(run(b, 'curate', 'prep', '--project', 'p').status, 0);
  const r = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /p: nothing to curate/);
  assert.equal(runsOf(b).length, 1);
});

test('prep: a ready run holds its logs too; a failed run frees them', () => {
  const b = prepBank();
  run(b, 'curate', 'prep', '--project', 'p');
  const d = runDir(b, 'p');
  setStatus(d, { state: 'ready', project: 'p', at: Date.now() });
  assert.match(run(b, 'curate', 'prep', '--project', 'p').stdout, /nothing to curate/);
  assert.equal(runsOf(b).length, 1);
  setStatus(d, { state: 'failed', project: 'p', step: 'extract', at: Date.now() });
  assert.match(run(b, 'curate', 'prep', '--project', 'p').stdout, /^run \S+ p: 3 units/m);
  assert.equal(runsOf(b).length, 2);
});

test('prep: --skip-session still skips', () => {
  const b = prepBank();
  const r = run(b, 'curate', 'prep', '--project', 'p', '--skip-session', 'cccc3333');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /skip session cccc3333: 1 files/);
  assert.match(r.stdout, /2 units/);
});

test('prep --json: last stdout line is {run, dir, units, batches}', () => {
  const b = prepBank();
  const r = run(b, 'curate', 'prep', '--project', 'p', '--json'); assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout.trim().split('\n').at(-1));
  assert.deepEqual(Object.keys(j), ['run', 'dir', 'units', 'batches']);
  assert.equal(j.dir, runDir(b, 'p')); assert.equal(j.run, runId(r.stdout.replace(/^\{.*$/m, `run ${j.run} x`)));
  assert.equal(j.units, 3); assert.equal(j.batches, 1);
});

test('prep: nothing to curate writes no run and no status', () => {
  const b = mkbank();
  const r = run(b, 'curate', 'prep', '--project', 'p', '--json'); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /p: nothing to curate/);
  assert.equal(runsOf(b).length, 0);
});

test('prep pairs one stub with the first session log across batches; no batch text carries the stub', () => {
  const b = mkbank(), L = 'work/p/log/', A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', S = '2026-01-01-0300-stub-aaaa1111.md';
  put(b, L + A, '---\nsession: aaaa1111\n---\nFacts:\n- first\n');
  put(b, L + B, '---\nsession: aaaa1111\n---\nFacts:\n- second\n');
  put(b, L + S, stub('aaaa1111') + 'signals:\n- error\n');
  const r = run(b, 'curate', 'prep', '--project', 'p', '--batch', '1');
  assert.equal(r.status, 0, r.stderr);
  const d = runDir(b, 'p'), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [{ log: A, stub: S }, { log: B, stub: null }]);
  assert.deepEqual(u.noise, []);
  for (const k of [1, 2]) assert.doesNotMatch(readFileSync(runFiles(d).prepPrompt(k), 'utf8'), /signals:|--- stub/);
});

test('prep --skip-session given twice exits 2 and says so, never keeps only the last', () => {
  const b = prepBank();
  const r = run(b, 'curate', 'prep', '--project', 'p', '--skip-session', 'cccc3333-ffff', '--skip-session', 'aaaa1111-ffff');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--skip-session given more than once/);
});

test('a repeated single-value option exits 2 and names it, for every curate command', () => {
  const b = prepBank();
  const d = run(b, 'curate', 'drive', '--project', 'a', '--project', 'b');
  assert.equal(d.status, 2);
  assert.match(d.stderr, /--project given more than once/);
  const s = run(b, 'curate', 'status', 'nope', '--wait', '--wait');
  assert.equal(s.status, 2);
  assert.match(s.stderr, /--wait given more than once/);
  const a = run(b, 'curate', 'apply', '--run', 'nope', '--yes', '1', '--yes', '2');
  assert.equal(a.status, 2);
  assert.match(a.stderr, /--yes given more than once/);
});

test('prep: an unclosed log without session: settles at 2h idle even while another session of its project is live (R1)', () => {
  const b = mkbank(), home = tmp(), repo = join(tmp(), 'p'), L = 'work/p/log/';
  const A = '2026-01-01-0100-idle.md', B = '2026-01-01-0200-fresh.md';
  g(join(repo, '..'), 'init', '-q', 'p');
  const pidPath = `.claude/sessions/${process.pid}.json`;
  put(home, pidPath, JSON.stringify({ pid: process.pid, sessionId: 'live1234-aaaa', cwd: repo }), 0);
  put(b, L + A, '# idle\n\nFacts:\n- a fact\n', 3 * 3600);
  put(b, L + B, '# fresh\n\nFacts:\n- fresh fact\n', 30 * 60);
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, HOME: home, MEMORY_BANK: b };
  delete env.CLAUDE_CONFIG_DIR;
  const r = spawnSync('node', [SCRIPT, 'curate', 'prep', '--project', 'p'], { env, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map((/** @type {{ log: string }} */ x) => x.log), [A], 'idle >=2h sessionless log settles despite live project session; <2h stays open');
});

test('unitText: every numbered line the extractor sees is a line of the unit log, so a cited line is never out of range', async () => {
  const { unitText } = await import('../../infra/sections.mjs');
  const log = ['---', 'session: s1', '---', 'Done:', '- x', 'Lessons:', '- a', 'Facts:', '- b'].join('\n');
  const text = unitText({ log: '2026-01-01-0100-log.md', stub: '2026-01-01-0101-stub-abcd1234.md' }, log);
  const nums = [...text.matchAll(/^(\d+): /gm)].map(m => Number(m[1]));
  const logLines = log.split('\n').length;
  assert.ok(nums.length > 0, 'unit text carries numbered lines');
  assert.ok(nums.every(n => n >= 1 && n <= logLines), `numbered lines ${nums} must lie within the log's ${logLines} lines`);
  for (const n of nums) assert.ok(text.includes(`${n}: ${log.split('\n')[n - 1]}`), `line ${n} quotes the log's own line ${n}`);
});

test('prep: git rev-parse HEAD failure exits 1 after creating run dir without units.json, not an open run', () => {
  const b = tmp();
  g(b, 'init', '-q');
  put(b, 'work/p/log/2026-01-01-0100-a.md', LOG('sess-a1'));
  const r1 = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r1.status, 1);
  assert.match(r1.stderr, /git rev-parse/);
  const runs = runsOf(b);
  assert.equal(runs.length, 1);
  assert.equal(existsSync(join(b, '.cache/curate', runs[0], 'units.json')), false);

  g(b, 'add', '-A');
  g(b, 'commit', '-q', '-m', 'init');
  const r2 = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /1 units in 1 batches/);
});

test('prep: paired stub loaded bank skills (existing global or project, skill/read only) land on unit.loadedSkills', () => {
  const b = mkbank(), L = 'work/p/log/';
  put(b, 'skills/global/g-sk/SKILL.md', '---\nname: g-sk\ndescription: g\n---\nbody\n');
  put(b, 'skills/p/p-sk/SKILL.md', '---\nname: p-sk\ndescription: p\n---\nbody\n');
  put(b, 'skills/other/o-sk/SKILL.md', '---\nname: o-sk\ndescription: o\n---\nbody\n');
  put(b, 'skills/global/search-only/SKILL.md', '---\nname: search-only\ndescription: s\n---\nbody\n');
  put(b, L + '2026-01-01-0100-a.md', LOG('sess-a1'));
  put(b, L + '2026-01-01-0101-stub-aaaa1111.md', stub('sess-a1') + [
    'bank items used:',
    '- skills/global/g-sk: skill',
    '- skills/p/p-sk: read',
    '- skills/other/o-sk: skill',
    '- skills/global/missing-sk: skill',
    '- skills/global/search-only: search',
    '- rules/global/r1: injected',
    '',
  ].join('\n'));
  put(b, L + '2026-01-01-0200-b.md', LOG('sess-b2'));
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const r = run(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [
    { log: '2026-01-01-0100-a.md', stub: '2026-01-01-0101-stub-aaaa1111.md', loadedSkills: ['skills/global/g-sk/SKILL.md', 'skills/p/p-sk/SKILL.md'] },
    { log: '2026-01-01-0200-b.md', stub: null },
  ]);
});

const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;

test('prep session-end gate: live pid idle >2h keeps log; dead pid curates at once; no-pid falls back to 2h', () => {
  const b = mkbank(), home = tmp(), L = 'work/p/log/';
  const dead = deadPid();
  const prepIn = () => {
    /** @type {NodeJS.ProcessEnv} */
    const env = { ...process.env, HOME: home, MEMORY_BANK: b };
    delete env.CLAUDE_CONFIG_DIR;
    return spawnSync(process.execPath, [SCRIPT, 'curate', 'prep', '--project', 'p'], { env, cwd: tmp(), encoding: 'utf8' });
  };
  put(home, `.claude/sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: 'sess-live-claude', cwd: '/w' }), 0);
  put(b, L + '2026-01-01-0100-live-claude.md', LOG('sess-live-claude'), 3 * 3600);
  put(b, `.cache/opencode-sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: 'ses_live_oc', cwd: '/w' }), 0);
  put(b, L + '2026-01-01-0200-live-oc.md', LOG('ses_live_oc'), 3 * 3600);
  put(home, `.claude/sessions/${dead}.json`, JSON.stringify({ pid: dead, sessionId: 'sess-dead-claude', cwd: '/w' }), 0);
  put(b, L + '2026-01-01-0300-dead-claude.md', LOG('sess-dead-claude'), 10);
  put(b, `.cache/opencode-sessions/${dead}.json`, JSON.stringify({ pid: dead, sessionId: 'ses_dead_oc', cwd: '/w' }), 0);
  put(b, L + '2026-01-01-0400-dead-oc.md', LOG('ses_dead_oc'), 10);
  put(b, L + '2026-01-01-0500-nopid-90m.md', LOG('sess-nopid-90m'), 90 * 60);
  put(b, L + '2026-01-01-0600-nopid-3h.md', LOG('sess-nopid-3h'), 3 * 3600);
  const r = prepIn();
  assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map((/** @type {{ log: string }} */ x) => x.log), [
    '2026-01-01-0300-dead-claude.md',
    '2026-01-01-0400-dead-oc.md',
    '2026-01-01-0600-nopid-3h.md',
  ]);
});

test('prep session-end gate: sessionless log under 2h old is not taken', () => {
  const b = mkbank(), home = tmp(), L = 'work/p/log/';
  put(b, L + '2026-01-01-0100-sessionless-30m.md', '# recent\n\nFacts:\n- a fact\n', 30 * 60);
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, HOME: home, MEMORY_BANK: b };
  delete env.CLAUDE_CONFIG_DIR;
  const r = spawnSync(process.execPath, [SCRIPT, 'curate', 'prep', '--project', 'p'], { env, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /p: nothing to curate/);
  assert.equal(runsOf(b).length, 0);
});
