#!/usr/bin/env node
// Memory bank CLI; usage: see end of file. Spec: docs/spec/memory/{README,adapters}.md.
import { readFileSync, readdirSync, openSync, readSync, fstatSync, closeSync, existsSync, mkdirSync, writeFileSync, renameSync, rmSync, chmodSync, appendFileSync, statSync, realpathSync, linkSync, unlinkSync } from 'node:fs';
import { join, basename, dirname, resolve, relative, matchesGlob, sep, isAbsolute } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BANK, git, project, mds, mdsDeep, inRoot, isDir, dirs, load2, load, lines, clip, cap, gitBank, OUT_MAX } from './paths.mjs';
import { branch, claimKey, bdir, okId, items, byTaken, itemLine, backlogCmd } from './backlog.mjs';
export { items } from './backlog.mjs';
import { plainRules, PROTOCOL, protocol, checkProtocolRefs, rulesOutput, mirror, pathsOutput, indexOutput } from './context.mjs';
export { BANK_REF, checkProtocolRefs } from './context.mjs';
import { contextGuard, gitGuard } from './guards.mjs';
import { lintLog, checkData, check } from './check.mjs';
export { lintLog, checkData, check } from './check.mjs';
import { syncBank } from './sync.mjs';
export { syncBank } from './sync.mjs';
export { BANK, dirs } from './paths.mjs';
import { logStub } from './stub.mjs';
import { setClosedFrontmatter, closeLogFile, logState, stubNoise, OUTCOME_RE, isStub, logs, extractSignals, closedMs } from './logs.mjs';
export { setClosedFrontmatter, closeLogFile, logState, stubNoise, OUTCOME_RE } from './logs.mjs';
import { parse, isCuratedText, curatedTokens, setFm } from './frontmatter.mjs'; // separate module: search.mjs needs it and bank.mjs awaits an import of search.mjs
import { recent, recentLine } from './recent.mjs';
export { recentData, recentLine } from './recent.mjs';

const RULES_MAX = 100, INDEX_MAX = 120, ITEM_WARN = 20, BACKLOG_MAX = 30, OUT_WARN = 9000, OC_WARN = 16000, OC_MAX = 20000, CURATE_AT = 5;
const REPEAT_AT = 3, INTERRUPT_AT = 3, WAIT_AT = 120, ERROR_AT = 3; // log-stub signal thresholds (counts; wait in seconds)
const USER_MAX = 8, ASSISTANT_MAX = 10; // stub bounds: user lines kept, assistant excerpt lines
const CTX_WARN = 150000, CTX_TAIL = 1 << 20; // context-guard: warn at tokens (user choice 2026-10-17); transcript bytes read from the end
const LOG_FRESH = 45 * 60 * 1000, TRANSCRIPT_FRESH = 60 * 60 * 1000; // curate prep skip thresholds: log mtime 45m, transcript mtime 1h
const CLOSED_TOLERANCE = 5000; // closed log/stub mtime tolerance: within 5s of closed stamp skips the wait
const MIRROR = '.claude/rules/bank/';


export { parse, setFm };


