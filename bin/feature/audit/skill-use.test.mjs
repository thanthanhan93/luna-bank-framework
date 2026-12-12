import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, spawnBank, mkbank, mkrepo } from '../../testkit.mjs';
import { readHistory } from '../../entity/audit-history.mjs';
import { isoWeek } from '../../entity/period.mjs';
import { today } from '../../infra/time.mjs';

const put = mkput(0);
const fakeBin = tmp();
writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\nexit 1\n');
chmodSync(join(fakeBin, 'gh'), 0o755);
process.env.PATH = `${fakeBin}:${process.env.PATH}`;
/** @param {string} name @param {string} extra @param {string} [created] */
const skill = (name, extra, created = '2026-01-01') => `---\nname: ${name}\ndescription: "Running x. Use to y."\nsource: user 2026-01-01 "x"\ncreated: ${created}\n${extra}---\nbody\n`;
/** @param {string} name @param {Record<string, unknown>} input */
const call = (name, input) => JSON.stringify({ type: 'assistant', timestamp: '2026-02-01T00:00:01Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name, input }] } });
/** @param {string} command */
const bash = command => call('Bash', { command });
/** @param {string} cfgDir @param {string} id @param {string[]} lines @param {string} [cwd] */
const session = (cfgDir, id, lines, cwd = REPO) =>
  put(cfgDir, `projects/-p/${id}.jsonl`, [JSON.stringify({ type: 'user', sessionId: id, cwd, timestamp: PAST, message: { role: 'user', content: 'go' } }), ...lines].join('\n') + '\n');
const REPO = mkrepo('p'), OTHER = mkrepo('q');
const DAY = 864e5, PAST = new Date(Date.now() - 10 * DAY).toISOString(), WEEK = isoWeek(new Date(PAST));
/** @param {string} l */
const dated = l => l.replaceAll('2026-02-01T00:00:01Z', PAST).replaceAll('2026-02-01T00:00:00Z', PAST);
/** @param {string} bank @param {string} cfgDir */
const snapshot = (bank, cfgDir) => { const r = spawnBank(['audit', 'snapshot'], { env: { ...process.env, MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfgDir }, cwd: REPO }); assert.equal(r.status, 0, r.stderr); return readHistory(bank).filter(x => x.kind === 'skill-use'); };
/** @param {ReturnType<typeof snapshot>} use @param {string} scope @param {string} skill */
const row = (use, scope, skill) => { const r = use.find(x => x.week === WEEK && x.scope === scope && x.skill === skill); return r && [r.loads, r.sessions, r.misses]; };

test('skill-use: a match-command run is a miss only when the agent never loads the skill, before or after (Skill, Read, a Bash cat or a typed /wt); text in a heredoc or quotes is not a run and a heredoc mention of SKILL.md is not a load', () => {
  const bank = mkbank(), cfgDir = tmp();
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: '(^|[;&|]\\s*)git worktree add\\b'\n"));
  /** @param {string} id @param {string[]} lines */
  const at = (id, lines) => session(cfgDir, id, lines.map(dated));
  at('miss0001', [bash('cd /r && git worktree add .worktrees/a -b a'), call('Skill', { skill: 'wt' })]);
  at('skil0002', [call('Skill', { skill: 'luna:wt' }), bash('git worktree add x')]);
  at('read0003', [call('Read', { file_path: '/b/skills/global/wt/SKILL.md' }), bash('git worktree add y')]);
  at('cat00006', [bash('cat ~/bank/skills/global/wt/SKILL.md'), bash('git worktree add w')]);
  at('slsh0008', [JSON.stringify({ type: 'user', timestamp: PAST, message: { role: 'user', content: '<command-message>wt</command-message>\n<command-name>/wt</command-name>' } }), bash('git worktree add s')]);
  at('hmen0009', [bash("cat > n.md <<'EOF'\nsee skills/global/wt/SKILL.md\nEOF"), bash('git worktree add h')]);
  at('none0004', [bash('echo "use git worktree add"')]);
  at('hdoc0007', [bash("git commit -F - <<'EOF'\ngit worktree add docs\nEOF")]);
  assert.deepEqual(row(snapshot(bank, cfgDir), 'global', 'wt'), [5, 6, 1]);
});

test('skill-use: a project skill counts only sessions in its project; the same name in two scopes is two rows', () => {
  const bank = mkbank(), cfgDir = tmp(), proj = /** @type {string} */ (REPO.split('/').pop());
  put(bank, `skills/${proj}/wt/SKILL.md`, skill('wt', "match-command: 'git worktree add'\n"));
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: 'git worktree add'\n"));
  session(cfgDir, 'here0001', [bash('git worktree add a')].map(dated));
  session(cfgDir, 'else0002', [bash('git worktree add b')].map(dated), OTHER);
  const use = snapshot(bank, cfgDir);
  assert.deepEqual(row(use, proj, 'wt'), [0, 1, 1]);
  assert.deepEqual(row(use, 'global', 'wt'), [0, 2, 2]);
});

test('skill-use: a session that started before the skill was created does not count, even in the same week', () => {
  const bank = mkbank(), cfgDir = tmp(), created = PAST.slice(0, 10), before = new Date(Date.parse(PAST) - DAY).toISOString();
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: 'git worktree add'\n", created));
  session(cfgDir, 'late0001', [bash('git worktree add a')].map(dated));
  put(cfgDir, 'projects/-p/early002.jsonl', [JSON.stringify({ type: 'user', sessionId: 'early002', cwd: REPO, timestamp: before, message: { role: 'user', content: 'go' } }), bash('git worktree add b').replace('2026-02-01T00:00:01Z', before)].join('\n') + '\n');
  const use = snapshot(bank, cfgDir);
  assert.deepEqual(row(use, 'global', 'wt'), [0, 1, 1], 'only the session started on or after the created date counts');
});

test('check: an invalid match-command regex is a skill lint error', () => {
  const bank = mkbank();
  put(bank, 'skills/global/bad/SKILL.md', skill('bad', "match-command: '(['\n"));
  const r = spawnBank(['check'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: mkrepo('p') });
  assert.match(r.stdout + r.stderr, /skills\/global\/bad\/SKILL\.md: match-command is not a valid regex/);
});

test('audit snapshot: one skill-use row per learned skill per ended week, zeros included; the current week is left out', () => {
  const bank = mkbank(), cfgDir = tmp();
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: 'git worktree add'\n"));
  put(bank, 'skills/global/idle/SKILL.md', skill('idle', ''));
  put(bank, 'skills/global/fresh/SKILL.md', skill('fresh', '', today()));
  const past = new Date(Date.now() - 10 * DAY).toISOString(), week = isoWeek(new Date(past));
  /** @param {string} id @param {string[]} lines */
  const at = (id, lines) => put(cfgDir, `projects/-p/${id}.jsonl`, [JSON.stringify({ type: 'user', sessionId: id, cwd: REPO, timestamp: past, message: { role: 'user', content: 'go' } }), ...lines.map(l => l.replace('2026-02-01T00:00:01Z', past))].join('\n') + '\n');
  at('miss0001', [bash('git worktree add a')]);
  at('load0002', [call('Skill', { skill: 'wt' }), bash('git worktree add b')]);
  at('load0003', [call('Skill', { skill: 'wt' })]);
  put(cfgDir, 'projects/-p/now00004.jsonl', JSON.stringify({ type: 'user', sessionId: 'now00004', cwd: REPO, timestamp: new Date().toISOString(), message: { role: 'user', content: '/wt' } }) + '\n' + bash('git worktree add c').replace('2026-02-01T00:00:01Z', new Date().toISOString()) + '\n');
  const r = spawnBank(['audit', 'snapshot'], { env: { ...process.env, MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfgDir }, cwd: REPO });
  assert.equal(r.status, 0, r.stderr);
  const use = readHistory(bank).filter(x => x.kind === 'skill-use');
  const wt = use.find(x => x.week === week && x.skill === 'wt'), idle = use.find(x => x.week === week && x.skill === 'idle');
  assert.deepEqual([wt.loads, wt.sessions, wt.misses], [2, 2, 1]);
  assert.deepEqual([idle.loads, idle.sessions, idle.misses], [0, null, null], 'a skill no session loaded still gets a row');
  assert.ok(!use.some(x => x.week === isoWeek(new Date())), 'the current week is not written');
  assert.ok(!use.some(x => x.skill === 'fresh'), 'no row for a week before the skill was created');
  assert.ok(!use.some(x => x.week <= isoWeek(new Date(Date.now() - 30 * DAY))), 'the oldest, partial week of the window is not written');
  assert.equal(wt.key, `${week}|global/wt`);
});

test('skill-use: a Claude Code subagent load counts toward loads and, when the main session never loaded it, subLoads', () => {
  const bank = mkbank(), cfgDir = tmp();
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', ''));
  session(cfgDir, 'subo0001', [bash('ls')].map(dated));
  put(cfgDir, 'projects/-p/subo0001/subagents/agent-a1.jsonl', dated(call('Skill', { skill: 'wt' })) + '\n');
  session(cfgDir, 'both0002', [call('Skill', { skill: 'wt' })].map(dated));
  put(cfgDir, 'projects/-p/both0002/subagents/agent-b1.jsonl', dated(call('Read', { file_path: '/b/skills/global/wt/SKILL.md' })) + '\n');
  const r = snapshot(bank, cfgDir).find(x => x.week === WEEK && x.skill === 'wt');
  assert.deepEqual([r.loads, r.subLoads], [2, 1]);
});

test('skill-use: opencode v2 sessions count; child sessions merge into the top-level parent; shell runs are match-command runs', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const bank = mkbank(), db = join(tmp(), 'opencode.db'), d = new DatabaseSync(db), t = Date.parse(PAST);
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: 'git worktree add'\n"));
  d.exec('CREATE TABLE session_v2 (id text PRIMARY KEY, parent_id text, directory text, time_updated integer)');
  d.exec('CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, time_created integer, data text)');
  const ses = d.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?)'), msg = d.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)');
  /** @param {string} name @param {Record<string, unknown>} input @param {number} at */
  const tool = (name, input, at) => ({ type: 'tool', name, state: { input }, time: { created: at } });
  for (const [id, parent] of [['ses_top1', null], ['ses_kid1', 'ses_top1'], ['ses_grand1', 'ses_kid1'], ['ses_top2', null]]) ses.run(id, parent, REPO, t);
  msg.run('m1', 'ses_top1', 'assistant', 1, t, JSON.stringify({ content: [tool('shell', { command: 'git worktree add a' }, t)] }));
  msg.run('m2', 'ses_grand1', 'assistant', 1, t + 1, JSON.stringify({ content: [tool('skill', { id: 'wt' }, t + 1)] }));
  msg.run('m3', 'ses_top2', 'assistant', 1, t, JSON.stringify({ content: [tool('skill', { id: 'luna:wt' }, t), tool('bash', { command: 'git worktree add b' }, t + 1)] }));
  d.close();
  const r = spawnBank(['audit', 'snapshot'], { env: { ...process.env, MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: tmp(), BANK_OPENCODE_DB: db }, cwd: REPO });
  assert.equal(r.status, 0, r.stderr);
  const row = readHistory(bank).find(x => x.kind === 'skill-use' && x.week === WEEK && x.skill === 'wt');
  assert.deepEqual([row.loads, row.subLoads, row.sessions, row.misses], [2, 1, 2, 1]);
});

