import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BANK, isDir, project } from './paths.mjs';
import { SECRETS } from './stub.mjs';

const secretIn = text => { for (const l of text.split('\n')) for (const [name, re] of SECRETS) if (re.test(l)) return name; }; // first pattern name hit, never the match

export function snapshotBank(msgFile = '') {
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
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
  const runGit = args => spawnSync('git', args, { cwd: BANK, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

  const isRepo = runGit(['rev-parse', '--is-inside-work-tree']);
  if (isRepo.status !== 0 || isRepo.stdout.trim() !== 'true') {
    messages.push({ level: 'error', text: 'bank sync: not a git repository' });
    return { code: 1, stop: true, committed: false, held: [], messages };
  }

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = branchRes.stdout.trim();
  if (branchRes.status !== 0 || !branch || branch === 'HEAD') {
    messages.push({ level: 'error', text: 'bank sync: detached HEAD' });
    return { code: 1, stop: true, committed: false, held: [], messages };
  }

  { // unmerged paths: `add -A` would resolve them and commit conflict markers
    const unmerged = runGit(['diff', '--name-only', '--diff-filter=U']).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (unmerged.length) {
      messages.push({ level: 'error', text: `bank sync: unresolved conflict in ${unmerged.join(', ')}, skipped (resolve by hand)` });
      return { code: 0, stop: true, committed: false, held: [], messages };
    }
    if (runGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD']).status === 0) { // `commit --only` fails mid-merge with a cryptic fatal
      messages.push({ level: 'error', text: 'bank sync: merge in progress, skipped (finish or abort it)' });
      return { code: 0, stop: true, committed: false, held: [], messages };
    }
  }

  // D1: one writer: add -A over the whole bank; possible secrets stay out (D2)
  const ents = runGit(['status', '--porcelain', '-uall', '-z']).stdout.split('\0').filter(Boolean), paths = [];
  for (let i = 0; i < ents.length; i++) {
    paths.push(ents[i].slice(3));
    if (/[RC]/.test(ents[i].slice(0, 2))) paths.push(ents[++i]); // rename/copy: next entry is the source path
  }
  const held = paths.filter(f => {
    let name; try { name = secretIn(readFileSync(join(BANK, f), 'utf8')); } catch {} // unreadable = deleted file: let through, committed as deletion
    if (name) messages.push({ level: 'error', text: `bank sync: held back ${f} (possible secret ${name})` });
    return !!name;
  });
  const firstLine = r => (r.stderr || r.stdout || r.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'failed';
  let snap = runGit(['add', '-A']);
  if (snap.status === 0 && held.length) snap = runGit(['reset', '-q', '--', ...held]);
  let committed = false;
  if (snap.status === 0 && runGit(['diff', '--cached', '--quiet']).status !== 0) {
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    snap = runGit(['commit', '-q', ...(msgFile ? ['-F', msgFile] : ['-m', `bank: ${project() || 'snapshot'} ${day}`])]);
    if (snap.status === 0) committed = true;
  }
  if (snap.status !== 0) {
    messages.push({ level: 'error', text: `bank sync: commit failed: ${firstLine(snap)}` });
    return { code: 0, stop: true, committed: false, held, messages };
  }
  return { code: 0, stop: false, committed, held, messages };
}

export function syncBank(msgFile = '') {
  const snapRes = snapshotBank(msgFile);
  for (const m of snapRes.messages) console[m.level](m.text);
  if (snapRes.stop) return snapRes.code;

  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
  const runGit = args => spawnSync('git', args, { cwd: BANK, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();

  const remoteRes = runGit(['remote', 'get-url', 'origin']);
  if (remoteRes.status !== 0 || !remoteRes.stdout.trim()) {
    console.log('bank sync: no remote, push skipped');
    return 0;
  }

  const fetchRes = runGit(['fetch', '-q', 'origin', branch]);
  if (fetchRes.status !== 0) {
    const errLine = (fetchRes.stderr || fetchRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'fetch failed';
    console.error(`bank sync: ${errLine}`);
    return 0;
  }

  const pulledRes = runGit(['rev-list', '--count', `HEAD..origin/${branch}`]);
  if (pulledRes.status !== 0) {
    const errLine = (pulledRes.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'rev-list failed';
    console.error(`bank sync: ${errLine}`);
    return 0;
  }
  const pulled = parseInt(pulledRes.stdout.trim(), 10) || 0;

  const pushedRes = runGit(['rev-list', '--count', `origin/${branch}..HEAD`]);
  if (pushedRes.status !== 0) {
    const errLine = (pushedRes.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'rev-list failed';
    console.error(`bank sync: ${errLine}`);
    return 0;
  }
  let pushed = parseInt(pushedRes.stdout.trim(), 10) || 0;

  if (pulled === 0 && pushed === 0) {
    console.log('bank sync: up to date');
    return 0;
  }

  if (pulled > 0) {
    const rebaseRes = runGit(['rebase', '--autostash', `origin/${branch}`]);
    if (rebaseRes.status !== 0) {
      const conflictRes = runGit(['diff', '--name-only', '--diff-filter=U']);
      const files = conflictRes.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      runGit(['rebase', '--abort']);
      const errLine = (rebaseRes.stderr || rebaseRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0];
      const blocking = files.length ? [] : (rebaseRes.stderr || '').split(/\r?\n/).filter(l => l.startsWith('\t')).map(s => s.trim()).filter(Boolean); // untracked paths git would overwrite
      if (blocking.length) { console.error(`bank sync: untracked files block rebase: ${blocking.join(', ')} (move or remove them)`); return 0; }
      const detail = files.length ? `conflict in ${files.join(', ')}, aborted (resolve by hand)` : (errLine || 'conflict, aborted (resolve by hand)');
      console.error(`bank sync: ${detail}`);
      return 0;
    }
    const unmerged = runGit(['diff', '--name-only', '--diff-filter=U']).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (unmerged.length) { // rebase ok, autostash apply conflicted: git keeps the entry, exits 0
      const short = `${rebaseRes.stdout}\n${rebaseRes.stderr}`.match(/Created autostash: ([0-9a-f]+)/)?.[1];
      const sha = short ? runGit(['rev-parse', '--verify', `${short}^{commit}`]).stdout.trim() : '';
      console.error(`bank sync: autostash conflict in ${unmerged.join(', ')}; rebased locally, not pushed; changes kept in stash ${sha ? `${sha} (resolve by hand, restore with git stash apply ${sha}; do not drop it)` : '(unknown, see git stash list) (resolve by hand)'}`);
      return 0;
    }
  }

  const repushedRes = runGit(['rev-list', '--count', `origin/${branch}..HEAD`]);
  pushed = parseInt(repushedRes.stdout.trim(), 10) || 0;

  if (pushed > 0) {
    const pushRes = runGit(['push', 'origin', branch]);
    if (pushRes.status !== 0) {
      const errLine = (pushRes.stderr || pushRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'push failed';
      console.error(`bank sync: ${errLine}`);
      return 0;
    }
  }

  console.log(`bank sync: pulled ${pulled}, pushed ${pushed}`);
  return 0;
}
