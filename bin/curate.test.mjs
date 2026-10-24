import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, utimesSync, readdirSync, rmSync, statSync, chmodSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { isCuratedText } from './frontmatter.mjs';
import { setFm, setClosedFrontmatter } from './bank.mjs';
import { validateBatch, pairUnits, parseStatus, unitText, unitHash, companionProblems, outcomeLines, validateReport } from './curate.mjs';

const SCRIPT = new URL('./bank.mjs', import.meta.url).pathname;
const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'curate-t-')));
const put = (root, rel, s, age = 2 * 3600) => { const f = join(root, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); const t = Date.now() / 1000 - age; utimesSync(f, t, t); };
const g = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' });
const run = (bank, ...a) => spawnSync('node', [SCRIPT, ...a], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
const mkbank = () => { const b = tmp(); g(b, 'init', '-q'); g(b, 'commit', '-q', '--allow-empty', '-m', 'i'); return b; };
const LOG = (extra = '') => `---\nsession: ${extra}\n---\nDone:\nx\nFailures:\nLessons:\nFacts:\n- a fact\nOpen:\n`;
const stub = (sid, turns = 3, tools = 2) => `# Log stub (SessionEnd): session left no log\n\nsession: ${sid}\ntranscript: /tmp/missing-${sid}.jsonl\ncwd: /tmp\nbranch: main\nuser turns: ${turns}\ntool uses: ${tools}\nuser:\n- L1: hello\nCurator: triage\n`;
const runDir = (bank, proj) => { const d = join(bank, '.cache/curate'), r = readdirSync(d).find(x => x.endsWith(`-${proj}`)); return join(d, r); };
const runId = out => out.match(/^run (\S+) /m)[1];

function prepBank() {
  const b = mkbank(), L = 'work/p/log/';
  put(b, L + '2026-01-01-0100-a.md', LOG('sess-a1'));
  put(b, L + '2026-01-01-0101-stub-aaaa1111.md', stub('sess-a1'));
  put(b, L + '2026-01-01-0200-b.md', LOG('sess-b2'));
  put(b, L + '2026-01-01-0300-stub-cccc3333.md', stub('sess-c3'));                // orphan stub, real work
  put(b, L + '2026-01-01-0400-stub-dddd4444.md', stub('sess-d4', 1, 0));          // noise
  put(b, L + '2026-01-01-0500-done.md', `---\ncurated: 20260101-000000-p\n---\nDone:\n`);
  put(b, L + '2026-01-01-0600-fresh.md', LOG('sess-f6'), 60);                      // fresh: skipped
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  return b;
}

test('prep --units: pairing, orphan, noise, curated and fresh skip, no git change', () => {
  const b = prepBank(), head = g(b, 'rev-parse', 'HEAD'), before = g(b, 'status', '--porcelain'), beforeZ = g(b, 'status', '--porcelain', '-z', '-uall');
  const r = run(b, 'curate', 'prep', '--units', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^run \d{8}-\d{6}-p p: 3 units in 1 batches, 1 noise, dir /m);
  const d = runDir(b, 'p'), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [{ log: '2026-01-01-0100-a.md', stub: '2026-01-01-0101-stub-aaaa1111.md' }, { log: '2026-01-01-0200-b.md', stub: null }, { log: '2026-01-01-0300-stub-cccc3333.md', stub: null, orphan: true }]);
  assert.deepEqual(u.noise, ['2026-01-01-0400-stub-dddd4444.md']);
  assert.equal(u.batch, 3); assert.equal(u.project, 'p');
  const pr = readFileSync(join(d, 'batch-1.prompt.md'), 'utf8');
  assert.match(pr, /=== UNIT 2026-01-01-0100-a\.md ===\n--- log 2026-01-01-0100-a\.md \(line-numbered\) ---\n1: ---\n2: session: sess-a1/);
  assert.match(pr, /--- stub 2026-01-01-0101-stub-aaaa1111\.md \(line-numbered\) ---\n1: # Log stub/);
  assert.match(pr, /\n3: session: sess-a1\n/);
  assert.doesNotMatch(pr, /0500-done|0600-fresh|dddd4444/);
  assert.equal(readFileSync(join(d, 'baseline.txt'), 'utf8'), beforeZ);
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(g(b, 'status', '--porcelain'), before);
  assert.equal(g(b, 'status', '--porcelain', '-uall'), before);
});

test('prep --units: --batch splits, empty project prints nothing to curate, bad batch exits 2', () => {
  const b = prepBank();
  assert.match(run(b, 'curate', 'prep', '--units', '--project', 'p', '--batch', '2').stdout, /3 units in 2 batches/);
  assert.match(run(b, 'curate', 'prep', '--units', '--project', 'nope').stdout, /nothing to curate/);
  assert.equal(run(b, 'curate', 'prep', '--units', '--project', 'p', '--batch', '0').status, 2);
});

test('legacy prep skips curated files; plain prep without --units unchanged', () => {
  const b = prepBank(); const r = run(b, 'curate', 'prep', '--dry', '--project', 'p');
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /0500-done/); assert.match(r.stdout, /read 2026-01-01-0100-a\.md/);
});

test('pure helpers: pairUnits, parseStatus, unitText', () => {
  const p = pairUnits([{ f: 'l1', session: 's1' }, { f: 'l2', session: '' }], [{ f: 's-1', session: 's1' }, { f: 's-2', session: 's9' }]);
  assert.deepEqual(p, { units: [{ log: 'l1', stub: 's-1' }, { log: 'l2', stub: null }], orphans: ['s-2'] });
  assert.deepEqual(parseStatus(' M a/b.md\0?? c.md\0R  y.md\0x\0?? knowledge/p/ghi-chú \"q\".md\0').map(x => x.path), ['a/b.md', 'c.md', 'y.md', 'knowledge/p/ghi-chú "q".md']);
  assert.equal(parseStatus('R  y.md\0x\0?? c.md\0')[0].line, 'R  y.md');
  assert.equal(unitText({ log: 'l', stub: null }, 'a\nb', ''), '=== UNIT l ===\n--- log l (line-numbered) ---\n1: a\n2: b\n');
  assert.equal(unitText({ log: 'l', stub: 's' }, 'a', 'x\ny'), '=== UNIT l ===\n--- log l (line-numbered) ---\n1: a\n--- stub s (line-numbered) ---\n1: x\n2: y\n');
});

// ---- validate ----
const okId = id => /^[a-z0-9][a-z0-9-]*$/.test(id);
const U = [{ log: 'l1.md', lines: 10 }];
const cand = (o = {}) => ({ line: 3, claim: 'c', label: 'fact', target: 'p/slug', match: 'new', reason: 'r', ...o });
const val = (obj, has = () => true) => validateBatch(obj, U, 'p', has, okId).errors;

test('validateBatch: each error class', () => {
  assert.deepEqual(val({ 'l1.md': [cand()] }), []);
  assert.match(val({})[0], /l1\.md: no key or empty/);
  assert.match(val({ 'l1.md': [] })[0], /no key or empty/);
  assert.match(val({ 'l1.md': [cand()], 'x.md': [cand()] })[0], /x\.md: key is not a unit/);
  assert.match(val({ 'l1.md': [cand({ label: 'nope' })] })[0], /label 'nope'/);
  for (const line of [0, 11, 1.5, '3', null]) assert.match(val({ 'l1.md': [cand({ line })] })[0], /line .* not an integer in 1\.\.10/);
  assert.match(val({ 'l1.md': [cand({ claim: ' ' })] })[0], /empty claim/);
  assert.match(val({ 'l1.md': [cand({ label: 'drop', target: null, match: null, reason: '' })] })[0], /drop without reason/);
  assert.match(val({ 'l1.md': [cand({ label: 'drop', target: 'p/x', match: null })] })[0], /null target and match/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'drop', target: null, match: null, reason: undefined })] }), ['l1.md: #1: drop without reason']);
  for (const t of ['p/Bad', 'slug', 'p/a/b', null]) assert.match(val({ 'l1.md': [cand({ target: t })] })[0], /fact target/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', target: 'global/Bad' })] })[0], /lesson target/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'lesson', target: 'global/ok-rule' })] }), []);
  assert.match(val({ 'l1.md': [cand({ label: 'todo', target: 'p/x' })] })[0], /todo target/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'todo', target: 'item-1' })] }), []);
  assert.match(val({ 'l1.md': [cand({ match: 'existing' })] }, () => false)[0], /knowledge\/p\/slug\.md is missing/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', target: 'p/r', match: 'existing' })] }, () => false)[0], /rules\/p\/r\.md is missing/);
  assert.match(val({ 'l1.md': [cand({ label: 'todo', target: 'it', match: 'existing' })] }, () => false)[0], /work\/p\/backlog\/it\.md is missing/);
});

