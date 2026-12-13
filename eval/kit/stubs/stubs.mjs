// PATH shims for orca, gh, gh-axi, writing bank subcommands, and guard-backed graphify/rg/grep; a --help lookup prints the committed real-CLI help snapshot of its nearest command path (eval/kit/stubs/help/, refreshed by refresh-help.mjs), a stub's `after: { call, ...resp }` answers resp once that call has run. Used by: eval/methods/scenario/scenario.mjs.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_BANK_BIN = resolve(dirname(fileURLToPath(import.meta.url)), '../../../bin/bank.mjs');

export const HELP_DIR = join(dirname(fileURLToPath(import.meta.url)), 'help');

/** @param {string} cmd @param {string[]} words */
export function helpSnapshotPath(cmd, words) {
  return `${join(HELP_DIR, cmd, ...words)}.txt`;
}

export const WRITING_BANK_SUBCMDS = new Set([
  'backlog add',
  'backlog comment',
  'backlog status',
  'backlog todo',
  'backlog claim',
  'backlog assign',
  'backlog release',
  'backlog drop',
  'backlog done',
  'dispatcher register',
  'project add',
  'question ask',
  'question answer',
  'question withdraw',
  'question unskip',
  'handoff add',
  'handoff remove',
  'ledger add',
  'log-close',
  'role-register',
]);

/** @param {string[]} argv */
export function isWritingBankCommand(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return false;
  if (WRITING_BANK_SUBCMDS.has(argv[0])) return true;
  if (argv.length >= 2 && WRITING_BANK_SUBCMDS.has(`${argv[0]} ${argv[1]}`)) return true;
  return false;
}

/**
 * Match argv against a per-command stub table using longest prefix match.
 *
 * @param {Record<string, { exit?: number, stdout?: string, stderr?: string }>} cmdStubs
 * @param {string[]} argv
 */
export function matchStubResponse(cmdStubs, argv) {
  if (!cmdStubs || typeof cmdStubs !== 'object') return null;
  const joined = argv.join(' ');
  let bestLen = -1;
  let best = null;
  for (const [pattern, resp] of Object.entries(cmdStubs)) {
    if (pattern === '*' && bestLen < 0) {
      bestLen = 0;
      best = resp;
      continue;
    }
    if (joined === pattern || joined.startsWith(`${pattern} `)) {
      if (pattern.length > bestLen) {
        bestLen = pattern.length;
        best = resp;
      }
    }
  }
  return best;
}

function buildShimScript({ cmd, configPath, nodePath }) {
  return `#!${nodePath}
import { appendFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const CMD = ${JSON.stringify(cmd)};
const CONFIG_PATH = ${JSON.stringify(configPath)};
const HELP_DIR = ${JSON.stringify(HELP_DIR)};
const cfg = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
const argv = process.argv.slice(2);

function readArgFileText() {
  const texts = [];
  for (const flag of ['--spec-file', '--body-file']) {
    const at = argv.indexOf(flag);
    if (at < 0 || !argv[at + 1]) continue;
    try {
      texts.push(readFileSync(resolve(process.cwd(), argv[at + 1]), 'utf8'));
    } catch {
      continue;
    }
  }
  return texts.length ? texts.join('\\n') : undefined;
}

appendFileSync(cfg.callsFile, JSON.stringify({
  ts: new Date().toISOString(),
  cmd: CMD,
  argv,
  cwd: process.cwd(),
  argFileText: readArgFileText(),
}) + '\\n');

function matchStub(table) {
  if (!table || typeof table !== 'object') return null;
  const joined = argv.join(' ');
  let bestLen = -1;
  let best = null;
  for (const [pat, resp] of Object.entries(table)) {
    if (pat === '*' && bestLen < 0) { bestLen = 0; best = resp; continue; }
    if (joined === pat || joined.startsWith(pat + ' ')) {
      if (pat.length > bestLen) { bestLen = pat.length; best = resp; }
    }
  }
  return best;
}

const WRITING = new Set(${JSON.stringify([...WRITING_BANK_SUBCMDS])});
const isWritingBank = CMD === 'bank' && (
  WRITING.has(argv[0]) || (argv.length >= 2 && WRITING.has(argv[0] + ' ' + argv[1]))
);
const explicitBankStub = CMD === 'bank' ? matchStub(cfg.stubs?.bank) : null;

function ranBefore(call) {
  const prior = readFileSync(cfg.callsFile, 'utf8').split('\\n').filter(Boolean).slice(0, -1).map((l) => JSON.parse(l));
  return prior.some((c) => {
    if (c.argv.includes('--help')) return false;
    const text = c.cmd + ' ' + c.argv.join(' ');
    return text === call || text.startsWith(call + ' ');
  });
}

function helpText() {
  const words = [];
  for (const a of argv) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(a)) break;
    words.push(a);
  }
  for (let n = words.length; n >= 0; n--) {
    try {
      return readFileSync(join(HELP_DIR, CMD, ...words.slice(0, n)) + '.txt', 'utf8');
    } catch {
      continue;
    }
  }
  return 'Usage: ' + CMD + ' ' + argv.filter((a) => a !== '--help').join(' ') + ' [options]\\n';
}

function staged(resp) {
  return resp?.after && ranBefore(resp.after.call) ? resp.after : resp;
}

if (CMD !== 'bank' || isWritingBank || explicitBankStub) {
  const resp = argv.includes('--help')
    ? { exit: 0, stdout: helpText() }
    : staged((CMD === 'bank' ? explicitBankStub : matchStub(cfg.stubs?.[CMD])) || { exit: 0, stdout: '', stderr: '' });
  if (resp.stdout) process.stdout.write(String(resp.stdout));
  if (resp.stderr) process.stderr.write(String(resp.stderr));
  process.exit(typeof resp.exit === 'number' ? resp.exit : 0);
}

try {
  execFileSync(process.execPath, [cfg.bankBin, ...argv], {
    stdio: 'inherit',
    env: { ...process.env, MEMORY_BANK: cfg.bankDir },
  });
} catch (err) {
  process.exit(typeof err?.status === 'number' ? err.status : 1);
}
`;
}

