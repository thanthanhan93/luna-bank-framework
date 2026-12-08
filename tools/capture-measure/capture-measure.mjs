#!/usr/bin/env node
// Tool: measures bytes and wall ms of a log-stub run on a transcript. Run: node tools/capture-measure/capture-measure.mjs <transcript.jsonl>. Used by: owner.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gitMs } from '../../bin/infra/git.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BANK_CLI = path.join(ROOT, 'bin/bank.mjs');
const EVENTS = ['SessionEnd', 'PreCompact'];
const USAGE = 'usage: node tools/capture-measure/capture-measure.mjs <transcript.jsonl> [--event SessionEnd|PreCompact] [--runs 3]';
const SECTIONS = ['files modified', 'files read', 'bank items used'];

const fail = msg => { process.stderr.write((msg ? msg + '\n' : '') + USAGE + '\n'); process.exit(1); };
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const bytes = s => Buffer.byteLength(s);

function parseArgs(argv) {
  const o = { event: 'SessionEnd', runs: 3, file: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--event') o.event = argv[++i];
    else if (a === '--runs') o.runs = Number(argv[++i]);
    else if (a.startsWith('--') || o.file) fail('bad arg ' + a);
    else o.file = a;
  }
  if (!o.file) fail();
  if (!EVENTS.includes(o.event)) fail('bad --event ' + o.event);
  if (!Number.isInteger(o.runs) || o.runs < 1) fail('bad --runs');
  if (!fs.existsSync(o.file) || !fs.statSync(o.file).isFile()) fail('cannot read ' + o.file);
  return o;
}

const sectionBytes = (text, name) => {
  const out = [];
  let on = false;
  for (const l of text.split('\n')) {
    if (l === name + ':') { on = true; out.push(l); continue; }
    if (on && l.startsWith('- ')) out.push(l); else on = false;
  }
  return bytes(out.map(l => l + '\n').join(''));
};

function once(transcript, event) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-measure-'));
  try {
    const bank = path.join(base, 'bank'), repo = path.join(base, 'repo');
    fs.mkdirSync(bank); fs.mkdirSync(repo);
    const git = (...a) => execFileSync('git', ['-c', 'user.name=m', '-c', 'user.email=m@m', ...a], { cwd: repo, stdio: 'ignore', timeout: gitMs() });
    git('init', '-q'); git('commit', '-q', '--allow-empty', '-m', 'i');
    const input = JSON.stringify({ session_id: 'cafef00d-0000', transcript_path: transcript, cwd: repo, hook_event_name: event });
    const t0 = performance.now();
    const r = spawnSync(process.execPath, [BANK_CLI, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: repo, input, encoding: 'utf8' });
    const ms = performance.now() - t0;
    if (r.status !== 0) throw new Error('log-stub exited ' + r.status + ': ' + r.stderr);
    const hits = [];
    const work = path.join(bank, 'work');
    for (const p of fs.existsSync(work) ? fs.readdirSync(work) : []) {
      const dir = path.join(work, p, 'log');
      for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.includes('-stub-')) hits.push(path.join(dir, f));
    }
    if (hits.length !== 1) throw new Error('expected 1 stub, found ' + hits.length);
    const text = fs.readFileSync(hits[0], 'utf8');
    return { ms, bytes: bytes(text), sections: Object.fromEntries(SECTIONS.map(s => [s, sectionBytes(text, s)])) };
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

const o = parseArgs(process.argv.slice(2));
const file = path.resolve(o.file);
let results;
try { results = Array.from({ length: o.runs }, () => once(file, o.event)); }
catch (e) { process.stderr.write(String(e.message || e) + '\n'); process.exit(2); }
const last = results[results.length - 1];
process.stdout.write(JSON.stringify({ bytes: last.bytes, ms: Math.round(median(results.map(r => r.ms)) * 100) / 100, sections: last.sections, transcriptBytes: fs.statSync(file).size }) + '\n');
