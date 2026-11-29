import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { SCRIPT, mkrepo, tmp } from '../testkit.mjs';
import { spawnSync } from 'node:child_process';
import { applies, idOf, read, recentSessions, SWEEP_EVENT } from './agy.mjs';

const P1_FIXTURE = JSON.parse(
  readFileSync(new URL('../../adapters/agy/fixtures/transcript-p1-records.json', import.meta.url), 'utf8'),
);
const jl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';

function stageAgy({ rows = [], transcripts = {}, ageSec = 0 }) {
  const dir = tmp('agy-src-');
  mkdirSync(join(dir, 'brain'), { recursive: true });
  const db = new DatabaseSync(join(dir, 'conversation_summaries.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text)');
  const ins = db.prepare('insert into conversation_summaries values (?,?,?)');
  for (const r of rows) ins.run(r.id, JSON.stringify(r.uris ?? []), r.parent ?? '');
  db.close();
  const mtime = Date.now() / 1000 - ageSec;
  for (const [id, spec] of Object.entries(transcripts)) {
    const logsDir = join(dir, 'brain', id, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    const name = spec.file ?? 'transcript.jsonl';
    const p = join(logsDir, name);
    writeFileSync(p, jl(spec.rows ?? spec));
    if (ageSec) utimesSync(p, mtime, mtime);
  }
  return dir;
}

test('agy source: applies truth table and idOf/SWEEP_EVENT', () => {
  const checkApplies = /** @type {(h: Record<string, unknown>, sid?: string) => boolean} */ (applies);
  assert.equal(SWEEP_EVENT, 'agy sweep');
  assert.equal(idOf('51fc8b84-f9a9-40d7-8398-6552296f4cd1'), '51fc8b84');
  assert.equal(checkApplies({ cli: 'agy' }, '51fc8b84-1111'), true);
  assert.equal(checkApplies({ hook_event_name: 'agy sweep' }, '51fc8b84-1111'), true);
  assert.equal(checkApplies({ transcriptPath: '/tmp/x/transcript_full.jsonl' }, '51fc8b84-1111'), true);
  assert.equal(checkApplies({ artifactDirectoryPath: '/tmp/brain/id' }, '51fc8b84-1111'), true);
  assert.equal(checkApplies({ transcript_path: '/tmp/brain/id/.system_generated/logs/transcript.jsonl' }, '51fc8b84-1111'), true);
  assert.equal(checkApplies({ transcript_path: '/tmp/claude/proj/x.jsonl' }, 'uuid'), false);
  assert.equal(checkApplies({}, 'ses_abc'), false);
});

test('agy source: read() normalizes recorded P1 transcript (USER_INPUT, JSON-encoded tool_calls, GENERIC error)', () => {
  const tr = join(tmp('agy-p1-'), 'transcript.jsonl');
  writeFileSync(tr, jl(P1_FIXTURE));
  const r = read({ transcriptPath: tr }, '51fc8b84-f9a9-40d7-8398-6552296f4cd1');
  assert.equal(r.id8, '51fc8b84');
  assert.equal(r.pointer, tr);
  assert.equal(r.signalEveryRun, true);
  assert.equal(r.gitBranch, '');

  const user = r.records.find(x => x.type === 'user');
  assert.equal(user.message.content[0].text, 'Use read_file to read package.json lines 1 to 5, then reply DONE.');
  assert.equal(user.timestamp, '2026-11-27T08:03:19Z');

  const toolUse = r.records.flatMap(x => Array.isArray(x.message?.content) ? x.message.content : []).find(x => x.type === 'tool_use');
  assert.equal(toolUse.name, 'Read');
  assert.deepEqual(toolUse.input, { file_path: '/Users/than.an/workspace/luna-bank-framework/.worktrees/agy-adapter-parity/package.json' });

  const toolErr = r.records.flatMap(x => Array.isArray(x.message?.content) ? x.message.content : []).find(x => x.type === 'tool_result');
  assert.equal(toolErr.tool_use_id, toolUse.id);
  assert.equal(toolErr.is_error, true);
  assert.equal(toolErr.content, 'file does not exist');
});

test('agy source: read() resolves transcriptPath -> artifactDirectoryPath -> derived transcript.jsonl -> transcript_full.jsonl -> empty', () => {
  const dir = stageAgy({
    transcripts: {
      'sess-a111-1111': { file: 'transcript_full.jsonl', rows: P1_FIXTURE },
      'sess-b222-2222': { file: 'transcript.jsonl', rows: [P1_FIXTURE[0]] },
    },
  });
  const artDir = tmp('agy-art-');
  const artTr = join(artDir, '.system_generated', 'logs', 'transcript.jsonl');
  mkdirSync(join(artTr, '..'), { recursive: true });
  writeFileSync(artTr, jl([P1_FIXTURE[0]]));

  const prev = process.env.BANK_AGY_DIR;
  process.env.BANK_AGY_DIR = dir;
  try {
    const rArt = read({ artifactDirectoryPath: artDir }, 'sess-missing');
    assert.equal(rArt.pointer, artTr);
    assert.equal(rArt.records.length, 1);

    const rFull = read({}, 'sess-a111-1111');
    assert.match(rFull.pointer, /sess-a111-1111\/\.system_generated\/logs\/transcript_full\.jsonl$/);
    assert.equal(rFull.records.filter(x => x.type === 'user').length, 1);

    const rShort = read({}, 'sess-b222-2222');
    assert.match(rShort.pointer, /sess-b222-2222\/\.system_generated\/logs\/transcript\.jsonl$/);
    assert.equal(rShort.records.length, 1);

    const rGone = read({}, 'sess-none-0000');
    assert.deepEqual(rGone.records, []);
  } finally {
    if (prev === undefined) delete process.env.BANK_AGY_DIR;
    else process.env.BANK_AGY_DIR = prev;
  }
});

test('agy source: recentSessions() skips child conversations, old sessions, and missing transcripts; returns cwd/mtimeMs/lastRecordTs', () => {
  const repoA = '/tmp/proj-a', repoB = '/tmp/proj-b';
  const dir = stageAgy({
    rows: [
      { id: 'main1111-0000', uris: [pathToFileURL(repoA).href], parent: '' },
      { id: 'child222-0000', uris: [pathToFileURL(repoA).href], parent: 'main1111-0000' },
      { id: 'old33333-0000', uris: [pathToFileURL(repoB).href], parent: '' },
      { id: 'notr4444-0000', uris: [pathToFileURL(repoB).href], parent: '' },
    ],
    transcripts: {
      'main1111-0000': { file: 'transcript.jsonl', rows: P1_FIXTURE },
      'child222-0000': { file: 'transcript.jsonl', rows: P1_FIXTURE.slice(1) },
      'old33333-0000': { file: 'transcript_full.jsonl', rows: P1_FIXTURE },
    },
  });
  const oldTime = (Date.now() - 10 * 864e5) / 1000;
  utimesSync(join(dir, 'brain/old33333-0000/.system_generated/logs/transcript_full.jsonl'), oldTime, oldTime);

  const got = recentSessions(Date.now() - 7 * 864e5, dir);
  assert.equal(got.length, 1);
  assert.equal(got[0].session_id, 'main1111-0000');
  assert.equal(got[0].cwd, repoA);
  assert.equal(got[0].lastRecordTs, Date.parse('2026-11-27T08:03:33Z'));
  assert.equal(recentSessions(0, join(tmp(), 'missing')).length, 0);
});

test('log-stub CLI: agy Stop payload writes stub with user turn, tool use, and error signal; child transcript without USER_INPUT writes no stub', () => {
  const bank = tmp('agy-bank-'), repo = mkrepo('agy-stub-proj');
  const trMain = join(tmp('agy-tr-'), 'transcript_full.jsonl');
  writeFileSync(trMain, jl(P1_FIXTURE));
  const rMain = spawnSync(process.execPath, [SCRIPT, 'log-stub'], {
    env: { ...process.env, MEMORY_BANK: bank },
    cwd: tmp(),
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: '51fc8b84-f9a9-40d7-8398-6552296f4cd1', cwd: repo, transcript_path: trMain, cli: 'agy' }),
    encoding: 'utf8',
  });
  assert.equal(rMain.status, 0, rMain.stderr);
  const logDir = join(bank, 'work', 'agy-stub-proj', 'log');
  const stubs = readdirSync(logDir).filter(f => f.includes('-stub-'));
  assert.equal(stubs.length, 1);
  const body = readFileSync(join(logDir, stubs[0]), 'utf8');
  assert.match(body, /session: 51fc8b84-f9a9-40d7-8398-6552296f4cd1/);
  assert.match(body, /user turns: 1/);
  assert.match(body, /Use read_file to read package\.json lines 1 to 5, then reply DONE\./);
  assert.match(body, /signals:\n- tool errors: 1\n {2}- file does not exist/);
  assert.doesNotMatch(body, /^closed:/m, 'agy Stop leaves stub open while session lives');

  const trChild = join(tmp('agy-tr-child-'), 'transcript_full.jsonl');
  writeFileSync(trChild, jl(P1_FIXTURE.slice(1)));
  const rChild = spawnSync(process.execPath, [SCRIPT, 'log-stub'], {
    env: { ...process.env, MEMORY_BANK: bank },
    cwd: tmp(),
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'f11d454f-8d4f-4a4a-8d94-50685dfb5b6d', cwd: repo, transcript_path: trChild, cli: 'agy' }),
    encoding: 'utf8',
  });
  assert.equal(rChild.status, 0, rChild.stderr);
  assert.equal(readdirSync(logDir).filter(f => f.includes('-stub-')).length, 1, 'child without USER_INPUT writes no stub');
});