/** @param {string} cfgDir @param {string} id @param {string[]} lines @param {string[]} [subLines] */
const withSub = (cfgDir, id, lines, subLines) => { session(cfgDir, id, lines.map(dated)); if (subLines) put(cfgDir, `projects/-p/${id}/subagents/agent-a1.jsonl`, subLines.map(dated).join('\n') + '\n'); };
const nudged = () => { const bank = mkbank(); put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: 'git worktree add'\n")); return { bank, cfgDir: tmp() }; };

test('skill-use: a command followed by a load later in the same agent is not a miss', () => {
  const { bank, cfgDir } = nudged();
  withSub(cfgDir, 'late0001', [bash('git worktree add a'), call('Skill', { skill: 'wt' })]);
  assert.deepEqual(row(snapshot(bank, cfgDir), 'global', 'wt'), [1, 1, 0]);
});

test('skill-use: a command and no load in the agent is a miss', () => {
  const { bank, cfgDir } = nudged();
  withSub(cfgDir, 'none0001', [bash('git worktree add a')]);
  assert.deepEqual(row(snapshot(bank, cfgDir), 'global', 'wt'), [0, 1, 1]);
});

test('skill-use: a subagent run with no load is its own miss; a load in the main session does not rescue it', () => {
  const { bank, cfgDir } = nudged();
  withSub(cfgDir, 'subm0001', [call('Skill', { skill: 'wt' })], [bash('git worktree add a')]);
  assert.deepEqual(row(snapshot(bank, cfgDir), 'global', 'wt'), [1, 1, 1]);
});

test('skill-use: a load before the command is not a miss', () => {
  const { bank, cfgDir } = nudged();
  withSub(cfgDir, 'before01', [call('Skill', { skill: 'wt' }), bash('git worktree add a')]);
  assert.deepEqual(row(snapshot(bank, cfgDir), 'global', 'wt'), [1, 1, 0]);
});
