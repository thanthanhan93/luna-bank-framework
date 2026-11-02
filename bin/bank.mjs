#!/usr/bin/env node
// Memory bank CLI; USAGE is built from COMMANDS in bin/registry.mjs; the command's descriptor loads lazily after lookup. Spec: docs/spec/memory/{README,adapters}.md.
import { readFileSync, existsSync } from 'node:fs';
import { BANK, NO_BANK } from './infra/roots.mjs';
import { COMMANDS, ALIASES } from './registry.mjs';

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
const listed = COMMANDS.find(c => c.name === (ALIASES[cmd] ?? cmd));
if (!listed) {
  console.error(USAGE);
  process.exit(2);
}
const entry = { name: listed.name, ...(await listed.load()).default };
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
