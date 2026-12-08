// Tool: runs serialized and change-scoped test suites with per-file timings. Run: node tools/test-run/test-run.mjs [--changed] [--no-lock]. Used by: CI.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cfg } from '../../bin/infra/config.mjs';
import { git, branch, project } from '../../bin/infra/git.mjs';
import { takeLock, lockPid, lockToken, releaseLock, lockPath } from '../../bin/infra/lock.mjs';
import { BANK } from '../../bin/infra/roots.mjs';
import { TEST_ROOTS, buildImportGraph, selectTests, collectRepoFiles, changedFilesFromGit } from './test-select.mjs';

const REPO = process.cwd();
const REPORTER = fileURLToPath(new URL('./test-reporter.mjs', import.meta.url));
const RESULTS_REPORTER = fileURLToPath(new URL('./test-results-reporter.mjs', import.meta.url));
const TEST_RESULT_ENTITY_URL = new URL('../../bin/entity/test-result.mjs', import.meta.url).href;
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

function runNodeTest(targets, resultsFile, onChild) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const args = [
      '--test',
      `--test-reporter=${REPORTER}`,
      '--test-reporter-destination=stdout',
      `--test-reporter=${RESULTS_REPORTER}`,
      `--test-reporter-destination=${resultsFile}`,
      ...targets,
    ];
    const child = spawn('node', args, {
      cwd: REPO,
      env,
      stdio: 'inherit',
    });
    if (onChild) onChild(child);
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

function recordTestResults(resultsFile, mode, exit) {
  try {
    if (!existsSync(BANK) || !existsSync(resultsFile)) return;
    const files = {};
    const failed = [];
    for (const line of readFileSync(resultsFile, 'utf8').split('\n')) {
      if (!line) continue;
      const entry = JSON.parse(line);
      const file = entry.file || 'unknown';
      files[file] ??= { pass: 0, fail: 0 };
      if (entry.ok) files[file].pass++;
      else {
        files[file].fail++;
        failed.push({ file, name: entry.name || file });
      }
    }
    const record = {
      ts: new Date().toISOString(),
      project: project(REPO) || 'unknown',
      branch: branch(REPO),
      head: git('rev-parse', 'HEAD', { cwd: REPO }),
      dirty: git('status', '--porcelain', { cwd: REPO }).length > 0,
      mode,
      exit,
      files,
      failed,
    };
    const script = `import { readFileSync } from 'node:fs'; import { writeTestResult } from ${JSON.stringify(TEST_RESULT_ENTITY_URL)}; if (!writeTestResult(JSON.parse(readFileSync(0, 'utf8')))) process.exit(1);`;
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      input: JSON.stringify(record),
      encoding: 'utf8',
    });
    if (res.status !== 0) {
      console.error(`test-run: test-results capture failed: ${res.stderr?.trim() || res.error?.message || `exit ${res.status}`}`);
    }
  } catch (err) {
    console.error(`test-run: test-results capture failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    rmSync(resultsFile, { force: true });
  }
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

  const resultsFile = join(tmpdir(), `luna-test-results-${process.pid}-${Date.now()}.jsonl`);
  const lockDir = cfg('paths.test_lock_dir') || join(tmpdir(), cfg('test.lock_name'));
  const token = useLock ? await acquireLock(lockDir) : null;
  let child = null;
  let termCode = null;
  const cleanup = () => {
    rmSync(resultsFile, { force: true });
    if (token) releaseLock(lockDir, token);
  };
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

  const code = await runNodeTest(targets, resultsFile, (c) => { child = c; });
  if (termCode === null) recordTestResults(resultsFile, targets === FULL_TARGETS ? 'full' : 'changed', code);
  cleanup();
  process.exit(termCode ?? code);
}

if (process.argv[1] === fileURLToPath(import.meta.url) && !process.env.NODE_TEST_CONTEXT) main();
