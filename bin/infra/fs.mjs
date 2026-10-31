// Infra: generic fs and text helpers. Imports only node builtins and infra.
import { readFileSync, readdirSync, existsSync, statSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { parse } from './frontmatter.mjs';
import { OUT_MAX, inRoot } from './roots.mjs';

const INDEX_W = 80; // clip width
export const realOrSelf = p => { try { return realpathSync(p); } catch { return p; } };
export const underDir = (p, dir) => (realOrSelf(p) + sep).startsWith(realOrSelf(dir) + sep); // realpath prefix check; a missing path compares as itself
export const mds = d => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.md')).sort() : [];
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
export const cap = (s, max = OUT_MAX) => { // must stay < max chars (check fails at >=); opencode `rules --global` passes OC_MAX (no per-command hook cap; check bounds rules+index total)
  if (s.length < max) return s;
  let n = max - 40;
  if (/[\ud800-\udbff]/.test(s[n - 1])) n--;
  return s.slice(0, n) + '\n[truncated to output cap]\n';
};
