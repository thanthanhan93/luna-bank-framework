import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, spawnBank, mkbank, mkrepo } from '../testkit.mjs';
import { readHistory, isoWeek } from '../entity/audit-history.mjs';
import { today } from '../infra/time.mjs';

const put = mkput(0);
// A failing fake `gh` first on PATH: the audit snapshot's PR measures never reach GitHub.
const fakeBin = tmp();
writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\nexit 1\n');
chmodSync(join(fakeBin, 'gh'), 0o755);
process.env.PATH = `${fakeBin}:${process.env.PATH}`;
const skill = (name, extra, created = '2026-01-01') => `---\nname: ${name}\ndescription: "Running x. Use to y."\nsource: user 2026-01-01 "x"\ncreated: ${created}\n${extra}---\nbody\n`;
const call = (name, input) => JSON.stringify({ type: 'assistant', timestamp: '2026-02-01T00:00:01Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name, input }] } });
const bash = command => call('Bash', { command });
const session = (cfgDir, id, lines, cwd = REPO) =>
  put(cfgDir, `projects/-p/${id}.jsonl`, [JSON.stringify({ type: 'user', sessionId: id, cwd, timestamp: '2026-02-01T00:00:00Z', message: { role: 'user', content: 'go' } }), ...lines].join('\n') + '\n');
const misses = (bank, cfgDir, ...args) => spawnBank(['skill-misses', ...args], { env: { ...process.env, MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfgDir }, cwd: mkrepo('p') });
const REPO = mkrepo('p'), OTHER = mkrepo('q');

test('skill-misses: a session that ran the match-command before loading the skill is a miss; loaded first (Skill, Read, a Bash cat or a typed /wt) is not', () => {
  const bank = mkbank(), cfgDir = tmp();
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: '(^|[;&|]\\s*)git worktree add\\b'\n"));
  put(bank, 'skills/p/plain/SKILL.md', skill('plain', ''));
  put(bank, 'skills/p/later/SKILL.md', skill('later', "match-command: 'git worktree add'\n", '2026-03-01'));
  session(cfgDir, 'miss0001', [bash('cd /r && git worktree add .worktrees/a -b a'), call('Skill', { skill: 'wt' })]);
  session(cfgDir, 'skil0002', [call('Skill', { skill: 'luna:wt' }), bash('git worktree add x')]);
  session(cfgDir, 'read0003', [call('Read', { file_path: '/b/skills/global/wt/SKILL.md' }), bash('git worktree add y')]);
  session(cfgDir, 'cat00006', [bash('cat ~/bank/skills/global/wt/SKILL.md'), bash('git worktree add w')]);
  session(cfgDir, 'slsh0008', [JSON.stringify({ type: 'user', timestamp: '2026-02-01T00:00:01Z', message: { role: 'user', content: '<command-message>wt</command-message>\n<command-name>/wt</command-name>' } }), bash('git worktree add s')]);
  session(cfgDir, 'hmen0009', [bash("cat > n.md <<'EOF'\nsee skills/global/wt/SKILL.md\nEOF"), bash('git worktree add h')]);
  session(cfgDir, 'none0004', [bash('echo "use git worktree add"')]);
  session(cfgDir, 'hdoc0007', [bash("git commit -F - <<'EOF'\ngit worktree add docs\nEOF")]);
  const r = misses(bank, cfgDir, '--days', '3650');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^wt \(global\): 2\/6 missed \(33%\)$/m);
  assert.match(r.stdout, /^later \(p\): 0\/0 missed$/m, 'a session older than the skill is not counted');
  assert.doesNotMatch(r.stdout, /^plain/m, 'a skill without match-command is not watched');
  const ledger = readFileSync(join(bank, '.cache', 'skill-misses.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(ledger.map(l => [l.session, l.skill, l.scope, l.line]).sort(), [['hmen0009', 'wt', 'global', 3], ['miss0001', 'wt', 'global', 2]]);
});

test('skill-misses: a project skill counts only sessions in its project; the same name in two scopes is two rows', () => {
  const bank = mkbank(), cfgDir = tmp(), proj = REPO.split('/').pop();
  put(bank, `skills/${proj}/wt/SKILL.md`, skill('wt', "match-command: 'git worktree add'\n"));
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: 'git worktree add'\n"));
  session(cfgDir, 'here0001', [bash('git worktree add a')]);
  session(cfgDir, 'else0002', [bash('git worktree add b')], OTHER);
  const r = misses(bank, cfgDir, '--days', '3650');
  assert.match(r.stdout, new RegExp(`^wt \\(${proj}\\): 1/1 missed`, 'm'));
  assert.match(r.stdout, /^wt \(global\): 2\/2 missed/m);
});

test('skill-misses: a rerun rebuilds the ledger instead of appending', () => {
  const bank = mkbank(), cfgDir = tmp();
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: 'git worktree add'\n"));
  session(cfgDir, 'miss0001', [bash('git worktree add a')]);
  misses(bank, cfgDir, '--days', '3650');
  misses(bank, cfgDir, '--days', '3650');
  assert.equal(readFileSync(join(bank, '.cache', 'skill-misses.jsonl'), 'utf8').trim().split('\n').length, 1);
});

test('skill-misses: bad arguments exit 2', () => {
  const bank = mkbank(), cfgDir = tmp();
  assert.equal(misses(bank, cfgDir, '--days', '0').status, 2);
  assert.equal(misses(bank, cfgDir, 'x').status, 2);
});

test('check: an invalid match-command regex is a skill lint error', () => {
  const bank = mkbank();
  put(bank, 'skills/global/bad/SKILL.md', skill('bad', "match-command: '(['\n"));
  const r = spawnBank(['check'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: mkrepo('p') });
  assert.match(r.stdout + r.stderr, /skills\/global\/bad\/SKILL\.md: match-command is not a valid regex/);
});

test('audit snapshot: one skill-use row per learned skill per ended week, zeros included; the current week is left out', () => {
  const bank = mkbank(), cfgDir = tmp(), DAY = 864e5;
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: 'git worktree add'\n"));
  put(bank, 'skills/global/idle/SKILL.md', skill('idle', ''));
  put(bank, 'skills/global/fresh/SKILL.md', skill('fresh', '', today()));
  const past = new Date(Date.now() - 10 * DAY).toISOString(), week = isoWeek(new Date(past));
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
