// Orca role-bot SOUL.md generation and bank memory linking for setup. Used by: bin/feature/setup/setup.mjs.
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BOTS, DEFAULT_BOT_MEMORY, botBankPaths, orcaBotsDir, renderSoul } from '../../entity/bot.mjs';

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

/** @param {string} dest @param {string} target @param {BotSetupCtx} ctx */
function syncMemoryFile(dest, target, ctx) {
  const st = lstatSync(dest, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) return ctx.link(dest, target, false);
  const bankExists = existsSync(target);
  if (st) {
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
  const botsRoot = orcaBotsDir();
  const existing = BOTS.filter(b => existsSync(join(botsRoot, b.name)));
  if (!existing.length) return;
  ctx.section('Orca bots');
  for (const bot of existing) {
    const home = join(botsRoot, bot.name);
    const bank = botBankPaths(bot.name);
    syncSoul(join(home, 'SOUL.md'), renderSoul(bot.name), ctx);
    syncMemoryFile(join(home, 'MEMORY.md'), bank.file, ctx);
    syncMemoryDir(join(home, 'memory'), bank.memDir, ctx);
  }
}