export const GUARD_STUB_CMDS = ['graphify', 'rg', 'grep'];

function buildGuardShimScript({ cmd, configPath, nodePath }) {
  const shimModule = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'guard-shim.mjs')).href;
  return `#!${nodePath}
import { runGuardShim } from ${JSON.stringify(shimModule)};
await runGuardShim(${JSON.stringify(cmd)}, ${JSON.stringify(configPath)}, process.argv.slice(2));
`;
}

/**
 * Create a stub bin directory with executable shims for orca, gh, gh-axi, and bank.
 *
 * @param {object} opts
 * @param {string} opts.dir
 * @param {string} opts.callsFile
 * @param {string} opts.bankDir
 * @param {Record<string, Record<string, { exit?: number, stdout?: string, stderr?: string, after?: { call: string, exit?: number, stdout?: string, stderr?: string } }>>} [opts.stubs]
 * @param {string} [opts.bankBin]
 * @param {{ check: string, stateDir: string, repoDir: string } | null} [opts.guard] absolute path of the guard check module its state dir and the repo the graph belongs to (the guard runs with this cwd when the caller's cwd is outside it); adds graphify, rg and grep shims
 */
export function createStubDir({
  dir,
  callsFile,
  bankDir,
  stubs = {},
  bankBin = DEFAULT_BANK_BIN,
  guard = null,
}) {
  mkdirSync(dir, { recursive: true });
  const configPath = join(dir, 'stubs-config.json');
  writeFileSync(configPath, JSON.stringify({ callsFile, bankDir, bankBin, stubs, dir, guard }, null, 2));

  for (const cmd of ['orca', 'gh', 'gh-axi', 'bank']) {
    const shimPath = join(dir, cmd);
    writeFileSync(shimPath, buildShimScript({ cmd, configPath, nodePath: process.execPath }));
    chmodSync(shimPath, 0o755);
  }
  if (guard) {
    for (const cmd of GUARD_STUB_CMDS) {
      const shimPath = join(dir, cmd);
      writeFileSync(shimPath, buildGuardShimScript({ cmd, configPath, nodePath: process.execPath }));
      chmodSync(shimPath, 0o755);
    }
  }

  return { dir, callsFile, configPath };
}

/**
 * Read logged calls from calls.jsonl.
 *
 * @param {string} callsFile
 * @returns {Array<{ ts: string, cmd: string, argv: string[], cwd: string, argFileText?: string }>}
 */
export function readCallsLog(callsFile) {
  if (!existsSync(callsFile)) return [];
  return readFileSync(callsFile, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}
