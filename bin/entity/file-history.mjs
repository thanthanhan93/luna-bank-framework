// File-history entity: path normalisation, stub scan, why resolution and ranking for `bank recent --file`.
// Used by: bin/feature/recent.mjs
import { homedir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { realpathSync } from 'node:fs';
import { BANK } from '../infra/roots.mjs';
import { mds, load2, clip } from '../infra/fs.mjs';
import { isStub, stubFiles, stubBranch, stubItem, stubFirstUser } from './stub.mjs';
import { startedMs, closedMs, logOpenMs, sessionOf, logBacklogId } from './log.mjs';
import { itemIntent } from './backlog.mjs';
import { day, clock } from '../infra/time.mjs';

// Repo-relative form of a path; pure string work, no fs or git. A path outside `root` stays as given (`~/` expanded).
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

// Symlink-resolved form of `p`: realpath of its longest existing ancestor plus the missing tail (a removed worktree stays a path). `~/` is left to repoRel.
function realish(p) {
  if (!p.startsWith('/')) return p;
  let d = p, tail = '';
  while (d !== '/') {
    try { return join(realpathSync(d), tail); } catch { tail = tail ? join(basename(d), tail) : basename(d); d = dirname(d); }
  }
  return p;
}

// repoRel against several spellings of the root (as git reports it, symlink-resolved) and of the path (as given, symlink-resolved); the first that strips a root prefix wins, else repoRel(p, roots[0]).
export function repoRelAny(p, roots, home = homedir()) {
  if (!p) return p;
  const rs = [...new Set([].concat(roots).flatMap(r => [r, realish(r)]))];
  const first = repoRel(p, rs[0], home);
  if (!first.startsWith('/')) return first;
  const r = realish(p.startsWith('~/') ? home.replace(/\/+$/, '') + p.slice(1) : p);
  for (const c of [p, r]) for (const root of rs) { const x = repoRel(c, root, home); if (!x.startsWith('/')) return x; }
  return first;
}

// Stubs of `proj` whose `files modified:` or `files read:` hold `rel` (repo-relative to `root`, a string or an array of spellings). Entry: { f, text, sid, openMs, branch, kind, nFiles }; order undefined.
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

// Why a session touched the file, clipped to 100 chars: stub `item:` id's intent, else item intent of the non-stub log paired by session id, else first user turn; '' when none.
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

export const FILE_LINES_MAX = 8;

// Rank of a session for a file: modified +2; few files in the session +2 (<=3) or +1 (<=8).
export const fileScore = e => (e.kind === 'modified' ? 2 : 0) + (e.nFiles <= 3 ? 2 : e.nFiles <= 8 ? 1 : 0);

// Lines `  MM-DD HH:MM  <branch|?>  modified|read  <why>` (local time) for the sessions touching `rel`: score desc, then newest; first FILE_LINES_MAX.
export function fileLines(proj, rel, root) {
  return fileSessions(proj, rel, root)
    .sort((a, b) => fileScore(b) - fileScore(a) || b.openMs - a.openMs)
    .slice(0, FILE_LINES_MAX)
    .map(e => { const w = whyOf(proj, e); return `  ${day(new Date(e.openMs))} ${clock(new Date(e.openMs))}  ${e.branch || '?'}  ${e.kind}${w ? '  ' + w : ''}`; });
}
