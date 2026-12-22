// Orca role-bot SOUL.md generation and bank memory linking for setup. Used by: bin/feature/setup/setup.mjs.
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEFAULT_BOT_MEMORY, botBankPaths, discoverManagedBots, orcaBotsDir, renderBotSoul, renderSoul } from '../../entity/bot.mjs';

/**
 * @typedef {{
 *   dry: boolean,
 *   link: (dest: string, target: string, isDir?: boolean) => void,
 *   say: (st: string, p: string, t?: string) => void,
 *   section: (title: string) => void,
 *   addConflict: () => void,
 * }} BotSetupCtx
 */

/** @param {string} soulPath @param {string} content @param {BotSetupCtx} ctx */
function syncSoul(soulPath, content, ctx) {
  const st = lstatSync(soulPath, { throwIfNoEntry: false });
  if (st) {
    if (st.isSymbolicLink() || !st.isFile()) { ctx.addConflict(); return ctx.say('conflict', soulPath); }
    if (readFileSync(soulPath, 'utf8') === content) return ctx.say('ok', soulPath);
    if (ctx.dry) return ctx.say('would update', soulPath);
    writeFileSync(soulPath, content);
    return ctx.say('updated', soulPath);
  }
  if (ctx.dry) return ctx.say('would create', soulPath);
  writeFileSync(soulPath, content);
  ctx.say('created', soulPath);
}

/** @param {string} a @param {string} b */
function sameFile(a, b) {
  return readFileSync(a).equals(readFileSync(b));
}

/** @param {string} a @param {string} b */
function sameTree(a, b) {
  const list = (/** @type {string} */ d) => readdirSync(d, { recursive: true }).map(String).sort();
  const entries = list(a);
  if (entries.join('\0') !== list(b).join('\0')) return false;
  return entries.every(rel => {
    const sa = lstatSync(join(a, rel)), sb = lstatSync(join(b, rel));
    if (sa.isDirectory() && sb.isDirectory()) return true;
    return sa.isFile() && sb.isFile() && sameFile(join(a, rel), join(b, rel));
  });
}

/** @param {string} dest @param {string} target @param {boolean} isDir @param {BotSetupCtx} ctx */
function relinkRestoredCopy(dest, target, isDir, ctx) {
  if (ctx.dry) return ctx.say('would relink', dest, target);
  rmSync(dest, { recursive: true, force: true });
  symlinkSync(target, dest, process.platform === 'win32' && isDir ? 'junction' : undefined);
  ctx.say('relinked', dest, target);
}

/** @param {string} dest @param {string} target @param {BotSetupCtx} ctx */
function syncMemoryFile(dest, target, ctx) {
  const st = lstatSync(dest, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) return ctx.link(dest, target, false);
  const bankExists = existsSync(target);
  if (st) {
    if (bankExists && st.isFile() && lstatSync(target).isFile() && sameFile(dest, target)) return relinkRestoredCopy(dest, target, false, ctx);
    if (bankExists || !st.isFile()) { ctx.addConflict(); return ctx.say('conflict', dest, target); }
    if (ctx.dry) { ctx.say('would create', target); return ctx.say('would create', dest, target); }
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(dest, target);
    unlinkSync(dest);
    ctx.say('created', target);
    return ctx.link(dest, target, false);
  }
  if (!bankExists) {
    if (ctx.dry) { ctx.say('would create', target); return ctx.say('would create', dest, target); }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, DEFAULT_BOT_MEMORY);
    ctx.say('created', target);
  }
  ctx.link(dest, target, false);
}

/** @param {string} dest @param {string} target @param {BotSetupCtx} ctx */
function syncMemoryDir(dest, target, ctx) {
  const st = lstatSync(dest, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) return ctx.link(dest, target, true);
  const bankExists = existsSync(target);
  if (st) {
    if (bankExists && st.isDirectory() && lstatSync(target).isDirectory() && sameTree(dest, target)) return relinkRestoredCopy(dest, target, true, ctx);
    if (bankExists || !st.isDirectory()) { ctx.addConflict(); return ctx.say('conflict', dest, target); }
    if (ctx.dry) { ctx.say('would create', target); return ctx.say('would create', dest, target); }
    mkdirSync(target, { recursive: true });
    cpSync(dest, target, { recursive: true });
    rmSync(dest, { recursive: true, force: true });
    ctx.say('created', target);
    return ctx.link(dest, target, true);
  }
  if (!bankExists) {
    if (ctx.dry) { ctx.say('would create', target); return ctx.say('would create', dest, target); }
    mkdirSync(target, { recursive: true });
    ctx.say('created', target);
  }
  ctx.link(dest, target, true);
}

/** @param {BotSetupCtx} ctx */
export function botsStep(ctx) {
  const bots = discoverManagedBots(orcaBotsDir());
  if (!bots.length) return;
  ctx.section('Orca bots');
  for (const entry of bots) {
    if (entry.kind === 'invalid') {
      ctx.addConflict();
      ctx.say('conflict', entry.configPath, entry.error);
      continue;
    }
    const bank = botBankPaths(entry.slug);
    const soul = entry.kind === 'static' ? renderSoul(entry.bot.name) : renderBotSoul(entry.config);
    syncSoul(join(entry.dir, 'SOUL.md'), soul, ctx);
    syncMemoryFile(join(entry.dir, 'MEMORY.md'), bank.file, ctx);
    syncMemoryDir(join(entry.dir, 'memory'), bank.memDir, ctx);
  }
}