test('validateBatch: other-project targets (D4): accepted when project dir exists, else unknown-project drop', () => {
  const run1 = (c, has) => validateBatch({ 'l1.md': [c] }, U, 'p', has, okId);
  let r = run1(cand({ target: 'other/x' }), rel => rel === 'knowledge/other');
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].target, 'other/x');
  r = run1(cand({ label: 'lesson', target: 'other/y' }), rel => rel === 'work/other');
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].label, 'lesson'); assert.equal(r.cands[0].target, 'other/y');
  r = run1(cand({ target: 'ghost/x' }), () => false);
  assert.deepEqual(r.errors, []); assert.equal(r.cands.length, 1);
  assert.deepEqual([r.cands[0].label, r.cands[0].reason, r.cands[0].target, r.cands[0].match, r.cands[0].log], ['drop', 'unknown-project:ghost', null, null, 'l1.md']);
  assert.match(run1(cand({ target: 'other/x', match: 'existing' }), rel => rel === 'knowledge/other').errors[0], /knowledge\/other\/x\.md is missing/);
  assert.deepEqual(run1(cand({ target: 'other/x', match: 'existing' }), () => true).errors, []);
  assert.match(run1(cand({ target: 'Other/x' }), () => true).errors[0], /fact target/);
});

test('validateBatch: own project with non-slug chars (My_Repo, foo.js) accepted', () => {
  for (const [proj, target] of [['My_Repo', 'My_Repo/some-slug'], ['foo.js', 'foo.js/x']]) {
    const r = validateBatch({ 'l1.md': [cand({ target })] }, U, proj, () => false, okId);
    assert.deepEqual(r.errors, []); assert.equal(r.cands.length, 1); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].target, target);
  }
  assert.equal(validateBatch({ 'l1.md': [cand({ target: 'fooxjs/x' })] }, U, 'foo.js', () => false, okId).cands[0].reason, 'unknown-project:fooxjs'); // '.' is escaped
});

test('validateReport: path with . or .. segment rejected', () => {
  const rep = path => ({ slug: 'a', status: 'new', path, summary: 's', src: ['l1.md'] });
  for (const p of ['knowledge/../x.md', 'knowledge/./x.md']) assert.deepEqual(validateReport(rep(p)), [`path '${p}' must be knowledge/<scope>/<slug>.md`]);
  for (const p of ['knowledge/My_Repo/a.md', 'knowledge/foo.js/a.md']) assert.deepEqual(validateReport(rep(p)), []);
});

test('validateBatch: stub-attributed candidates (log = unit stub) checked against stub length', () => {
  const UP = [{ log: 'l1.md', lines: 5, stub: 's1.md', stubLines: 12 }];
  const v = c => validateBatch({ 'l1.md': [c] }, UP, 'p', () => true, okId);
  let r = v(cand({ log: 's1.md', line: 9 }));
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].log, 's1.md');
  assert.match(v(cand({ log: 's1.md', line: 13 })).errors[0], /line 13 not an integer in 1\.\.12/);
  assert.match(v(cand({ line: 9 })).errors[0], /line 9 not an integer in 1\.\.5/);
  r = v(cand({ log: 'l1.md', line: 5 })); assert.deepEqual(r.errors, []); assert.equal(r.cands[0].log, 'l1.md');
  assert.equal(v(cand({ line: 2 })).cands[0].log, 'l1.md');
  assert.match(v(cand({ log: 'other.md', line: 2 })).errors[0], /log 'other\.md' is not this unit's log or stub/);
  assert.match(validateBatch({ 'l1.md': [cand({ log: 's1.md', line: 2 })] }, U, 'p', () => true, okId).errors[0], /log 's1\.md' is not this unit's log or stub/);
});

test('outcomeLines: stub-attributed todo and drop land in the unit outcome line', () => {
  const R = { units: [{ log: 'l1.md', stub: 's1.md' }, { log: 'l2.md', stub: null }], noise: [] };
  const out = outcomeLines(R, [], [{ log: 's1.md', target: 'item-x' }], [{ log: 's1.md', reason: 'why' }], []);
  assert.deepEqual(out, ['- l1.md -> todo:item-x, dropped:why', '- l2.md -> none']);
});

test('outcomeLines: stub-attributed report and rule decision land in the unit outcome line', () => {
  const R = { units: [{ log: 'l1.md', stub: 's1.md' }, { log: 'l2.md', stub: null }], noise: [] };
  const out = outcomeLines(R, [{ src: ['s1.md'], status: 'new', slug: 'p/note-one' }], [], [], [{ src: 's1.md', path: 'rules/x/r.md', outcome: 'added' }]);
  assert.equal(out[0], '- l1.md -> knowledge:p/note-one, rules:r.md(added)');
  assert.equal(out[1], '- l2.md -> none');
});

function validateSetup() {
  const b = prepBank(); const r = run(b, 'curate', 'prep', '--units', '--project', 'p', '--batch', '2');
  assert.equal(r.status, 0, r.stderr);
  const id = runId(r.stdout), d = runDir(b, 'p'), lines = f => readFileSync(join(b, 'work/p/log', f), 'utf8').split('\n').length;
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  const c = (log, o) => ({ log, line: 2, claim: 'claim', label: 'fact', target: 'p/note-one', match: 'new', reason: 'why', ...o });
  return { b, id, d, A, B, C, c, lines };
}

test('validate: candidate with log = the unit stub is accepted and keeps the stub log', () => {
  const { b, id, d, A, B, C, c } = validateSetup(), S = '2026-01-01-0101-stub-aaaa1111.md';
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(S, { line: 5 })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  const r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'facts/p--note-one.json'), 'utf8')).candidates.map(x => x.log), [A, S, B, C]);
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(S, { line: 99 })], [B]: [c(B, { log: S })] }));
  const r2 = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r2.status, 1); assert.match(r2.stdout, /line 99 not an integer in 1\.\./); assert.match(r2.stdout, new RegExp(`${B}: #1: log '${S}' is not this unit's log or stub`));
});

test('validate: failures per batch with failed line, success writes grouped files', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: missing batch-1\.json/); assert.match(r.stdout, /^failed: 1,2$/m);
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(A, { label: 'todo', target: 'item-x' })], [B]: [c(B, { label: 'drop', target: null, match: null, reason: 'in-repo: x' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { label: 'lesson', target: 'global/rule-a' }), c(C, { target: 'p/note-one' }), c(C, { target: 'global/note-two' })] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /validated 2 batches: 3 facts in 2 targets, 1 lessons, 1 todos, 1 drops/);
  assert.equal(JSON.parse(readFileSync(join(d, 'facts/p--note-one.json'), 'utf8')).candidates.length, 2);
  assert.ok(existsSync(join(d, 'facts/global--note-two.json')));
  for (const f of ['lessons', 'todos', 'drops']) assert.ok(existsSync(join(d, `${f}.json`)));
  writeFileSync(join(d, 'batch-2.json'), '{bad');
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { line: 999 })], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: .*a\.md: #1: line 999/); assert.match(r.stdout, /batch-2: invalid JSON/); assert.match(r.stdout, /^failed: 1,2$/m);
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id); assert.equal(r.status, 0);
  assert.equal(run(b, 'curate', 'validate', '--run', 'nope').status, 2);
});

test('validate: re-validate clears stale fact files (#11)', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { target: 'p/first' })], [B]: [c(B, { label: 'drop', target: null, match: null, reason: 'r' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { target: 'p/first' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(existsSync(join(d, 'facts/p--first.json')));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { target: 'p/second' })], [B]: [c(B, { label: 'drop', target: null, match: null, reason: 'r' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { target: 'p/second' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(existsSync(join(d, 'facts/p--second.json')));
  assert.ok(!existsSync(join(d, 'facts/p--first.json')));
});

// ---- curated: marker handling in bank.mjs ----
test('logs() count and recent skip curated; check lint skips curated logs; stubRun drops curated on changed signals', () => {
  const b = mkbank(), repo = join(tmp(), 'cur'); mkdirSync(repo); g(repo, 'init', '-q'); g(repo, 'commit', '-q', '--allow-empty', '-m', 'i');
  put(b, 'work/cur/log/2026-10-20-0900-new.md', 'x\n', 60); put(b, 'work/cur/log/2026-10-20-0901-old.md', '---\ncurated: r1\n---\nx\n', 60);
  put(b, 'work/cur/log/2026-10-20-0902-stub-abcd1234.md', '---\ncurated: r1\n---\n# stub\n', 60);
  const o = spawnSync('node', [SCRIPT, 'context', 'rules'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(o, /1 session logs not curated \(oldest 2026-10-20\)(?!, \d+ stubs)/);
  const ck = spawnSync('node', [SCRIPT, 'check'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(ck, /warn: work\/cur\/log\/2026-10-20-0900-new\.md headings/); assert.doesNotMatch(ck, /0901-old/);
  const rc = spawnSync('node', [SCRIPT, 'recent', '--days', '30'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(rc, /old {2}\[curated\]/); assert.match(rc, /curated: run r1/); assert.match(rc, /new {2}\[uncurated\]/);
  // stubRun: rewrite with changed signals drops the marker (new content to curate; unchanged case in its own test)
  const tr = join(tmp(), 't.jsonl'), line = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'text', text: 'hello there' }] } }) + '\n';
  const use = i => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id: `u${i}`, name: 'Bash', input: { command: 'git status' } }] } });
  writeFileSync(tr, line + [1, 2, 3].map(use).join('\n') + '\n'); // 3 repeated commands = a signal, so the existing stub is rewritten
  const hook = { session_id: 'abcd1234-ffff', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  const st = () => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, input: JSON.stringify(hook), encoding: 'utf8' });
  st();
  const f = join(b, 'work/cur/log/2026-10-20-0902-stub-abcd1234.md');
  assert.match(readFileSync(f, 'utf8'), /^---\n[\s\S]*---\n# Log stub[\s\S]*repeated 3x/); assert.doesNotMatch(readFileSync(f, 'utf8'), /curated:/);
});

