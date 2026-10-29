#!/usr/bin/env node
// Memory bank CLI; usage: see end of file. Spec: docs/spec/memory/{README,adapters}.md.
import { readFileSync, existsSync } from 'node:fs';
import { BANK } from './paths.mjs';
import { COMMANDS, NO_BANK } from './registry.mjs';

const rawArgs = process.argv.slice(2);
const USAGE = 'usage: bank.mjs ' + COMMANDS.flatMap(c => c.help).join(' | ');
function printUsage() {
  console.log(USAGE);
}
if (rawArgs.includes('--help') || rawArgs.includes('-h')) {
  printUsage();
  process.exit(0);
}
const [cmd, ...args] = rawArgs;
const entry = COMMANDS.find(c => c.name === cmd);
if (!entry) {
  console.error(USAGE);
  process.exit(2);
}
if (entry.needsBank && !existsSync(BANK)) {
  console.error(NO_BANK);
  process.exit(entry.needsBank);
}
let rawStdin;
if (entry.stdin) {
  if (process.stdin.isTTY) {
    console.error(`usage: bank ${entry.name} (reads JSON from stdin)`);
    process.exit(2);
  }
  rawStdin = readFileSync(0, 'utf8');
}
const code = await entry.run(args, { rawStdin });
if (code !== undefined) process.exit(code);
/*
if (cmd === 'context')
if (cmd === 'log-stub')
if (cmd === 'log-close')
if (cmd === 'context-guard')
if (cmd === 'git-guard')
if (cmd === 'check')
if (cmd === 'backlog')
if (cmd === 'recent')
if (cmd === 'curate')
if (cmd === 'search')
if (cmd === 'sync')
if (cmd === 'ui')
if (cmd === 'setup')
if (cmd === 'uninstall')
*/

