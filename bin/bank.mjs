#!/usr/bin/env node
// Memory bank CLI; usage: see end of file. Spec: docs/spec/memory/{README,adapters}.md.
import { readFileSync, readdirSync, openSync, readSync, fstatSync, closeSync, existsSync, mkdirSync, writeFileSync, renameSync, rmSync, chmodSync, appendFileSync, statSync, realpathSync, linkSync, unlinkSync } from 'node:fs';
import { join, basename, dirname, resolve, relative, matchesGlob, sep, isAbsolute } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BANK, git, project, mds, mdsDeep, inRoot, isDir, dirs, load2, load, lines, clip, cap, gitBank, OUT_MAX } from './paths.mjs';
import { branch, claimKey, bdir, okId, items, byTaken, itemLine, backlogCmd } from './backlog.mjs';
export { items } from './backlog.mjs';
import { plainRules, PROTOCOL, protocol, checkProtocolRefs, rulesOutput, mirror, pathsOutput, indexOutput } from './context.mjs';
export { BANK_REF, checkProtocolRefs } from './context.mjs';
import { contextGuard, gitGuard } from './guards.mjs';
import { lintLog, checkData, check } from './check.mjs';
export { lintLog, checkData, check } from './check.mjs';
export { BANK, dirs } from './paths.mjs';
import { SECRETS, logStub, secretIn } from './stub.mjs';
export { secretIn } from './stub.mjs';
import { setClosedFrontmatter, closeLogFile, logState, stubNoise, OUTCOME_RE, isStub, logs, extractSignals, closedMs } from './logs.mjs';
export { setClosedFrontmatter, closeLogFile, logState, stubNoise, OUTCOME_RE } from './logs.mjs';
import { parse, isCuratedText, curatedTokens, setFm } from './frontmatter.mjs'; // separate module: search.mjs needs it and bank.mjs awaits an import of search.mjs
import { recent, recentLine } from './recent.mjs';
export { recentData, recentLine } from './recent.mjs';

const RULES_MAX = 100, INDEX_MAX = 120, ITEM_WARN = 20, BACKLOG_MAX = 30, OUT_WARN = 9000, OC_WARN = 16000, OC_MAX = 20000, CURATE_AT = 5;
const REPEAT_AT = 3, INTERRUPT_AT = 3, WAIT_AT = 120, ERROR_AT = 3; // log-stub signal thresholds (counts; wait in seconds)
const USER_MAX = 8, ASSISTANT_MAX = 10; // stub bounds: user lines kept, assistant excerpt lines
const CTX_WARN = 150000, CTX_TAIL = 1 << 20; // context-guard: warn at tokens (user choice 2026-10-17); transcript bytes read from the end
const LOG_FRESH = 45 * 60 * 1000, TRANSCRIPT_FRESH = 60 * 60 * 1000; // curate prep skip thresholds: log mtime 45m, transcript mtime 1h
const CLOSED_TOLERANCE = 5000; // closed log/stub mtime tolerance: within 5s of closed stamp skips the wait
const MIRROR = '.claude/rules/bank/';


export { parse, setFm };


