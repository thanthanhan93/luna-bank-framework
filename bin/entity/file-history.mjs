// File-history entity: path normalisation, stub scan, why resolution and ranking for `bank recent --file`.
// Used by: bin/feature/recent.mjs
import { homedir } from 'node:os';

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
