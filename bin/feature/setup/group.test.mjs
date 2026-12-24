import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnProc } from '../../testkit/proc.mjs';
import { tmp, BASE, SCRIPT } from '../../testkit.mjs';
import { clearProcessedInbox, recordCase, redactText } from '../../entity/group-memory.mjs';

const WORKTREE = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../..'));

function snapshot(path) {
  const st = lstatSync(path);
  if (st.isSymbolicLink()) return { kind: 'symlink', target: readlinkSync(path) };
  if (st.isFile()) return { kind: 'file', data: readFileSync(path).toString('base64') };
  const entries = {};
  for (const name of readdirSync(path).sort()) entries[name] = snapshot(join(path, name));
  return { kind: 'dir', entries };
}

const childEnv = (home, bank) => ({ PATH: BASE, HOME: home, MEMORY_BANK: bank });

test('on then off in an isolated home restores the same links and files', async t => {
  const base = tmp('group-on-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), bot = join(base, 'bot'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(old, 'foreign'),
    join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'), join(home, '.local', 'bin'),
    join(home, '.claude', 'rules'), join(home, '.claude', 'skills'), join(home, '.gemini'),
    join(repo, '.claude', 'skills'), bot,
    join(bank, 'rules', 'global'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'), join(bank, 'guards', 'global', 'other'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md', 'GEMINI.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'rules', 'global', 'old.md'), 'OLD RULE TEXT\n');
  writeFileSync(join(bank, 'me.md'), 'I like short replies.\n');
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [bot] }));
  writeFileSync(join(bank, 'groups', 'cds', 'guide.md'), 'Guide: run the smoke test before opening a PR.\n');
  writeFileSync(join(bank, 'groups', 'cds', 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'Owner wants the PoC today' }) + '\n');
  writeFileSync(join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs'), '// old live skill-nudge guard\n');
  writeFileSync(join(bank, 'guards', 'global', 'other', 'check.mjs'), '// unrelated guard\n');
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(old, 'GEMINI.md'), join(home, '.gemini', 'GEMINI.md'));
  symlinkSync(join(bank, 'rules', 'global'), join(home, '.claude', 'rules', 'bank'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  symlinkSync(join(old, 'foreign'), join(home, '.claude', 'skills', 'keep'));
  const repoLink = join(repo, '.claude', 'skills', 'banklink');
  symlinkSync(relative(dirname(repoLink), join(bank, 'skills', 'repo', 'x')), repoLink);
  symlinkSync(join(old, 'foreign'), join(repo, '.claude', 'skills', 'own'));

  const env = childEnv(home, bank);
  const exec = async args => {
    const c = spawnProc('node', [SCRIPT, ...args], { env, cwd: repo, t });
    return await c.done;
  };
  const before = snapshot(base);
  const on = await exec(['group', 'on']);
  assert.equal(on.code, 0, on.err);
  assert.equal(readlinkSync(join(home, '.config', 'luna-bank', 'framework')), WORKTREE);
  assert.equal(readlinkSync(join(home, '.config', 'opencode', 'plugins', 'memory-bank.js')), join(WORKTREE, 'adapters', 'opencode', 'bank.js'));
  assert.equal(readlinkSync(join(home, '.local', 'bin', 'bank')), join(WORKTREE, 'bin', 'bank.mjs'));
  assert.equal(readlinkSync(join(home, '.claude', 'CLAUDE.md')), join(WORKTREE, 'prompts', 'global', 'CLAUDE.md'));
  assert.equal(readlinkSync(join(home, '.gemini', 'GEMINI.md')), join(WORKTREE, 'prompts', 'global', 'CLAUDE.md'));
  for (const p of [
    join(home, '.claude', 'rules', 'bank'), join(home, '.claude', 'skills', 'learned'),
    join(repo, '.claude', 'skills', 'banklink'),
  ]) assert.throws(() => lstatSync(p), p);
  assert.equal(readlinkSync(join(home, '.claude', 'skills', 'keep')), join(old, 'foreign'));
  assert.equal(readlinkSync(join(repo, '.claude', 'skills', 'own')), join(old, 'foreign'));
  const liveGuard = join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs');
  assert.equal(readFileSync(liveGuard, 'utf8'), readFileSync(join(WORKTREE, 'guards', 'global', 'skill-nudge', 'check.mjs'), 'utf8'));
  assert.equal(readFileSync(join(bank, 'guards', 'global', 'other', 'check.mjs'), 'utf8'), '// unrelated guard\n');

  const glossary = await exec(['context', 'glossary']);
  assert.equal(glossary.code, 0, glossary.err);
  assert.match(glossary.out, /I like short replies\./);
  assert.doesNotMatch(glossary.out, /Owner wants the PoC today/);
  assert.doesNotMatch(glossary.out, /# Bank glossary/);
  assert.doesNotMatch(glossary.out, /OLD RULE TEXT/);

  const inbox = await exec(['context', 'glossary', '--inbox', '--group']);
  assert.equal(inbox.code, 0, inbox.err);
  assert.match(inbox.out, /Owner wants the PoC today/);
  assert.doesNotMatch(inbox.out, /I like short replies\./);

  const part1 = await exec(['context', 'protocol', '--part', '1']);
  assert.equal(part1.code, 0, part1.err);
  assert.match(part1.out, /# Group memory protocol/);
  assert.doesNotMatch(part1.out, /# Memory bank protocol/);
  const part2 = await exec(['context', 'protocol', '--part', '2']);
  assert.equal(part2.code, 0, part2.err);
  assert.match(part2.out, /Guide: run the smoke test before opening a PR\./);

  const sub = await exec(['context', 'subagent', '--cli', 'opencode']);
  assert.equal(sub.code, 0, sub.err);
  assert.match(sub.out, /I like short replies\./);
  assert.match(sub.out, /Guide: run the smoke test before opening a PR\./);
  assert.doesNotMatch(sub.out, /Owner wants the PoC today/);

  const skills = await exec(['skills-sync', '--hook']);
  assert.equal(skills.code, 0, skills.err);
  assert.equal(skills.out, '');

  const off = await exec(['group', 'off']);
  assert.equal(off.code, 0, off.err);
  assert.match(off.out, /group memory: off/);
  assert.equal(readFileSync(liveGuard, 'utf8'), '// old live skill-nudge guard\n');
  assert.deepEqual(snapshot(base), before);
});

test('on fails midway and rolls back to the original tree', async t => {
  const base = tmp('group-on-fail-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(home, '.config', 'luna-bank'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(repo, '.claude', 'skills'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'),
  ]) mkdirSync(d, { recursive: true });
  writeFileSync(join(home, '.config', 'opencode'), 'owner file\n');
  for (const f of ['bank', 'CLAUDE.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs'), '// old live skill-nudge guard\n');
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  const env = childEnv(home, bank);
  const before = snapshot(base);
  const res = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.notEqual(res.code, 0);
  assert.match(res.err, /group memory: on failed/);
  assert.deepEqual(snapshot(base), before);
  const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.equal(status.code, 0, status.err);
  assert.match(status.out, /group memory: off/);
});

test('off leaves an owner file at a managed path, keeps state and finishes on retry', async t => {
  const base = tmp('group-off-conflict-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(repo, '.claude', 'skills'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs'), '// old live skill-nudge guard\n');
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  const env = childEnv(home, bank);
  const before = snapshot(base);
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.equal(on.code, 0, on.err);
  const framework = join(home, '.config', 'luna-bank', 'framework');
  const learned = join(home, '.claude', 'skills', 'learned');
  unlinkSync(framework);
  writeFileSync(framework, 'owner framework\n');
  writeFileSync(learned, 'owner skill\n');
  const off = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.notEqual(off.code, 0);
  assert.match(off.err, /conflict/);
  assert.equal(readFileSync(framework, 'utf8'), 'owner framework\n');
  assert.equal(readFileSync(learned, 'utf8'), 'owner skill\n');
  assert.equal(readlinkSync(join(home, '.local', 'bin', 'bank')), join(old, 'bank'));
  assert.equal(readlinkSync(join(home, '.claude', 'CLAUDE.md')), join(old, 'CLAUDE.md'));
  const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.match(status.out, /group memory: on/);
  unlinkSync(framework);
  unlinkSync(learned);
  const off2 = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.equal(off2.code, 0, off2.err);
  assert.deepEqual(snapshot(base), before);
  const status2 = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.match(status2.out, /group memory: off/);
});

