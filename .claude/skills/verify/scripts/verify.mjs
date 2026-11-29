#!/usr/bin/env node
// Verification harness for luna-bank-framework: launch, doctor, cleanup. Used by: .claude/skills/verify/SKILL.md.
import { execFileSync, spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BANK_BIN = join(REPO_ROOT, 'bin/bank.mjs');
const UI_TIMEOUT_MS = Number(process.env.BANK_VERIFY_UI_TIMEOUT_MS || 5000);
const POLL_MS = Number(process.env.BANK_VERIFY_POLL_MS || 50);

const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

const runDirOf = (runId) => `/tmp/bank-verify-${runId}`;
const evidenceDirOf = (runId) => `/tmp/bank-verify-evidence-${runId}`;

function parseArgs(argv) {
  const [sub, ...rest] = argv;
  let runId = process.env.RUN_ID || '';
  let ui = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--run-id' && rest[i + 1]) runId = rest[++i];
    else if (rest[i] === '--ui') ui = true;
  }
  if (runId && !RUN_ID_RE.test(runId)) {
    console.error(`verify: invalid run-id: ${runId}`);
    process.exit(2);
  }
  return { sub, runId, ui };
}

function envFor(runDir) {
  const env = {
    ...process.env,
    MEMORY_BANK: join(runDir, 'bank'),
    HOME: join(runDir, 'home'),
    BANK_TRASH: join(runDir, 'trash'),
    OLLAMA_HOST: 'http://127.0.0.1:1',
    BANK_DEPENDENCY_FETCH: 'off',
  };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.ORCA_TERMINAL_HANDLE;
  delete env.ORCA_AGENT_LAUNCH;
  return env;
}

