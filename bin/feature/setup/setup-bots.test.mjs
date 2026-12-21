import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, lstatSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, run, claudeEnv, seedPinnedPstack } from './setup-helpers.mjs';

const BOT_NAMES = /** @type {const} */ (['dispatcher', 'brainstormer', 'reviewer']);
const DEFAULT_MEM = '# Memory\n\nOne line per fact, newest first. Longer notes go in memory/<topic>.md.\n';

/** @param {string} botsDir @param {string} name @param {{ memory?: string, topicFile?: [string, string] }} [opts] */
function seedBot(botsDir, name, opts = {}) {
  const dir = join(botsDir, name);
  mkdirSync(join(dir, 'memory'), { recursive: true });
  writeFileSync(join(dir, 'SOUL.md'), `# ${name} placeholder\n`);
  writeFileSync(join(dir, 'MEMORY.md'), opts.memory ?? DEFAULT_MEM);
  if (opts.topicFile) writeFileSync(join(dir, 'memory', opts.topicFile[0]), opts.topicFile[1]);
  const preserved = {
    'AGENTS.md': `# AGENTS ${name}\n`,
    'CLAUDE.md': `@AGENTS.md\n`,
    'bot.json': JSON.stringify({ name, cli: 'claude' }) + '\n',
  };
  for (const [f, body] of Object.entries(preserved)) writeFileSync(join(dir, f), body);
  return { dir, preserved };
}

test('fresh run writes SOUL.md from behaviour files, links MEMORY.md and memory/, leaves Orca files untouched', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  const seeded = Object.fromEntries(BOT_NAMES.map(n => [n, seedBot(botsDir, n)]));
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[Orca bots\]/);

  const distinctive = {
    dispatcher: [
      '# Dispatcher',
      'This session is the dispatcher of the current project until the user ends it.',
      'cat ~/.config/luna-bank/framework/prompts/commands/dispatcher/SKILL.md',
    ],
    brainstormer: [
      '# Brainstormer',
      'This session is a brainstormer of the current project until the user ends it.',
      'cat ~/.config/luna-bank/framework/prompts/commands/brainstormer/SKILL.md',
    ],
    reviewer: ['# Reviewer', 'You evaluate whether one settled artifact meets the goal under its chosen approach.'],
  };

  for (const name of BOT_NAMES) {
    const { dir, preserved } = seeded[name];
    const soul = readFileSync(join(dir, 'SOUL.md'), 'utf8');
    for (const line of distinctive[name]) assert.ok(soul.includes(line), `${name} SOUL.md missing ${line}`);
    if (name !== 'reviewer') {
      const read = `cat ~/.config/luna-bank/framework/prompts/commands/${name}/SKILL.md`;
      assert.equal(soul.split(read).length, 2, `${name} reads its role once`);
      assert.ok(soul.indexOf(read) < soul.indexOf('**Bot setup.**'), `${name} reads its role before setup`);
      assert.match(soul, /first tool call in every new chat, before any reply/);
      assert.match(soul, /even when the first message comes from Orca/);
      assert.match(soul, /first heading/);
    }
    assert.doesNotMatch(soul, /^---/m);
    assert.doesNotMatch(soul, /^context:/m);
    assert.doesNotMatch(soul, /disable-model-invocation/);
    assert.ok(soul.endsWith('\n') && !soul.endsWith('\n\n'), `${name} SOUL.md must end with single newline`);

    const memLink = join(dir, 'MEMORY.md');
    const memDirLink = join(dir, 'memory');
    const bankBot = join(home, 'bank', 'work', 'global', 'bots', name);
    assert.ok(lstatSync(memLink).isSymbolicLink(), `${name} MEMORY.md should be symlink`);
    assert.ok(lstatSync(memDirLink).isSymbolicLink(), `${name} memory/ should be symlink`);
    assert.equal(realpathSync(memLink), realpathSync(join(bankBot, 'MEMORY.md')));
    assert.equal(realpathSync(memDirLink), realpathSync(join(bankBot, 'memory')));

    for (const [f, before] of Object.entries(preserved)) {
      assert.deepEqual(readFileSync(join(dir, f)), Buffer.from(before), `${name} ${f} must be untouched`);
    }
  }
});