const isMain = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); // imported (serve.mjs): no CLI
const rawArgs = isMain ? process.argv.slice(2) : [];
const USAGE = 'usage: bank.mjs context rules [--global] [--no-mirror] | context index | context paths <file> | log-stub < hook.json | log-close <file> | context-guard < hook.json | git-guard < hook.json | check | backlog list|add|claim|release|drop|done|clean [--apply] [--project p] | recent [--days N] | curate prep [--project p|--all] [--batch N] [--skip-session <id>] | curate validate|verify|commit --run <id> | search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty) | search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2) | sync [--msg <file>] [--bg] | ui [port] [--no-open] | setup [--dry]';
export function printUsage() {
  console.log(USAGE);
}
if (isMain && (rawArgs.includes('--help') || rawArgs.includes('-h'))) {
  printUsage();
  process.exit(0);
}
const [cmd, sub, ...rest] = rawArgs;
const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..')}/bin/bank.mjs setup`;
if (cmd === 'setup') import('./setup.mjs'); // bank may not exist yet; no await (TLA cycle, like ui)
if ((cmd === 'check' || cmd === 'backlog' || cmd === 'curate') && !existsSync(BANK)) { console.error(NO_BANK); process.exit(cmd === 'check' ? 1 : 2); }
if (cmd === 'check') process.exit(check());
if (cmd === 'search') {
  const a = [sub, ...rest].filter(x => x !== undefined), ki = a.indexOf('--k');
  let k = 5;
  if (ki >= 0) { const v = a[ki + 1]; if (/^\d+$/.test(v ?? '') && +v >= 1) k = +v; else console.error(`bank: search: --k needs an integer >= 1 (got ${v ?? 'nothing'}); using 5`); }
  const q = a.filter((x, i) => !x.startsWith('--') && !(ki >= 0 && i === ki + 1)).join(' ');
  const mode = a.includes('--fts-only') ? 'fts' : a.includes('--sem-only') ? 'sem' : 'hybrid';
  if (!existsSync(BANK)) { console.error(NO_BANK); process.exit(2); }
  try {
    const { searchFull, indexAll, formatPlain, hasTerms } = await import('./search.mjs');
    if (a.includes('--index')) { const r = await indexAll(BANK); console.log(`indexed ${r.notes} notes, ${r.chunks} chunks embedded`); process.exit(0); }
    if (!hasTerms(q)) { console.error('usage: bank.mjs search <terms...> [--k N] [--fts-only|--sem-only] [--json] | search --index (exit 0 on usage error, 2 on unexpected error)'); process.exit(0); } // like log-close: usage error exits 0
    const r = await searchFull(BANK, q, { k, mode });
    if (a.includes('--json')) console.log(JSON.stringify({ mode: r.mode, status: r.status, results: r.hits }));
    else console.log(formatPlain(r));
  } catch (e) { console.error(`bank: search: ${e.message}`); process.exit(2); }
  process.exit(0);
}
if (cmd === 'ui') import('./serve.mjs'); // browse/delete UI; keeps running. No await: serve.mjs imports this module back (TLA cycle deadlocks)
if (cmd === 'sync') { const a = [sub, ...rest], mi = a.indexOf('--msg'); if (mi >= 0 && !a[mi + 1]) { console.error('bank sync: cannot read --msg file: missing path'); process.exit(1); } if (a.includes('--bg')) { try { const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'sync', ...(mi >= 0 ? ['--msg', a[mi + 1]] : [])], { detached: true, stdio: 'ignore', env: process.env }); c.on('error', e => console.error(`bank sync --bg: ${e.message}`)); c.unref(); } catch (e) { console.error(`bank sync --bg: ${e.message}`); } await new Promise(r => setTimeout(r, 50)); process.exit(0); } else process.exit(syncBank(mi >= 0 ? a[mi + 1] : '')); }
if (['log-stub', 'context-guard', 'git-guard'].includes(cmd)) {
  if (process.stdin.isTTY) {
    console.error(`usage: bank ${cmd} (reads JSON from stdin)`);
    process.exit(2);
  }
}
if (cmd === 'log-stub') { try { logStub(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: log-stub: ${e.message}`); } process.exit(0); }
if (cmd === 'log-close') {
  const file = sub;
  if (!file) {
    console.error('usage: bank.mjs log-close <file>');
    process.exit(0);
  }
  try {
    closeLogFile(file);
  } catch (e) {
    console.error(`bank: log-close: ${e.message}`);
  }
  process.exit(0);
}
if (cmd === 'context-guard') { try { contextGuard(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: context-guard: ${e.message}`); } process.exit(0); }
if (cmd === 'git-guard') { try { gitGuard(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: git-guard: ${e.message}`); } process.exit(0); }
if (cmd === 'context') {
  if (sub === 'paths' && !rest[0]) {
    console.error('usage: bank context paths <file>');
    process.exit(0);
  }
  if (!['rules', 'index', 'paths'].includes(sub)) {
    console.error('usage: bank context <rules [--global] [--no-mirror] | index | paths <file>>');
    process.exit(0);
  }
  if (sub === 'rules' && !existsSync(BANK)) { console.log(NO_BANK); process.exit(0); }
  try {
    const p = project();
    if (sub === 'rules') {
      if (!rest.includes('--no-mirror')) try { mirror(p); } catch (e) { console.error(`bank: mirror failed: ${e.message}`); }
      process.stdout.write((rest.includes('--global') ? cap(rulesOutput(p, true), OC_MAX) : cap(rulesOutput(p))));
    } else if (sub === 'paths') process.stdout.write(cap(pathsOutput(p, rest[0])));
    else process.stdout.write(cap(indexOutput(p)));
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
  process.exit(0);
}
if (cmd === 'recent') {
  const a = [sub, ...rest].filter(Boolean), i = a.indexOf('--days'), n = i >= 0 ? a[i + 1] : '2';
  if (a.length !== (i >= 0 ? 2 : 0) || !/^[1-9]\d*$/.test(n ?? '')) { console.error('usage: bank.mjs recent [--days N]'); process.exit(2); }
  if (!existsSync(BANK)) { console.error(NO_BANK); process.exit(2); }
  try { recent(Number(n)); } catch (e) { console.error(`bank: recent: ${e.message}`); process.exit(1); }
  process.exit(0);
}
if (cmd === 'backlog') {
  const allRest = [sub, ...rest].filter(Boolean);
  const i = allRest.indexOf('--project'), proj = i >= 0 ? allRest.splice(i, 2)[1] : project();
  const verb = allRest[0];
  if (!verb || !['list', 'add', 'claim', 'done', 'release', 'drop', 'clean'].includes(verb)) {
    console.error('usage: bank backlog <list|add|claim|done|release|drop|clean> [args]');
    process.exit(2);
  }
  if (!proj || !/^\w[\w.-]*$/.test(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); process.exit(2); }
  try { process.exit(backlogCmd(proj, allRest)); } catch (e) { console.error(`bank: backlog: ${e.message}`); process.exit(2); }
}
if (cmd === 'curate') {
  if (!['prep', 'validate', 'verify', 'commit'].includes(sub)) {
    console.error('usage: bank.mjs curate prep [--project <p>|--all] [--batch N] [--skip-session <id>] | validate|verify|commit --run <id>');
    process.exit(2);
  }
  const { curateCmd } = await import('./curate.mjs'); // script layer; curate.mjs must not import this file
  process.exit(curateCmd(sub, rest, { BANK, setFm, parse, load2, items, backlogCmd, okId, git: gitBank, sync: syncBank, checkData, isStub, mds, dirs, project, OUTCOME_RE, logState, stubNoise }));
}
if (isMain && cmd !== 'ui' && cmd !== 'setup') {
  console.error(USAGE);
  process.exit(cmd === 'context' ? 0 : 2);
}
