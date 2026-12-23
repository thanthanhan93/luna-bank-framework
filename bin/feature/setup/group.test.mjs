import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnProc } from '../../testkit/proc.mjs';
import { tmp, BASE, SCRIPT } from '../../testkit.mjs';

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
  ]) mkdirSync(d, { recursive: true });
  for (const f of ['memory-bank.js', 'bank', 'CLAUDE.md', 'GEMINI.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'rules', 'global', 'old.md'), 'OLD RULE TEXT\n');
  writeFileSync(join(bank, 'me.md'), 'I like short replies.\n');
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [bot] }));
  writeFileSync(join(bank, 'groups', 'cds', 'guide.md'), 'Guide: run the smoke test before opening a PR.\n');
  writeFileSync(join(bank, 'groups', 'cds', 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'Owner wants the PoC today' }) + '\n');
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

  const glossary = await exec(['context', 'glossary']);
  assert.equal(glossary.code, 0, glossary.err);
  assert.match(glossary.out, /I like short replies\./);
  assert.match(glossary.out, /Owner wants the PoC today/);
  assert.doesNotMatch(glossary.out, /# Bank glossary/);
  assert.doesNotMatch(glossary.out, /OLD RULE TEXT/);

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
  assert.deepEqual(snapshot(base), before);
});

test('on fails midway and rolls back to the original tree', async t => {
  const base = tmp('group-on-fail-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = join(base, 'repo'), old = join(base, 'old');
  for (const d of [
    join(old, 'framework'), join(home, '.config', 'luna-bank'), join(home, '.local', 'bin'),
    join(home, '.claude', 'skills'), join(repo, '.claude', 'skills'), join(bank, 'skills', 'global', 'x'), join(bank, 'groups', 'cds'),
  ]) mkdirSync(d, { recursive: true });
  writeFileSync(join(home, '.config', 'opencode'), 'owner file\n');
  for (const f of ['bank', 'CLAUDE.md']) writeFileSync(join(old, f), `old ${f}\n`);
  writeFileSync(join(bank, 'groups', 'cds', 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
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
