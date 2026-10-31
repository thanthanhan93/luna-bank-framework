#!/usr/bin/env node
// Per-output token table for the memory bank's session-start and search outputs. Zero deps.
// Usage: MEMORY_BANK=<bank> node tools/token-count.mjs [--framework <checkout>] [--query "<terms>"]
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokenCost } from '../bin/tokens.mjs';

const USAGE = 'node tools/token-count.mjs [--framework <checkout>] [--query "<terms>"]';
const CONTEXT = ['glossary', 'protocol', 'rules', 'index'];

const o = { framework: resolve(dirname(fileURLToPath(import.meta.url)), '..'), query: 'retrieval memory bank' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) {
  if (argv[i] !== '--framework' && argv[i] !== '--query' || argv[i + 1] === undefined) { console.error('bad arg ' + argv[i] + '\n' + USAGE); process.exit(2); }
  o[argv[i].slice(2)] = argv[i + 1];
}
const fw = resolve(o.framework);

const bytesOf = (...args) => {
  const r = spawnSync('node', [join(fw, 'bin/bank.mjs'), ...args], { env: process.env, cwd: process.cwd(), encoding: 'utf8' });
  return Buffer.byteLength(r.stdout || '');
};

// Context commands whose SessionStart entry matcher includes `event`, from the framework's hooks.json.
const hooks = JSON.parse(readFileSync(join(fw, 'hooks/hooks.json'), 'utf8')).hooks.SessionStart;
const cmdsFor = event => hooks.filter(e => (e.matcher || '').split('|').includes(event))
  .flatMap(e => e.hooks.map(h => (h.command.match(/ context (\w+)\s*$/) || [])[1])).filter(Boolean);

const tokens = {};
for (const c of CONTEXT) tokens[c] = tokenCost(bytesOf('context', c));
tokens.search = tokenCost(bytesOf('search', o.query, '--fts-only'));
const sum = names => names.reduce((s, n) => s + (tokens[n] || 0), 0);

for (const [k, v] of Object.entries(tokens)) console.log(`${k}\t${v}`);
console.log(`startup|clear|compact\t${sum(CONTEXT)}`);
console.log(`resume\t${sum(cmdsFor('resume'))}`);
