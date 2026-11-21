// Infra: generic fs and text helpers. Imports only node builtins and infra.
import { readFileSync, readdirSync, existsSync, statSync, realpathSync } from 'node:fs';
import { join, resolve, isAbsolute, sep, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { parse } from './frontmatter.mjs';
import { OUT_MAX, inRoot } from './roots.mjs';

const INDEX_W = 80; // clip width
// Resolve through symlinks; for a missing path, resolve the nearest existing ancestor and rejoin the missing tail.
export const realOrSelf = p => {
  if (!p) return p;
  try { return realpathSync(p); } catch {}
  const tail = [];
  let cur = resolve(p);
  while (true) {
    try { return join(realpathSync(cur), ...tail); } catch {}
    const parent = dirname(cur);
    if (parent === cur) return p;
    tail.unshift(basename(cur));
    cur = parent;
  }
};
// True when p is the OS temp dir or /tmp, or under one of them (realpath): test and eval sessions run there.
export const underTmp = p => !!p && [tmpdir(), '/tmp'].some(t => { const r = realOrSelf(p), d = realOrSelf(t); return r === d || r.startsWith(d + sep); });
export const underDir = (p, dir) => (realOrSelf(p) + sep).startsWith(realOrSelf(dir) + sep); // realpath prefix check; missing paths resolve from nearest existing ancestor
// root-joined absolute path of an untrusted relative target, or null when absolute, has `..`, or leaves root.
export function safePath(root, rel) {
  if (typeof rel !== 'string' || !rel || isAbsolute(rel) || rel.split(/[\\/]/).some(s => s === '..')) return null;
  const base = resolve(root), full = resolve(base, rel);
  return full.startsWith(base + sep) ? full : null;
}
export const mds = d => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.md')).sort() : [];
// soft: an unreadable dir yields [] for its subtree instead of throwing (serve's rule); default throws (check's rule). A missing d is [] either way.
// keep(rel): which files to list, by path relative to d.
export const filesDeep = (d, { soft = false, keep = () => true, rel = '', root = d } = {}) => {
  if (!existsSync(d)) return [];
  let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch (e) { if (soft) return []; throw e; }
  return ents.flatMap(e => e.isDirectory() ? filesDeep(join(d, e.name), { soft, keep, rel: `${rel}${e.name}/`, root }) : keep(rel + e.name) && inRoot(root, join(d, e.name)) ? [rel + e.name] : []).sort();
};
export const mdsDeep = (d, { soft = false } = {}) => filesDeep(d, { soft, keep: f => f.endsWith('.md') });
export const isDir = p => { try { return statSync(p).isDirectory(); } catch { return false; } }; // broken symlink -> false
export const dirs = d => existsSync(d) ? readdirSync(d).filter(f => isDir(join(d, f))) : [];
export const load2 = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
export const load = file => { try { return parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`bank: skipped ${file}: ${e.code || e.message}`); return null; } };
export const lines = (t, skip) => t.replace(/\n$/, '').split('\n').filter(l => !skip?.test(l)).length;
export const clip = (s, n = INDEX_W) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const cap = (s, max = OUT_MAX) => { // must stay < max chars (check fails at >=); `rules --global` is not capped (no per-command hook cap on opencode and pi)
  if (s.length < max) return s;
  let n = max - 40;
  if (/[\ud800-\udbff]/.test(s[n - 1])) n--;
  return s.slice(0, n) + '\n[truncated to output cap]\n';
};
