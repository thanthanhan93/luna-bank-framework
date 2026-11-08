import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, utimesSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmp, mkput } from '../testkit.mjs';
import { logState } from './log-list.mjs';
import { stubName } from './stub.mjs';

test('logState: a bare transcript: field does not read the next line as the path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'logs-test-'));
  const now = Date.now(), twoDaysMs = 2 * 24 * 60 * 60 * 1000;
  const transcriptPath = join(dir, 'transcript.jsonl');
  writeFileSync(transcriptPath, '{}\n');
  const old = new Date(now - twoDaysMs);
  utimesSync(transcriptPath, old, old);
  const f = stubName(new Date(now), 'abcdef12');
  const fullPath = join(dir, f);
  writeFileSync(fullPath, '# Log stub\n');
  const p = { raw: 'transcript:\n' + transcriptPath + '\n' };
  assert.equal(logState(fullPath, f, p, now).liveTr, true);
});

// Open stub, no usable transcript: liveTr falls back to the stub's own mtime (curator.md "or the stub's mtime when there is no transcript file").
const stubState = (transcript, stubAgeMs, trAgeMs) => {
  const dir = mkdtempSync(join(tmpdir(), 'logs-test-')), now = Date.now();
  const f = stubName(new Date(now), 'abcdef12'), fullPath = join(dir, f);
  writeFileSync(fullPath, '# Log stub\n');
  const at = new Date(now - stubAgeMs); utimesSync(fullPath, at, at);
  const tr = transcript(dir, trAgeMs, now);
  return logState(fullPath, f, { raw: `transcript: ${tr}\n` }, now);
};
const MIN = 60 * 1000, DAY2 = 2 * 24 * 60 * MIN;

test('logState: open stub with a missing transcript file uses the stub mtime', () => {
  const gone = dir => join(dir, 'gone.jsonl');
  assert.equal(stubState(gone, 10 * MIN).liveTr, true);
  assert.equal(stubState(gone, 2 * 60 * MIN).liveTr, false);
});

test('logState: open stub with transcript `?` or `opencode ` prefix uses the stub mtime, even if such a path exists', () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(), 'logs-cwd-')), old = new Date(Date.now() - DAY2);
  // files named like the markers, with an old mtime, in the cwd the relative paths resolve against: only the marker check keeps them from being read as the transcript
  for (const n of ['?', 'opencode ses_1']) { writeFileSync(join(dir, n), '{}\n'); utimesSync(join(dir, n), old, old); }
  process.chdir(dir);
  try {
    for (const tr of ['?', 'opencode ses_1']) {
      assert.equal(stubState(() => tr, 10 * MIN).liveTr, true, `fresh stub, transcript ${tr}`);
      assert.equal(stubState(() => tr, 2 * 60 * MIN).liveTr, false, `old stub, transcript ${tr}`);
    }
  } finally { process.chdir(cwd); }
});

test('logState: open stub with an existing transcript uses the transcript mtime, not the stub mtime', () => {
  const real = (dir, trAgeMs, now) => { const p = join(dir, 't.jsonl'), at = new Date(now - trAgeMs); writeFileSync(p, '{}\n'); utimesSync(p, at, at); return p; };
  assert.equal(stubState(real, 2 * 60 * MIN, 10 * MIN).liveTr, true);
  assert.equal(stubState(real, 10 * MIN, 2 * 60 * MIN).liveTr, false);
});

test('logs(): stubs counts only non-noise uncurated stubs', () => {
  const b = tmp(), put = mkput(0), L = n => `work/p/log/2026-10-20-09${n}-stub-abcd12${n}.md`;
  put(b, L('00'), '# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: a\n');
  put(b, L('01'), '# Log stub (SessionEnd): session left no log\n\nsession: b\nuser turns: 3\ntool uses: 2\n');
  put(b, L('02'), '# Log stub (SessionEnd): session left no log\n\nsession: c\nsignals:\n- tool errors: 1\n');
  put(b, L('03'), '---\ncurated: r1\n---\n# Log stub (SessionEnd): session left no log\n\nsession: d\nuser turns: 3\ntool uses: 2\n');
  const mod = fileURLToPath(new URL('./log-list.mjs', import.meta.url));
  const r = spawnSync('node', ['--input-type=module', '-e', `import { logs } from ${JSON.stringify(mod)}; console.log(JSON.stringify(logs('p')))`], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(JSON.parse(r.stdout).stubs, 2);
});

const withEnv = (name, value, fn) => {
  const prev = process.env[name];
  process.env[name] = value;
  try { return fn(); } finally { if (prev === undefined) delete process.env[name]; else process.env[name] = prev; }
};

test('logState: BANK_LOG_FRESH_MS sets fresh, BANK_TRANSCRIPT_FRESH_MS sets liveTr', () => {
  const s = () => stubState(() => '?', 10 * MIN);
  assert.equal(s().fresh, true);
  assert.equal(s().liveTr, true);
  const a = withEnv('BANK_LOG_FRESH_MS', String(5 * MIN), s);
  assert.equal(a.fresh, false);
  assert.equal(a.liveTr, true);
  const b = withEnv('BANK_TRANSCRIPT_FRESH_MS', String(5 * MIN), s);
  assert.equal(b.liveTr, false);
  assert.equal(b.fresh, true);
});

test('TRANSCRIPT_FRESH pin ignores env: it keeps the file default while cfg follows env', () => {
  const logList = new URL('./log-list.mjs', import.meta.url).href, config = new URL('../infra/config.mjs', import.meta.url).href;
  const code = `Promise.all([import('${logList}'), import('${config}')]).then(([m, c]) => console.log(JSON.stringify([m.TRANSCRIPT_FRESH, c.cfg('windows.transcript_fresh_ms')])))`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, BANK_TRANSCRIPT_FRESH_MS: '300000' }, encoding: 'utf8' });
  assert.equal(r.stdout, '[3600000,300000]\n', r.stderr);
});