test('off leaves an owner symlink at a managed path, keeps state and finishes on retry', async t => {
  const base = tmp('group-off-own-link-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(old, 'foreign'),
    join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(repo, '.claude', 'skills'),
    join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs'), '// old live skill-nudge guard\n');
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  const framework = join(home, '.config', 'luna-bank', 'framework');
  const claudeMd = join(home, '.claude', 'CLAUDE.md');
  const env = childEnv(home, bank);
  const before = snapshot(base);
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.equal(on.code, 0, on.err);
  assert.equal(readlinkSync(framework), WORKTREE);
  assert.equal(readlinkSync(claudeMd), join(WORKTREE, 'prompts', 'global', 'CLAUDE.md'));
  unlinkSync(framework);
  symlinkSync(join(old, 'foreign'), framework);
  unlinkSync(claudeMd);
  symlinkSync(join(old, 'foreign'), claudeMd);
  const off = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.notEqual(off.code, 0);
  assert.match(off.err, /conflict/);
  assert.equal(readlinkSync(framework), join(old, 'foreign'));
  assert.equal(readlinkSync(claudeMd), join(old, 'foreign'));
  assert.equal(readlinkSync(join(home, '.local', 'bin', 'bank')), join(old, 'bank'));
  assert.equal(readlinkSync(join(home, '.claude', 'skills', 'learned')), join(bank, 'skills', 'global', 'x'));
  const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.match(status.out, /group memory: on/);
  unlinkSync(framework);
  unlinkSync(claudeMd);
  const off2 = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.equal(off2.code, 0, off2.err);
  assert.deepEqual(snapshot(base), before);
  const status2 = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.match(status2.out, /group memory: off/);
});

test('off leaves an owner-modified skill-nudge guard, keeps state and finishes on retry', async t => {
  const base = tmp('group-guard-conflict-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(repo, '.claude', 'skills'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs'), '// old live skill-nudge guard\n');
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  const env = childEnv(home, bank);
  const before = snapshot(base);
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.equal(on.code, 0, on.err);
  const liveGuard = join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs');
  const branchGuard = readFileSync(join(WORKTREE, 'guards', 'global', 'skill-nudge', 'check.mjs'), 'utf8');
  assert.equal(readFileSync(liveGuard, 'utf8'), branchGuard);
  writeFileSync(liveGuard, '// owner changed the guard while on\n');
  const off = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.notEqual(off.code, 0);
  assert.match(off.err, /conflict/);
  assert.equal(readFileSync(liveGuard, 'utf8'), '// owner changed the guard while on\n');
  const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.match(status.out, /group memory: on/);
  writeFileSync(liveGuard, branchGuard);
  const off2 = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.equal(off2.code, 0, off2.err);
  assert.equal(readFileSync(liveGuard, 'utf8'), '// old live skill-nudge guard\n');
  assert.deepEqual(snapshot(base), before);
});