// ---- stage / commit / restore ----
const KN = (s = 'a note') => `---\nsource: src/a.ts\ncreated: 2026-01-01\nsummary: ${s}\n---\nbody\n`;
const rep = (d, name, o) => { mkdirSync(join(d, 'writer'), { recursive: true }); writeFileSync(join(d, 'writer', `${name}.json`), JSON.stringify([{ slug: 'p/note-one', status: 'new', path: 'knowledge/p/note-one.md', summary: 'adds note one', src: ['2026-01-01-0100-a.md'], ...o }])); };
test('prep --units --skip-session: matching old log and stub leave units and files; commit does not stamp them', () => {
  const SID = 'skipsess-1234-5678', L = 'work/p/log/', SL = '2026-01-01-0800-own.md', SS = '2026-01-01-0801-stub-skipsess.md';
  const b = prepBank(); put(b, L + SL, LOG(SID)); put(b, L + SS, stub(SID)); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'own');
  const r = run(b, 'curate', 'prep', '--units', '--project', 'p', '--skip-session', SID.slice(0, 8) + '-1234');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^skip session skipsess-1234: 2 files$/m);
  assert.match(r.stdout, /^run \S+ p: 3 units in 1 batches, 1 noise/m);
  const d = runDir(b, 'p'), id = runId(r.stdout), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.ok(!u.units.some(x => [SL, SS].includes(x.log) || [SL, SS].includes(x.stub)));
  assert.deepEqual(Object.keys(u.files).filter(f => [SL, SS].includes(f)), []);
  assert.ok(u.units.some(x => x.log === '2026-01-01-0200-b.md') && '2026-01-01-0100-a.md' in u.files);
  assert.doesNotMatch(readFileSync(join(d, 'batch-1.prompt.md'), 'utf8'), /skipsess/);
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'drop', target: null, match: null, reason: 'in-repo: x', ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B)], [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.equal(run(b, 'curate', 'stage', '--run', id).status, 0);
  const cm = run(b, 'curate', 'commit', '--run', id); assert.equal(cm.status, 0, cm.stderr + cm.stdout);
  for (const f of [SL, SS]) assert.doesNotMatch(readFileSync(join(b, L, f), 'utf8'), /^curated:/m);
  assert.match(readFileSync(join(b, L, B), 'utf8'), /^curated:/m);
});

test('prep --units --skip-session: no match prints no skip line; sid8 of stub name matches; id shorter than 8 chars exits 2', () => {
  const b = prepBank();
  assert.doesNotMatch(run(b, 'curate', 'prep', '--units', '--project', 'p', '--skip-session', 'nomatch-0000').stdout, /skip session/);
  const r = run(b, 'curate', 'prep', '--units', '--project', 'p', '--skip-session', 'cccc3333-ffff');
  assert.match(r.stdout, /^skip session cccc3333-ffff: 1 files$/m); assert.match(r.stdout, /2 units/);
  assert.equal(run(b, 'curate', 'prep', '--units', '--project', 'p', '--skip-session', 'sess-b2').status, 2);
});

function flow(pre = () => {}) { // prep + valid batch (fact new, todo new, drop) -> validated run; pre(b) runs before prep (baseline state)
  const b = prepBank(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  pre(b);
  const r = run(b, 'curate', 'prep', '--units', '--project', 'p'), id = runId(r.stdout), d = runDir(b, 'p');
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', target: 'p/note-one', match: 'new', reason: 'why', ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(A, { label: 'todo', target: 'item-x', claim: 'do the thing' })], [B]: [c(B, { label: 'drop', target: null, match: null, reason: 'in-repo: x' })], [C]: [c(C, { label: 'todo', target: 'item-x', claim: 'do the thing' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  return { b, id, d, A, B, C };
}
const RULE = '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n';
const inHead = (b) => g(b, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
const stage = (b, id) => run(b, 'curate', 'stage', '--run', id), commitC = (b, id) => run(b, 'curate', 'commit', '--run', id);

test('commit: logs stamped `curated: <run> <12hex>`, stubs plain run id; unitHash ignores the two-token stamp', () => {
  const { b, id, d, A, B } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0); assert.equal(commitC(b, id).status, 0);
  const rd = f => readFileSync(join(b, 'work/p/log', f), 'utf8');
  for (const f of [A, B]) { const t = rd(f); assert.match(t, new RegExp(`^curated: ${id} [0-9a-f]{12}$`, 'm')); assert.equal(t.match(/^curated: \S+ (\S+)$/m)[1], unitHash(t).slice(0, 12)); assert.equal(unitHash(t), unitHash(t.replace(/^curated:.*\n/m, ''))); }
  for (const f of ['2026-01-01-0101-stub-aaaa1111.md', '2026-01-01-0400-stub-dddd4444.md']) assert.match(rd(f), new RegExp(`^curated: ${id}$`, 'm'));
});

test('commit: logs whose frontmatter setFm normalises (trailing spaces, blank line before ---, empty block) are curated after commit', () => {
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', body = 'Done:\nx\nFailures:\nLessons:\nFacts:\n- a fact\nOpen:\n';
  const { b, id, d } = flow(b => { put(b, 'work/p/log/' + A, `---\nsession: sess-a1   \n\n---\n${body}`); put(b, 'work/p/log/' + B, `---\n---\n${body}`); });
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0); const r = commitC(b, id); assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const f of [A, B]) { const t = readFileSync(join(b, 'work/p/log', f), 'utf8'); assert.match(t, new RegExp(`^curated: ${id} [0-9a-f]{12}$`, 'm')); assert.ok(isCuratedText(t), f); }
});

test('curated log edited after commit is uncurated again (prep --units, nudge count); unchanged and legacy stamps stay curated', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0); assert.equal(commitC(b, id).status, 0);
  const f = join(b, 'work/p/log/2026-01-01-0200-b.md'), L = 'work/p/log/';
  put(b, L + '2026-01-01-0700-legacy.md', `---\ncurated: 20260101-000000-p\n---\nDone:\nx\n`); // legacy stamp, no hash
  const nudge = () => { const repo = join(tmp(), 'p'); mkdirSync(repo); g(repo, 'init', '-q'); return spawnSync('node', [SCRIPT, 'context', 'rules'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout; };
  assert.match(nudge(), /^1 session logs not curated/m); // only the fresh log; unchanged + legacy stay curated
  assert.match(run(b, 'curate', 'prep', '--units', '--project', 'p').stdout, /nothing to curate/);
  const t = readFileSync(f, 'utf8'); writeFileSync(f, t + 'Later:\n- more\n'); const old = Date.now() / 1000 - 2 * 3600; utimesSync(f, old, old);
  assert.match(nudge(), /^2 session logs not curated/m); // fresh + the edited log
  const r = run(b, 'curate', 'prep', '--units', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(b, '.cache/curate', runId(r.stdout), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map(x => x.log), ['2026-01-01-0200-b.md']); assert.doesNotMatch(JSON.stringify(u), /legacy|0100-a/);
});

test('stage/commit: file outside knowledge/rules/run paths is ignored: stage exit 0, never staged or committed', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  put(b, 'state.md', 'oops\n', 0);
  const r = stage(b, id); assert.equal(r.status, 0, r.stdout + r.stderr); assert.doesNotMatch(r.stdout, /nothing staged|allow-list/);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
  assert.equal(commitC(b, id).status, 0); assert.ok(!inHead(b).includes('state.md')); assert.match(g(b, 'status', '--porcelain'), /\?\? state\.md/);
});

test('stage/commit: unapproved rules path and other-project knowledge are committed as session-written (curator owns knowledge/ and rules/)', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {}); put(b, 'rules/p/r.md', RULE, 0);
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/q/other.md', KN(), 0);
  assert.equal(stage(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['rules/p/r.md', 'knowledge/q/other.md']) { assert.ok(inHead(b).includes(f), f); assert.match(g(b, 'log', '-1', '--format=%b'), new RegExp(`^session-written ${f.replace(/[./]/g, '\\$&')}$`, 'm')); }
});

