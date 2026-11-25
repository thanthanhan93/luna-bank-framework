// Serialized, change-scoped test runner: node tools/test-run.mjs [--changed [--base <ref>]] [--no-lock].
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cfg } from '../bin/infra/config.mjs';
import { takeLock, lockPid, lockToken, releaseLock, lockPath } from '../bin/infra/lock.mjs';
import { TEST_ROOTS, buildImportGraph, selectTests, collectRepoFiles, changedFilesFromGit } from './test-select.mjs';

const REPO = process.cwd();
const REPORTER = fileURLToPath(new URL('./test-reporter.mjs', import.meta.url));
const FULL_TARGETS = TEST_ROOTS.map((r) => `${r}/`);

function parseArgs(argv) {
  let changed = false;
  let base = 'origin/main';
  let noLock = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--changed') changed = true;
    else if (a === '--no-lock') noLock = true;
    else if (a === '--base' && argv[i + 1]) base = argv[++i];
    else {
      console.error(`test-run: unknown arg: ${a}`);
      process.exit(2);
    }
  }
  return { changed, base, noLock };
}

function readLockCwd(lockDir) {
  try { return readFileSync(lockPath(lockDir, 'cwd'), 'utf8').trim(); } catch { return ''; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function acquireLock(lockDir) {
  const waitMs = cfg('timeouts.test_lock_wait_ms');
  const pollMs = cfg('timeouts.test_lock_poll_ms');
  const deadline = Date.now() + waitMs;
  let warned = false;
  while (!takeLock(lockDir)) {
    if (!warned) {
      const pid = lockPid(lockDir) ?? '?';
      const cwd = readLockCwd(lockDir) || '?';
      console.error(`waiting for test run held by pid ${pid} (cwd ${cwd})`);
      warned = true;
    }
    if (Date.now() >= deadline) {
      const pid = lockPid(lockDir) ?? '?';
      console.error(`test-run: timed out after ${waitMs}ms waiting for lock held by pid ${pid} (${lockPath(lockDir)})`);
      process.exit(1);
    }
    await sleep(pollMs);
  }
  const token = lockToken(lockDir);
  try { writeFileSync(lockPath(lockDir, 'cwd'), process.cwd()); } catch {}
  return token;
}

function runNodeTest(targets, onChild) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const child = spawn('node', ['--test', `--test-reporter=${REPORTER}`, ...targets], {
      cwd: REPO,
      env,
      stdio: 'inherit',
    });
    if (onChild) onChild(child);
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

async function main() {
  const { changed, base, noLock } = parseArgs(process.argv.slice(2));
  let targets = FULL_TARGETS;
  let useLock = !noLock;

  if (changed) {
    const changedFiles = changedFilesFromGit(REPO, base);
    const { files, testFiles } = collectRepoFiles(REPO);
    const graph = buildImportGraph(files);
    const sel = selectTests(changedFiles, graph, testFiles, files);
    if (sel.full) {
      console.log(`--changed: falling back to full suite (${sel.fullReason})`);
    } else if (sel.files.length === 0) {
      console.log(sel.docsOnly ? '--changed: only docs/empty changes; nothing to run' : '--changed: no matching tests; nothing to run');
      process.exit(0);
    } else {
      console.log(`--changed: running ${sel.files.length} test file(s):`);
      for (const f of sel.files) console.log(`  ${f} (${sel.reasons.get(f).join(', ')})`);
      targets = sel.files;
      useLock = false;
    }
  }

  const lockDir = cfg('paths.test_lock_dir') || join(tmpdir(), cfg('paths.test_lock_name'));
  const token = useLock ? await acquireLock(lockDir) : null;
  let child = null;
  let termCode = null;
  const cleanup = () => { if (token) releaseLock(lockDir, token); };
  process.on('exit', cleanup);
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      termCode ??= sig === 'SIGINT' ? 130 : 143;
      if (child && child.exitCode === null && child.signalCode === null) {
        child.kill(sig);
        return;
      }
      cleanup();
      process.exit(termCode);
    });
  }

  const code = await runNodeTest(targets, (c) => { child = c; });
  cleanup();
  process.exit(termCode ?? code);
}

if (process.argv[1] === fileURLToPath(import.meta.url) && !process.env.NODE_TEST_CONTEXT) main();
