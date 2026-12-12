#!/usr/bin/env node
// Memory bank CLI; USAGE is built from COMMANDS in bin/registry.mjs; the command's descriptor loads lazily after lookup. Spec: docs/spec/memory/{README,adapters}.md.
import { readFileSync, existsSync } from 'node:fs';
import { COMMANDS, ALIASES } from './registry.mjs';
import { formatTopHelp, formatCmdHelp } from './infra/help.mjs';
import { hostTimedLabel, killedCli, sessionIdOf } from './infra/host-timed.mjs';

const HOST_KILLED_EXIT = 143;
let BANK, NO_BANK;
try { ({ BANK, NO_BANK } = await import('./infra/roots.mjs')); } catch (e) {
  if (!String(e?.message).startsWith('bank: config')) throw e;
  console.error(e.message);
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
if (rawArgs[0] === '--help' || rawArgs[0] === '-h') {
  console.log(formatTopHelp(COMMANDS));
  process.exit(0);
}
const [cmd, ...args] = rawArgs;
const hostLabel = hostTimedLabel(rawArgs);
const ctx = /** @type {{ rawStdin?: string, usage?: string, sid?: string }} */ ({});
if (hostLabel) {
  process.on('SIGTERM', async () => {
    const killed = killedCli(rawArgs, process.env);
    if (killed) {
      const guard = (await import('./cmd/guard.mjs')).default;
      await guard.run(['signal', '--cli', killed, '--kind', 'dispatcher', '--detail', `host-killed: ${hostLabel}`, ...(ctx.sid ? ['--sid', ctx.sid] : [])], ctx);
    }
    process.exit(HOST_KILLED_EXIT);
  });
}
const listed = COMMANDS.find(c => c.name === (ALIASES[cmd] ?? cmd));
if (!listed) {
  console.error(formatTopHelp(COMMANDS));
  process.exit(2);
}
if (args.includes('--help') || args.includes('-h')) {
  console.log(formatCmdHelp(listed));
  process.exit(0);
}
const entry = /** @type {{ name: string, needsBank?: boolean | number, stdin?: boolean, run: (args: string[], ctx: { rawStdin?: string, usage?: string, sid?: string }) => Promise<number | void> }} */ (/** @type {unknown} */ ({ name: listed.name, ...(await listed.load()).default }));
if (entry.needsBank && !existsSync(BANK)) {
  console.error(NO_BANK);
  process.exit(/** @type {number} */ (entry.needsBank));
}
let rawStdin;
if (entry.stdin) {
  if (process.stdin.isTTY) {
    console.error(`usage: bank ${entry.name} (reads JSON from stdin)`);
    process.exit(2);
  }
  rawStdin = readFileSync(0, 'utf8');
  ctx.sid = sessionIdOf(rawStdin);
}
ctx.rawStdin = rawStdin;
ctx.usage = formatCmdHelp(listed);
const code = await entry.run(args, ctx);
if (code !== undefined) process.exit(/** @type {number} */ (code));