test('stage: false receipts both directions; unreported knowledge file no longer halts', () => {
  const { b, id, d } = flow();
  rep(d, 'w1', {}); // claims new, nothing on disk
  let r = stage(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: new p\/note-one but knowledge\/p\/note-one\.md has no change/);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
  put(b, 'knowledge/p/note-one.md', KN(), 0); put(b, 'knowledge/p/sneaky.md', KN(), 0);
  r = stage(b, id); assert.equal(r.status, 0, r.stdout); assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(d, 'staged.json'), 'utf8'))).sort(), ['knowledge/p/note-one.md']);
  rep(d, 'w1', { status: 'dup' }); // dup but path changed
  assert.match(stage(b, id).stdout, /false receipt: dup/);
});

const repArr = (d, name, a) => { mkdirSync(join(d, 'writer'), { recursive: true }); writeFileSync(join(d, 'writer', `${name}.json`), JSON.stringify(a)); };
const INV = { slug: 'p/old', status: 'invalidated', path: 'knowledge/p/old.md', summary: 'old fact invalid', src: ['2026-01-01-0100-a.md'] };
const NEW1 = { slug: 'p/note-one', status: 'new', path: 'knowledge/p/note-one.md', summary: 'adds note one', src: ['2026-01-01-0100-a.md'] };
const RT = { slug: 'p/note-one', status: 'dup', path: null, summary: 'retarget: p/other better home', src: ['2026-01-01-0100-a.md'] };

test('stage: invalidated report without companion fails; with companion in same file passes', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/old.md', KN(), 0);
  repArr(d, 'w1', [INV]);
  let r = stage(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /invalidated p\/old has no companion report/); assert.match(r.stdout, /nothing staged/);
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  repArr(d, 'w1', [INV, NEW1]); r = stage(b, id); assert.equal(r.status, 0, r.stdout);
  repArr(d, 'w1', [INV, { ...NEW1, path: INV.path }]); // same path is not a companion
  assert.match(stage(b, id).stdout, /invalidated p\/old has no companion report/);
});

test('stage: retarget without report for target note fails; with it passes', () => {
  const { b, id, d } = flow();
  repArr(d, 'w1', [RT]);
  let r = stage(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /retarget p\/note-one -> p\/other has no report for knowledge\/p\/other\.md/); assert.match(r.stdout, /nothing staged/);
  put(b, 'knowledge/p/other.md', KN(), 0);
  repArr(d, 'w1', [RT]); repArr(d, 'w2', [{ ...NEW1, slug: 'p/other', path: 'knowledge/p/other.md' }]);
  r = stage(b, id); assert.equal(r.status, 0, r.stdout);
});

test('stage: invalidated companion must be in the same file', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/old.md', KN(), 0); put(b, 'knowledge/p/note-one.md', KN(), 0);
  repArr(d, 'w1', [INV]); repArr(d, 'w2', [NEW1]); // sibling writer, same src, other file
  let r = stage(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /invalidated p\/old has no companion report/);
  put(b, 'knowledge/p/old2.md', KN(), 0);
  repArr(d, 'w1', [INV]); repArr(d, 'w2', [{ ...INV, slug: 'p/old2', path: 'knowledge/p/old2.md' }]); // two invalidated, other files, same src
  r = stage(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /invalidated p\/old has no companion report/); assert.match(r.stdout, /invalidated p\/old2 has no companion report/);
});

test('stage: retarget token tolerates trailing punctuation, must be scope/slug', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/b.md', KN(), 0);
  repArr(d, 'w1', [{ ...RT, summary: 'retarget: p/b.' }]); repArr(d, 'w2', [{ ...NEW1, slug: 'p/b', path: 'knowledge/p/b.md' }]);
  let r = stage(b, id); assert.equal(r.status, 0, r.stdout);
  repArr(d, 'w1', [{ ...RT, summary: 'retarget: b' }]);
  r = stage(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /retarget p\/note-one: target 'b' must be <scope>\/<slug>/);
});

test('companionProblems: pure checks (arg: one array of reports per writer file)', () => {
  assert.deepEqual(companionProblems([[INV, NEW1]]), []);
  assert.deepEqual(companionProblems([[INV, { ...NEW1, status: 'already-in-bank', path: null }]]), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV, { ...NEW1, path: INV.path }]]), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV, { slug: 'p/x', status: 'dup', path: null, summary: 's', src: ['a.md'] }]]), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV, { ...INV, slug: 'p/old2', path: 'knowledge/p/old2.md' }]]).length, 2); // invalidated is not a companion
  assert.deepEqual(companionProblems([[INV], [NEW1]]), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV], [{ ...INV, slug: 'p/x', path: 'knowledge/p/x.md' }]]).length, 2);
  assert.deepEqual(companionProblems([[INV, { ...NEW1, src: ['other.md'] }]]), []); // same-file companion needs no shared src
  assert.deepEqual(companionProblems([[RT]]), ['retarget p/note-one -> p/other has no report for knowledge/p/other.md']);
  assert.deepEqual(companionProblems([[RT], [{ ...NEW1, path: 'knowledge/p/other.md' }]]), []);
  assert.deepEqual(companionProblems([[{ ...RT, summary: 'retarget: p/other.' }], [{ ...NEW1, path: 'knowledge/p/other.md' }]]), []);
  assert.deepEqual(companionProblems([[{ ...RT, summary: 'retarget: other' }]]), ["retarget p/note-one: target 'other' must be <scope>/<slug>"]);
  assert.deepEqual(companionProblems([[{ ...RT, summary: 'retarget:' }]]), ["retarget p/note-one: target '' must be <scope>/<slug>"]);
  assert.deepEqual(companionProblems([[null, 3]]), []);
});

test('companionProblems: retarget report does not satisfy itself', () => {
  const self = { status: 'dup', path: 'knowledge/p/t.md', summary: 'retarget: p/t', slug: 't', src: ['l.md'] };
  assert.deepEqual(companionProblems([[self]]), ['retarget t -> p/t has no report for knowledge/p/t.md']);
  assert.deepEqual(companionProblems([[self], [{ ...NEW1, path: 'knowledge/p/t.md' }]]), []);
});

test('companionProblems: non-writing companion must name an existing note', () => {
  const dup = { slug: 'p/x', status: 'dup', path: 'knowledge/p/x.md', summary: 's', src: ['a.md'] };
  assert.deepEqual(companionProblems([[INV, dup]], () => false), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV, dup]], () => true), []);
  assert.deepEqual(companionProblems([[INV, { ...dup, status: 'new' }]], () => false), []); // WRITES status: stage's false-receipt check covers it
});

test('stage: bad report schema, writer report validation', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  rep(d, 'w1', { status: 'weird' }); assert.match(stage(b, id).stdout, /status 'weird' not in new\|updated\|invalidated\|dup\|already-in-bank/);
  rep(d, 'w1', { src: [] }); assert.match(stage(b, id).stdout, /src must be a non-empty array/);
  rep(d, 'w1', { path: 'knowledge/p/a/b.md' }); assert.match(stage(b, id).stdout, /path .* must be knowledge/);
});

test('stage: success writes summary and staged.json hashes, index untouched, backlog idempotent', () => {
  const { b, id, d, A, B, C } = flow();
  put(b, 'unrelated.txt', 'dirty\n', 0); // dirty before prep? no: created after prep, so rerun prep for a baseline
  const r0 = run(b, 'curate', 'prep', '--units', '--project', 'p'); // second run, baseline now has unrelated.txt
  const d2 = join(b, '.cache/curate', runId(r0.stdout));
  assert.match(readFileSync(join(d2, 'baseline.txt'), 'utf8'), /\?\? unrelated\.txt/);
  writeFileSync(join(d2, 'batch-1.json'), readFileSync(join(d, 'batch-1.json')));
  const id2 = runId(r0.stdout); assert.equal(run(b, 'curate', 'validate', '--run', id2).status, 0);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d2, 'w1', { src: [A] });
  const r = stage(b, id2);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^new p\/note-one: adds note one \(src: 2026-01-01-0100-a\.md\)$/m);
  assert.match(r.stdout, /^todo item-x: do the thing \(src: 2026-01-01-0100-a\.md\)$/m);
  assert.match(r.stdout, /^todo item-x: do the thing \(src: 2026-01-01-0300-stub-cccc3333\.md\)$/m);
  assert.equal(readFileSync(join(d2, 'summary.txt'), 'utf8').trim().split('\n').length, 3);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), ''); // stage no longer touches the index
  assert.match(r.stdout, /^staged 1 paths$/m);
  assert.deepEqual(JSON.parse(readFileSync(join(d2, 'staged.json'), 'utf8')), { 'knowledge/p/note-one.md': g(b, 'hash-object', 'knowledge/p/note-one.md').trim() });
  const item = readFileSync(join(b, 'work/p/backlog/item-x.md'), 'utf8');
  assert.equal((item.match(/- \[ \] do the thing/g) || []).length, 2); assert.match(item, /^Todo:\n- \[ \]/m);
  assert.equal(stage(b, id2).status, 0); // idempotent
  assert.equal(readFileSync(join(b, 'work/p/backlog/item-x.md'), 'utf8'), item);
  assert.doesNotMatch(g(b, 'diff', '--cached', '--name-only'), /unrelated/);
  // (baseline-dirty path touched by the run: covered by 'writer updating a baseline-dirty note')
  writeFileSync(join(b, 'unrelated.txt'), 'dirty\n');
  assert.equal(stage(b, id2).status, 0);
});

