#!/usr/bin/env node
// Per-output token table for the memory bank's session-start and search outputs. Zero deps.
// Usage: see USAGE (bank from MEMORY_BANK, default ~/bank).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokenCost } from '../bin/tokens.mjs';
import { sessionOf, isStub } from '../bin/logs.mjs';
import { BANK } from '../bin/paths.mjs';

const USAGE = 'node tools/token-count.mjs [--framework <checkout>] [--query "<terms>"] [--days N] [--before-resume <tokens>]';
const CONTEXT = ['glossary', 'protocol', 'rules', 'index'];

const opts = { framework: resolve(dirname(fileURLToPath(import.meta.url)), '..'), query: 'retrieval memory bank', days: '30' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) {
  if (!['--framework', '--query', '--days', '--before-resume'].includes(argv[i]) || argv[i + 1] === undefined) { console.error('bad arg ' + argv[i] + '\n' + USAGE); process.exit(2); }
  opts[argv[i].slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[i + 1];
}
for (const k of ['days', 'beforeResume']) {
  if (opts[k] !== undefined && !(opts[k].trim() !== '' && Number.isFinite(Number(opts[k])) && Number(opts[k]) >= 0)) { console.error(`bad value for --${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}: ${opts[k]} (finite number >= 0)\n${USAGE}`); process.exit(2); }
}
const framework = resolve(opts.framework);

const bytesOf = (...args) => {
  const r = spawnSync(process.execPath, [join(framework, 'bin/bank.mjs'), ...args], { env: process.env, cwd: process.cwd(), encoding: 'utf8' });
  if (r.error || r.status !== 0) { console.error(`bank.mjs ${args.join(' ')} failed: ${r.error ? r.error.message : `exit ${r.status}`}\n${r.stderr || ''}`); process.exit(2); }
  return Buffer.byteLength(r.stdout || '');
};

// Context commands whose SessionStart entry matcher includes `event`, from the framework's hooks.json.
let hooks;
try { hooks = JSON.parse(readFileSync(join(framework, 'hooks/hooks.json'), 'utf8')).hooks.SessionStart; }
catch (e) { console.error(`cannot read ${join(framework, 'hooks/hooks.json')}: ${e.message}\n${USAGE}`); process.exit(2); }
const cmdsFor = event => hooks.filter(e => (e.matcher || '').split('|').includes(event))
  .flatMap(e => e.hooks.map(h => (h.command.match(/ context (\w+)/) || [])[1])).filter(Boolean);

const tokens = {};
for (const c of CONTEXT) tokens[c] = tokenCost(bytesOf('context', c));
tokens.search = tokenCost(bytesOf('search', opts.query, '--fts-only'));
const sum = names => names.reduce((s, n) => s + (tokens[n] || 0), 0);

for (const [k, v] of Object.entries(tokens)) console.log(`${k}\t${v}`);
const startupLabel = (hooks.find(e => (e.matcher || '').split('|').includes('startup')) || {}).matcher || 'startup'; // row label = the hooks.json matcher of the startup entry
console.log(`${startupLabel}\t${sum(cmdsFor('startup'))}`);
console.log(`resume\t${sum(cmdsFor('resume'))}`);

// Inferred resume events (lower bound): session ids shared by 2+ recent files of the same kind (a log and its own stub share an id, so kinds count apart), minus one per id.
const RULE = 'sum over session ids of max(0, files with that id - 1), counted separately for logs and for stubs, files under work/*/log modified within --days';
const cutoff = Date.now() - Number(opts.days) * 86400000;
const perId = { log: new Map(), stub: new Map() };
const listDir = d => { try { return readdirSync(d, { withFileTypes: true }); } catch { return []; } };
for (const proj of listDir(join(BANK, 'work')).filter(e => e.isDirectory())) {
  const dir = join(BANK, 'work', proj.name, 'log');
  for (const f of listDir(dir).filter(e => e.isFile())) {
    const file = join(dir, f.name);
    let id;
    try { if (statSync(file).mtimeMs < cutoff) continue; id = sessionOf(readFileSync(file, 'utf8')); } catch { continue; } // unreadable file: skip
    const byId = perId[isStub(f.name) ? 'stub' : 'log'];
    if (id) byId.set(id, (byId.get(id) || 0) + 1);
  }
}
const events = [...perId.log.values(), ...perId.stub.values()].reduce((s, n) => s + Math.max(0, n - 1), 0);
console.log(`resume-events\t${events}`);
console.log(`resume-rule\t${RULE}`);
if (opts.beforeResume !== undefined) console.log(`resume-saving\t${events * (Number(opts.beforeResume) - sum(cmdsFor('resume')))}`);
