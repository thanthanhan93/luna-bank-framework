// Pull main after a PR merge, run as a PostToolUse hook. Used by: bin/bank.mjs `pull-main` (hooks/hooks.json, opencode and pi adapters).
import { execFileSync } from 'node:child_process';
import { basename, dirname } from 'node:path';
import { say } from '../infra/hook.mjs';

const MERGE = /\b(?:gh|gh-axi)\s+pr\s+merge\b/;
// ponytail: pulls the repo of the hook cwd, ignores `-R <repo>` and a preceding cd; upgrade if needed.
const TIMEOUT = () => Number(process.env.BANK_GIT_TIMEOUT_MS) || 30000;

function pullMain(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!h || h.tool_name !== 'Bash' || !MERGE.test(String(h.tool_input?.command ?? ''))) return;
  const cwd = h.cwd || process.cwd();
  const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT() }).trim();
  let main;
  try {
    const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
    if (basename(common) !== '.git') return; // bare repo: no main checkout
    main = dirname(common);
  } catch { return; }
  const skip = why => say('PostToolUse', `bank: main checkout not updated after the merge (${why}); run git -C ${main} pull --ff-only yourself.`);
  const inMain = (...a) => execFileSync('git', ['-C', main, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT() }).trim();
  try {
    if (inMain('status', '--porcelain', '--untracked-files=no')) return skip('uncommitted changes');
    if (!inMain('symbolic-ref', '--short', '-q', 'HEAD')) return skip('detached HEAD');
    inMain('pull', '--ff-only');
    say('PostToolUse', `bank: pulled main checkout (${main}) after the merge.`);
  } catch (e) { skip(String(e.stderr || e.message).trim().split('\n')[0]); }
}

export { pullMain };