test('commit: non-.md files under knowledge/ are not owned (secret scan covers .md only): not committed, left untracked', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/creds.json', `{"k":"${'AKIA' + 'X'.repeat(16)}"}\n`, 0); put(b, 'knowledge/p/.a.md.swp', 'junk\n', 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md'));
  assert.match(r.stdout, /^warn: not committed \(non-\.md\): knowledge\/p\/creds\.json$/m);
  for (const f of ['knowledge/p/creds.json', 'knowledge/p/.a.md.swp']) { assert.ok(!inHead(b).includes(f), f); assert.ok(g(b, 'status', '--porcelain', '-uall').includes(`?? ${f}`), f); }
});

test('commit: AD note (staged then deleted, never in HEAD) is skipped; run paths still commit', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/ad.md', KN(), 0); g(b, 'add', 'knowledge/p/ad.md'); rmSync(join(b, 'knowledge/p/ad.md'));
  assert.match(g(b, 'status', '--porcelain'), /^AD knowledge\/p\/ad\.md$/m);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md')); assert.ok(!inHead(b).includes('knowledge/p/ad.md'));
});

test('commit: todo target created by stage then moved away (backlog done) before commit: skipped, exit 0', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0);
  const old = join(b, 'work/p/backlog/item-x.md'); assert.ok(existsSync(old));
  mkdirSync(join(b, 'work/p/backlog/done'), { recursive: true }); renameSync(old, join(b, 'work/p/backlog/done/item-x.md'));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md')); assert.ok(!inHead(b).includes('work/p/backlog/item-x.md'));
});

