// Git guard run as a PreToolUse hook. Used by: bin/bank.mjs `git-guard` (hooks/hooks.json).
import { execFileSync } from 'node:child_process';
import { prsByHead } from '../../infra/gh.mjs';
import { project, gitMs } from '../../infra/git.mjs';
import { say } from '../../infra/hook.mjs';
import { claimedBy, KINDS } from '../../entity/backlog.mjs';

const ARG = String.raw`(?:"[^"]*"|'[^']*'|\S+)`;
const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+${ARG}|--(?:git-dir|work-tree|namespace|config-env)(?:=\S+|\s+${ARG})|--?[A-Za-z][\w-]*(?:=\S+)?))*\s+`;
/** @param {string} v */
const verb = v => new RegExp(GIT + v);

/** Drops heredoc bodies (and here-string-free `<<` markers' content) so text inside them is never matched as a command.
 * @param {string} cmd */
function stripHeredocs(cmd) {
  const out = []; let end = '', dash = false;
  for (const line of cmd.split('\n')) {
    if (end) {
      if ((dash ? line.replace(/^\t+/, '') : line).trimEnd() === end) end = '';
      continue;
    }
    out.push(line);
    const hm = line.match(/<<(?!<)(-?)\s*(?:"([^"]+)"|'([^']+)'|\\?([\w.-]+))/);
    if (hm) { dash = hm[1] === '-'; end = hm[2] || hm[3] || hm[4]; }
  }
  return out.join('\n');
}

/** @param {string} input */
function gitGuard(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!h || h.tool_name !== 'Bash' || !h.tool_input?.command) return;
  const cmd = stripHeredocs(String(h.tool_input.command));
  if (!verb('(?:push|checkout|switch|commit|worktree)\\b').test(cmd)) return;
  const cwd = h.cwd || process.cwd();
  /** @param {string} bin @param {string[]} args @param {number} [timeout] */
  const run = (bin, args, timeout = gitMs()) => {
    try { return execFileSync(bin, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout }).trim(); }
    catch { return null; }
  };
  /** @param {string} reason */
  const deny = reason => process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason }
  }));
  const m = cmd.match(verb('(checkout|switch)\\b'));
  if (m) {
    const dirs = run('git', ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
    const ls = (dirs || '').split(/\r?\n/).filter(Boolean);
    if (ls.length === 2 && ls[0] === ls[1]) {
      const rest = cmd.slice(/** @type {number} */ (m.index) + m[0].length);
      const sep = rest.search(/[;&\n\r|]/);
      const args = (sep >= 0 ? rest.slice(0, sep) : rest).trim().split(/\s+/).filter(Boolean).map(a => a.replace(/^["']|["']$/g, ''));
      if (!args.includes('--')) {
        const cur = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
        if (!cur) return;
        const hasCreate = args.some(a => /^-[bBcC]/.test(a) || /^--(create|force-create)\b/.test(a));
        const nonFlag = args.find(a => a !== '-' && !a.startsWith('-'));
        const selfSwitch = !hasCreate && nonFlag === cur;
        const backToMain = !hasCreate && nonFlag === 'main';
        const restore = m[1] === 'checkout' && !nonFlag && !hasCreate && !args.includes('-');
        if (!selfSwitch && !backToMain && !restore) {
          const worktree = 'Use a worktree: git worktree add .worktrees/<b> -b <b>; restore files with git restore or checkout -- <file>.';
          return deny(cur === 'main'
            ? `git-guard: main checkout stays on ${cur} (parallel sessions share it). ${worktree}`
            : `git-guard: main checkout is on ${cur}; switch back to main first (git switch main). ${worktree}`);
        }
      }
    }
  }
  if (verb('push\\b').test(cmd)) {
    const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (branch && !['main', 'master', 'HEAD'].includes(branch)) {
      const { ok, prs } = prsByHead(cwd, branch);
      if (ok && prs.some(p => p.state === 'MERGED') && !prs.some(p => p.state === 'OPEN')) {
        return deny(`git-guard: PR for ${branch} is merged; branch a new one from updated main (git fetch && git worktree add .worktrees/<new> -b <new> origin/main).`);
      }
    }
  }
  const wm = cmd.match(verb('worktree\\s+add\\b'));
  if (wm) {
    const rest = cmd.slice(/** @type {number} */ (wm.index) + wm[0].length);
    const sep = rest.search(/[;&\n\r|]/);
    const args = (sep >= 0 ? rest.slice(0, sep) : rest).trim().split(/\s+/).filter(Boolean).map(a => a.replace(/^["']|["']$/g, ''));
    const bi = args.findIndex(a => /^-[bB]$/.test(a));
    const wtBranch = bi >= 0 ? args[bi + 1] : '';
    if (wtBranch) {
      const proj = project(cwd);
      if (proj) {
        const claimed = !!claimedBy(proj, wtBranch);
        if (!claimed) say('PreToolUse', `bank: worktree ${wtBranch} has no linked item. If its PR will not merge in this session, run "node bin/bank.mjs backlog add \\"<title>\\" --kind <${KINDS.join("|")}> --intent \\"<finish line>\\"" then "node bin/bank.mjs backlog claim <id>" from inside it.`);
      }
    }
  }
}

export { gitGuard };
