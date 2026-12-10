// Infra: generic fs and text helpers. Imports only node builtins and infra.
import { readFileSync, readdirSync, existsSync, statSync, realpathSync } from 'node:fs';
import { join, resolve, isAbsolute, sep, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { parse } from './frontmatter.mjs';
import { inRoot } from './roots.mjs';
import { cfg } from './config.mjs';

const INDEX_W = 80;
/** @param {string} p */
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
/** @param {string} p */
export const underTmp = p => !!p && [tmpdir(), '/tmp'].some(t => { const r = realOrSelf(p), d = realOrSelf(t); return r === d || r.startsWith(d + sep); });
/** @param {string} p @param {string} dir */
export const underDir = (p, dir) => (realOrSelf(p) + sep).startsWith(realOrSelf(dir) + sep);
/** @param {string} root @param {string} rel */
export function safePath(root, rel) {
  if (typeof rel !== 'string' || !rel || isAbsolute(rel) || rel.split(/[\\/]/).some(s => s === '..')) return null;
  const base = resolve(root), full = resolve(base, rel);
  return full.startsWith(base + sep) ? full : null;
}
/** @param {string} d */
export const mds = d => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.md')).sort() : [];
/** @returns {string[]} @param {string} d @param {{ soft?: boolean, keep?: (rel: string) => boolean, rel?: string, root?: string }} [opts] */
export const filesDeep = (d, { soft = false, keep = () => true, rel = '', root = d } = {}) => {
  if (!existsSync(d)) return [];
  let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch (e) { if (soft) return []; throw e; }
  return ents.flatMap(e => e.isDirectory() ? filesDeep(join(d, e.name), { soft, keep, rel: `${rel}${e.name}/`, root }) : keep(rel + e.name) && inRoot(root, join(d, e.name)) ? [rel + e.name] : []).sort();
};
/** @param {string} d */
export const mdsDeep = (d, { soft = false } = {}) => filesDeep(d, { soft, keep: f => f.endsWith('.md') });
/** @param {string} p */
export const isDir = p => { try { return statSync(p).isDirectory(); } catch { return false; } };
/** @param {string} d */
export const dirs = d => existsSync(d) ? readdirSync(d).filter(f => isDir(join(d, f))) : [];
/** @param {string} p */
export const statKey = p => { try { const st = statSync(p); return `${st.mtimeMs}:${st.size}`; } catch { return ''; } };
/**
 * Compute once per file state: the result is reused until a listed file's mtime or size changes, or, for a file that changes faster than `graceMs`, until the result is `graceMs` old.
 * The oldest entry leaves when the cache passes `max` (`serve.stat_memo_max_count` for large values, `serve.stat_memo_small_max_count` for small ones).
 * @template T
 * @param {Map<string, { key: string, at: number, value: T }>} cache
 * @param {string} id
 * @param {string[]} files
 * @param {() => T} compute
 * @param {{ max?: number, graceMs?: number }} [opts]
 * @returns {T}
 */
export function memoByStat(cache, id, files, compute, { max = cfg('serve.stat_memo_max_count'), graceMs = 0 } = {}) {
  const key = files.map(statKey).join('|');
  const hit = cache.get(id);
  if (hit && (hit.key === key || Date.now() - hit.at < graceMs)) return hit.value;
  const value = compute();
  cache.delete(id);
  cache.set(id, { key, at: Date.now(), value });
  while (cache.size > max) cache.delete(/** @type {string} */ (cache.keys().next().value));
  return value;
}
/** @param {string | URL} f */
export const load2 = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
/** @param {string} file */
export const load = file => { try { return parse(readFileSync(file, 'utf8')); } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); console.error(`bank: skipped ${file}: ${err.code || err.message}`); return null; } };
/** @param {string} t @param {RegExp} [skip] */
export const lines = (t, skip) => t.replace(/\n$/, '').split('\n').filter(l => !skip?.test(l)).length;
/** @param {string} s @param {number} [n] */
export const clip = (s, n = INDEX_W) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
/** @param {string} s @param {number} [max] */
export const cap = (s, max = cfg('context.slice_max_chars')) => {
  if (s.length < max) return s;
  let n = max - 40;
  if (/[\ud800-\udbff]/.test(s[n - 1])) n--;
  return s.slice(0, n) + '\n[truncated to output cap]\n';
};