test('commit: marks curated, one commit, body has summary, OUTCOME lines and run:', () => {
  const { b, id, d, A, B, C } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0);
  const n0 = +g(b, 'rev-list', '--count', 'HEAD');
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(+g(b, 'rev-list', '--count', 'HEAD'), n0 + 1);
  assert.match(g(b, 'log', '-1', '--format=%s'), /^curate: p: 1 knowledge, 0 rules, 2 todo, 5 logs$/m);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /^new p\/note-one: adds note one \(src: /m);
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> knowledge:p/note-one, todo:item-x$`, 'm'));
  assert.match(body, new RegExp(`^- ${B.replace(/\./g, '\\.')} -> dropped:in-repo: x$`, 'm'));
  assert.match(body, /^- 2026-01-01-0400-stub-dddd4444\.md -> noise$/m);
  assert.match(body, new RegExp(`^run: ${id}$`, 'm'));
  const changed = g(b, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  for (const f of [A, B, C, '2026-01-01-0101-stub-aaaa1111.md', '2026-01-01-0400-stub-dddd4444.md']) { assert.ok(changed.includes(`work/p/log/${f}`), f); assert.match(readFileSync(join(b, 'work/p/log', f), 'utf8'), new RegExp(`^curated: ${id}( [0-9a-f]{12})?$`, 'm')); }
  assert.ok(changed.includes('knowledge/p/note-one.md')); assert.ok(!changed.some(x => x.includes('fresh')));
  assert.equal(g(b, 'status', '--porcelain'), ''); assert.doesNotMatch(readFileSync(join(b, 'work/p/log/2026-01-01-0600-fresh.md'), 'utf8'), /curated:/);
  assert.equal(commitC(b, id).status, 1); // already committed
  const rc = run(b, 'curate', 'prep', '--units', '--project', 'p'); assert.match(rc.stdout, /nothing to curate/);
});

test('commit D4: unknown-project candidate is dropped, run goes on, body has dropped:unknown-project:<p>', () => {
  const { b, id, d, A } = flow(), c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', target: 'p/note-one', match: 'new', reason: 'why', ...o });
  const batch = JSON.parse(readFileSync(join(d, 'batch-1.json'), 'utf8'));
  batch[A].push(c(A, { target: 'ghost/x' }));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify(batch));
  const v = run(b, 'curate', 'validate', '--run', id); assert.equal(v.status, 0, v.stdout);
  assert.match(v.stdout, /2 drops/);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(g(b, 'log', '-1', '--format=%b'), /^- 2026-01-01-0100-a\.md -> .*dropped:unknown-project:ghost$/m);
});

test('commit: rules decisions staged, declined recorded; check error in a file the run did not write is a warning, file committed', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  put(b, 'rules/p/ok.md', '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n', 0);
  writeFileSync(join(d, 'decisions.json'), JSON.stringify({ rules: [{ path: 'rules/p/ok.md', outcome: 'approved', src: '2026-01-01-0100-a.md' }, { path: 'rules/p/no.md', outcome: 'declined', src: '2026-01-01-0200-b.md' }] }));
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/unrelated-bad.md', 'no frontmatter\n', 0); // appears after stage: not a run path, so the check only warns (D2) and the file is committed
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /warn: knowledge\/p\/unrelated-bad\.md: missing frontmatter/); assert.ok(inHead(b).includes('knowledge/p/unrelated-bad.md'));
  assert.match(g(b, 'log', '-1', '--format=%s'), /1 knowledge, 1 rules, 2 todo, 5 logs/);
  assert.match(g(b, 'log', '-1', '--format=%b'), /^rules rules\/p\/no\.md: declined \(src: 2026-01-01-0200-b\.md\)$/m);
  assert.ok(g(b, 'show', '--name-only', '--format=', 'HEAD').includes('rules/p/ok.md'));
});

test('commit: bad frontmatter in a run path (writer-reported note) halts, nothing committed; bad elsewhere (committed earlier) is a warning', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', 'no frontmatter\n', 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0);
  const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
  assert.equal(r.status, 1); assert.match(r.stdout, /knowledge\/p\/note-one\.md: missing frontmatter/); assert.match(r.stderr, /halted by check/);
  assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.ok(!existsSync(join(d, 'committed.txt')));
  assert.doesNotMatch(readFileSync(join(b, 'work/p/log/2026-01-01-0100-a.md'), 'utf8'), /curated:/);
  // fix the staged file, add a bad note of another project already committed earlier
  const b2 = flow(); put(b2.b, 'knowledge/z/bad.md', 'x\n', 0); g(b2.b, 'add', '-A'); g(b2.b, 'commit', '-q', '-m', 'bad elsewhere');
  put(b2.b, 'knowledge/p/note-one.md', KN(), 0); rep(b2.d, 'w1', {});
  assert.equal(stage(b2.b, b2.id).status, 0);
  const r2 = commitC(b2.b, b2.id); assert.equal(r2.status, 0, r2.stdout); assert.match(r2.stdout, /warn: knowledge\/z\/bad\.md: missing frontmatter/);
});

test('commit: failed commit keeps paths staged before the run, unstages the rest', () => {
  const { b, id, d, A } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/pre.md', KN(), 0); g(b, 'add', 'knowledge/p/pre.md'); // staged by a parallel session before the run
  const hook = join(b, '.git/hooks/pre-commit'); mkdirSync(join(b, '.git/hooks'), { recursive: true }); writeFileSync(hook, '#!/bin/sh\nexit 1\n'); chmodSync(hook, 0o755);
  const r = commitC(b, id); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(g(b, 'diff', '--cached', '--name-only').trim().split('\n'), ['knowledge/p/pre.md']); // pre-staged stays, unit files and note-one do not
  assert.ok(!existsSync(join(d, 'committed.txt')));
});

test('commit: git failure restores unit files (text, mtime), unstages every run path; rerun succeeds', () => {
  const { b, id, d, A, B, C } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(stage(b, id).status, 0);
  const units = [A, B, C, '2026-01-01-0101-stub-aaaa1111.md', '2026-01-01-0400-stub-dddd4444.md'].map(f => `work/p/log/${f}`);
  const before = units.map(f => readFileSync(join(b, f), 'utf8')), mt0 = units.map(f => statSync(join(b, f)).mtimeMs), n0 = +g(b, 'rev-list', '--count', 'HEAD'), hook = join(b, '.git/hooks/pre-commit');
  mkdirSync(join(b, '.git/hooks'), { recursive: true }); writeFileSync(hook, '#!/bin/sh\nexit 1\n'); chmodSync(hook, 0o755);
  const r = commitC(b, id); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /curate commit: git commit failed: .*; unit files restored, rerun curate commit/);
  assert.deepEqual(units.map(f => readFileSync(join(b, f), 'utf8')), before);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), ''); // no path of this run stays staged (note, logs, backlog)
  units.forEach((f, i) => assert.ok(Math.abs(statSync(join(b, f)).mtimeMs - mt0[i]) <= 1, `mtime ${f}`)); // fresh prep must not skip them as fresh
  assert.ok(!existsSync(join(d, 'committed.txt'))); assert.equal(+g(b, 'rev-list', '--count', 'HEAD'), n0);
  rmSync(hook);
  const r2 = commitC(b, id); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(+g(b, 'rev-list', '--count', 'HEAD'), n0 + 1);
  const changed = g(b, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  for (const f of units) { assert.ok(changed.includes(f), f); assert.match(readFileSync(join(b, f), 'utf8'), new RegExp(`^curated: ${id}( [0-9a-f]{12})?$`, 'm')); }
});

test('unitHash: stamped text hashes like the unstamped original (frontmatter, stub without frontmatter, CRLF)', () => {
  const stamp = (body, fm = '') => `---\n${fm}curated: r\n---\n${body}`; // literal setFm output
  const log = LOG('s1'), crlf = '---\r\nsession: s1\r\n---\r\nDone:\r\nx\r\n';
  assert.equal(unitHash(log), unitHash(stamp('Done:\nx\nFailures:\nLessons:\nFacts:\n- a fact\nOpen:\n', 'session: s1\n')));
  assert.equal(unitHash(stub('s2')), unitHash(stamp(stub('s2'))));
  assert.equal(unitHash(crlf), unitHash(stamp('Done:\r\nx\r\n', 'session: s1\n')));
  assert.notEqual(unitHash(log), unitHash(log + 'edit'));
  assert.equal(unitHash('---\ncustom: $& and $\'\n---\nbody\n'), unitHash(stamp('body\n', "custom: $& and $'\n")));
});

test('unitHash: closing the session after the curated: stamp keeps the log curated; a body edit does not', () => {
  const log = LOG('s1'), stamped = setFm(log, { curated: `r ${unitHash(log).slice(0, 12)}` });
  assert.ok(isCuratedText(stamped));
  const closed = setClosedFrontmatter(stamped, '2026-10-24T10:00:00.000Z', { session: 'abc12345-0000-4000-8000-000000000000', cwd: '/x' });
  assert.match(closed, /^closed: /m);
  assert.ok(isCuratedText(closed));
  assert.ok(!isCuratedText(closed + 'edit'));
});

test('restore: dry by default; --apply strips curated and sets mtime from closed:; never stages', () => {
  const b = mkbank(), f = 'work/p/log/2026-01-01-0100-x.md', closed = '2026-01-01T01:00:00.000Z';
  put(b, f, `---\nclosed: ${closed}\ncurated: r1\n---\nDone:\n`); put(b, 'work/p/log/2026-01-01-0101-stub-aaaa1111.md', stub('s1'));
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'snap');
  g(b, 'rm', '-q', f, 'work/p/log/2026-01-01-0101-stub-aaaa1111.md'); g(b, 'commit', '-q', '-m', 'del');
  const c = g(b, 'rev-parse', '--short', 'HEAD').trim(), head = g(b, 'rev-parse', 'HEAD');
  let r = run(b, 'curate', 'restore', c);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, new RegExp(`restore ${f} from ${c}`)); assert.match(r.stdout, /total 2 \(dry run/);
  assert.equal(existsSync(join(b, f)), false);
  r = run(b, 'curate', 'restore', '--since', '2000-01-01', '--project', 'p', '--apply');
  assert.match(r.stdout, /total 2 restored/);
  const t = readFileSync(join(b, f), 'utf8'); assert.doesNotMatch(t, /curated:/); assert.match(t, /closed: 2026-01-01T01:00:00/);
  assert.equal(Math.round(statSync(join(b, f)).mtimeMs), Date.parse(closed));
  assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
  assert.match(run(b, 'curate', 'restore', '--since', '2000-01-01', '--project', 'other').stdout, /total 0/);
  assert.match(run(b, 'curate', 'restore', '--since', '2000-01-01').stdout, /total 0/); // present on disk now
  assert.equal(run(b, 'curate', 'restore').status, 2);
});

// ---- review fixes ----
const ready = () => { const x = flow(); put(x.b, 'knowledge/p/note-one.md', KN(), 0); rep(x.d, 'w1', {}); return x; };
const LF = f => `work/p/log/${f}`;

test('unit log deleted during the run: stage and commit exit 1, nothing staged/committed', () => {
  const { b, id, A } = ready();
  rmSync(join(b, LF(A))); g(b, 'add', '-A', LF(A)); g(b, 'reset', '-q');
  let r = stage(b, id); assert.equal(r.status, 1); assert.match(r.stdout, new RegExp(`unit file missing: ${LF(A).replace(/\./g, '\\.')}`)); assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
  const y = ready(); assert.equal(stage(y.b, y.id).status, 0);
  rmSync(join(y.b, LF(y.B))); const head = g(y.b, 'rev-parse', 'HEAD');
  r = commitC(y.b, y.id); assert.equal(r.status, 1); assert.match(r.stderr, /unit file missing/); assert.equal(g(y.b, 'rev-parse', 'HEAD'), head);
});

test('unit log edited during the run: stage and commit exit 1; curated: line itself is ignored', () => {
  const { b, id, A, B } = ready();
  writeFileSync(join(b, LF(A)), readFileSync(join(b, LF(A)), 'utf8') + 'edited\n');
  let r = stage(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /unit file edited during run: work\/p\/log\/2026-01-01-0100-a\.md/);
  const y = ready(); assert.equal(stage(y.b, y.id).status, 0);
  writeFileSync(join(y.b, LF(y.B)), readFileSync(join(y.b, LF(y.B)), 'utf8') + 'edited\n');
  r = commitC(y.b, y.id); assert.equal(r.status, 1); assert.match(r.stderr, /unit file edited during run/); assert.equal(g(y.b, 'status', '--porcelain').includes('curated'), false);
  const z = ready(); assert.equal(stage(z.b, z.id).status, 0); assert.equal(commitC(z.b, z.id).status, 0); // commit adds curated: and still passes
});

test('baseline-dirty path outside knowledge/rules/run paths: changed or deleted -> stage and commit exit 0, never committed', () => {
  for (const mode of ['edit', 'delete']) {
    const b = prepBank(); put(b, 'unrelated.txt', 'dirty\n', 0);
    const r0 = run(b, 'curate', 'prep', '--units', '--project', 'p'), id = runId(r0.stdout), d = join(b, '.cache/curate', id), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
    const dr = l => [{ log: l, line: 2, claim: 'c', label: 'drop', target: null, match: null, reason: 'why' }];
    writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: dr(A), [B]: dr(B), [C]: dr(C) })); assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
    if (mode === 'edit') writeFileSync(join(b, 'unrelated.txt'), 'changed\n'); else rmSync(join(b, 'unrelated.txt'));
    const r = stage(b, id); assert.equal(r.status, 0, mode + r.stdout); assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
    const c = commitC(b, id); assert.equal(c.status, 0, mode + c.stdout + c.stderr); assert.ok(!inHead(b).includes('unrelated.txt'), mode);
  }
});

test('writer editing a backlog item that is not a todo target: stage and commit exit 0, item never committed', () => {
  const { b, id } = ready();
  put(b, 'work/p/backlog/other.md', '---\nstatus: open\n---\nx\n', 0);
  const r = stage(b, id); assert.equal(r.status, 0, r.stdout); assert.ok(!(`work/p/backlog/other.md` in JSON.parse(readFileSync(join(runDir(b, 'p'), 'staged.json'), 'utf8'))));
  const c = commitC(b, id); assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.ok(!inHead(b).includes('work/p/backlog/other.md')); assert.ok(inHead(b).includes('work/p/backlog/item-x.md')); assert.match(g(b, 'status', '--porcelain', '-uall'), /\?\? work\/p\/backlog\/other\.md/);
});

test('commit: secret in a unit log stamped by this run halts', () => {
  const b = mkbank(), L = 'work/p/log/';
  put(b, L + '2026-01-01-0100-a.md', LOG('sess-a1') + 'key AKIAABCDEFGHIJKLMNOP\n'); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const id = runId(run(b, 'curate', 'prep', '--units', '--project', 'p').stdout), d = join(b, '.cache/curate', id), A = '2026-01-01-0100-a.md';
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [{ log: A, line: 2, claim: 'c', label: 'drop', target: null, match: null, reason: 'why' }] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0); assert.equal(stage(b, id).status, 0);
  const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
  assert.equal(r.status, 1); assert.match(r.stdout, /possible secret \(aws key\)/); assert.equal(g(b, 'rev-parse', 'HEAD'), head);
});

test('commit: approved rule unchanged halts, nothing committed; kept commits; foreign index path stays staged and uncommitted', () => {
  const b = prepBank(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  put(b, 'rules/p/unchanged.md', 'r\n', 0); g(b, 'add', 'rules/p/unchanged.md'); g(b, 'commit', '-q', '-m', 'rule');
  put(b, 'foreign.txt', 'x\n', 0); g(b, 'add', 'foreign.txt'); // baseline-dirty and staged by someone else
  const id = runId(run(b, 'curate', 'prep', '--units', '--project', 'p').stdout), d = join(b, '.cache/curate', id);
  const dr = l => [{ log: l, line: 2, claim: 'c', label: 'drop', target: null, match: null, reason: 'why' }];
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: dr(A), [B]: dr(B), [C]: dr(C) })); assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  writeFileSync(join(d, 'decisions.json'), JSON.stringify({ rules: [{ path: 'rules/p/unchanged.md', outcome: 'approved', src: B }] }));
  assert.equal(stage(b, id).status, 0);
  const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bank: curate commit: approved rule not written: rules\/p\/unchanged\.md; write the file or record outcome as kept/);
  assert.equal(g(b, 'rev-parse', 'HEAD'), head);
  assert.equal(existsSync(join(d, 'committed.txt')), false);
  assert.doesNotMatch(readFileSync(join(b, 'work/p/log', A), 'utf8'), /curated:/);
  writeFileSync(join(d, 'decisions.json'), JSON.stringify({ rules: [{ path: 'rules/p/unchanged.md', outcome: 'kept', src: B }] }));
  const r2 = commitC(b, id); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.ok(!inHead(b).includes('foreign.txt')); assert.equal(g(b, 'diff', '--cached', '--name-only').trim(), 'foreign.txt');
  assert.match(g(b, 'log', '-1', '--format=%b'), /^rules rules\/p\/unchanged\.md: kept/m); assert.match(g(b, 'log', '-1', '--format=%s'), /0 rules/);
});

test('commit: outcome none and approved rules line', () => {
  const x = flow(), { b, id, d, A, B, C } = x;
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', target: 'p/note-one', match: 'new', reason: 'why', ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B, { target: 'p/never-written' })], [C]: [c(C, { label: 'drop', target: null, match: null, reason: 'r' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  put(b, 'rules/p/ok.md', '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n', 0);
  writeFileSync(join(d, 'decisions.json'), JSON.stringify({ rules: [{ path: 'rules/p/ok.md', outcome: 'approved', src: A }] }));
  assert.equal(stage(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, new RegExp(`^- ${B.replace(/\./g, '\\.')} -> none$`, 'm'));
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> knowledge:p/note-one, rules:ok\\.md\\(approved\\)$`, 'm'));
});

