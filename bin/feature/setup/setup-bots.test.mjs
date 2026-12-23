import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, lstatSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, run, claudeEnv, seedPinnedPstack } from './setup-helpers.mjs';

const DEFAULT_MEM = '# Memory\n\nOne line per fact, newest first. Longer notes go in memory/<topic>.md.\n';

/**
 * @param {string} botsDir
 * @param {string} slug
 * @param {{ memory?: string, topicFile?: [string, string], config?: Record<string, unknown> | string }} [opts]
 */
function seedBot(botsDir, slug, opts = {}) {
  const dir = join(botsDir, slug);
  mkdirSync(join(dir, 'memory'), { recursive: true });
  writeFileSync(join(dir, 'SOUL.md'), `# ${slug} placeholder\n`);
  writeFileSync(join(dir, 'MEMORY.md'), opts.memory ?? DEFAULT_MEM);
  if (opts.topicFile) writeFileSync(join(dir, 'memory', opts.topicFile[0]), opts.topicFile[1]);
  if (opts.config !== undefined) {
    const body = typeof opts.config === 'string' ? opts.config : JSON.stringify(opts.config, null, 2) + '\n';
    writeFileSync(join(dir, 'bank-bot.json'), body);
  }
  const preserved = {
    'AGENTS.md': `# AGENTS ${slug}\n`,
    'CLAUDE.md': `@AGENTS.md\n`,
    'bot.json': JSON.stringify({ name: slug, cli: 'claude' }) + '\n',
  };
  for (const [f, body] of Object.entries(preserved)) writeFileSync(join(dir, f), body);
  return { dir, preserved };
}

test('fresh run renders SOUL.md for multi-repo, single-repo, and static reviewer bots; leaves unmanaged bots and Orca files untouched', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  const multi = seedBot(botsDir, 'orcafy', {
    config: { name: 'Orcafy', repos: ['/repos/orca', '/repos/luna-bank-framework'], preset: 'cheap' },
  });
  const single = seedBot(botsDir, 'solo-bot', {
    config: { name: 'Solo Bot', repos: ['/repos/solo'], preset: 'claude-only' },
  });
  const reviewer = seedBot(botsDir, 'reviewer');
  const unmanaged = seedBot(botsDir, 'personal');
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[Orca bots\]/);

  const multiSoul = readFileSync(join(multi.dir, 'SOUL.md'), 'utf8');
  assert.match(multiSoul, /^# Orcafy\n/);
  assert.ok(multiSoul.includes('Repos:\n- `/repos/orca`\n- `/repos/luna-bank-framework`'), multiSoul);
  assert.ok(multiSoul.includes('`cheap`'), multiSoul);
  assert.ok(multiSoul.includes('Preset: `cheap` is the standing choice; any other preset needs the owner before each lead'), multiSoul);
  assert.ok(multiSoul.includes('orca worktree set --worktree path:<worktree> --parent-worktree current'), multiSoul);
  assert.ok(multiSoul.includes('orca agent launch'), multiSoul);
  assert.ok(multiSoul.includes('--surface terminal'), multiSoul);
  assert.ok(multiSoul.includes('orca orchestration worker-start --terminal <handle>'), multiSoul);
  assert.ok(multiSoul.includes('/lead <id> cheap'), multiSoul);

  const singleSoul = readFileSync(join(single.dir, 'SOUL.md'), 'utf8');
  assert.match(singleSoul, /^# Solo Bot\n/);
  assert.ok(singleSoul.includes('Repo: `/repos/solo`.'), singleSoul);
  assert.ok(singleSoul.includes('`claude-only`'), singleSoul);
  assert.ok(singleSoul.includes('/lead <id> claude-only'), singleSoul);

  const reviewerSoul = readFileSync(join(reviewer.dir, 'SOUL.md'), 'utf8');
  assert.ok(reviewerSoul.includes('# Reviewer'));
  assert.ok(reviewerSoul.includes('You evaluate whether one settled artifact meets the goal under its chosen approach.'));

  for (const [slug, seeded] of /** @type {const} */ ([['orcafy', multi], ['solo-bot', single], ['reviewer', reviewer]])) {
    const soul = readFileSync(join(seeded.dir, 'SOUL.md'), 'utf8');
    assert.doesNotMatch(soul, /^---/m);
    assert.doesNotMatch(soul, /^context:/m);
    assert.doesNotMatch(soul, /\{\{[A-Z]+\}\}/);
    assert.ok(soul.endsWith('\n') && !soul.endsWith('\n\n'), `${slug} SOUL.md must end with single newline`);

    const memLink = join(seeded.dir, 'MEMORY.md');
    const memDirLink = join(seeded.dir, 'memory');
    const bankBot = join(home, 'bank', 'work', 'global', 'bots', slug);
    assert.ok(lstatSync(memLink).isSymbolicLink(), `${slug} MEMORY.md should be symlink`);
    assert.ok(lstatSync(memDirLink).isSymbolicLink(), `${slug} memory/ should be symlink`);
    assert.equal(realpathSync(memLink), realpathSync(join(bankBot, 'MEMORY.md')));
    assert.equal(realpathSync(memDirLink), realpathSync(join(bankBot, 'memory')));

    for (const [f, before] of Object.entries(seeded.preserved)) {
      assert.deepEqual(readFileSync(join(seeded.dir, f)), Buffer.from(before), `${slug} ${f} must be untouched`);
    }
  }

  assert.equal(readFileSync(join(unmanaged.dir, 'SOUL.md'), 'utf8'), '# personal placeholder\n');
  assert.equal(lstatSync(join(unmanaged.dir, 'MEMORY.md')).isSymbolicLink(), false);
  assert.equal(lstatSync(join(unmanaged.dir, 'memory')).isSymbolicLink(), false);
  assert.equal(existsSync(join(home, 'bank', 'work', 'global', 'bots', 'personal')), false);
});

