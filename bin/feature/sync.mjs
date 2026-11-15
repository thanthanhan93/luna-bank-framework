// Commit and push the bank repo, with a secret scan, and snapshot it. Used by: bin/cmd/sync.mjs, bin/feature/curate/commit.mjs, bin/feature/serve.mjs.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFile as execFileCb, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { BANK } from '../infra/roots.mjs';
import { project, gitLongMs } from '../infra/git.mjs';
import { cfg } from '../infra/config.mjs';
import { isDir } from '../infra/fs.mjs';
import { SECRETS } from '../infra/secrets.mjs';
import { today } from '../infra/time.mjs';
import { writeSyncFail, clearSyncFail } from '../entity/cache.mjs';

const secretIn = text => { for (const l of text.split('\n')) for (const [name, re] of SECRETS) if (re.test(l)) return name; }; // first pattern name hit, never the match
// Name of the first secret pattern in bank file `rel`, else undefined. snapshotBank holds back such a file; curate commit keeps its sources in log/.
export const secretOf = rel => { try { return secretIn(readFileSync(join(BANK, rel), 'utf8')); } catch {} }; // unreadable = deleted file: let through, committed as deletion
const firstLine = r => (r.stderr || r.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'failed';

const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
// One git runner for snapshot and push, async so feature/serve.mjs /api/commit never blocks the event loop.
// timeout 0 (push, fetch: network-bound) runs unbounded, as before; local steps take gitLongMs().
const runGit = async (args, timeout = gitLongMs()) => {
  try {
    const { stdout, stderr } = await promisify(execFileCb)('git', args, { cwd: BANK, env: GIT_ENV, encoding: 'utf8', timeout, maxBuffer: 1024 * 1024 * 64 });
    return { status: 0, stdout, stderr };
  } catch (e) { return { status: typeof e.code === 'number' ? e.code : 1, stdout: e.stdout || '', stderr: e.stderr || e.message }; }
};

export async function snapshotBank(msgFile = '') {
  const messages = [];
  if (!existsSync(BANK) || !isDir(BANK)) {
    messages.push({ level: 'error', text: 'bank sync: not a git repository' });
    return { code: 1, stop: true, committed: false, held: [], messages };
  }
  if (msgFile) {
    try { readFileSync(msgFile); } catch (e) {
      messages.push({ level: 'error', text: `bank sync: cannot read --msg file: ${e.code || e.message}` });
      return { code: 1, stop: true, committed: false, held: [], messages };
    }
  }
  const isRepo = await runGit(['rev-parse', '--is-inside-work-tree']);
  if (isRepo.status !== 0 || isRepo.stdout.trim() !== 'true') {
    messages.push({ level: 'error', text: 'bank sync: not a git repository' });
    return { code: 1, stop: true, committed: false, held: [], messages };
  }

  const branchRes = await runGit(['symbolic-ref', '--short', '-q', 'HEAD']);
  const branch = branchRes.stdout.trim();
  if (branchRes.status !== 0 || !branch) {
    messages.push({ level: 'error', text: 'bank sync: detached HEAD' });
    return { code: 1, stop: true, committed: false, held: [], messages };
  }

  { // unmerged paths: `add -A` would resolve them and commit conflict markers
    const unmerged = (await runGit(['diff', '--name-only', '--diff-filter=U'])).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (unmerged.length) {
      messages.push({ level: 'error', text: `bank sync: unresolved conflict in ${unmerged.join(', ')}, skipped (resolve by hand)` });
      return { code: 0, stop: true, committed: false, held: [], messages };
    }
    if ((await runGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD'])).status === 0) { // `commit --only` fails mid-merge with a cryptic fatal
      messages.push({ level: 'error', text: 'bank sync: merge in progress, skipped (finish or abort it)' });
      return { code: 0, stop: true, committed: false, held: [], messages };
    }
  }

  // D1: one writer: add -A over the whole bank; possible secrets stay out (D2)
  const ents = (await runGit(['status', '--porcelain', '-uall', '-z'])).stdout.split('\0').filter(Boolean), paths = [];
  for (let i = 0; i < ents.length; i++) {
    paths.push(ents[i].slice(3));
    if (/[RC]/.test(ents[i].slice(0, 2))) paths.push(ents[++i]); // rename/copy: next entry is the source path
  }
  const held = paths.filter(f => {
    const name = secretOf(f);
    if (name) messages.push({ level: 'warn', text: `bank sync: held back ${f} (possible secret ${name})` });
    return !!name;
  });
  let snap = await runGit(['add', '-A']);
  if (snap.status === 0 && held.length) snap = await runGit(['reset', '-q', '--', ...held]);
  let committed = false;
  if (snap.status === 0 && (await runGit(['diff', '--cached', '--quiet'])).status !== 0) {
    const day = today();
    snap = await runGit(['commit', '-q', ...(msgFile ? ['-F', msgFile] : ['-m', `bank: ${project() || 'snapshot'} ${day}`])]);
    if (snap.status === 0) committed = true;
  }
  if (snap.status !== 0) {
    messages.push({ level: 'error', text: `bank sync: commit failed: ${firstLine(snap)}` });
    return { code: 0, stop: true, committed: false, held, messages };
  }
  return { code: 0, stop: false, committed, held, messages };
}

// Returns { code, unpushed }: unpushed is the failure line when local commits stay unpushed, '' otherwise (pushed, up to date, no remote).
// The `.cache/sync-fail` marker holds the reason while the bank is not fully on the remote (a failed step or a held-back file) and is removed by a sync that leaves nothing behind.
export async function syncBank(msgFile = '') {
  const snapRes = await snapshotBank(msgFile);
  for (const m of snapRes.messages) console[m.level](m.text);
  const stopErr = snapRes.stop ? snapRes.messages.find(m => m.level === 'error')?.text.replace(/^bank sync: /, '') : '';
  const res = snapRes.stop ? { code: snapRes.code, unpushed: '' } : await pushBank();
  const problem = stopErr || res.unpushed || (snapRes.held.length ? `held back ${snapRes.held.join(', ')} (possible secret)` : '');
  if (existsSync(BANK)) { try { problem ? writeSyncFail(BANK, problem) : clearSyncFail(BANK); } catch { /* the marker is a hint, not the sync */ } }
  return res;
}

async function pushBank() {
  const fail = line => { console.error(`bank sync: ${line}`); return { code: 0, unpushed: line }; };
  const ok = { code: 0, unpushed: '' };

  const branchRes = await runGit(['symbolic-ref', '--short', '-q', 'HEAD']);
  const branch = branchRes.stdout.trim();
  if (branchRes.status !== 0 || !branch) {
    return fail('cannot determine current branch, push skipped');
  }

  const remoteRes = await runGit(['remote', 'get-url', 'origin']);
  if (remoteRes.status !== 0 || !remoteRes.stdout.trim()) {
    console.log('bank sync: no remote, push skipped');
    return ok;
  }

  const fetchRes = await runGit(['fetch', '-q', 'origin', branch], 0);
  if (fetchRes.status !== 0) {
    const heads = await runGit(['ls-remote', '--heads', 'origin', branch], 0); // contact ok but no ref: fresh empty remote, first push creates the branch
    if (heads.status === 0 && !heads.stdout.trim()) {
      const firstRes = await runGit(['push', '-u', 'origin', branch], 0);
      if (firstRes.status !== 0) return fail(firstLine(firstRes));
      console.log(`bank sync: pulled 0, pushed ${parseInt((await runGit(['rev-list', '--count', 'HEAD'])).stdout.trim(), 10) || 0}`);
      return ok;
    }
    return fail((fetchRes.stderr || fetchRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'fetch failed');
  }

  const pulledRes = await runGit(['rev-list', '--count', `HEAD..origin/${branch}`]);
  if (pulledRes.status !== 0) {
    return fail((pulledRes.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'rev-list failed');
  }
  const pulled = parseInt(pulledRes.stdout.trim(), 10) || 0;

  const pushedRes = await runGit(['rev-list', '--count', `origin/${branch}..HEAD`]);
  if (pushedRes.status !== 0) {
    return fail((pushedRes.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'rev-list failed');
  }
  let pushed = parseInt(pushedRes.stdout.trim(), 10) || 0;

  if (pulled === 0 && pushed === 0) {
    console.log('bank sync: up to date');
    return ok;
  }

  if (pulled > 0) {
    const rebaseRes = await runGit(['rebase', '--autostash', `origin/${branch}`]);
    if (rebaseRes.status !== 0) {
      const conflictRes = await runGit(['diff', '--name-only', '--diff-filter=U']);
      const files = conflictRes.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      await runGit(['rebase', '--abort']);
      const errLine = (rebaseRes.stderr || rebaseRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0];
      const blocking = files.length ? [] : (rebaseRes.stderr || '').split(/\r?\n/).filter(l => l.startsWith('\t')).map(s => s.trim()).filter(Boolean); // untracked paths git would overwrite
      if (blocking.length) return fail(`untracked files block rebase: ${blocking.join(', ')} (move or remove them)`);
      return fail(files.length ? `conflict in ${files.join(', ')}, aborted (resolve by hand)` : (errLine || 'conflict, aborted (resolve by hand)'));
    }
    const unmerged = (await runGit(['diff', '--name-only', '--diff-filter=U'])).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (unmerged.length) { // rebase ok, autostash apply conflicted: git keeps the entry, exits 0
      const short = `${rebaseRes.stdout}\n${rebaseRes.stderr}`.match(/Created autostash: ([0-9a-f]+)/)?.[1];
      const sha = short ? (await runGit(['rev-parse', '--verify', `${short}^{commit}`])).stdout.trim() : '';
      return fail(`autostash conflict in ${unmerged.join(', ')}; rebased locally, not pushed; changes kept in stash ${sha ? `${sha} (resolve by hand, restore with git stash apply ${sha}; do not drop it)` : '(unknown, see git stash list) (resolve by hand)'}`);
    }
  }

  const repushedRes = await runGit(['rev-list', '--count', `origin/${branch}..HEAD`]);
  pushed = parseInt(repushedRes.stdout.trim(), 10) || 0;

  if (pushed > 0) {
    const pushRes = await runGit(['push', 'origin', branch], 0);
    if (pushRes.status !== 0) {
      return fail((pushRes.stderr || pushRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'push failed');
    }
  }

  console.log(`bank sync: pulled ${pulled}, pushed ${pushed}`);
  return ok;
}

// Starts `bank sync` as a detached child and waits cfg('timeouts.bg_settle_ms') so a spawn error surfaces before the caller exits.
export async function syncInBackground(msgFile = '') {
  try {
    const c = spawn(process.execPath, [fileURLToPath(new URL('../bank.mjs', import.meta.url)), 'sync', ...(msgFile ? ['--msg', msgFile] : [])], { detached: true, stdio: 'ignore', env: process.env });
    c.on('error', e => console.error(`bank sync --bg: ${e.message}`));
    c.unref();
  } catch (e) { console.error(`bank sync --bg: ${e.message}`); }
  await new Promise(r => setTimeout(r, cfg('timeouts.bg_settle_ms')));
}
