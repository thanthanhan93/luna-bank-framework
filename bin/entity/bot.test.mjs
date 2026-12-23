import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import {
  BOT_CONFIG_FILE,
  botContext,
  discoverManagedBots,
  readBotConfig,
  renderBotSoul,
  renderSoul,
} from './bot.mjs';

test('readBotConfig: parses single-repo and multi-repo configs, applies defaults, returns null when absent', () => {
  const root = tmp();
  const emptyDir = join(root, 'plain');
  mkdirSync(emptyDir, { recursive: true });
  assert.equal(readBotConfig(emptyDir), null);

  const multiDir = join(root, 'orcafy');
  mkdirSync(multiDir, { recursive: true });
  writeFileSync(join(multiDir, BOT_CONFIG_FILE), JSON.stringify({
    name: 'Orcafy',
    repos: ['/repos/orca', '/repos/luna-bank-framework'],
    preset: 'company',
  }));
  assert.deepEqual(readBotConfig(multiDir), {
    slug: 'orcafy',
    name: 'Orcafy',
    repos: ['/repos/orca', '/repos/luna-bank-framework'],
    preset: 'company',
  });

  const defaultDir = join(root, 'solo-bot');
  mkdirSync(defaultDir, { recursive: true });
  writeFileSync(join(defaultDir, BOT_CONFIG_FILE), JSON.stringify({
    repos: [' /repos/solo '],
  }));
  assert.deepEqual(readBotConfig(defaultDir), {
    slug: 'solo-bot',
    name: 'solo-bot',
    repos: ['/repos/solo'],
    preset: null,
  });

  const emptyPresetDir = join(root, 'empty-preset');
  mkdirSync(emptyPresetDir, { recursive: true });
  writeFileSync(join(emptyPresetDir, BOT_CONFIG_FILE), JSON.stringify({
    repos: ['/repos/solo'],
    preset: '  ',
  }));
  const emptyConfig = readBotConfig(emptyPresetDir);
  assert.ok(emptyConfig);
  assert.equal(emptyConfig.preset, null);
});

test('readBotConfig: throws clear errors on invalid JSON or invalid fields', () => {
  const root = tmp();
  /** @type {Array<[string, string, RegExp]>} */
  const cases = [
    ['bad-json', '{not json', /invalid bank-bot\.json/],
    ['array', '[]', /expected a JSON object/],
    ['no-repos', JSON.stringify({ name: 'X' }), /repos must be a non-empty array/],
    ['empty-repos', JSON.stringify({ name: 'X', repos: [] }), /repos must be a non-empty array/],
    ['blank-repo', JSON.stringify({ name: 'X', repos: ['  '] }), /repos must be a non-empty array/],
    ['bad-name', JSON.stringify({ name: 123, repos: ['/a'] }), /name must be a string/],
    ['bad-preset', JSON.stringify({ preset: true, repos: ['/a'] }), /preset must be a string/],
  ];
  for (const [slug, body, re] of cases) {
    const dir = join(root, slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, BOT_CONFIG_FILE), body);
    assert.throws(() => readBotConfig(dir), re, slug);
  }
});

