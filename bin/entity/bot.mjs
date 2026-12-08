// Orca role-bot table, SOUL.md rendering, context list, and bank memory paths. Used by: bin/feature/setup/setup-bots.mjs, bin/entity/role-map.mjs, bin/feature/session/context.mjs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cfg } from '../infra/config.mjs';
import { bodyOf, parse } from '../infra/frontmatter.mjs';
import { BANK, HOME, ROOT } from '../infra/roots.mjs';

export const BOTS = [
  { name: 'dispatcher', title: 'Dispatcher', behaviour: 'prompts/bots/dispatcher.md' },
  { name: 'brainstormer', title: 'Brainstormer', behaviour: 'prompts/bots/brainstormer.md' },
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

/** @param {string} name @returns {string[] | null} */
export function botContext(name) {
  const bot = BOTS.find(b => b.name === name);
  if (!bot) return null;
  const { fm } = parse(readFileSync(join(ROOT, bot.behaviour), 'utf8'));
  if (!fm || !Object.hasOwn(fm, 'context')) return null;
  if (Array.isArray(fm.context)) return fm.context.map((/** @type {unknown} */ s) => String(s).trim()).filter(Boolean);
  if (typeof fm.context === 'string') return fm.context.split(',').map(s => s.trim()).filter(Boolean);
  return null;
}