test('on skips the guard deploy when the bank has no skill-nudge guard file, and off stays clean', async t => {
  const base = tmp('group-guard-missing-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(repo, '.claude', 'skills'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  const env = childEnv(home, bank);
  const before = snapshot(base);
  const liveGuard = join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs');
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.equal(on.code, 0, on.err);
  assert.equal(existsSync(liveGuard), false);
  const off = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.equal(off.code, 0, off.err);
  assert.deepEqual(snapshot(base), before);
});

test('on installs skill-nudge check.mjs when only GUARD.md exists, off removes it and restores the tree', async t => {
  const base = tmp('group-guard-file-created-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(repo, '.claude', 'skills'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  const guardDir = join(bank, 'guards', 'global', 'skill-nudge');
  writeFileSync(join(guardDir, 'GUARD.md'), readFileSync(join(WORKTREE, 'guards', 'global', 'skill-nudge', 'GUARD.md'), 'utf8'));
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  const env = childEnv(home, bank);
  const before = snapshot(base);
  const liveGuard = join(guardDir, 'check.mjs');
  const branchGuard = readFileSync(join(WORKTREE, 'guards', 'global', 'skill-nudge', 'check.mjs'), 'utf8');
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.equal(on.code, 0, on.err);
  assert.equal(readFileSync(liveGuard, 'utf8'), branchGuard);
  writeFileSync(liveGuard, '// owner changed the new guard while on\n');
  const off = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.notEqual(off.code, 0);
  assert.match(off.err, /conflict/);
  assert.equal(readFileSync(liveGuard, 'utf8'), '// owner changed the new guard while on\n');
  writeFileSync(liveGuard, branchGuard);
  const off2 = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.equal(off2.code, 0, off2.err);
  assert.equal(existsSync(liveGuard), false);
  assert.deepEqual(snapshot(base), before);
});

test('parallel inbox appends lose no line', async t => {
  const base = tmp('group-par-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo');
  mkdirSync(home, { recursive: true });
  mkdirSync(repo, { recursive: true });
  mkdirSync(join(bank, 'groups', 'cds'), { recursive: true });
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  const env = childEnv(home, bank);
  const children = Array.from({ length: 16 }, (_, i) =>
    spawnProc('node', [SCRIPT, 'group', 'inbox', `line ${i}`], { env, cwd: repo, t }));
  const results = await Promise.all(children.map(c => c.done));
  for (const r of results) assert.equal(r.code, 0, r.err);
  const lines = readFileSync(join(bank, 'groups', 'cds', 'inbox.jsonl'), 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, 16);
  const texts = lines.map(l => JSON.parse(l).text).sort();
  assert.deepEqual(texts, Array.from({ length: 16 }, (_, i) => `line ${i}`).sort());
});

test('group inbox and drop reject an unknown group and do not create it', async t => {
  const base = tmp('group-unknown-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo');
  mkdirSync(home, { recursive: true });
  mkdirSync(repo, { recursive: true });
  mkdirSync(join(bank, 'groups', 'cds'), { recursive: true });
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'groups', 'cds', 'guide.md'), '# Guide\n\n- existing lesson\n');
  const env = childEnv(home, bank);
  const before = snapshot(base);
  for (const sub of ['inbox', 'drop']) {
    const res = await spawnProc('node', [SCRIPT, 'group', sub, '--group', 'cdss', 'owner text'], { env, cwd: repo, t }).done;
    assert.equal(res.code, 2, `${sub}: ${res.err}`);
    assert.match(res.err, /unknown group cdss/, sub);
    assert.equal(existsSync(join(bank, 'groups', 'cdss')), false, sub);
    assert.deepEqual(snapshot(base), before, sub);
  }
  const upper = await spawnProc('node', [SCRIPT, 'group', 'inbox', '--group', 'CDS', 'owner text'], { env, cwd: repo, t }).done;
  assert.equal(upper.code, 2, upper.err);
  assert.match(upper.err, /unknown group CDS/);
  assert.deepEqual(snapshot(base), before);
  const learn = await spawnProc('node', [SCRIPT, 'group', 'learn', '--dry'], { env, cwd: repo, t }).done;
  assert.equal(learn.code, 0, learn.err);
  assert.match(learn.out, /# Group cds/);
  assert.doesNotMatch(`${learn.out}${learn.err}`, /cdss/);
  const okInbox = await spawnProc('node', [SCRIPT, 'group', 'inbox', '--group', 'cds', 'fresh message'], { env, cwd: repo, t }).done;
  assert.equal(okInbox.code, 0, okInbox.err);
  assert.match(readFileSync(join(bank, 'groups', 'cds', 'inbox.jsonl'), 'utf8'), /fresh message/);
  const okDrop = await spawnProc('node', [SCRIPT, 'group', 'drop', '--group', 'cds', 'existing lesson'], { env, cwd: repo, t }).done;
  assert.equal(okDrop.code, 0, okDrop.err);
  assert.doesNotMatch(readFileSync(join(bank, 'groups', 'cds', 'guide.md'), 'utf8'), /existing lesson/);
});

test('planted fake key never reaches inbox.jsonl or cases.jsonl', async t => {
  const base = tmp('group-red-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo');
  mkdirSync(home, { recursive: true });
  mkdirSync(repo, { recursive: true });
  mkdirSync(join(bank, 'groups', 'cds'), { recursive: true });
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  const key = 'AKIAABCDEFGHIJKLMNOP';
  const lesson = `Never print ${key} in output`;
  writeFileSync(join(bank, 'groups', 'cds', 'guide.md'), `# Guide\n\n- ${lesson}\n`);
  const env = childEnv(home, bank);
  const inbox = spawnProc('node', [SCRIPT, 'group', 'inbox', `saw ${key} today`], { env, cwd: repo, t });
  const inboxRes = await inbox.done;
  assert.equal(inboxRes.code, 0, inboxRes.err);
  const drop = spawnProc('node', [SCRIPT, 'group', 'drop', lesson], { env, cwd: repo, t });
  const dropRes = await drop.done;
  assert.equal(dropRes.code, 0, dropRes.err);
  const inboxRaw = readFileSync(join(bank, 'groups', 'cds', 'inbox.jsonl'), 'utf8');
  const casesRaw = readFileSync(join(bank, 'groups', 'cds', 'cases.jsonl'), 'utf8');
  assert.ok(!inboxRaw.includes(key), 'inbox leaks key');
  assert.ok(inboxRaw.includes('[redacted]'), 'inbox lacks redaction marker');
  assert.ok(!casesRaw.includes(key), 'cases leak key');
  assert.ok(casesRaw.includes('[redacted]'), 'cases lack redaction marker');
});

test('short secrets and 12-digit ids are redacted while dates and ordinary numbers survive', async t => {
  const base = tmp('group-red-short-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo');
  mkdirSync(home, { recursive: true });
  mkdirSync(repo, { recursive: true });
  mkdirSync(join(bank, 'groups', 'cds'), { recursive: true });
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  const secret = 'password=short123';
  const id = '123456789012';
  const line = `on 2026-12-23 2026-12-24 there were 42 items with ${secret} and id ${id}`;
  const env = childEnv(home, bank);
  const inboxRes = await spawnProc('node', [SCRIPT, 'group', 'inbox', line], { env, cwd: repo, t }).done;
  assert.equal(inboxRes.code, 0, inboxRes.err);
  const dropRes = await spawnProc('node', [SCRIPT, 'group', 'drop', `Keep ${secret} and ${id} out of output`], { env, cwd: repo, t }).done;
  assert.equal(dropRes.code, 0, dropRes.err);
  const inboxRaw = readFileSync(join(bank, 'groups', 'cds', 'inbox.jsonl'), 'utf8');
  const casesRaw = readFileSync(join(bank, 'groups', 'cds', 'cases.jsonl'), 'utf8');
  for (const [name, raw] of [['inbox', inboxRaw], ['cases', casesRaw]]) {
    assert.ok(!raw.includes('short123'), `${name} leaks short secret`);
    assert.ok(!raw.includes(id), `${name} leaks 12-digit id`);
    assert.ok(raw.includes('[redacted]'), `${name} lacks redaction marker`);
  }
  const text = JSON.parse(inboxRaw.trim().split('\n').pop()).text;
  assert.match(text, /2026-12-23 2026-12-24/);
  assert.match(text, /\b42\b/);
});

test('redacts secrets written in a sentence, including Vietnamese, and keeps ordinary sentences readable', () => {
  const planted = [
    ['mật khẩu là hunter2', 'hunter2'],
    ['mật khẩu của tôi là hunter2', 'hunter2'],
    ['mật khẩu của mình là abc123', 'abc123'],
    ['mật khẩu của chúng tôi là abc123', 'abc123'],
    ['pass abc.def.1', 'abc.def.1'],
    ['PASSWORD=a.b.c', 'a.b.c'],
    ['password=short123', 'short123'],
  ];
  for (const [line, value] of planted) {
    const out = redactText(line);
    assert.ok(!out.includes(value), `${line} leaks ${value}`);
    assert.ok(out.includes('[redacted]'), `${line} lacks redaction marker`);
  }
  const ordinary = [
    'tests pass today',
    'please pass the salt',
    'the tests pass on CI',
    'mật khẩu của tôi rất dài',
    'mật khẩu là gì',
    'nhớ đổi mật khẩu khi xong',
  ];
  for (const line of ordinary) assert.equal(redactText(line), line);
  const kept = [
    'api_key = process.env.FAKE_KEY',
    'token = $VAR',
    'secret = ${SECRET}',
    'password: <your-password>',
    'getPasswordFromVault(arg)',
  ];
  for (const line of kept) assert.equal(redactText(line), line);
  const out = redactText('on 2026-12-23 there were 42 items, id 123456789012, mail a@b.co, phone +84 912 345 678');
  assert.match(out, /2026-12-23/);
  assert.match(out, /\b42\b/);
  assert.ok(!out.includes('123456789012'));
  assert.ok(!out.includes('a@b.co'));
  assert.ok(!out.includes('912 345 678'));
});

test('planted sentence secrets reach no group file', async t => {
  const base = tmp('group-red-sentence-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo');
  mkdirSync(home, { recursive: true });
  mkdirSync(repo, { recursive: true });
  const groupDir = join(bank, 'groups', 'cds');
  mkdirSync(join(groupDir, 'howto'), { recursive: true });
  writeFileSync(join(groupDir, 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(groupDir, 'guide.md'), '# Guide\n\n- existing lesson\n');
  writeFileSync(join(groupDir, 'howto', 'ops.md'), '# Ops\n');
  const planted = [
    ['mật khẩu là hunter2', 'hunter2'],
    ['pass abc.def.1', 'abc.def.1'],
    ['PASSWORD=a.b.c', 'a.b.c'],
  ];
  const env = childEnv(home, bank);
  for (const [line] of planted) {
    const inboxRes = await spawnProc('node', [SCRIPT, 'group', 'inbox', line], { env, cwd: repo, t }).done;
    assert.equal(inboxRes.code, 0, inboxRes.err);
    const dropRes = await spawnProc('node', [SCRIPT, 'group', 'drop', `Keep ${line} out of output`], { env, cwd: repo, t }).done;
    assert.equal(dropRes.code, 0, dropRes.err);
  }
  const files = [
    join(groupDir, 'inbox.jsonl'),
    join(groupDir, 'cases.jsonl'),
    join(groupDir, 'guide.md'),
    join(groupDir, 'howto', 'ops.md'),
  ];
  for (const f of files) {
    const raw = readFileSync(f, 'utf8');
    for (const [, value] of planted) assert.ok(!raw.includes(value), `${f} leaks ${value}`);
  }
});

test('on removes bank skill links in group repo worktrees and off restores them', async t => {
  const base = tmp('group-worktree-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(old, 'foreign'),
    join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(home, '.gemini'),
    join(repo, '.claude', 'skills'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md', 'GEMINI.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs'), '// old live skill-nudge guard\n');
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(old, 'GEMINI.md'), join(home, '.gemini', 'GEMINI.md'));
  execFileSync('git', ['init', '-q'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: repo, stdio: 'ignore' });
  const wt = join(repo, '.worktrees', 'wt');
  mkdirSync(dirname(wt), { recursive: true });
  execFileSync('git', ['worktree', 'add', '-q', '--detach', wt], { cwd: repo, stdio: 'ignore' });
  mkdirSync(join(wt, '.claude', 'skills'), { recursive: true });
  const homeBankLink = join(home, '.claude', 'skills', 'learned');
  symlinkSync(join(bank, 'skills', 'global', 'x'), homeBankLink);
  symlinkSync(join(old, 'foreign'), join(home, '.claude', 'skills', 'keep'));
  const wtBankLink = join(wt, '.claude', 'skills', 'banklink');
  symlinkSync(relative(dirname(wtBankLink), join(bank, 'skills', 'repo', 'x')), wtBankLink);
  symlinkSync(join(old, 'foreign'), join(wt, '.claude', 'skills', 'own'));
  writeFileSync(join(wt, '.claude', 'skills', 'notes.md'), 'owner notes\n');
  const env = childEnv(home, bank);
  const before = snapshot(base);
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.equal(on.code, 0, on.err);
  assert.throws(() => lstatSync(homeBankLink));
  assert.throws(() => lstatSync(wtBankLink));
  assert.equal(readlinkSync(join(wt, '.claude', 'skills', 'own')), join(old, 'foreign'));
  assert.equal(readFileSync(join(wt, '.claude', 'skills', 'notes.md'), 'utf8'), 'owner notes\n');
  const off = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.equal(off.code, 0, off.err);
  assert.deepEqual(snapshot(base), before);
});

test('on hides curate, clean-rules and audit-knowledge links on claude, opencode and agy; off restores them', async t => {
  const base = tmp('group-hidden-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(old, 'foreign'),
    join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'),
    join(home, '.config', 'opencode', 'skills'), join(home, '.config', 'opencode', 'commands'),
    join(home, '.local', 'bin'), join(home, '.claude', 'skills'), join(home, '.gemini', 'config', 'skills'),
    join(repo, '.claude', 'skills'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md', 'GEMINI.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs'), '// old live skill-nudge guard\n');
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(old, 'GEMINI.md'), join(home, '.gemini', 'GEMINI.md'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  const hiddenPaths = [];
  for (const name of ['curate', 'clean-rules', 'audit-knowledge']) {
    for (const p of [
      join(home, '.claude', 'skills', name),
      join(home, '.gemini', 'config', 'skills', name),
      join(home, '.config', 'opencode', 'skills', name),
      join(home, '.config', 'opencode', 'commands', `${name}.md`),
    ]) {
      symlinkSync(join(old, 'framework'), p);
      hiddenPaths.push(p);
    }
  }
  const visible = [
    join(home, '.claude', 'skills', 'session-analysis'),
    join(home, '.gemini', 'config', 'skills', 'session-analysis'),
    join(home, '.config', 'opencode', 'skills', 'session-analysis'),
    join(home, '.config', 'opencode', 'commands', 'session-analysis.md'),
  ];
  for (const p of visible) symlinkSync(join(old, 'framework'), p);
  const keep = join(home, '.claude', 'skills', 'keep');
  symlinkSync(join(old, 'foreign'), keep);
  const env = childEnv(home, bank);
  const exec = async args => await spawnProc('node', [SCRIPT, ...args], { env, cwd: repo, t }).done;
  const before = snapshot(base);
  const on = await exec(['group', 'on']);
  assert.equal(on.code, 0, on.err);
  for (const p of hiddenPaths) assert.throws(() => lstatSync(p), p);
  for (const p of visible) assert.equal(readlinkSync(p), join(old, 'framework'), p);
  assert.equal(readlinkSync(keep), join(old, 'foreign'));
  const off = await exec(['group', 'off']);
  assert.equal(off.code, 0, off.err);
  assert.deepEqual(snapshot(base), before);
});

test('on succeeds when hidden links are missing', async t => {
  const { base, home, repo, env } = switchFixture('group-hidden-missing-');
  for (const p of [
    join(home, '.claude', 'skills', 'curate'),
    join(home, '.claude', 'skills', 'clean-rules'),
    join(home, '.claude', 'skills', 'audit-knowledge'),
    join(home, '.config', 'opencode', 'skills', 'curate'),
    join(home, '.config', 'opencode', 'commands', 'curate.md'),
  ]) assert.equal(existsSync(p), false, p);
  const before = snapshot(base);
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.equal(on.code, 0, on.err);
  const off = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.equal(off.code, 0, off.err);
  assert.deepEqual(snapshot(base), before);
});

function switchFixture(prefix) {
  const base = tmp(prefix);
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'),
    join(home, '.config', 'luna-bank'), join(home, '.config', 'opencode', 'plugins'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(repo, '.claude', 'skills'),
    join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
    join(bank, 'guards', 'global', 'skill-nudge'),
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'guards', 'global', 'skill-nudge', 'check.mjs'), '// old live skill-nudge guard\n');
  symlinkSync(join(old, 'framework'), join(home, '.config', 'luna-bank', 'framework'));
  symlinkSync(join(old, 'memory-bank.js'), join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'));
  symlinkSync(join(old, 'bank'), join(home, '.local', 'bin', 'bank'));
  symlinkSync(join(old, 'CLAUDE.md'), join(home, '.claude', 'CLAUDE.md'));
  symlinkSync(join(bank, 'skills', 'global', 'x'), join(home, '.claude', 'skills', 'learned'));
  return { base, home, bank, repo, old, env: childEnv(home, bank) };
}

test('on updates installed luna-bank plugin cache hooks and off restores them across rounds', async t => {
  const { base, home, repo, env } = switchFixture('group-cache-hooks-');
  const cacheRoot = join(home, '.claude', 'plugins', 'cache', 'luna-bank', 'luna-bank');
  const v1 = join(cacheRoot, 'v1'), v2 = join(cacheRoot, 'v2');
  mkdirSync(join(v1, 'hooks'), { recursive: true });
  mkdirSync(join(v2, 'hooks'), { recursive: true });
  const hooks1 = join(v1, 'hooks', 'hooks.json');
  const hooks2 = join(v2, 'hooks', 'hooks.json');
  const old1 = JSON.stringify({ hooks: { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'old-cache-hook-v1' }] }] } }, null, 2) + '\n';
  const old2 = '{"old":"v2"}\n';
  writeFileSync(hooks1, old1);
  writeFileSync(hooks2, old2);
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({
    plugins: { 'luna-bank@luna-bank': [{ installPath: v1 }, { installPath: v1 }, { version: 'v2' }] },
  }));
  const desired = readFileSync(join(WORKTREE, 'hooks', 'hooks.json'), 'utf8');
  const exec = async args => await spawnProc('node', [SCRIPT, ...args], { env, cwd: repo, t }).done;
  const before = snapshot(base);
  for (let round = 0; round < 2; round++) {
    const on = await exec(['group', 'on']);
    assert.equal(on.code, 0, on.err);
    const installed = readFileSync(hooks1, 'utf8');
    assert.equal(installed, desired);
    assert.equal(readFileSync(hooks2, 'utf8'), desired);
    assert.match(installed, /"resume\|fork"/);
    assert.match(installed, /context glossary --group/);
    const state = JSON.parse(readFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), 'utf8'));
    assert.equal(state.hooks.length, 2);
    const off = await exec(['group', 'off']);
    assert.equal(off.code, 0, off.err);
    assert.equal(readFileSync(hooks1, 'utf8'), old1);
    assert.equal(readFileSync(hooks2, 'utf8'), old2);
    assert.deepEqual(snapshot(base), before);
  }
});

