// Infra: git wrappers and project/branch names from a cwd. Imports only node builtins and infra.
import { basename, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { BANK } from './roots.mjs';

export const git = (...a) => {
  const o = typeof a.at(-1) === 'object' && a.at(-1) !== null && !Array.isArray(a.at(-1)) ? a.pop() : {};
  try { return execFileSync('git', a, { cwd: o.cwd || process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: Number(process.env.BANK_GIT_TIMEOUT_MS) || 2000 }).trim(); } catch { return ''; }
};
export const branch = (cwd) => { const b = git('symbolic-ref', '--short', '-q', 'HEAD', { cwd }); return b && !b.split('/').includes('..') ? b : ''; };
export const project = cwd => {
  const g = git('rev-parse', '--path-format=absolute', '--git-common-dir', { cwd }); if (!g) return '';
  if (g.includes('/.git/modules/')) return basename(g); // submodule
  return basename(g) === '.git' ? basename(dirname(g)) : basename(g).replace(/\.git$/, ''); // bare repo: proj.git -> proj
};
// `git -C BANK` wrapper; throws; output untrimmed (porcelain).
export const gitBank = (...a) => execFileSync('git', ['-C', BANK, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, maxBuffer: 1 << 26 });
