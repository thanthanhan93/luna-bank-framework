// Leaf module: bank location and generic git/fs/path/text helpers. Imports nothing from bank.mjs.
import { readFileSync, readdirSync, existsSync, statSync, realpathSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, basename, dirname, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { parse } from './frontmatter.mjs';

const INDEX_W = 80, OUT_MAX = 10000; // clip width; output cap in chars (default for cap())
export { INDEX_W, OUT_MAX };
export const HOME = homedir(), CFG = join(HOME, '.config', 'luna-bank'); // CFG: `bank setup` links live here
export const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..')); // framework checkout
// Bank: $MEMORY_BANK > ~/.config/luna-bank/bank (symlink made by `bank setup`) > ~/bank
const cfgBank = () => { try { return realpathSync(join(CFG, 'bank')); } catch { return ''; } };
export const BANK = process.env.MEMORY_BANK || cfgBank() || join(HOME, 'bank');
export const curateCache = (bank = BANK) => join(bank, '.cache', 'curate'); // background/staged curate run dirs
export const CURATE_CACHE = curateCache();
// One owner of the bank cache's self-ignore: `bank sync` (git add -A) never commits bank.db, curate run dirs or the cost ledger.
export const ensureCacheIgnored = (bank = BANK) => {
  const d = join(bank, '.cache');
  mkdirSync(d, { recursive: true });
  if (!existsSync(join(d, '.gitignore'))) writeFileSync(join(d, '.gitignore'), '*\n');
  return d;
};
export const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..')}/bin/bank.mjs setup`;


export const git = (...a) => {
  const o = typeof a.at(-1) === 'object' && a.at(-1) !== null && !Array.isArray(a.at(-1)) ? a.pop() : {};
  try { return execFileSync('git', a, { cwd: o.cwd || process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim(); } catch { return ''; }
};
export const branch = (cwd) => { const b = git('symbolic-ref', '--short', '-q', 'HEAD', { cwd }); return b && !b.split('/').includes('..') ? b : ''; };
export const project = cwd => {
  const g = git('rev-parse', '--path-format=absolute', '--git-common-dir', { cwd }); if (!g) return '';
  if (g.includes('/.git/modules/')) return basename(g); // submodule
  return basename(g) === '.git' ? basename(dirname(g)) : basename(g).replace(/\.git$/, ''); // bare repo: proj.git -> proj
};
// Project of a transcript record's cwd, one owner: project() while the checkout exists (cached per cwd), else the folder before
// `/.worktrees/`, else the cwd basename. The Claude Code projects-dir slug is lossy (`-` for `/` and `.`), so never parse it.
const projCache = new Map();
export const projectOf = cwd => {
  if (!cwd) return '?';
  if (!projCache.has(cwd)) projCache.set(cwd, (existsSync(cwd) && project(cwd)) || basename(cwd.includes('/.worktrees/') ? cwd.split('/.worktrees/')[0] : cwd));
  return projCache.get(cwd);
};
export const mds = d => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.md')).sort() : [];
// .md files under d (relative paths); symlinked dirs are not followed (readdirSync recursive follows them and loops).
// A symlinked .md counts only when its realpath is a file inside the walked root (same rule as search).
export const inRoot = (root, f) => { try { const rp = realpathSync(f); return statSync(rp).isFile() && rp.startsWith(realpathSync(root) + sep); } catch { return false; } };
// soft: an unreadable dir yields [] for its subtree instead of throwing (serve's rule); default throws (check's rule). A missing d is [] either way.
export const mdsDeep = (d, { soft = false, rel = '', root = d } = {}) => {
  if (!existsSync(d)) return [];
  let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch (e) { if (soft) return []; throw e; }
  return ents.flatMap(e => e.isDirectory() ? mdsDeep(join(d, e.name), { soft, rel: `${rel}${e.name}/`, root }) : e.name.endsWith('.md') && inRoot(root, join(d, e.name)) ? [rel + e.name] : []).sort();
};
export const isDir = p => { try { return statSync(p).isDirectory(); } catch { return false; } }; // broken symlink -> false
export const dirs = d => existsSync(d) ? readdirSync(d).filter(f => isDir(join(d, f))) : [];
export const load2 = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
export const load = file => { try { return parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`bank: skipped ${file}: ${e.code || e.message}`); return null; } };
export const lines = (t, skip) => t.replace(/\n$/, '').split('\n').filter(l => !skip?.test(l)).length;
export const clip = (s, n = INDEX_W) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const clipTag = (s, tag) => clip(s, INDEX_W - (tag.length + 1)) + ' ' + tag; // clip to the index width minus the trailing tag, then append it
export const cap = (s, max = OUT_MAX) => { // must stay < max chars (check fails at >=); opencode `rules --global` passes OC_MAX (no per-command hook cap; check bounds rules+index total)
  if (s.length < max) return s;
  let n = max - 40;
  if (/[\ud800-\udbff]/.test(s[n - 1])) n--;
  return s.slice(0, n) + '\n[truncated to output cap]\n';
};

// `git -C BANK` wrapper; throws; output untrimmed (porcelain).
export const gitBank = (...a) => execFileSync('git', ['-C', BANK, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, maxBuffer: 1 << 26 });
