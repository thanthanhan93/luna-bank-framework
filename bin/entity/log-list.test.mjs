import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, utimesSync } from 'node:fs';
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