test('stubNoise: old-format stub without user turns is a unit, not noise', () => {
  const b = mkbank(), L = 'work/p/log/';
  put(b, L + '2026-01-01-0300-stub-eeee5555.md', '# Log stub (SessionEnd): session left no log\n\nsession: sess-e5\ntranscript: /tmp/x.jsonl\nuser:\n- L1: hi\n');
  const r = run(b, 'curate', 'prep', '--units', '--project', 'p'); assert.match(r.stdout, /1 units in 1 batches, 0 noise/);
});

test('stubRun: curated marker kept when signals unchanged, dropped when they change', () => {
  const b = mkbank(), repo = join(tmp(), 'cur'); mkdirSync(repo); g(repo, 'init', '-q'); g(repo, 'commit', '-q', '--allow-empty', '-m', 'i');
  const tr = join(tmp(), 't.jsonl'), line = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'text', text: 'hello there' }] } }) + '\n';
  const use = i => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id: `u${i}`, name: 'Bash', input: { command: 'git status' } }] } });
  const hook = { session_id: 'abcd1234-ffff', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  const st = () => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, input: JSON.stringify(hook), encoding: 'utf8' });
  writeFileSync(tr, line + [1, 2, 3].map(use).join('\n') + '\n'); st();
  const f = join(b, 'work/cur/log/' + readdirSync(join(b, 'work/cur/log'))[0]);
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^---\n/, '---\ncurated: r1\n'));
  st(); assert.match(readFileSync(f, 'utf8'), /curated: r1/);
  writeFileSync(tr, line + line + [1, 2, 3].map(use).join('\n') + '\n'); st(); // resumed: same signals, one more user turn
  assert.doesNotMatch(readFileSync(f, 'utf8'), /curated:/); assert.match(readFileSync(f, 'utf8'), /user turns: 2/);
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^---\n/, '---\ncurated: r1\n'));
  writeFileSync(tr, line + [1, 2, 3, 4, 5, 6].map(use).join('\n') + '\n'); st();
  const t = readFileSync(f, 'utf8'); assert.match(t, /repeated 6x/); assert.doesNotMatch(t, /curated:/);
});

test('restore: mtime falls back to commit time without closed:', () => {
  const b = mkbank(), f = 'work/p/log/2026-01-01-0100-x.md';
  put(b, f, 'Done:\n'); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'snap'); g(b, 'rm', '-q', f); g(b, 'commit', '-q', '-m', 'del');
  const ct = +g(b, 'log', '-1', '--format=%ct').trim() * 1000;
  assert.match(run(b, 'curate', 'restore', 'HEAD', '--apply').stdout, /total 1 restored/);
  assert.equal(Math.round(statSync(join(b, f)).mtimeMs), ct);
});

