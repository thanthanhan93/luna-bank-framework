#!/usr/bin/env node
// Audit dashboard CLI entrypoint. Used by: bin/feature/serve.mjs, tools/audit-dashboard.test.mjs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BANK } from '../bin/infra/roots.mjs';
import { defaultOutputPath, fetchAuditReport } from './audit-dashboard/collect.mjs';
import { generateDashboard } from './audit-dashboard/render.mjs';
import { verifyHtml } from './audit-dashboard/verify.mjs';

function parseCliArgs(argv) {
  const opts = { offline: false, verify: false, bank: BANK, now: Date.now(), reportJson: null, outputPath: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--offline') opts.offline = true;
    else if (a === '--verify') {
      opts.verify = true;
      if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.outputPath = argv[++i];
    } else if (a === '--bank') opts.bank = argv[++i];
    else if (a === '--now') {
      const raw = argv[++i];
      opts.now = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
    } else if (a === '--report-json') opts.reportJson = argv[++i];
    else if (a === '--pr-impacts-json') i++;
    else if (!a.startsWith('--') && !opts.outputPath) opts.outputPath = a;
    else throw new Error(`unknown arg: ${a}`);
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const opts = parseCliArgs(process.argv.slice(2));
  const reportData = opts.reportJson ? JSON.parse(readFileSync(resolve(opts.reportJson), 'utf8')) : fetchAuditReport({ bank: opts.bank, offline: opts.offline });

  if (opts.verify) {
    const target = opts.outputPath ? resolve(opts.outputPath) : defaultOutputPath(opts.bank, opts.now);
    const html = readFileSync(target, 'utf8');
    const res = verifyHtml(html, reportData, { now: opts.now });
    if (!res.ok) {
      process.stderr.write(`verify failed:\n${res.errors.join('\n')}\n`);
      process.exit(1);
    }
    process.stdout.write(`verify ok: ${res.checked.length} measures checked (${res.windowsChecked.join(', ')}) in ${target}\n`);
    process.exit(0);
  }

  const { html, outputPath, summary } = generateDashboard({ bank: opts.bank, reportData, offline: opts.offline, now: opts.now, outputPath: opts.outputPath });
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, html);
  process.stdout.write(`${outputPath}\n${JSON.stringify(summary)}\n`);
}