test('renderBotSoul and renderSoul: renders single-repo, multi-repo, and static reviewer SOUL without frontmatter', () => {
  const single = renderBotSoul({ name: 'Solo Bot', repos: ['/repos/solo'], preset: 'claude-only' });
  assert.match(single, /^# Solo Bot\n/);
  assert.ok(single.includes('Repo: `/repos/solo`.'), single);
  assert.ok(single.includes('`claude-only` is the standing choice'), single);
  assert.ok(single.includes('any other preset needs the owner before each lead'), single);
  assert.ok(single.includes('/lead <id> claude-only'), single);
  assert.ok(single.includes('Re-read the ticket with `bank backlog show <id>`'), single);
  assert.ok(single.includes('Todo lines with their checks, settled decisions, scope and limits'), single);
  assert.ok(single.includes('never only into a message'), single);
  assert.ok(single.includes('orca worktree set --worktree path:<worktree> --parent-worktree current'), single);
  assert.ok(single.includes('orca agent launch --agent <cli> --model <model> --surface terminal --worktree path:<worktree> --json'), single);
  assert.ok(single.includes('orca orchestration worker-start --terminal <handle> --item <n> --spec-file <file>'), single);
  assert.ok(single.includes('--agent claude --model <model> --effort <level>'), single);
  assert.ok(single.includes('--agent opencode --model <provider/model[#variant]>'), single);
  assert.ok(single.includes('--agent antigravity --model <base-name>-<level>'), single);
  assert.ok(single.includes('commit and post `HANDOFF:`'), single);
  assert.ok(single.includes('prompts/skills/utility/switch-agy-account/SKILL.md'), single);
  assert.ok(single.includes('### Replace a lead'), single);
  assert.ok(single.includes('Another preset needs the owner first.'), single);
  assert.ok(single.includes('otherwise take the question to the owner'), single);
  assert.ok(single.includes('comment the reason and the preset on the ticket'), single);
  /** @param {string} s @param {string} sub */
  const count = (s, sub) => s.split(sub).length - 1;
  assert.equal(count(single, 'I reply in Vietnamese, conclusion first, in plain words'), 1, single);
  assert.equal(count(single, 'Make one Orca Item: key, title and ticket path'), 1, single);
  assert.ok(single.includes('worker-start --terminal <handle> --item <n>'), single);
  assert.equal(count(single, 'Settled tickets run in parallel; one waits only when it needs another'), 1, single);
  assert.ok(single.includes('both load the machine heavily'), single);
  assert.ok(!single.includes('no conflicting load-heavy run'), single);
  assert.doesNotMatch(single, /^---/m);
  assert.doesNotMatch(single, /\{\{[A-Z]+\}\}/);
  assert.ok(single.endsWith('\n') && !single.endsWith('\n\n'));

  const multi = renderSoul({ name: 'Orcafy', repos: ['/repos/a', '/repos/b'], preset: 'cheap' });
  assert.match(multi, /^# Orcafy\n/);
  assert.ok(multi.includes('Repos:\n- `/repos/a`\n- `/repos/b`'), multi);
  assert.ok(multi.includes('/lead <id> cheap'), multi);
  assert.ok(multi.endsWith('\n') && !multi.endsWith('\n\n'));

  const rev = renderSoul('reviewer');
  assert.match(rev, /^# Reviewer\n/);
  assert.ok(rev.includes('You evaluate whether one settled artifact meets the goal under its chosen approach.'));
  assert.throws(() => renderSoul('dispatcher'), /unknown bot: dispatcher/);
  assert.throws(() => renderSoul('brainstormer'), /unknown bot: brainstormer/);
});

test('renderBotSoul: no preset renders the ask-each-time form with no silent cheap default', () => {
  const ask = renderBotSoul({ name: 'Ask Bot', repos: ['/repos/solo'] });
  assert.ok(ask.includes('Propose a preset with a reason and wait for the owner before each lead'), ask);
  assert.ok(!ask.includes('cheap'), ask);
  assert.ok(ask.includes('/lead <id> <preset settled with the owner>'), ask);
  assert.ok(ask.includes('prompts/protocol/dispatch.md'), ask);
  assert.ok(ask.includes('prompts/pstack/models.md'), ask);

  const explicitNull = renderBotSoul({ name: 'Ask Bot', repos: ['/repos/solo'], preset: null });
  assert.equal(explicitNull, ask);
  assert.throws(() => renderBotSoul({ name: 'Bad', repos: ['/repos/solo'], preset: /** @type {any} */ (7) }), /bot preset must be a non-empty string/);
});

test('discoverManagedBots: finds static reviewer, valid template bots, invalid configs, and skips unmanaged dirs', () => {
  const root = tmp();
  mkdirSync(join(root, 'Reviewer'), { recursive: true });
  mkdirSync(join(root, 'orcafy'), { recursive: true });
  writeFileSync(join(root, 'orcafy', BOT_CONFIG_FILE), JSON.stringify({ name: 'Orcafy', repos: ['/repos/a', '/repos/b'], preset: 'cheap' }));
  mkdirSync(join(root, 'ask-bot'), { recursive: true });
  writeFileSync(join(root, 'ask-bot', BOT_CONFIG_FILE), JSON.stringify({ repos: ['/repos/a'] }));
  mkdirSync(join(root, 'broken'), { recursive: true });
  writeFileSync(join(root, 'broken', BOT_CONFIG_FILE), '{bad');
  mkdirSync(join(root, 'unmanaged'), { recursive: true });
  writeFileSync(join(root, 'stray-file.txt'), 'ignore\n');

  const found = discoverManagedBots(root);
  assert.equal(found.length, 4);

  const bySlug = Object.fromEntries(found.map(b => [b.slug, b]));
  assert.equal(bySlug.reviewer?.kind, 'static');
  assert.equal(bySlug.orcafy?.kind, 'template');
  if (bySlug.orcafy?.kind === 'template') assert.deepEqual(bySlug.orcafy.config.repos, ['/repos/a', '/repos/b']);
  assert.equal(bySlug['ask-bot']?.kind, 'template');
  if (bySlug['ask-bot']?.kind === 'template') {
    assert.equal(bySlug['ask-bot'].config.preset, null);
    const soul = renderBotSoul(bySlug['ask-bot'].config);
    assert.ok(soul.includes('Propose a preset with a reason and wait for the owner before each lead'), soul);
    assert.ok(!soul.includes('cheap'), soul);
  }
  assert.equal(bySlug.broken?.kind, 'invalid');
  assert.equal(bySlug.unmanaged, undefined);
});

test('botContext: returns template frontmatter list for bot and null for reviewer or unknown roles', () => {
  assert.deepEqual(botContext('bot'), ['rules', 'skills', 'protocol', 'glossary']);
  assert.equal(botContext('reviewer'), null);
  assert.equal(botContext('dispatcher'), null);
  assert.equal(botContext('brainstormer'), null);
});