test('on fails cleanly when an installed plugin cache hooks path is not a file', async t => {
  const { base, home, repo, env } = switchFixture('group-cache-hooks-dir-');
  const v1 = join(home, '.claude', 'plugins', 'cache', 'luna-bank', 'luna-bank', 'v1');
  mkdirSync(join(v1, 'hooks', 'hooks.json'), { recursive: true });
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({
    plugins: { 'luna-bank@luna-bank': [{ installPath: v1 }] },
  }));
  const before = snapshot(base);
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.notEqual(on.code, 0);
  assert.match(on.err, /group memory: .*hooks/);
  assert.deepEqual(snapshot(base), before);
  const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.equal(status.code, 0, status.err);
  assert.match(status.out, /group memory: off/);
});

test('on fails cleanly when installed_plugins.json is malformed', async t => {
  const { base, home, repo, env } = switchFixture('group-installed-plugins-bad-');
  mkdirSync(join(home, '.claude', 'plugins'), { recursive: true });
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), 'not json\n');
  const before = snapshot(base);
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.notEqual(on.code, 0);
  assert.match(on.err, /group memory: .*installed_plugins/);
  assert.deepEqual(snapshot(base), before);
  const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.equal(status.code, 0, status.err);
  assert.match(status.out, /group memory: off/);
});

