import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, utimesSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { validateBatch, pairUnits, parseStatus, unitText } from './curate.mjs';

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
  const b = prepBank(), head = g(b, 'rev-parse', 'HEAD'), before = g(b, 'status', '--porcelain');
  const r = run(b, 'curate', 'prep', '--units', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^run \d{8}-\d{6}-p p: 3 units in 1 batches, 1 noise, dir /m);
  const d = runDir(b, 'p'), u = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  assert.deepEqual(u.units, [{ log: '2026-01-01-0100-a.md', stub: '2026-01-01-0101-stub-aaaa1111.md' }, { log: '2026-01-01-0200-b.md', stub: null }, { log: '2026-01-01-0300-stub-cccc3333.md', stub: null, orphan: true }]);
  assert.deepEqual(u.noise, ['2026-01-01-0400-stub-dddd4444.md']);
  assert.equal(u.batch, 3); assert.equal(u.project, 'p');
  const pr = readFileSync(join(d, 'batch-1.prompt.md'), 'utf8');
  assert.match(pr, /=== UNIT 2026-01-01-0100-a\.md ===\n--- log 2026-01-01-0100-a\.md \(line-numbered\) ---\n1: ---\n2: session: sess-a1/);
  assert.match(pr, /--- stub 2026-01-01-0101-stub-aaaa1111\.md ---\n# Log stub/);
  assert.doesNotMatch(pr, /0500-done|0600-fresh|dddd4444/);
  assert.equal(readFileSync(join(d, 'baseline.txt'), 'utf8'), before);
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
  assert.deepEqual(parseStatus(' M a/b.md\n?? c.md\nR  x -> y.md\n').map(x => x.path), ['a/b.md', 'c.md', 'y.md']);
  assert.equal(unitText({ log: 'l', stub: null }, 'a\nb', ''), '=== UNIT l ===\n--- log l (line-numbered) ---\n1: a\n2: b\n');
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
  for (const t of ['other/slug', 'p/Bad', 'slug', 'p/a/b', null]) assert.match(val({ 'l1.md': [cand({ target: t })] })[0], /fact target/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', target: 'global/Bad' })] })[0], /lesson target/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'lesson', target: 'global/ok-rule' })] }), []);
  assert.match(val({ 'l1.md': [cand({ label: 'todo', target: 'p/x' })] })[0], /todo target/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'todo', target: 'item-1' })] }), []);
  assert.match(val({ 'l1.md': [cand({ match: 'existing' })] }, () => false)[0], /knowledge\/p\/slug\.md is missing/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', target: 'p/r', match: 'existing' })] }, () => false)[0], /rules\/p\/r\.md is missing/);
  assert.match(val({ 'l1.md': [cand({ label: 'todo', target: 'it', match: 'existing' })] }, () => false)[0], /work\/p\/backlog\/it\.md is missing/);
});

function validateSetup() {
  const b = prepBank(); const r = run(b, 'curate', 'prep', '--units', '--project', 'p', '--batch', '2');
  assert.equal(r.status, 0, r.stderr);
  const id = runId(r.stdout), d = runDir(b, 'p'), lines = f => readFileSync(join(b, 'work/p/log', f), 'utf8').split('\n').length;
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  const c = (log, o) => ({ log, line: 2, claim: 'claim', label: 'fact', target: 'p/note-one', match: 'new', reason: 'why', ...o });
  return { b, id, d, A, B, C, c, lines };
}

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

