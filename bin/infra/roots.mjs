// Infra: bank and framework locations, agy and 9router dirs, agy transcript lookup, missing-bank message. Imports node builtins and infra/config.mjs.
import { existsSync, realpathSync, statSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { cfg } from './config.mjs';

export const HOME = homedir(), CFG = join(HOME, '.config', 'luna-bank');
export const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const cfgBank = () => { try { return realpathSync(join(CFG, 'bank')); } catch { return ''; } };
export const BANK = cfg('paths.memory_bank') || cfgBank() || join(HOME, 'bank');
export const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')}/bin/bank.mjs setup`;
/** @param {string} root @param {string} f */
export const inRoot = (root, f) => { try { const rp = realpathSync(f); return statSync(rp).isFile() && rp.startsWith(realpathSync(root) + sep); } catch { return false; } };

export const claudeProjectsDir = () => join(cfg('paths.claude_config_dir') || join(HOME, '.claude'), 'projects');
export const AGY_SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
export const agyDir = () => cfg('paths.agy_dir') || join(HOME, '.gemini', 'antigravity-cli');
export const routerDir = () => cfg('paths.router_dir') || join(HOME, '.9router');
/** @param {string} logsDir */
export function logsTranscript(logsDir) {
  const short = join(logsDir, 'transcript.jsonl');
  if (existsSync(short)) return short;
  const full = join(logsDir, 'transcript_full.jsonl');
  return existsSync(full) ? full : '';
}
