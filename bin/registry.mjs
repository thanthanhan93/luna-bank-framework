import { dirname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BANK } from './paths.mjs';
import { syncBank } from './sync.mjs';
import contextCmd from './cmd/context.mjs';
import checkCmd from './cmd/check.mjs';
import logStubCmd from './cmd/log-stub.mjs';
import logCloseCmd from './cmd/log-close.mjs';
import contextGuardCmd from './cmd/context-guard.mjs';
import gitGuardCmd from './cmd/git-guard.mjs';
import backlogCmd from './cmd/backlog.mjs';
import recentCmd from './cmd/recent.mjs';
import curateCmd from './cmd/curate.mjs';
import searchCmd from './cmd/search.mjs';

export const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..')}/bin/bank.mjs setup`;

export const COMMANDS = [
  contextCmd,
  logStubCmd,
  logCloseCmd,
  contextGuardCmd,
  gitGuardCmd,
  checkCmd,
  backlogCmd,
  recentCmd,
  curateCmd,
  searchCmd,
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
