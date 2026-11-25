// Infra: bank and framework locations, output budget constant, missing-bank message. Imports node builtins and infra/config.mjs.
import { realpathSync, statSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { cfg } from './config.mjs';

export const OUT_MAX = 10000;
export const HOME = homedir(), CFG = join(HOME, '.config', 'luna-bank');
export const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const cfgBank = () => { try { return realpathSync(join(CFG, 'bank')); } catch { return ''; } };
export const BANK = cfg('paths.memory_bank') || cfgBank() || join(HOME, 'bank');
export const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')}/bin/bank.mjs setup`;
export const inRoot = (root, f) => { try { const rp = realpathSync(f); return statSync(rp).isFile() && rp.startsWith(realpathSync(root) + sep); } catch { return false; } };
