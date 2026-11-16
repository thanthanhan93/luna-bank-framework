// Infra: git wrappers and project/branch names from a cwd. Imports only node builtins and infra.
import { basename, dirname } from 'node:path';
import { isDir } from './fs.mjs';
import { execFileSync } from 'node:child_process';
import { BANK } from './roots.mjs';
import { cfg } from './config.mjs';

export const gitMs = () => cfg('timeouts.git_ms');
export const gitLongMs = () => cfg('timeouts.git_long_ms');

export const git = (...a) => {
  const o = typeof a.at(-1) === 'object' && a.at(-1) !== null && !Array.isArray(a.at(-1)) ? a.pop() : {};
  try { return execFileSync('git', a, { cwd: o.cwd || process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: o.long ? gitLongMs() : gitMs(), maxBuffer: 1 << 26 }).trim(); } catch { return ''; }
};
export const branch = (cwd) => { const b = git('symbolic-ref', '--short', '-q', 'HEAD', { cwd }); return b && !b.split('/').includes('..') ? b : ''; };
export const project = cwd => {
  const g = git('rev-parse', '--path-format=absolute', '--git-common-dir', { cwd }); if (!g) return '';
  if (g.includes('/.git/modules/')) return basename(g); // submodule
  return basename(g) === '.git' ? basename(dirname(g)) : basename(g).replace(/\.git$/, ''); // bare repo: proj.git -> proj
};
// cwd itself when it is a directory, else the nearest existing ancestor inside a git repo (a removed worktree resolves to its parent repo), else ''.
export function resolveDir(cwd) {
  if (typeof cwd !== 'string' || !cwd) return '';
  if (isDir(cwd)) return cwd;
  for (let d = dirname(cwd), p = ''; d !== p; p = d, d = dirname(d)) if (isDir(d) && project(d) !== '') return d;
  return '';
}
// Main checkout root (dirname of --git-common-dir); '' outside a repo. Same rule as project().
export const repoRoot = cwd => {
  const g = git('rev-parse', '--path-format=absolute', '--git-common-dir', { cwd }); if (!g) return '';
  return dirname(g);
};
// `git -C BANK` wrapper; throws; output untrimmed (porcelain).
export const gitBank = (...a) => execFileSync('git', ['-C', BANK, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: gitLongMs(), maxBuffer: 1 << 26 });
// Worktrees of a repo by its git common dir; null when the dir is missing or git fails. A bare entry is skipped, so `main` is false for all then.
export const worktrees = gitDir => {
  if (!gitDir) return null;
  const out = git('worktree', 'list', '--porcelain', { cwd: gitDir });
  if (!out) return null;
  const tips = new Map();
  for (const l of git('for-each-ref', '--format=%(refname:short) %(committerdate:unix)', 'refs/heads', { cwd: gitDir }).split('\n')) {
    const i = l.lastIndexOf(' '); if (i > 0) tips.set(l.slice(0, i), Number(l.slice(i + 1)) * 1000 || 0);
  }
  const res = [];
  out.split('\n\n').forEach((blk, idx) => {
    let path = '', br = '', bare = false;
    for (const l of blk.split('\n')) {
      if (l.startsWith('worktree ')) path = l.slice(9);
      else if (l.startsWith('branch ')) br = l.slice(7).replace(/^refs\/heads\//, '');
      else if (l === 'bare') bare = true;
    }
    if (path && !bare) res.push({ path, branch: br, main: idx === 0, commitMs: tips.get(br) ?? 0 });
  });
  return res;
};
