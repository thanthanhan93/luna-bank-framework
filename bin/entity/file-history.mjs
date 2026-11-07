// File-history entity: path normalisation, stub scan, why resolution and ranking for `bank recent --file`.
// Used by: bin/feature/recent.mjs
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { mds, load2, clip } from '../infra/fs.mjs';
import { isStub, stubFiles, stubBranch, stubBacklog, stubFirstUser } from './stub.mjs';
import { startedMs, closedMs, logOpenMs, sessionOf, logBacklogId } from './log.mjs';
import { itemIntent } from './backlog.mjs';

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
  return m ? (m[1] || '.') : s;
}

// Stubs of `proj` whose `files modified:` or `files read:` hold `rel` (repo-relative to `root`). Entry: { f, text, sid, openMs, branch, kind, nFiles }; order undefined.
export function fileSessions(proj, rel, root) {
  const dir = join(BANK, 'work', proj, 'log');
  return mds(dir).filter(isStub).flatMap(f => {
    const text = load2(join(dir, f)), { modified, read, omitted } = stubFiles(text);
    const mod = modified.map(m => repoRel(m.path, root)), rd = read.map(p => repoRel(p, root));
    const isMod = mod.includes(rel);
    if (!isMod && !rd.includes(rel)) return [];
    return [{ f, text, sid: sessionOf(text), openMs: startedMs(text) || closedMs(text) || logOpenMs(f), branch: stubBranch(text), kind: isMod ? 'modified' : 'read', nFiles: new Set([...mod, ...rd]).size + omitted }];
  });
}

// Why a session touched the file, clipped to 100 chars: stub backlog intent (title when no intent), else item intent of the non-stub log paired by session id, else first user turn; '' when none.
export function whyOf(proj, e) {
  const b = stubBacklog(e.text);
  let w = b ? b.intent || b.title : '';
  if (!w && e.sid) {
    const dir = join(BANK, 'work', proj, 'log');
    for (const f of mds(dir).filter(f => !isStub(f))) {
      const t = load2(join(dir, f));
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

const z = n => String(n).padStart(2, '0');
const stamp = d => `${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;

// Lines `  MM-DD HH:MM  <branch|?>  modified|read  <why>` (local time) for the sessions touching `rel`: score desc, then newest; first FILE_LINES_MAX.
export function fileLines(proj, rel, root) {
  return fileSessions(proj, rel, root)
    .sort((a, b) => fileScore(b) - fileScore(a) || b.openMs - a.openMs)
    .slice(0, FILE_LINES_MAX)
    .map(e => { const w = whyOf(proj, e); return `  ${stamp(new Date(e.openMs))}  ${e.branch || '?'}  ${e.kind}${w ? '  ' + w : ''}`; });
}