function gitInit(dir) {
  const identity = ['-c', 'user.name=verify', '-c', 'user.email=verify@local'];
  execFileSync('git', [...identity, 'init', '-q'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', [...identity, 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: dir, stdio: 'pipe' });
}

function seedBank(bank) {
  const files = {
    'knowledge/repo/sample-note.md': [
      '---',
      'source: README.md',
      'created: 2026-01-01',
      'summary: Sample note for verification',
      '---',
      'QuokkaVerifyTerm appears in this baseline note.',
      '',
    ].join('\n'),
    'rules/global/sample-rule.md': [
      '---',
      'source: user order',
      'created: 2026-01-01',
      '---',
      '- Keep verification isolated.',
      '',
    ].join('\n'),
    'work/repo/backlog/sample-item.md': [
      '---',
      'kind: chore',
      'status: ready',
      '---',
      '# Sample verify item',
      'Intent: confirm baseline backlog item is readable',
      '- [ ] sample todo',
      '',
    ].join('\n'),
    'guards/global/sample-guard/GUARD.md': [
      '---',
      'id: sample-guard',
      'behaviour: block echo VERIFY_GUARD_FIRE in Bash',
      'fact: Bash tool_input.command',
      'source: user order',
      'created: 2026-01-01',
      'event: before-tool',
      'effect: block',
      'match-tool: Bash',
      '---',
      'Sample deterministic guard.',
      '',
    ].join('\n'),
    'guards/global/sample-guard/check.mjs': 'export default (event) => ({ fire: String(event?.tool_input?.command || \'\').includes(\'VERIFY_GUARD_FIRE\') });\n',
    'guards/global/sample-guard/fixtures/pass.json': JSON.stringify({
      expect: 'pass',
      event: { tool_name: 'Bash', tool_input: { command: 'echo ok' } },
    }) + '\n',
    'guards/global/sample-guard/fixtures/fire.json': JSON.stringify({
      expect: 'fire',
      event: { tool_name: 'Bash', tool_input: { command: 'echo VERIFY_GUARD_FIRE' } },
    }) + '\n',
  };
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(bank, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  const identity = ['-c', 'user.name=verify', '-c', 'user.email=verify@local'];
  execFileSync('git', [...identity, 'add', '-A'], { cwd: bank, stdio: 'pipe' });
  execFileSync('git', [...identity, 'commit', '-q', '-m', 'seed baseline'], { cwd: bank, stdio: 'pipe' });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startUi(runDir) {
  const logPath = join(runDir, 'ui.log');
  const pidPath = join(runDir, 'ui.pid');
  const logFd = openSync(logPath, 'a');
  const child = spawn(process.execPath, [BANK_BIN, 'ui', '0', '--no-open'], {
    cwd: join(runDir, 'repo'),
    env: envFor(runDir),
    detached: true,
    stdio: ['ignore', logFd, logFd],
  });
  child.unref();
  closeSync(logFd);
  writeFileSync(pidPath, `${child.pid}\n`);

  const deadline = Date.now() + UI_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const text = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
    const m = text.match(/bank ui: http:\/\/127\.0\.0\.1:(\d+) \(bank (.+)\)/);
    if (m) return { uiPid: child.pid, uiPort: Number(m[1]), uiBank: m[2] };
    await sleep(POLL_MS);
  }
  throw new Error(`bank ui did not report ready within ${UI_TIMEOUT_MS}ms`);
}

async function cmdLaunch(runId, withUi) {
  const id = runId || `${Date.now()}-${process.pid}`;
  const runDir = runDirOf(id);
  const evDir = evidenceDirOf(id);
  if (existsSync(runDir)) throw new Error(`runDir already exists: ${runDir}`);
  const bank = join(runDir, 'bank');
  const repo = join(runDir, 'repo');
  const home = join(runDir, 'home');
  const trash = join(runDir, 'trash');
  for (const d of [bank, repo, home, trash, evDir]) mkdirSync(d, { recursive: true });
  gitInit(bank);
  gitInit(repo);
  seedBank(bank);

  const uiInfo = withUi ? await startUi(runDir) : { uiPid: null, uiPort: null, uiBank: null };
  const state = { runId: id, runDir, evidenceDir: evDir, bank, repo, home, trash, ...uiInfo };
  writeFileSync(join(runDir, 'state.json'), JSON.stringify(state, null, 2) + '\n');
  console.log(JSON.stringify(state, null, 2));
}

function checkNodeVersion() {
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < 22 || (maj === 22 && min < 5)) {
    throw new Error(`Node >=22.5 required, found ${process.versions.node}`);
  }
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function cmdDoctor(runId) {
  if (!runId) throw new Error('--run-id is required for doctor');
  checkNodeVersion();
  const runDir = runDirOf(runId);
  const statePath = join(runDir, 'state.json');
  if (!existsSync(statePath)) throw new Error(`missing ${statePath}`);
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  for (const k of ['bank', 'repo', 'home', 'trash']) {
    if (!existsSync(state[k])) throw new Error(`missing workspace dir ${k}: ${state[k]}`);
  }
  const checkOut = execFileSync(process.execPath, [BANK_BIN, 'check'], {
    cwd: state.repo,
    env: envFor(runDir),
    encoding: 'utf8',
  });
  let uiOk = null;
  if (state.uiPid) {
    if (!isPidAlive(state.uiPid)) throw new Error(`ui process ${state.uiPid} is not alive`);
    const res = await fetch(`http://127.0.0.1:${state.uiPort}/api/state`);
    if (!res.ok) throw new Error(`GET /api/state returned ${res.status}`);
    const data = await res.json();
    const expectedBank = realpathSync(state.bank);
    if (data.bank !== expectedBank) {
      throw new Error(`port ${state.uiPort} serves ${data.bank}, expected ${expectedBank}`);
    }
    uiOk = { pid: state.uiPid, port: state.uiPort, bank: data.bank };
  }
  console.log(JSON.stringify({ ok: true, node: process.versions.node, checkLine: checkOut.split('\n')[0], ui: uiOk }, null, 2));
}

async function stopPid(pid) {
  if (!pid || !isPidAlive(pid)) return 'not-running';
  process.kill(pid, 'SIGTERM');
  const deadline = Date.now() + UI_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return 'stopped';
    await sleep(POLL_MS);
  }
  process.kill(pid, 'SIGKILL');
  return 'killed';
}

async function cmdCleanup(runId) {
  if (!runId) throw new Error('--run-id is required for cleanup');
  const runDir = runDirOf(runId);
  const evDir = evidenceDirOf(runId);
  const pidPath = join(runDir, 'ui.pid');
  let uiStop = 'none';
  if (existsSync(pidPath)) {
    const pid = Number(readFileSync(pidPath, 'utf8').trim());
    uiStop = await stopPid(pid);
  }
  if (existsSync(runDir)) rmSync(runDir, { recursive: true, force: true });
  const evidenceExists = existsSync(evDir);
  const evidenceEntries = evidenceExists ? readdirSync(evDir) : [];
  console.log(JSON.stringify({ ok: true, runDirRemoved: !existsSync(runDir), uiStop, evidenceDir: evDir, evidenceExists, evidenceEntries }, null, 2));
}

const { sub, runId, ui } = parseArgs(process.argv.slice(2));
try {
  if (sub === 'launch') await cmdLaunch(runId, ui);
  else if (sub === 'doctor') await cmdDoctor(runId);
  else if (sub === 'cleanup') await cmdCleanup(runId);
  else {
    console.error('usage: verify.mjs launch [--run-id <id>] [--ui] | doctor --run-id <id> | cleanup --run-id <id>');
    process.exit(2);
  }
} catch (e) {
  console.error(`verify: ${e.message}`);
  process.exit(1);
}
