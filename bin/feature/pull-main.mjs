// Pull main after a PR merge, run as a PostToolUse hook or after-tool fix guard (`--now`).
// Used by: bin/bank.mjs `pull-main` (hooks/hooks.json, opencode and pi adapters, and pull-main bank guard).
import { execFileSync, spawn } from 'node:child_process';
import { basename, dirname } from 'node:path';
import { envMs } from '../infra/env.mjs';
import { gitMs } from '../infra/git.mjs';
import { say } from '../infra/hook.mjs';

// The merge command at the start of the command line or after `;`, `&`, `|`: text that only mentions it (echo, grep) does not match.
const MERGE = /(?:^|[;&|])\s*(?:gh|gh-axi)\s+pr\s+merge\b/;
// ponytail: pulls the repo of the hook cwd, ignores `-R <repo>` and a preceding cd; upgrade if needed.
// Only the pull touches the network: own timeout (BANK_PULL_TIMEOUT_MS); the local probes keep git()'s BANK_GIT_TIMEOUT_MS. Sum stays under the hook timeout in hooks/hooks.json.
const PULL_MS = () => envMs('BANK_PULL_TIMEOUT_MS', 30000);
const LOCAL_MS = gitMs;
// Last stderr line is git's error; the first is fetch progress.
const lastLine = e => String(e.stderr || e.message).trim().split('\n').filter(Boolean).at(-1) || 'git failed';

const gitRun = (dir, timeout, env, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout, env }).trim();

function resolveMain(cwd) {
  try {
    const common = gitRun(cwd, LOCAL_MS(), process.env, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    if (basename(common) !== '.git') return null; // bare repo: no main checkout
    return dirname(common);
  } catch { return null; }
}

function probeCheckout(main) {
  if (gitRun(main, LOCAL_MS(), process.env, 'status', '--porcelain', '--untracked-files=no')) return { ok: false, reason: 'uncommitted changes' };
  let branch = ''; try { branch = gitRun(main, LOCAL_MS(), process.env, 'symbolic-ref', '--short', '-q', 'HEAD'); } catch {}
  if (!branch) return { ok: false, reason: 'detached HEAD' };
  return { ok: true, branch };
}

function pullMainNow(cwd = process.cwd()) {
  const main = resolveMain(cwd);
  if (!main) return '';
  const probe = probeCheckout(main);
  if (!probe.ok) return `main checkout not updated after the merge (${probe.reason}); run git -C ${main} pull --ff-only yourself.`;
  // Spawns detached pull in background: command returns within local probes.
  // Limitation: a diverged/failed background pull is not reported because the process runs detached without waiting.
  try {
    const child = spawn('git', ['-C', main, 'pull', '--ff-only'], {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: PULL_MS(),
    });
    child.unref();
  } catch {
    // If spawn itself throws, exit without throwing.
  }
  return `pulling ${probe.branch} in the main checkout (${main}) in the background`;
}

function pullMain(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!h || h.tool_name !== 'Bash' || !MERGE.test(String(h.tool_input?.command ?? ''))) return;
  const cwd = h.cwd || process.cwd();
  const main = resolveMain(cwd);
  if (!main) return;
  const skip = why => say('PostToolUse', `bank: main checkout not updated after the merge (${why}); run git -C ${main} pull --ff-only yourself.`);
  try {
    const probe = probeCheckout(main);
    if (!probe.ok) return skip(probe.reason);
    gitRun(main, PULL_MS(), { ...process.env, GIT_TERMINAL_PROMPT: '0' }, 'pull', '--ff-only');
    say('PostToolUse', `bank: pulled ${probe.branch} in the main checkout (${main}) after the merge.`);
  } catch (e) { skip(lastLine(e)); }
}

export { pullMain, pullMainNow };