test('on fails cleanly when the installed plugins directory is unreadable', async t => {
  const { base, home, repo, env } = switchFixture('group-plugins-unreadable-');
  const pluginsDir = join(home, '.claude', 'plugins');
  const v1 = join(pluginsDir, 'cache', 'luna-bank', 'luna-bank', 'v1');
  mkdirSync(join(v1, 'hooks'), { recursive: true });
  const hooks = join(v1, 'hooks', 'hooks.json');
  const old = '{"old":"cache"}\n';
  writeFileSync(hooks, old);
  const installedPath = join(pluginsDir, 'installed_plugins.json');
  writeFileSync(installedPath, JSON.stringify({
    plugins: { 'luna-bank@luna-bank': [{ installPath: v1 }] },
  }));
  const before = snapshot(base);
  chmodSync(pluginsDir, 0o000);
  try {
    try { lstatSync(installedPath); t.skip('directory mode does not deny read'); return; }
    catch {}
    const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
    assert.equal(on.code, 1);
    assert.match(on.err, /group memory: on failed/);
    assert.ok(on.err.includes(installedPath), on.err);
    const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
    assert.equal(status.code, 0, status.err);
    assert.match(status.out, /group memory: off/);
  } finally {
    chmodSync(pluginsDir, 0o755);
  }
  assert.equal(readFileSync(hooks, 'utf8'), old);
  assert.deepEqual(snapshot(base), before);
});