// BANK is pinned at import: count in a child process with MEMORY_BANK set.
const settledIn = (bank, proj) => Number(spawnSync(process.execPath, ['--input-type=module', '-e', `import { settledLogDates } from ${JSON.stringify(new URL('./log-list.mjs', import.meta.url).href)}; console.log(settledLogDates(${JSON.stringify(proj)}).length)`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('settledLogDates length: counts settled uncurated logs; ignores a fresh log, a stub and a curated log', () => {
  const bank = tmp(), put = mkput(2 * 3600), body = (x = '') => `---\nsession: s\n${x}---\nDone:\nx\n`;
  for (let i = 1; i <= 5; i++) put(bank, `work/p/log/2026-01-0${i}-1000-l${i}.md`, body());
  put(bank, 'work/p/log/2026-01-06-1000-fresh.md', body(), 600);
  put(bank, `work/p/log/${stubName(new Date(), 'abcdef12')}`, '# Log stub\n\nsession: abcdef12\nuser turns: 3\ntool uses: 2\n');
  put(bank, 'work/p/log/2026-01-07-1000-done.md', body('curated: run1\n'));
  assert.equal(settledIn(bank, 'p'), 5);
  assert.equal(settledIn(bank, 'none'), 0);
});

const heldIn = (bank, proj, held) => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { settledLogDates } from ${JSON.stringify(new URL('./log-list.mjs', import.meta.url).href)}; console.log(JSON.stringify(settledLogDates(${JSON.stringify(proj)}, Date.now(), new Set(${JSON.stringify(held)}))))`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('settledLogDates: files named in `held` are dropped', () => {
  const bank = tmp(), put = mkput(2 * 3600), body = `---\nsession: s\n---\nDone:\nx\n`;
  put(bank, 'work/p/log/2026-02-01-1000-a.md', body);
  put(bank, 'work/p/log/2026-02-09-1000-b.md', body);
  put(bank, 'work/p/log/2026-03-05-1000-c.md', body);
  assert.deepEqual(heldIn(bank, 'p', ['2026-02-01-1000-a.md', 'nope.md']), ['2026-02-09', '2026-03-05']);
  assert.deepEqual(heldIn(bank, 'p', []), ['2026-02-01', '2026-02-09', '2026-03-05']);
});

const datesIn = (bank, proj) => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { settledLogDates } from ${JSON.stringify(new URL('./log-list.mjs', import.meta.url).href)}; console.log(JSON.stringify(settledLogDates(${JSON.stringify(proj)})))`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('settledLogDates: dates of settled uncurated logs, oldest first; none for a stub-only project or a project without log/', () => {
  const bank = tmp(), put = mkput(2 * 3600), body = (x = '') => `---\nsession: s\n${x}---\nDone:\nx\n`;
  put(bank, 'work/p/log/2026-03-05-1000-c.md', body());
  put(bank, 'work/p/log/2026-02-01-1000-a.md', body());
  put(bank, 'work/p/log/2026-02-09-1000-b.md', body());
  put(bank, 'work/p/log/2026-01-01-1000-old-curated.md', body('curated: r1\n'));
  put(bank, 'work/p/log/2026-01-02-1000-fresh.md', body(), 600);
  put(bank, `work/p/log/${stubName(new Date(2026, 0, 3), 'abcdef12')}`, '# Log stub\n\nsession: abcdef12\nuser turns: 3\ntool uses: 2\n');
  put(bank, `work/stubby/log/${stubName(new Date(2026, 0, 3), 'abcdef12')}`, '# Log stub\n\nsession: abcdef12\nuser turns: 3\ntool uses: 2\n');
  mkdirSync(join(bank, 'work/nolog'), { recursive: true });
  assert.deepEqual(datesIn(bank, 'p'), ['2026-02-01', '2026-02-09', '2026-03-05']);
  assert.deepEqual(datesIn(bank, 'stubby'), []);
  assert.deepEqual(datesIn(bank, 'nolog'), []);
});
