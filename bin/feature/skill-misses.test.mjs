import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, spawnBank, mkbank, mkrepo } from '../testkit.mjs';

const put = mkput(0);
const skill = (name, extra, created = '2026-01-01') => `---\nname: ${name}\ndescription: "Running x. Use to y."\nsource: user 2026-01-01 "x"\ncreated: ${created}\n${extra}---\nbody\n`;
const call = (name, input) => JSON.stringify({ type: 'assistant', timestamp: '2026-02-01T00:00:01Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name, input }] } });
const bash = command => call('Bash', { command });
const session = (cfgDir, id, lines, cwd = '/Users/x/repo') =>
  put(cfgDir, `projects/-p/${id}.jsonl`, [JSON.stringify({ type: 'user', sessionId: id, cwd, timestamp: '2026-02-01T00:00:00Z', message: { role: 'user', content: 'go' } }), ...lines].join('\n') + '\n');
const misses = (bank, cfgDir, ...args) => spawnBank(['skill-misses', ...args], { env: { ...process.env, MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfgDir }, cwd: mkrepo('p') });

test('skill-misses: a session that ran the match-command before loading the skill is a miss; loaded first (Skill, Read or a Bash cat) is not', () => {
  const bank = mkbank(), cfgDir = tmp();
  put(bank, 'skills/global/wt/SKILL.md', skill('wt', "match-command: '(^|[;&|]\\s*)git worktree add\\b'\n"));
  put(bank, 'skills/p/plain/SKILL.md', skill('plain', ''));
  put(bank, 'skills/p/later/SKILL.md', skill('later', "match-command: 'git worktree add'\n", '2026-03-01'));
  session(cfgDir, 'miss0001', [bash('cd /r && git worktree add .worktrees/a -b a'), call('Skill', { skill: 'wt' })]);
  session(cfgDir, 'skil0002', [call('Skill', { skill: 'luna:wt' }), bash('git worktree add x')]);
  session(cfgDir, 'read0003', [call('Read', { file_path: '/b/skills/global/wt/SKILL.md' }), bash('git worktree add y')]);
  session(cfgDir, 'cat00006', [bash('cat ~/bank/skills/global/wt/SKILL.md'), bash('git worktree add w')]);
  session(cfgDir, 'none0004', [bash('echo "use git worktree add"')]);
  session(cfgDir, 'tmpc0005', [bash('git worktree add z')], '/tmp');
  const r = misses(bank, cfgDir, '--days', '3650');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^wt \(global\): 1\/4 missed \(25%\)$/m);
  assert.match(r.stdout, /^later \(p\): 0\/0 missed$/m, 'a session older than the skill is not counted');
  assert.doesNotMatch(r.stdout, /^plain/m, 'a skill without match-command is not watched');
  const ledger = readFileSync(join(bank, '.cache', 'skill-misses.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(ledger.map(l => [l.session, l.skill, l.scope, l.line]), [['miss0001', 'wt', 'global', 2]]);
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
