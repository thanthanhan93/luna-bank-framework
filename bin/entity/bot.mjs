// Orca role-bot table, SOUL.md rendering, and bank memory paths. Used by: bin/feature/setup-bots.mjs, bin/entity/role-map.mjs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cfg } from '../infra/config.mjs';
import { bodyOf } from '../infra/frontmatter.mjs';
import { BANK, HOME, ROOT } from '../infra/roots.mjs';

export const BOTS = [
  { name: 'dispatcher', title: 'Dispatcher', behaviour: 'prompts/commands/dispatcher/SKILL.md' },
  { name: 'brainstormer', title: 'Brainstormer', behaviour: 'prompts/commands/brainstormer/SKILL.md' },
  { name: 'reviewer', title: 'Reviewer', behaviour: 'prompts/agents/reviewer.md' },
];

export const DEFAULT_BOT_MEMORY = '# Memory\n\nOne line per fact, newest first. Longer notes go in memory/<topic>.md.\n';

export const orcaBotsDir = () => cfg('paths.orca_bots_dir') || join(HOME, '.orca', 'bots');

/** @param {string} name */
export function botBankPaths(name) {
  const dir = join(BANK, 'work', 'global', 'bots', name);
  return { dir, file: join(dir, 'MEMORY.md'), memDir: join(dir, 'memory') };
}

/** @param {string} name */
export function renderSoul(name) {
  const bot = BOTS.find(b => b.name === name);
  if (!bot) throw new Error(`unknown bot: ${name}`);
  const raw = readFileSync(join(ROOT, bot.behaviour), 'utf8');
  return `# ${bot.title}\n\n${bodyOf(raw).trim()}\n`;
}
