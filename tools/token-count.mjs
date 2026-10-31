#!/usr/bin/env node
// Per-output token table for the memory bank's session-start and search outputs. Zero deps.
// Usage: MEMORY_BANK=<bank> node tools/token-count.mjs [--framework <checkout>] [--query "<terms>"]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokenCost } from '../bin/tokens.mjs';

const USAGE = 'node tools/token-count.mjs [--framework <checkout>] [--query "<terms>"] [--days N] [--before-resume <tokens>]';
const CONTEXT = ['glossary', 'protocol', 'rules', 'index'];

const o = { framework: resolve(dirname(fileURLToPath(import.meta.url)), '..'), query: 'retrieval memory bank', days: '30' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) {
  if (!['--framework', '--query', '--days', '--before-resume'].includes(argv[i]) || argv[i + 1] === undefined) { console.error('bad arg ' + argv[i] + '\n' + USAGE); process.exit(2); }
  o[argv[i].slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[i + 1];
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

// Inferred resume events (lower bound): session ids shared by 2+ recent log files, minus one per id.
const RULE = 'sum over session ids of max(0, log files with that id - 1), files under work/*/log modified within --days';
const bank = process.env.MEMORY_BANK;
const cutoff = Date.now() - Number(o.days) * 86400000;
const perId = new Map();
const ls = d => { try { return readdirSync(d, { withFileTypes: true }); } catch { return []; } };
for (const p of ls(join(bank, 'work')).filter(e => e.isDirectory())) {
  const dir = join(bank, 'work', p.name, 'log');
  for (const f of ls(dir).filter(e => e.isFile())) {
    const file = join(dir, f.name);
    if (statSync(file).mtimeMs < cutoff) continue;
    const id = (readFileSync(file, 'utf8').match(/^session:\s*(\S+)/m) || [])[1];
    if (id) perId.set(id, (perId.get(id) || 0) + 1);
  }
}
const events = [...perId.values()].reduce((s, n) => s + Math.max(0, n - 1), 0);
console.log(`resume-events\t${events}`);
console.log(`resume-rule\t${RULE}`);
if (o.beforeResume !== undefined) console.log(`resume-saving\t${events * (Number(o.beforeResume) - sum(cmdsFor('resume')))}`);