test('on fails cleanly when a plugin cache hooks directory is unreadable', async t => {
  const { base, home, repo, env } = switchFixture('group-cache-hooks-unreadable-');
  const v1 = join(home, '.claude', 'plugins', 'cache', 'luna-bank', 'luna-bank', 'v1');
  const hooksDir = join(v1, 'hooks');
  mkdirSync(hooksDir, { recursive: true });
  const hooks = join(hooksDir, 'hooks.json');
  const old = '{"old":"cache"}\n';
  writeFileSync(hooks, old);
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({
    plugins: { 'luna-bank@luna-bank': [{ installPath: v1 }] },
  }));
  const before = snapshot(base);
  chmodSync(hooksDir, 0o000);
  try {
    try { lstatSync(hooks); t.skip('directory mode does not deny read'); return; }
    catch {}
    const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
    assert.equal(on.code, 1);
    assert.match(on.err, /group memory: on failed/);
    assert.ok(on.err.includes(hooks), on.err);
    const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
    assert.equal(status.code, 0, status.err);
    assert.match(status.out, /group memory: off/);
  } finally {
    chmodSync(hooksDir, 0o755);
  }
  assert.equal(readFileSync(hooks, 'utf8'), old);
  assert.deepEqual(snapshot(base), before);
});

test('off leaves an owner-modified plugin cache hooks file, keeps state and finishes on retry', async t => {
  const { base, home, repo, env } = switchFixture('group-cache-hooks-conflict-');
  const v1 = join(home, '.claude', 'plugins', 'cache', 'luna-bank', 'luna-bank', 'v1');
  mkdirSync(join(v1, 'hooks'), { recursive: true });
  const hooks = join(v1, 'hooks', 'hooks.json');
  const old = '{"old":"cache"}\n';
  writeFileSync(hooks, old);
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({
    plugins: { 'luna-bank@luna-bank': [{ installPath: v1 }] },
  }));
  const desired = readFileSync(join(WORKTREE, 'hooks', 'hooks.json'), 'utf8');
  const before = snapshot(base);
  const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
  assert.equal(on.code, 0, on.err);
  assert.equal(readFileSync(hooks, 'utf8'), desired);
  writeFileSync(hooks, '// owner changed cache hooks while on\n');
  const off = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.notEqual(off.code, 0);
  assert.match(off.err, /conflict/);
  assert.equal(readFileSync(hooks, 'utf8'), '// owner changed cache hooks while on\n');
  const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
  assert.match(status.out, /group memory: on/);
  writeFileSync(hooks, desired);
  const off2 = await spawnProc('node', [SCRIPT, 'group', 'off'], { env, cwd: repo, t }).done;
  assert.equal(off2.code, 0, off2.err);
  assert.equal(readFileSync(hooks, 'utf8'), old);
  assert.deepEqual(snapshot(base), before);
});

