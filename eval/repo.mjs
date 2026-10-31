// One owner of the eval's temp git repo setup, the bank.mjs and protocol paths, the spawn/flag helpers and the framework hook path constant (run.mjs, cost.mjs, tokens.mjs import them).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

export const BANK_MJS = new URL('../bin/bank.mjs', import.meta.url).pathname;
export const PROTOCOL_DIR = new URL('../protocol', import.meta.url).pathname;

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

// Eval SessionStart hooks = hooks/hooks.json SessionStart[0].hooks, same order, with the framework bin/bank.mjs path pointed at this checkout.
export const FRAMEWORK_BANK = '${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/bin/bank.mjs';
export const sessionStartHooks = () => JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8')).hooks.SessionStart[0].hooks
  .map(h => ({ ...h, command: h.command.replace(FRAMEWORK_BANK, BANK_MJS) }));

// spawnSync with string output; env extends process.env.
export const sh = (cwd, cmd, args, env = {}) => spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' });

// Value of `--name V` in argv; default d when the flag is absent or is the last word (no value).
export const flagOf = (argv, name, d) => { const i = argv.indexOf(`--${name}`); return i < 0 || i + 1 >= argv.length ? d : argv[i + 1]; };
// flagOf bound to one argv: flagFrom(argv)(name, default).
export const flagFrom = argv => (name, d) => flagOf(argv, name, d);
