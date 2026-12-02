// Validates bank CLI command invocations in prompt markdown files against bin/registry.mjs. Used by: bin/feature/prompt-commands.test.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SUBCOMMAND_COMMANDS = new Set(['backlog', 'handoff', 'ledger', 'curate', 'audit', 'guard', 'context']);
const INVOCATION_RES = [
  /node[ \t]+"\$\{BANK_BIN\}"[ \t]+([a-z][a-z-]*)(?:[ \t]+([a-z][a-z-]*))?/g,
  /`bank ([a-z][a-z-]*)(?:[ \t]+([a-z][a-z-]*))?/g,
];

const CMD_SOURCE_CACHE = new Map();

/** @param {string} s */
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** @param {string} name */
function readCmdSource(name) {
  if (CMD_SOURCE_CACHE.has(name)) return CMD_SOURCE_CACHE.get(name);
  const p = join(BIN_DIR, 'cmd', `${name}.mjs`);
  const text = existsSync(p) ? readFileSync(p, 'utf8') : '';
  CMD_SOURCE_CACHE.set(name, text);
  return text;
}

/**
 * @param {Map<string, { help: string[] }>} commandMap
 * @param {string} canonical
 * @param {string} sub
 */
function isValidSub(commandMap, canonical, sub) {
  const entry = /** @type {{ help: string[] }} */ (commandMap.get(canonical));
  const esc = escapeRegExp(sub);
  const helpText = entry.help.join('\n');
  if (new RegExp(`(?<![a-zA-Z0-9_-])${esc}(?![a-zA-Z0-9_-])`).test(helpText)) return true;
  const src = readCmdSource(canonical);
  return new RegExp(`['"]${esc}['"]`).test(src);
}

/**
 * @param {{ path: string, text: string }[]} files
 * @param {{ COMMANDS: { name: string, help: string[] }[], ALIASES: Record<string, string> }} registry the table bin/bank.mjs dispatches on
 */
export function findInvalid(files, { COMMANDS, ALIASES }) {
  const COMMAND_MAP = new Map(COMMANDS.map(c => [c.name, c]));
  /** @type {{ path: string, line: number, invocation: string, reason: string }[]} */
  const findings = [];
  for (const { path, text } of files) {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const re of INVOCATION_RES) {
        re.lastIndex = 0;
        for (const match of line.matchAll(re)) {
          const [invocation, cmd, sub] = match;
          const canonical = ALIASES[cmd] ?? (COMMAND_MAP.has(cmd) ? cmd : null);
          if (!canonical) {
            findings.push({ path, line: i + 1, invocation, reason: `unknown command "${cmd}"` });
            continue;
          }
          if (sub && SUBCOMMAND_COMMANDS.has(canonical) && !isValidSub(COMMAND_MAP, canonical, sub)) {
            findings.push({ path, line: i + 1, invocation, reason: `unknown subcommand "${sub}" for "${canonical}"` });
          }
        }
      }
    }
  }
  return findings;
}