test('on rolls back updated plugin cache hooks when a later hook write fails', async t => {
  const { base, home, repo, env } = switchFixture('group-cache-hooks-rollback-');
  const cacheRoot = join(home, '.claude', 'plugins', 'cache', 'luna-bank', 'luna-bank');
  const v1 = join(cacheRoot, 'v1'), v2 = join(cacheRoot, 'v2');
  mkdirSync(join(v1, 'hooks'), { recursive: true });
  mkdirSync(join(v2, 'hooks'), { recursive: true });
  const hooks1 = join(v1, 'hooks', 'hooks.json');
  const hooks2 = join(v2, 'hooks', 'hooks.json');
  const old1 = '{"old":"v1"}\n';
  writeFileSync(hooks1, old1);
  writeFileSync(hooks2, '{"old":"v2"}\n');
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({
    plugins: { 'luna-bank@luna-bank': [{ installPath: v1 }, { installPath: v2 }] },
  }));
  const dir2 = dirname(hooks2);
  chmodSync(dir2, 0o555);
  try {
    try {
      writeFileSync(join(dir2, '.probe'), 'x');
      unlinkSync(join(dir2, '.probe'));
      t.skip('directory mode does not deny write');
      return;
    } catch {}
    const before = snapshot(base);
    const on = await spawnProc('node', [SCRIPT, 'group', 'on'], { env, cwd: repo, t }).done;
    assert.notEqual(on.code, 0);
    assert.match(on.err, /group memory: on failed/);
    assert.equal(readFileSync(hooks1, 'utf8'), old1);
    assert.deepEqual(snapshot(base), before);
    const status = await spawnProc('node', [SCRIPT, 'group', 'status'], { env, cwd: repo, t }).done;
    assert.equal(status.code, 0, status.err);
    assert.match(status.out, /group memory: off/);
  } finally {
    chmodSync(dir2, 0o755);
  }
});