test('other project logs written during the run neither block stage/commit nor get staged; unit problems reported once', () => {
  const { b, id, A } = ready();
  put(b, 'work/q/log/2026-01-02-0100-live.md', 'live\n', 0); // new log of another project, mid-run
  const r = stage(b, id); assert.equal(r.status, 0, r.stdout + r.stderr); assert.doesNotMatch(r.stdout, /work\/q/);
  assert.doesNotMatch(g(b, 'diff', '--cached', '--name-only'), /work\/q/);
  const c = commitC(b, id); assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.doesNotMatch(g(b, 'show', '--name-only', '--format=', 'HEAD'), /work\/q/); assert.match(g(b, 'status', '--porcelain'), /\?\? work\/q\//);
  // baseline-dirty log of another project that changes
  const y = prepBank(); put(y, 'work/q/log/2026-01-02-0100-live.md', 'live\n', 0);
  const id2 = runId(run(y, 'curate', 'prep', '--units', '--project', 'p').stdout), d2 = join(y, '.cache/curate', id2), B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  const dr = l => [{ log: l, line: 2, claim: 'c', label: 'drop', target: null, match: null, reason: 'why' }];
  writeFileSync(join(d2, 'batch-1.json'), JSON.stringify({ [A]: dr(A), [B]: dr(B), [C]: dr(C) })); assert.equal(run(y, 'curate', 'validate', '--run', id2).status, 0);
  writeFileSync(join(y, 'work/q/log/2026-01-02-0100-live.md'), 'live more\n');
  const r2 = stage(y, id2); assert.equal(r2.status, 0, r2.stdout + r2.stderr); assert.equal(g(y, 'diff', '--cached', '--name-only'), '');
  // deleted unit log: one message only
  const z = ready(); rmSync(join(z.b, LF(z.A)));
  const r3 = stage(z.b, z.id); assert.equal(r3.status, 1); assert.match(r3.stdout, /unit file missing/); assert.doesNotMatch(r3.stdout, /baseline-dirty/);
});

// ---- D1: curator owns knowledge/ and rules/; commit --only; parallel activity ignored ----

test('commit: session-written knowledge/rules files (any project) are committed with session-written body lines', () => {
  const { b, id, d } = flow(b => {
    put(b, 'knowledge/p/x.md', KN('old'), 0); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'x');
    put(b, 'knowledge/p/x.md', KN('session edit'), 0); put(b, 'rules/global/y.md', RULE, 0);
  });
  put(b, 'knowledge/other/z.md', KN(), 0); put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  const s = stage(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const ch = inHead(b);
  for (const f of ['knowledge/p/x.md', 'rules/global/y.md', 'knowledge/other/z.md', 'knowledge/p/note-one.md']) assert.ok(ch.includes(f), f);
  const body = g(b, 'log', '-1', '--format=%b');
  for (const f of ['knowledge/p/x.md', 'rules/global/y.md', 'knowledge/other/z.md']) assert.match(body, new RegExp(`^session-written ${f.replace(/[./]/g, '\\$&')}$`, 'm'));
  assert.doesNotMatch(body, /session-written knowledge\/p\/note-one/);
  assert.equal(g(b, 'status', '--porcelain', '--', 'knowledge', 'rules'), '');
});

test('commit: non-ASCII file names (session-written and writer-reported) commit; git would C-quote them', () => {
  const { b, id, d } = flow(b => put(b, 'knowledge/p/ghi-chú.md', KN(), 0));
  put(b, 'knowledge/p/ghi-chú-hai.md', KN(), 0); rep(d, 'w1', { slug: 'p/ghi-chu-hai', path: 'knowledge/p/ghi-chú-hai.md' });
  const s = stage(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const ch = g(b, '-c', 'core.quotePath=false', 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  for (const f of ['knowledge/p/ghi-chú.md', 'knowledge/p/ghi-chú-hai.md']) assert.ok(ch.includes(f), f);
  assert.equal(g(b, 'status', '--porcelain', '-z', '--', 'knowledge', 'rules'), '');
});

test('commit: parallel claim/handoff files ignored, foreign index entry stays staged and uncommitted', () => {
  const { b, id } = ready();
  assert.equal(stage(b, id).status, 0);
  put(b, 'work/p/backlog/foo.claim', 'claimed\n', 0); put(b, 'work/p/handoff/h.md', 'h\n', 0);
  put(b, 'work/other/backlog/q.md', 'q\n', 0); g(b, 'add', 'work/other/backlog/q.md');
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const ch = inHead(b);
  for (const f of ['work/p/backlog/foo.claim', 'work/p/handoff/h.md', 'work/other/backlog/q.md']) assert.ok(!ch.includes(f), f);
  assert.deepEqual(g(b, 'diff', '--cached', '--name-only').trim().split('\n'), ['work/other/backlog/q.md']);
  assert.match(g(b, 'status', '--porcelain', '-uall'), /\?\? work\/p\/handoff\/h\.md/);
});

test('stage/commit: todo target dirty before prep (session edit) gets the todo appended and the whole file committed', () => {
  const { b, id, d } = flow(b => {
    put(b, 'work/p/backlog/item-x.md', '---\nstatus: open\n---\nsession note\n', 0); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'item');
    put(b, 'work/p/backlog/item-x.md', '---\nstatus: open\n---\nsession note\nsession edit\n', 0);
  });
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  const s = stage(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const item = readFileSync(join(b, 'work/p/backlog/item-x.md'), 'utf8');
  assert.match(item, /session edit/); assert.equal((item.match(/- \[ \] do the thing/g) || []).length, 2);
  assert.ok(!('work/p/backlog/item-x.md' in JSON.parse(readFileSync(join(d, 'staged.json'), 'utf8')))); // todo targets are committed whole, not hash-checked
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('work/p/backlog/item-x.md'));
  assert.equal(g(b, 'status', '--porcelain', '--', 'work/p/backlog'), '');
});

test('commit: parallel edit of a todo-target backlog item after stage does not fail #12; committed whole (D1)', () => {
  const { b, id, d } = ready();
  assert.equal(stage(b, id).status, 0);
  const f = join(b, 'work/p/backlog/item-x.md'); writeFileSync(f, readFileSync(f, 'utf8') + '- [x] parallel claim edit\n');
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const t = g(b, 'show', 'HEAD:work/p/backlog/item-x.md'); assert.match(t, /- \[ \] do the thing/); assert.match(t, /parallel claim edit/);
  assert.equal(g(b, 'status', '--porcelain', '--', 'work/p/backlog'), '');
});

test('stage/commit: writer updating a baseline-dirty (session-written) note is no false receipt and is committed', () => {
  const { b, id, d } = flow(b => put(b, 'knowledge/p/note-one.md', KN('session version'), 0));
  put(b, 'knowledge/p/note-one.md', KN('writer version'), 0); rep(d, 'w1', { status: 'updated' });
  const s = stage(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md'));
  assert.match(g(b, 'show', 'HEAD:knowledge/p/note-one.md'), /writer version/);
});

test('commit: session-written file with a possible secret is held back (not committed, stays on disk, named in stdout and body)', () => {
  const { b, id } = ready();
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/s.md', KN() + 'key AKIAABCDEFGHIJKLMNOP\n', 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^held back \(possible secret\): knowledge\/p\/s\.md$/m); assert.doesNotMatch(r.stdout, /warn: .*possible secret/);
  assert.ok(!inHead(b).includes('knowledge/p/s.md')); assert.ok(inHead(b).includes('knowledge/p/note-one.md'));
  assert.ok(existsSync(join(b, 'knowledge/p/s.md'))); assert.match(g(b, 'status', '--porcelain', '-uall'), /\?\? knowledge\/p\/s\.md/);
  assert.match(g(b, 'log', '-1', '--format=%b'), /^held-back knowledge\/p\/s\.md: possible secret$/m);
});

test('commit: glob chars in a note name are literal pathspecs (a held-back a.md is not swept in by [a].md)', () => {
  const { b, id } = ready();
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/a.md', KN() + 'key ' + 'AKIA' + 'X'.repeat(16) + '\n', 0); put(b, 'knowledge/p/[a].md', KN(), 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^held back \(possible secret\): knowledge\/p\/a\.md$/m);
  assert.ok(inHead(b).includes('knowledge/p/[a].md')); assert.ok(!inHead(b).includes('knowledge/p/a.md'));
  assert.match(g(b, 'status', '--porcelain', '-uall'), /\?\? knowledge\/p\/a\.md/);
});

test("commit: a possible secret in a note whose name contains ':' is held back (path matched, not split on ':')", () => {
  const { b, id } = ready();
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/a:b.md', KN() + 'key ' + 'AKIA' + 'X'.repeat(16) + '\n', 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^held back \(possible secret\): knowledge\/p\/a:b\.md$/m);
  assert.ok(!g(b, 'show', '--name-only', '--format=', 'HEAD').split('\n').includes('knowledge/p/a:b.md'));
});

test('commit: session-written file with bad frontmatter (no run writer) is a warning and is committed', () => {
  const { b, id } = ready();
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/bad.md', 'no frontmatter\n', 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^warn: knowledge\/p\/bad\.md: missing frontmatter$/m); assert.ok(inHead(b).includes('knowledge/p/bad.md'));
});

test('commit: staged path changed after stage fails; rerun stage and commit succeeds (#12)', () => {
  const { b, id, d } = ready();
  assert.equal(stage(b, id).status, 0);
  const head = g(b, 'rev-parse', 'HEAD');
  writeFileSync(join(b, 'knowledge/p/note-one.md'), KN() + 'late edit\n');
  let r = commitC(b, id);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bank: curate commit: changed after stage: knowledge\/p\/note-one\.md; rerun curate stage/);
  assert.equal(g(b, 'rev-parse', 'HEAD'), head);
  assert.equal(existsSync(join(d, 'committed.txt')), false);
  assert.doesNotMatch(readFileSync(join(b, 'work/p/log/2026-01-01-0100-a.md'), 'utf8'), /curated:/);
  assert.equal(stage(b, id).status, 0);
  r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(join(d, 'committed.txt')), true);
});


// ---- D3: decisions.json keeps one primary path; declined changed halts, side paths commit through D1 ----
const commitRule = (b, rel) => { put(b, rel, RULE, 0); g(b, 'add', rel); g(b, 'commit', '-q', '-m', `add ${rel}`); };
const files = (b) => g(b, 'show', '--name-only', '--no-renames', '--format=', 'HEAD').trim().split('\n'); // no rename pairing: PROMOTE looks like a rename
const decide = (d, rules) => writeFileSync(join(d, 'decisions.json'), JSON.stringify({ rules: rules.map(([path, outcome]) => ({ path, outcome, src: '2026-01-01-0100-a.md' })) }));

test('commit D3: declined rule edited during the run halts, nothing committed', () => {
  const { b, id, d } = flow(b => commitRule(b, 'rules/p/no.md'));
  put(b, 'rules/p/no.md', RULE + 'edited\n', 0); decide(d, [['rules/p/no.md', 'declined']]);
  assert.equal(stage(b, id).status, 0);
  const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stderr, /declined rule changed: rules\/p\/no\.md; undo the edit/);
  assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(existsSync(join(d, 'committed.txt')), false);
});

test('commit D3: declined rule written by the session (dirty at prep, untouched by the run) is committed', () => {
  const { b, id, d } = flow(b => put(b, 'rules/p/no.md', RULE, 0));
  decide(d, [['rules/p/no.md', 'declined']]);
  assert.equal(stage(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('rules/p/no.md')); assert.match(g(b, 'log', '-1', '--format=%b'), /^rules rules\/p\/no\.md: declined/m);
});

test('commit D3: PROMOTE commits the approved target and the deleted source; body lists the side path', () => {
  const { b, id, d } = flow(b => commitRule(b, 'rules/p/x.md'));
  put(b, 'rules/global/x.md', RULE, 0); rmSync(join(b, 'rules/p/x.md')); decide(d, [['rules/global/x.md', 'approved']]);
  assert.equal(stage(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(files(b).includes('rules/global/x.md')); assert.ok(files(b).includes('rules/p/x.md')); assert.equal(existsSync(join(b, 'rules/p/x.md')), false);
  assert.match(g(b, 'log', '-1', '--format=%b'), /^session-written rules\/p\/x\.md$/m);
});

test('commit D3: approved path outside rules/ or with .. halts, nothing committed', () => {
  for (const bad of ['../x.md', 'knowledge/global/x.md']) {
    const { b, id, d } = flow(b => put(b, 'knowledge/global/x.md', KN(), 0)); decide(d, [[bad, 'approved']]);
    assert.equal(stage(b, id).status, 0);
    const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.ok(r.stderr.includes(`bank: curate commit: approved rule path not allowed: ${bad}`), r.stderr);
    assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(existsSync(join(d, 'committed.txt')), false);
  }
});

test('commit D3: DEMOTE commits the deleted source rule and a knowledge note written after stage', () => {
  const { b, id, d } = flow(b => commitRule(b, 'rules/p/x.md'));
  rmSync(join(b, 'rules/p/x.md')); decide(d, [['rules/p/x.md', 'approved']]);
  assert.equal(stage(b, id).status, 0);
  put(b, 'knowledge/p/demoted.md', KN(), 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(files(b).includes('rules/p/x.md')); assert.ok(files(b).includes('knowledge/p/demoted.md'));
  assert.match(g(b, 'log', '-1', '--format=%b'), /^session-written knowledge\/p\/demoted\.md$/m);
});
