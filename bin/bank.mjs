#!/usr/bin/env node
// Memory bank CLI; usage: see end of file. Spec: docs/spec/memory/{README,adapters}.md.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BANK, project, clip, cap } from './paths.mjs';
import { backlogCmd } from './backlog.mjs';
import { rulesOutput, indexOutput, protocolOutput, glossaryOutput, OC_MAX } from './context.mjs';
import { buildRolePrompt } from './curate-lib.mjs';
import { contextGuard, gitGuard } from './guards.mjs';
import { check } from './check.mjs';
import { syncBank } from './sync.mjs';
import { logStub } from './stub.mjs';
import { closeLogFile } from './logs.mjs';
import { recent } from './recent.mjs';





const rawArgs = process.argv.slice(2);
const USAGE = 'usage: bank.mjs context rules [--global] | context index | context glossary | context protocol | context agent <role> | log-stub < hook.json | log-close <file> | context-guard < hook.json | git-guard < hook.json | check | backlog list|add|claim|release|drop|done [--project p] | recent [--days N] | curate prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>] | curate validate|verify|grep|inputs|apply|commit --run <id> | search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty) | search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2) | sync [--msg <file>] [--bg] | ui [port] [--no-open] | setup [--dry] | uninstall [--dry]';
function printUsage() {
  console.log(USAGE);
}
if ((rawArgs.includes('--help') || rawArgs.includes('-h'))) {
  printUsage();
  process.exit(0);
}
const [cmd, sub, ...rest] = rawArgs;
const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..')}/bin/bank.mjs setup`;
if (cmd === 'setup') import('./setup.mjs'); // lazy: hook startup cost; bank may not exist yet
if (cmd === 'uninstall') import('./uninstall.mjs');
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
if (cmd === 'ui') import('./serve.mjs'); // lazy: hook startup cost; browse/delete UI, keeps running
if (cmd === 'sync') { const a = [sub, ...rest], mi = a.indexOf('--msg'); if (mi >= 0 && !a[mi + 1]) { console.error('bank sync: cannot read --msg file: missing path'); process.exit(1); } if (a.includes('--bg')) { try { const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'sync', ...(mi >= 0 ? ['--msg', a[mi + 1]] : [])], { detached: true, stdio: 'ignore', env: process.env }); c.on('error', e => console.error(`bank sync --bg: ${e.message}`)); c.unref(); } catch (e) { console.error(`bank sync --bg: ${e.message}`); } await new Promise(r => setTimeout(r, 50)); process.exit(0); } else process.exit(await syncBank(mi >= 0 ? a[mi + 1] : '')); }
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
  if (sub === 'agent') {
    const role = rest[0];
    if (!['extractor', 'writer', 'drafter'].includes(role)) {
      console.error('usage: bank context agent <extractor|writer|drafter>');
      process.exit(0);
    }
    if (!existsSync(BANK)) process.exit(0);
    try {
      const frameworkDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
      process.stdout.write(cap(buildRolePrompt(role, frameworkDir)));
    } catch (e) { console.log(`bank: context agent ${role} failed: ${clip(e.message)}`); }
    process.exit(0);
  }
  if (!['rules', 'index', 'glossary', 'protocol'].includes(sub)) {
    console.error('usage: bank context <rules [--global] | index | glossary | protocol | agent <role>>');
    process.exit(0);
  }
  if (sub === 'rules' && !existsSync(BANK)) { console.log(NO_BANK); process.exit(0); }
  if ((sub === 'protocol' || sub === 'glossary') && !existsSync(BANK)) process.exit(0); // rules prints NO_BANK once; protocol and glossary are useless without a bank
  try {
    const p = project();
    if (sub === 'rules') {
      process.stdout.write((rest.includes('--global') ? cap(rulesOutput(p, true), OC_MAX) : cap(rulesOutput(p))));
    } else if (sub === 'glossary') process.stdout.write(cap(glossaryOutput()));
    else if (sub === 'protocol') process.stdout.write(cap(protocolOutput()));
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
  if (!verb || !['list', 'add', 'claim', 'done', 'release', 'drop'].includes(verb)) {
    console.error('usage: bank backlog <list|add|claim|done|release|drop> [args]');
    process.exit(2);
  }
  if (!proj || !/^\w[\w.-]*$/.test(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); process.exit(2); }
  try { process.exit(backlogCmd(proj, allRest)); } catch (e) { console.error(`bank: backlog: ${e.message}`); process.exit(2); }
}
if (cmd === 'curate') {
  if (!['prep', 'validate', 'verify', 'grep', 'inputs', 'apply', 'commit'].includes(sub)) {
    console.error('usage: bank.mjs curate prep [--project <p>|--all] [--batch N] [--latest N] [--skip-session <id>] | validate|verify|grep|inputs|apply|commit --run <id>');
    process.exit(2);
  }
  const { curateCmd } = await import('./curate.mjs'); // script layer, lazy
  process.exit(await curateCmd(sub, rest));
}
if (cmd !== 'ui' && cmd !== 'setup' && cmd !== 'uninstall') {
  console.error(USAGE);
  process.exit(cmd === 'context' ? 0 : 2);
}