test('existing real MEMORY.md content moves into bank and survives through symlink', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  const customMem = '# Memory\n\n- Fact: project alpha uses port 4777.\n';
  seedBot(botsDir, 'dispatcher', { memory: customMem, topicFile: ['topic.md', 'topic detail\n'] });
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);

  const botMem = join(botsDir, 'dispatcher', 'MEMORY.md');
  const bankMem = join(home, 'bank', 'work', 'global', 'bots', 'dispatcher', 'MEMORY.md');
  assert.ok(lstatSync(botMem).isSymbolicLink());
  assert.equal(readFileSync(bankMem, 'utf8'), customMem);
  assert.equal(readFileSync(botMem, 'utf8'), customMem);
  assert.equal(readFileSync(join(botsDir, 'dispatcher', 'memory', 'topic.md'), 'utf8'), 'topic detail\n');
});

test('second run prints no created or updated lines for Orca bots and exits 0', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  for (const n of BOT_NAMES) seedBot(botsDir, n);
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const first = run(env, 'setup');
  assert.equal(first.status, 0, first.stdout + first.stderr);

  const second = run(env, 'setup');
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.doesNotMatch(second.stdout, /^(created|updated) /m);
  assert.match(second.stdout, /^ok .*SOUL\.md/m);
  assert.match(second.stdout, /^ok .*MEMORY\.md/m);
});

test('--dry changes nothing for seeded bots', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  seedBot(botsDir, 'reviewer');
  const soulBefore = readFileSync(join(botsDir, 'reviewer', 'SOUL.md'), 'utf8');
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[Orca bots\]/);
  assert.equal(readFileSync(join(botsDir, 'reviewer', 'SOUL.md'), 'utf8'), soulBefore);
  assert.equal(lstatSync(join(botsDir, 'reviewer', 'MEMORY.md')).isSymbolicLink(), false);
  assert.equal(existsSync(join(home, 'bank', 'work', 'global', 'bots', 'reviewer')), false);
});

test('missing bot homes: no Orca bots section and nothing created', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /\[Orca bots\]/);
  assert.equal(existsSync(join(home, 'bank', 'work', 'global', 'bots')), false);
});

test('real MEMORY.md plus existing different bank copy reports conflict, exits 1, leaves both untouched', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  const botText = '# Memory\n\n- bot side fact\n';
  const bankText = '# Memory\n\n- bank side fact\n';
  seedBot(botsDir, 'brainstormer', { memory: botText });
  const bankMem = join(home, 'bank', 'work', 'global', 'bots', 'brainstormer', 'MEMORY.md');
  mkdirSync(join(home, 'bank', 'work', 'global', 'bots', 'brainstormer'), { recursive: true });
  writeFileSync(bankMem, bankText);
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict .*MEMORY\.md/m);
  assert.equal(lstatSync(join(botsDir, 'brainstormer', 'MEMORY.md')).isSymbolicLink(), false);
  assert.equal(readFileSync(join(botsDir, 'brainstormer', 'MEMORY.md'), 'utf8'), botText);
  assert.equal(readFileSync(bankMem, 'utf8'), bankText);
});

test('foreign symlink at bot MEMORY.md with absent bank copy reports conflict and exits 1 under --dry', () => {
  const home = tmp(), botsDir = tmp(), foreign = join(tmp(), 'elsewhere.md');
  seedPinnedPstack(home);
  seedBot(botsDir, 'reviewer');
  writeFileSync(foreign, 'foreign\n');
  const botMem = join(botsDir, 'reviewer', 'MEMORY.md');
  unlinkSync(botMem);
  symlinkSync(foreign, botMem);
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup', '--dry');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict .*MEMORY\.md/m);
});
