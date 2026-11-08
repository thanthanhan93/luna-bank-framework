// Infra: bank and framework locations, output budget constant, missing-bank message. Imports node builtins and infra/config.mjs.
import { realpathSync, statSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { cfg } from './config.mjs';

export const OUT_MAX = 10000; // output cap in chars (default for cap())
export const HOME = homedir(), CFG = join(HOME, '.config', 'luna-bank'); // CFG: `bank setup` links live here
export const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')); // framework checkout
// Bank: paths.memory_bank (env MEMORY_BANK) > ~/.config/luna-bank/bank (symlink made by `bank setup`) > ~/bank
export const cfgBank = () => { try { return realpathSync(join(CFG, 'bank')); } catch { return ''; } };
export const BANK = cfg('paths.memory_bank') || cfgBank() || join(HOME, 'bank');
export const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')}/bin/bank.mjs setup`;
// .md files under d (relative paths); symlinked dirs are not followed (readdirSync recursive follows them and loops).
// A symlinked .md counts only when its realpath is a file inside the walked root (same rule as search).
export const inRoot = (root, f) => { try { const rp = realpathSync(f); return statSync(rp).isFile() && rp.startsWith(realpathSync(root) + sep); } catch { return false; } };
