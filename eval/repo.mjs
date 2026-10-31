// One owner of the eval's temp git repo setup and the bank.mjs path (run.mjs and cost.mjs import both).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

export const BANK_MJS = new URL('../bin/bank.mjs', import.meta.url).pathname;

export const put = (root, rel, s) => { const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, s); };

// Git repo at `repo` on branch main: write `files` ({rel: content}), commit them (empty commit when none). Returns repo.
export function mkRepo(repo, files = {}) {
  mkdirSync(repo, { recursive: true });
  const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  for (const [f, s] of Object.entries(files)) put(repo, f, s);
  git('add', '-A');
  git('-c', 'user.name=e', '-c', 'user.email=e@e', 'commit', '-q', '--allow-empty', '-m', 'init');
  return repo;
}
