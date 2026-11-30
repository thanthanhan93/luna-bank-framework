// File-history entity: path normalisation, stub scan, why resolution and ranking for `bank recent --file`.
import { homedir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { realpathSync } from 'node:fs';
import { BANK } from '../infra/roots.mjs';
import { mds, load2, clip } from '../infra/fs.mjs';
import { isStub, stubFiles, stubBranch, stubItem, stubFirstUser } from './stub.mjs';
import { startedMs, closedMs, logOpenMs, sessionOf, logBacklogId } from './log.mjs';
import { itemIntent } from './backlog.mjs';
import { day, clock } from '../infra/time.mjs';
import { cfg } from '../infra/config.mjs';

/** @param {string} p @param {string} root @param {string} [home] */
export function repoRel(p, root, home = homedir()) {
  if (!p) return p;
  let s = p.startsWith('~/') ? home.replace(/\/+$/, '') + p.slice(1) : p;
  s = s.replace(/^\.\//, '');
  const r = root.replace(/\/+$/, '');
  if (s === r || s === r + '/') return '.';
  if (s.startsWith(r + '/')) s = s.slice(r.length + 1);
  else if (s.startsWith('/')) return s;
  const m = s.match(/^\.worktrees\/[^/]+(?:\/(.*))?$/);
  return m && m[1] ? m[1] : s;
}

/** @param {string} p */
function realish(p) {
  if (!p.startsWith('/')) return p;
  let d = p, tail = '';
  while (d !== '/') {
    try { return join(realpathSync(d), tail); } catch { tail = tail ? join(basename(d), tail) : basename(d); d = dirname(d); }
  }
  return p;
}

/** @param {string} p @param {string | string[]} roots @param {string} [home] */
export function repoRelAny(p, roots, home = homedir()) {
  if (!p) return p;
  const rs = [...new Set(/** @type {string[]} */ ([]).concat(roots).flatMap(r => [r, realish(r)]))];
  const first = repoRel(p, rs[0], home);
  if (!first.startsWith('/')) return first;
  const r = realish(p.startsWith('~/') ? home.replace(/\/+$/, '') + p.slice(1) : p);
  for (const c of [p, r]) for (const root of rs) { const x = repoRel(c, root, home); if (!x.startsWith('/')) return x; }
  return first;
}

/** @param {string} proj @param {string} rel @param {string | string[]} root */
export function fileSessions(proj, rel, root) {
  const dir = join(BANK, 'work', proj, 'log');
  const files = [
    ...mds(dir).map(f => ({ f, p: join(dir, f) })),
    ...mds(join(dir, 'archive')).map(f => ({ f, p: join(dir, 'archive', f) })),
  ];
  return files.filter(e => isStub(e.f)).flatMap(({ f, p }) => {
    const text = load2(p), { modified, read, omitted } = stubFiles(text);
    const mod = modified.map(m => repoRelAny(m.path, root)), rd = read.map(p => repoRelAny(p, root));
    const isMod = mod.includes(rel);
    if (!isMod && !rd.includes(rel)) return [];
    return [{ f, text, sid: sessionOf(text), openMs: startedMs(text) || closedMs(text) || logOpenMs(f), branch: stubBranch(text), kind: isMod ? 'modified' : 'read', nFiles: new Set([...mod, ...rd]).size + omitted }];
  });
}

/** @param {string} proj @param {{ text: string, sid: string }} e */
export function whyOf(proj, e) {
  const id0 = stubItem(e.text);
  let w = id0 ? itemIntent(proj, id0) : '';
  if (!w && e.sid) {
    const dir = join(BANK, 'work', proj, 'log');
    const logs = [
      ...mds(dir).map(f => join(dir, f)),
      ...mds(join(dir, 'archive')).map(f => join(dir, 'archive', f)),
    ];
    for (const f of logs.filter(p => !isStub(basename(p)))) {
      const t = load2(f);
      if (sessionOf(t) !== e.sid) continue;
      const id = logBacklogId(t);
      w = id ? itemIntent(proj, id) : '';
      if (w) break;
    }
  }
  return clip(w || stubFirstUser(e.text), 100);
}

/** @param {{ kind: string, nFiles: number }} e */
export const fileScore = e => (e.kind === 'modified' ? 2 : 0) + (e.nFiles <= 3 ? 2 : e.nFiles <= 8 ? 1 : 0);

/** @param {string} proj @param {string} rel @param {string | string[]} root */
export function fileLines(proj, rel, root) {
  return fileSessions(proj, rel, root)
    .sort((a, b) => fileScore(b) - fileScore(a) || b.openMs - a.openMs)
    .slice(0, cfg('windows.file_history_max_sessions'))
    .map(e => { const w = whyOf(proj, e); return `  ${day(new Date(e.openMs))} ${clock(new Date(e.openMs))}  ${e.branch || '?'}  ${e.kind}${w ? '  ' + w : ''}`; });
}