test('recordCase on unreadable cases file throws and does not overwrite', async t => {
  const base = tmp('group-cases-');
  const bank = join(base, 'bank');
  const dir = join(bank, 'groups', 'cds');
  mkdirSync(dir, { recursive: true });
  const casesFile = join(dir, 'cases.jsonl');
  const old = JSON.stringify({ at: '2026-12-20T00:00:00.000Z', text: 'old', lesson: 'Old.', count: 1, status: 'active' }) + '\n';
  writeFileSync(casesFile, old);
  chmodSync(casesFile, 0o000);
  try {
    try { readFileSync(casesFile); t.skip('file mode does not deny read'); return; }
    catch {}
    assert.throws(() => recordCase('cds', { text: 'new', lesson: 'New.', at: '2026-12-23T00:00:00.000Z' }, bank));
  } finally {
    chmodSync(casesFile, 0o644);
  }
  assert.equal(readFileSync(casesFile, 'utf8'), old);
});

test('recordCase on malformed cases file throws and does not rewrite', async () => {
  const base = tmp('group-cases-malformed-');
  const bank = join(base, 'bank');
  const dir = join(bank, 'groups', 'cds');
  mkdirSync(dir, { recursive: true });
  const casesFile = join(dir, 'cases.jsonl');
  const old = JSON.stringify({ at: '2026-12-20T00:00:00.000Z', text: 'old', lesson: 'Old.', count: 1, status: 'active' }) + '\n';
  const raw = old + 'not valid json\n';
  writeFileSync(casesFile, raw);
  assert.throws(() => recordCase('cds', { text: 'new', lesson: 'New.', at: '2026-12-23T00:00:00.000Z' }, bank), /cases/i);
  assert.equal(readFileSync(casesFile, 'utf8'), raw);
});

test('clearProcessedInbox on unreadable inbox throws and does not overwrite', async t => {
  const base = tmp('group-inbox-unreadable-');
  const bank = join(base, 'bank');
  const dir = join(bank, 'groups', 'cds');
  mkdirSync(dir, { recursive: true });
  const inboxFile = join(dir, 'inbox.jsonl');
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'keep me' });
  writeFileSync(inboxFile, line + '\n');
  chmodSync(inboxFile, 0o000);
  try {
    try { readFileSync(inboxFile); t.skip('file mode does not deny read'); return; }
    catch {}
    assert.throws(() => clearProcessedInbox('cds', [line], bank));
  } finally {
    chmodSync(inboxFile, 0o644);
  }
  assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
});
