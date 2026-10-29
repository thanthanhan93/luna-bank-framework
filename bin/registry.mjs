import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BANK, project, clip, cap } from './paths.mjs';
import { backlogCmd } from './backlog.mjs';
import { rulesOutput, indexOutput, protocolOutput, glossaryOutput, OC_MAX } from './context.mjs';
import { contextGuard, gitGuard } from './guards.mjs';
import { check } from './check.mjs';
import { syncBank } from './sync.mjs';
import { logStub } from './stub.mjs';
import { closeLogFile } from './logs.mjs';
import { recent } from './recent.mjs';

export const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..')}/bin/bank.mjs setup`;

export const COMMANDS = [
  {
    name: 'context',
    help: ['context rules [--global]', 'context index', 'context glossary', 'context protocol'],
    needsBank: false,
    stdin: false,
    run([sub, ...rest]) {
      if (!['rules', 'index', 'glossary', 'protocol'].includes(sub)) {
        console.error('usage: bank context <rules [--global] | index | glossary | protocol>');
        return 0;
      }
      if (sub === 'rules' && !existsSync(BANK)) { console.log(NO_BANK); return 0; }
      if ((sub === 'protocol' || sub === 'glossary') && !existsSync(BANK)) return 0; // rules prints NO_BANK once; protocol and glossary are useless without a bank
      try {
        const p = project();
        if (sub === 'rules') {
          process.stdout.write((rest.includes('--global') ? cap(rulesOutput(p, true), OC_MAX) : cap(rulesOutput(p))));
        } else if (sub === 'glossary') process.stdout.write(cap(glossaryOutput()));
        else if (sub === 'protocol') process.stdout.write(cap(protocolOutput()));
        else process.stdout.write(cap(indexOutput(p)));
      } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
      return 0;
    },
  },
  {
    name: 'log-stub',
    help: ['log-stub < hook.json'],
    needsBank: false,
    stdin: true,
    run(_args, { rawStdin }) {
      try { logStub(rawStdin); } catch (e) { console.error(`bank: log-stub: ${e.message}`); }
      return 0;
    },
  },
  {
    name: 'log-close',
    help: ['log-close <file>'],
    needsBank: false,
    stdin: false,
    run([file]) {
      if (!file) {
        console.error('usage: bank.mjs log-close <file>');
        return 0;
      }
      try {
        closeLogFile(file);
      } catch (e) {
        console.error(`bank: log-close: ${e.message}`);
      }
      return 0;
    },
  },
  {
    name: 'context-guard',
    help: ['context-guard < hook.json'],
    needsBank: false,
    stdin: true,
    run(_args, { rawStdin }) {
      try { contextGuard(rawStdin); } catch (e) { console.error(`bank: context-guard: ${e.message}`); }
      return 0;
    },
  },
  {
    name: 'git-guard',
    help: ['git-guard < hook.json'],
    needsBank: false,
    stdin: true,
    run(_args, { rawStdin }) {
      try { gitGuard(rawStdin); } catch (e) { console.error(`bank: git-guard: ${e.message}`); }
      return 0;
    },
  },
  {
    name: 'check',
    help: ['check'],
    needsBank: 1,
    stdin: false,
    run() {
      return check();
    },
  },
  {
    name: 'backlog',
    help: ['backlog list|add|claim|release|drop|done [--project p]'],
    needsBank: 2,
    stdin: false,
    run([sub, ...rest]) {
      const allRest = [sub, ...rest].filter(Boolean);
      const i = allRest.indexOf('--project'), proj = i >= 0 ? allRest.splice(i, 2)[1] : project();
      const verb = allRest[0];
      if (!verb || !['list', 'add', 'claim', 'done', 'release', 'drop'].includes(verb)) {
        console.error('usage: bank backlog <list|add|claim|done|release|drop> [args]');
        return 2;
      }
      if (!proj || !/^\w[\w.-]*$/.test(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); return 2; }
      try { return backlogCmd(proj, allRest); } catch (e) { console.error(`bank: backlog: ${e.message}`); return 2; }
    },
  },
  {
    name: 'recent',
    help: ['recent [--days N]'],
    needsBank: false,
    stdin: false,
    run([sub, ...rest]) {
      const a = [sub, ...rest].filter(Boolean), i = a.indexOf('--days'), n = i >= 0 ? a[i + 1] : '2';
      if (a.length !== (i >= 0 ? 2 : 0) || !/^[1-9]\d*$/.test(n ?? '')) { console.error('usage: bank.mjs recent [--days N]'); return 2; }
      if (!existsSync(BANK)) { console.error(NO_BANK); return 2; }
      try { recent(Number(n)); } catch (e) { console.error(`bank: recent: ${e.message}`); return 1; }
      return 0;
    },
  },
  {
    name: 'curate',
    help: [
      'curate prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>]',
      'curate validate|verify|todos|apply|commit --run <id>',
    ],
    needsBank: 2,
    stdin: false,
    async run([sub, ...rest]) {
      if (!['prep', 'validate', 'verify', 'todos', 'apply', 'commit'].includes(sub)) {
        console.error('usage: bank.mjs curate prep [--project <p>|--all] [--batch N] [--latest N] [--skip-session <id>] | validate|verify|todos|apply|commit --run <id>');
        return 2;
      }
      const { curateCmd } = await import('./curate.mjs'); // script layer, lazy
      return await curateCmd(sub, rest);
    },
  },
  {
    name: 'search',
    help: [
      'search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty)',
      'search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2)',
    ],
    needsBank: false,
    stdin: false,
    async run([sub, ...rest]) {
      const a = [sub, ...rest].filter(x => x !== undefined), ki = a.indexOf('--k');
      let k = 5;
      if (ki >= 0) { const v = a[ki + 1]; if (/^\d+$/.test(v ?? '') && +v >= 1) k = +v; else console.error(`bank: search: --k needs an integer >= 1 (got ${v ?? 'nothing'}); using 5`); }
      const q = a.filter((x, i) => !x.startsWith('--') && !(ki >= 0 && i === ki + 1)).join(' ');
      const mode = a.includes('--fts-only') ? 'fts' : a.includes('--sem-only') ? 'sem' : 'hybrid';
      if (!existsSync(BANK)) { console.error(NO_BANK); return 2; }
      try {
        const { searchFull, indexAll, formatPlain, hasTerms } = await import('./search.mjs');
        if (a.includes('--index')) { const r = await indexAll(BANK); console.log(`indexed ${r.notes} notes, ${r.chunks} chunks embedded`); return 0; }
        if (!hasTerms(q)) { console.error('usage: bank.mjs search <terms...> [--k N] [--fts-only|--sem-only] [--json] | search --index (exit 0 on usage error, 2 on unexpected error)'); return 0; } // like log-close: usage error exits 0
        const r = await searchFull(BANK, q, { k, mode });
        if (a.includes('--json')) console.log(JSON.stringify({ mode: r.mode, status: r.status, results: r.hits }));
        else console.log(formatPlain(r));
      } catch (e) { console.error(`bank: search: ${e.message}`); return 2; }
      return 0;
    },
  },
  {
    name: 'sync',
    help: ['sync [--msg <file>] [--bg]'],
    needsBank: false,
    stdin: false,
    async run([sub, ...rest]) {
      const a = [sub, ...rest], mi = a.indexOf('--msg');
      if (mi >= 0 && !a[mi + 1]) { console.error('bank sync: cannot read --msg file: missing path'); return 1; }
      if (a.includes('--bg')) {
        try {
          const c = spawn(process.execPath, [fileURLToPath(new URL('./bank.mjs', import.meta.url)), 'sync', ...(mi >= 0 ? ['--msg', a[mi + 1]] : [])], { detached: true, stdio: 'ignore', env: process.env });
          c.on('error', e => console.error(`bank sync --bg: ${e.message}`));
          c.unref();
        } catch (e) { console.error(`bank sync --bg: ${e.message}`); }
        await new Promise(r => setTimeout(r, 50));
        return 0;
      } else return await syncBank(mi >= 0 ? a[mi + 1] : '');
    },
  },
  {
    name: 'ui',
    help: ['ui [port] [--no-open]'],
    needsBank: false,
    stdin: false,
    async run() {
      await import('./serve.mjs'); // lazy: hook startup cost; browse/delete UI, keeps running
    },
  },
  {
    name: 'setup',
    help: ['setup [--dry]'],
    needsBank: false,
    stdin: false,
    async run() {
      await import('./setup.mjs'); // lazy: hook startup cost; bank may not exist yet
    },
  },
  {
    name: 'uninstall',
    help: ['uninstall [--dry]'],
    needsBank: false,
    stdin: false,
    async run() {
      await import('./uninstall.mjs');
    },
  },
];