test('existing real MEMORY.md content moves into bank and survives through symlink', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  const customMem = '# Memory\n\n- Fact: project alpha uses port 4777.\n';
  seedBot(botsDir, 'alpha-bot', {
    memory: customMem,
    topicFile: ['topic.md', 'topic detail\n'],
    config: { name: 'Alpha', repos: ['/repos/alpha'], preset: 'cheap' },
  });
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);

  const botMem = join(botsDir, 'alpha-bot', 'MEMORY.md');
  const bankMem = join(home, 'bank', 'work', 'global', 'bots', 'alpha-bot', 'MEMORY.md');
  assert.ok(lstatSync(botMem).isSymbolicLink());
  assert.equal(readFileSync(bankMem, 'utf8'), customMem);
  assert.equal(readFileSync(botMem, 'utf8'), customMem);
  assert.equal(readFileSync(join(botsDir, 'alpha-bot', 'memory', 'topic.md'), 'utf8'), 'topic detail\n');
});

test('second run prints no created or updated lines for Orca bots and exits 0', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  seedBot(botsDir, 'orcafy', { config: { name: 'Orcafy', repos: ['/repos/a', '/repos/b'], preset: 'cheap' } });
  seedBot(botsDir, 'reviewer');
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
  seedBot(botsDir, 'orcafy', { config: { name: 'Orcafy', repos: ['/repos/a'], preset: 'cheap' } });
  const soulBefore = readFileSync(join(botsDir, 'orcafy', 'SOUL.md'), 'utf8');
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[Orca bots\]/);
  assert.equal(readFileSync(join(botsDir, 'orcafy', 'SOUL.md'), 'utf8'), soulBefore);
  assert.equal(lstatSync(join(botsDir, 'orcafy', 'MEMORY.md')).isSymbolicLink(), false);
  assert.equal(existsSync(join(home, 'bank', 'work', 'global', 'bots', 'orcafy')), false);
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

test('invalid bank-bot.json reports conflict, exits 1, and still syncs valid sibling bots', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  seedBot(botsDir, 'broken-bot', { config: '{not json' });
  const good = seedBot(botsDir, 'good-bot', { config: { name: 'Good', repos: ['/repos/good'], preset: 'cheap' } });
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict .*broken-bot\/bank-bot\.json/m);
  assert.match(readFileSync(join(good.dir, 'SOUL.md'), 'utf8'), /^# Good\n/);
});

test('real MEMORY.md plus existing different bank copy reports conflict, exits 1, leaves both untouched', () => {
  const home = tmp(), botsDir = tmp();
  seedPinnedPstack(home);
  const botText = '# Memory\n\n- bot side fact\n';
  const bankText = '# Memory\n\n- bank side fact\n';
  seedBot(botsDir, 'orcafy', { memory: botText, config: { name: 'Orcafy', repos: ['/repos/a'], preset: 'cheap' } });
  const bankMem = join(home, 'bank', 'work', 'global', 'bots', 'orcafy', 'MEMORY.md');
  mkdirSync(join(home, 'bank', 'work', 'global', 'bots', 'orcafy'), { recursive: true });
  writeFileSync(bankMem, bankText);
  const env = claudeEnv(home, { extra: { BANK_ORCA_BOTS_DIR: botsDir } });

  const r = run(env, 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict .*MEMORY\.md/m);
  assert.equal(lstatSync(join(botsDir, 'orcafy', 'MEMORY.md')).isSymbolicLink(), false);
  assert.equal(readFileSync(join(botsDir, 'orcafy', 'MEMORY.md'), 'utf8'), botText);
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
