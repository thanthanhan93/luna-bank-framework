import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp, mkput, mkbank, mkrepo } from '../../../testkit.mjs';
import { today } from '../../../infra/time.mjs';
import { appendRows, readHistory } from '../../../entity/audit-history.mjs';
import { isoWeek } from '../../../entity/period.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';

const put = mkput(0);
const DAY = 864e5;
const NOW = new Date(`${today()}T12:00:00`).getTime();
const PAST_MS = NOW - 10 * DAY;
const PAST = new Date(PAST_MS).toISOString();
const PAST_WEEK = isoWeek(new Date(PAST_MS));
const NOW_ISO = new Date(NOW).toISOString();

const claudeDir = tmp();
const opencodeDbPath = join(tmp(), 'opencode.db');
process.env.CLAUDE_CONFIG_DIR = claudeDir;
process.env.BANK_OPENCODE_DB = opencodeDbPath;

const { default: collector } = await import('./skill-use.mjs');

/**
 * @param {string} name
 * @param {string} [extra]
 * @param {string} [created]
 */
const skillDoc = (name, extra = '', created = '2026-01-01') =>
  `---\nname: ${name}\ndescription: "Run ${name}. Use when testing."\nsource: user 2026-01-01 "${name}"\ncreated: ${created}\n${extra}---\nbody\n`;

/**
 * @param {string} sid
 * @param {string} ts
 * @param {string} cwd
 * @param {string} [content]
 */
const ccUser = (sid, ts, cwd, content = 'go') => JSON.stringify({ type: 'user', sessionId: sid, cwd, timestamp: ts, message: { role: 'user', content } });
/**
 * @param {string} name
 * @param {Record<string, unknown>} input
 * @param {string} ts
 */
const ccTool = (name, input, ts) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name, input }] } });

test('skill-use collect(): aggregates loads, subLoads, sessions, and misses from raw Claude transcripts and opencode DB', async () => {
  const bank = mkbank();
  const repo = mkrepo('proj-alpha');
  const projName = repo.split('/').pop();

  put(bank, 'skills/global/wt/SKILL.md', skillDoc('wt', "match-command: '(^|[;&|]\\s*)git worktree add\\b'\n"));
  put(bank, `skills/${projName}/proj-sk/SKILL.md`, skillDoc('proj-sk'));
  put(bank, 'skills/global/fresh-sk/SKILL.md', skillDoc('fresh-sk', '', today(new Date(NOW))));

  put(claudeDir, 'projects/-proj-alpha/cc-miss.jsonl', [
    ccUser('cc-miss', PAST, repo),
    ccTool('Bash', { command: 'cd /r && git worktree add .worktrees/a -b a' }, PAST),
    ccTool('Skill', { skill: 'wt' }, PAST),
  ].join('\n') + '\n');
  put(claudeDir, 'projects/-proj-alpha/cc-hit.jsonl', [
    ccUser('cc-hit', PAST, repo),
    ccTool('Skill', { skill: 'luna:wt' }, PAST),
    ccTool('Bash', { command: 'git worktree add b' }, PAST),
  ].join('\n') + '\n');
  put(claudeDir, 'projects/-proj-alpha/cc-sub.jsonl', [
    ccUser('cc-sub', PAST, repo),
    ccTool('Bash', { command: 'ls' }, PAST),
  ].join('\n') + '\n');
  put(claudeDir, 'projects/-proj-alpha/cc-sub/subagents/agent-a1.jsonl', ccTool('Read', { file_path: join(bank, `skills/${projName}/proj-sk/SKILL.md`) }, PAST) + '\n');
  put(claudeDir, 'projects/-proj-alpha/cc-cur.jsonl', [
    ccUser('cc-cur', NOW_ISO, repo),
    ccTool('Skill', { skill: 'wt' }, NOW_ISO),
    ccTool('Bash', { command: 'git worktree add c' }, NOW_ISO),
  ].join('\n') + '\n');

  const db = new DatabaseSync(opencodeDbPath);
  db.exec('CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, time_updated INTEGER)');
  db.exec('CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT)');
  db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?)').run('ses_top', null, repo, PAST_MS);
  db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?)').run('ses_kid', 'ses_top', repo, PAST_MS);
  /**
   * @param {string} name
   * @param {Record<string, unknown>} input
   * @param {number} at
   */
  const ocTool = (name, input, at) => ({ type: 'tool', name, state: { input }, time: { created: at } });
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m1', 'ses_top', 'assistant', 1, PAST_MS, JSON.stringify({ content: [ocTool('shell', { command: 'git worktree add d' }, PAST_MS)] }));
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m2', 'ses_kid', 'assistant', 1, PAST_MS + 1, JSON.stringify({ content: [ocTool('skill', { id: 'wt' }, PAST_MS + 1)] }));
  db.close();

  const rows = await collector.collect({ bank, now: NOW });
  assert.ok(rows.length >= 2);
  assert.ok(!rows.some(r => r.week >= isoWeek(new Date(NOW))), 'current week excluded');
  assert.ok(!rows.some(r => r.skill === 'fresh-sk'), 'skill created today has no ended-week rows');

  for (const { kind, ...rest } of rows) {
    /** @type {Record<string, unknown>} */
    const fields = rest;
    delete fields.week;
    assert.equal(kind, 'skill-use');
    assert.deepEqual(checkRow('skill-use', fields), []);
  }

  const wt = rows.find(r => r.week === PAST_WEEK && r.scope === 'global' && r.skill === 'wt');
  assert.deepEqual([wt.loads, wt.subLoads, wt.sessions, wt.misses], [3, 1, 3, 2]);

  const projSk = rows.find(r => r.week === PAST_WEEK && r.scope === projName && r.skill === 'proj-sk');
  assert.deepEqual([projSk.loads, projSk.subLoads, projSk.sessions, projSk.misses], [1, 1, null, null]);

  appendRows(bank, rows, new Date(NOW));
  assert.ok(readHistory(bank).some(r => r.kind === 'skill-use' && r.key === `${PAST_WEEK}|global/wt`));
});
