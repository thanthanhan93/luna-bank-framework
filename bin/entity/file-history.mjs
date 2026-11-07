// File-history entity: path normalisation, stub scan, why resolution and ranking for `bank recent --file`.
// Used by: bin/feature/recent.mjs
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { mds, load2 } from '../infra/fs.mjs';
import { isStub, stubFiles, stubBranch } from './stub.mjs';
import { startedMs, closedMs, logOpenMs, sessionOf } from './log.mjs';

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