export function syncBank(msgFile = '') {
  if (!existsSync(BANK) || !isDir(BANK)) {
    console.error('bank sync: not a git repository');
    return 1;
  }
  if (msgFile) { try { readFileSync(msgFile); } catch (e) { console.error(`bank sync: cannot read --msg file: ${e.code || e.message}`); return 1; } }
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
  const runGit = args => spawnSync('git', args, { cwd: BANK, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

  const isRepo = runGit(['rev-parse', '--is-inside-work-tree']);
  if (isRepo.status !== 0 || isRepo.stdout.trim() !== 'true') {
    console.error('bank sync: not a git repository');
    return 1;
  }

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = branchRes.stdout.trim();
  if (branchRes.status !== 0 || !branch || branch === 'HEAD') {
    console.error('bank sync: detached HEAD');
    return 1;
  }

  { // unmerged paths: `add -A` would resolve them and commit conflict markers
    const unmerged = runGit(['diff', '--name-only', '--diff-filter=U']).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (unmerged.length) {
      console.error(`bank sync: unresolved conflict in ${unmerged.join(', ')}, skipped (resolve by hand)`);
      return 0;
    }
    if (runGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD']).status === 0) { // `commit --only` fails mid-merge with a cryptic fatal
      console.error('bank sync: merge in progress, skipped (finish or abort it)');
      return 0;
    }
  }

  { // D1: one writer: add -A over the whole bank; possible secrets stay out (D2)
    const ents = runGit(['status', '--porcelain', '-uall', '-z']).stdout.split('\0').filter(Boolean), paths = [];
    for (let i = 0; i < ents.length; i++) {
      paths.push(ents[i].slice(3));
      if (/[RC]/.test(ents[i].slice(0, 2))) paths.push(ents[++i]); // rename/copy: next entry is the source path
    }
    const held = paths.filter(f => {
      let name; try { name = secretIn(readFileSync(join(BANK, f), 'utf8')); } catch {} // unreadable = deleted file: let through, committed as deletion
      if (name) console.error(`bank sync: held back ${f} (possible secret ${name})`);
      return !!name;
    });
    const firstLine = r => (r.stderr || r.stdout || r.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'failed';
    let snap = runGit(['add', '-A']);
    if (snap.status === 0 && held.length) snap = runGit(['reset', '-q', '--', ...held]);
    if (snap.status === 0 && runGit(['diff', '--cached', '--quiet']).status !== 0) {
      const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      snap = runGit(['commit', '-q', ...(msgFile ? ['-F', msgFile] : ['-m', `bank: ${project() || 'snapshot'} ${day}`])]);
    }
    if (snap.status !== 0) { console.error(`bank sync: commit failed: ${firstLine(snap)}`); return 0; }
  }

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

const isMain = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); // imported (serve.mjs): no CLI
const rawArgs = isMain ? process.argv.slice(2) : [];
const USAGE = 'usage: bank.mjs context rules [--global] [--no-mirror] | context index | context paths <file> | log-stub < hook.json | log-close <file> | context-guard < hook.json | git-guard < hook.json | check | backlog list|add|claim|release|drop|done|clean [--apply] [--project p] | recent [--days N] | curate prep [--project p|--all] [--batch N] [--skip-session <id>] | curate validate|verify|commit --run <id> | search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty) | search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2) | sync [--msg <file>] [--bg] | ui [port] [--no-open] | setup [--dry]';
export function printUsage() {
  console.log(USAGE);
}
if (isMain && (rawArgs.includes('--help') || rawArgs.includes('-h'))) {
  printUsage();
  process.exit(0);
}
const [cmd, sub, ...rest] = rawArgs;
const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..')}/bin/bank.mjs setup`;
if (cmd === 'setup') import('./setup.mjs'); // bank may not exist yet; no await (TLA cycle, like ui)
if ((cmd === 'check' || cmd === 'backlog' || cmd === 'curate') && !existsSync(BANK)) { console.error(NO_BANK); process.exit(cmd === 'check' ? 1 : 2); }
if (cmd === 'check') process.exit(check());
if (cmd === 'search') {
  const a = [sub, ...rest].filter(x => x !== undefined), ki = a.indexOf('--k');
  let k = 5;
  if (ki >= 0) { const v = a[ki + 1]; if (/^\d+$/.test(v ?? '') && +v >= 1) k = +v; else console.error(`bank: search: --k needs an integer >= 1 (got ${v ?? 'nothing'}); using 5`); }
  const q = a.filter((x, i) => !x.startsWith('--') && !(ki >= 0 && i === ki + 1)).join(' ');
  const mode = a.includes('--fts-only') ? 'fts' : a.includes('--sem-only') ? 'sem' : 'hybrid';
  if (!existsSync(BANK)) { console.error(NO_BANK); process.exit(2); }
  try {
    const { searchFull, indexAll, formatPlain, hasTerms } = await import('./search.mjs');
    if (a.includes('--index')) { const r = await indexAll(BANK); console.log(`indexed ${r.notes} notes, ${r.chunks} chunks embedded`); process.exit(0); }
    if (!hasTerms(q)) { console.error('usage: bank.mjs search <terms...> [--k N] [--fts-only|--sem-only] [--json] | search --index (exit 0 on usage error, 2 on unexpected error)'); process.exit(0); } // like log-close: usage error exits 0
    const r = await searchFull(BANK, q, { k, mode });
    if (a.includes('--json')) console.log(JSON.stringify({ mode: r.mode, status: r.status, results: r.hits }));
    else console.log(formatPlain(r));
  } catch (e) { console.error(`bank: search: ${e.message}`); process.exit(2); }
  process.exit(0);
}
if (cmd === 'ui') import('./serve.mjs'); // browse/delete UI; keeps running. No await: serve.mjs imports this module back (TLA cycle deadlocks)
if (cmd === 'sync') { const a = [sub, ...rest], mi = a.indexOf('--msg'); if (mi >= 0 && !a[mi + 1]) { console.error('bank sync: cannot read --msg file: missing path'); process.exit(1); } if (a.includes('--bg')) { try { const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'sync', ...(mi >= 0 ? ['--msg', a[mi + 1]] : [])], { detached: true, stdio: 'ignore', env: process.env }); c.on('error', e => console.error(`bank sync --bg: ${e.message}`)); c.unref(); } catch (e) { console.error(`bank sync --bg: ${e.message}`); } await new Promise(r => setTimeout(r, 50)); process.exit(0); } else process.exit(syncBank(mi >= 0 ? a[mi + 1] : '')); }
if (['log-stub', 'context-guard', 'git-guard'].includes(cmd)) {
  if (process.stdin.isTTY) {
    console.error(`usage: bank ${cmd} (reads JSON from stdin)`);
    process.exit(2);
  }
}
if (cmd === 'log-stub') { try { logStub(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: log-stub: ${e.message}`); } process.exit(0); }
if (cmd === 'log-close') {
  const file = sub;
  if (!file) {
    console.error('usage: bank.mjs log-close <file>');
    process.exit(0);
  }
  try {
    closeLogFile(file);
  } catch (e) {
    console.error(`bank: log-close: ${e.message}`);
  }
  process.exit(0);
}
if (cmd === 'context-guard') { try { contextGuard(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: context-guard: ${e.message}`); } process.exit(0); }
if (cmd === 'git-guard') { try { gitGuard(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: git-guard: ${e.message}`); } process.exit(0); }
if (cmd === 'context') {
  if (sub === 'paths' && !rest[0]) {
    console.error('usage: bank context paths <file>');
    process.exit(0);
  }
  if (!['rules', 'index', 'paths'].includes(sub)) {
    console.error('usage: bank context <rules [--global] [--no-mirror] | index | paths <file>>');
    process.exit(0);
  }
  if (sub === 'rules' && !existsSync(BANK)) { console.log(NO_BANK); process.exit(0); }
  try {
    const p = project();
    if (sub === 'rules') {
      if (!rest.includes('--no-mirror')) try { mirror(p); } catch (e) { console.error(`bank: mirror failed: ${e.message}`); }
      process.stdout.write((rest.includes('--global') ? cap(rulesOutput(p, true), OC_MAX) : cap(rulesOutput(p))));
    } else if (sub === 'paths') process.stdout.write(cap(pathsOutput(p, rest[0])));
    else process.stdout.write(cap(indexOutput(p)));
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
  process.exit(0);
}
if (cmd === 'recent') {
  const a = [sub, ...rest].filter(Boolean), i = a.indexOf('--days'), n = i >= 0 ? a[i + 1] : '2';
  if (a.length !== (i >= 0 ? 2 : 0) || !/^[1-9]\d*$/.test(n ?? '')) { console.error('usage: bank.mjs recent [--days N]'); process.exit(2); }
  if (!existsSync(BANK)) { console.error(NO_BANK); process.exit(2); }
  try { recent(Number(n)); } catch (e) { console.error(`bank: recent: ${e.message}`); process.exit(1); }
  process.exit(0);
}
if (cmd === 'backlog') {
  const allRest = [sub, ...rest].filter(Boolean);
  const i = allRest.indexOf('--project'), proj = i >= 0 ? allRest.splice(i, 2)[1] : project();
  const verb = allRest[0];
  if (!verb || !['list', 'add', 'claim', 'done', 'release', 'drop', 'clean'].includes(verb)) {
    console.error('usage: bank backlog <list|add|claim|done|release|drop|clean> [args]');
    process.exit(2);
  }
  if (!proj || !/^\w[\w.-]*$/.test(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); process.exit(2); }
  try { process.exit(backlogCmd(proj, allRest)); } catch (e) { console.error(`bank: backlog: ${e.message}`); process.exit(2); }
}
if (cmd === 'curate') {
  if (!['prep', 'validate', 'verify', 'commit'].includes(sub)) {
    console.error('usage: bank.mjs curate prep [--project <p>|--all] [--batch N] [--skip-session <id>] | validate|verify|commit --run <id>');
    process.exit(2);
  }
  const { curateCmd } = await import('./curate.mjs'); // script layer; curate.mjs must not import this file
  process.exit(curateCmd(sub, rest, { BANK, setFm, parse, load2, items, backlogCmd, okId, git: gitBank, sync: syncBank, checkData, isStub, mds, dirs, project, OUTCOME_RE, logState, stubNoise }));
}
if (isMain && cmd !== 'ui' && cmd !== 'setup') {
  console.error(USAGE);
  process.exit(cmd === 'context' ? 0 : 2);
}
