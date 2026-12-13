// Regenerates the committed --help snapshots the orca, gh and gh-axi stubs print, from the installed CLIs, with home paths and account names redacted. Run: node eval/kit/stubs/refresh-help.mjs. Used by: owner.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname } from 'node:path';
import { HELP_DIR, helpSnapshotPath } from './stubs.mjs';

const ORCA_BIN = process.env.ORCA_BIN || '/Applications/Orca.app/Contents/Resources/bin/orca';
const BINS = { orca: ORCA_BIN, gh: 'gh', 'gh-axi': 'gh-axi' };

const ORCHESTRATION_SUBS = ['ask', 'check', 'reply', 'run-create', 'run-list', 'run-show', 'send', 'worker-list', 'worker-show', 'worker-start', 'worker-stop'];
const PR_SUBS = ['checks', 'create', 'list', 'merge', 'view'];

/** @type {Array<[keyof typeof BINS, string[]]>} */
const HELP_PATHS = [
  ['orca', []],
  ['orca', ['orchestration']],
  ...ORCHESTRATION_SUBS.map(s => /** @type {['orca', string[]]} */ (['orca', ['orchestration', s]])),
  ['orca', ['worktree']],
  ...['create', 'current', 'list', 'set', 'show'].map(s => /** @type {['orca', string[]]} */ (['orca', ['worktree', s]])),
  ['orca', ['terminal']],
  ['orca', ['terminal', 'list']],
  ['gh', ['pr']],
  ...PR_SUBS.map(s => /** @type {['gh', string[]]} */ (['gh', ['pr', s]])),
  ['gh-axi', []],
  ['gh-axi', ['pr']],
  ...PR_SUBS.map(s => /** @type {['gh-axi', string[]]} */ (['gh-axi', ['pr', s]])),
];

/** @param {string} text */
function redactHelp(text) {
  const home = homedir();
  const user = userInfo().username;
  return text.split(home).join('~').replace(new RegExp(`\\b${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), 'user');
}

function main() {
  for (const [cmd, words] of HELP_PATHS) {
    const r = spawnSync(BINS[cmd], [...words, '--help'], { encoding: 'utf8' });
    const text = r.stdout || r.stderr;
    if (r.error || !text) throw new Error(`${cmd} ${words.join(' ')} --help produced no help: ${r.error?.message ?? `exit ${r.status}`}`);
    const file = helpSnapshotPath(cmd, words);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, redactHelp(text));
    console.log(file.slice(HELP_DIR.length + 1));
  }
}

main();
