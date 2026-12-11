// Raw bank readers and period math of dashboard-recompute: read the stored files directly so a recompute shares no code with the dashboard.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { cfg } from '../../bin/infra/config.mjs';

/** @typedef {Record<string, any>} Row */

/** @param {string} file @returns {Row[]} */
export function readJsonl(file) {
  const out = [];
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT') return out;
    throw e;
  }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (row && typeof row === 'object' && !Array.isArray(row)) out.push(row);
    } catch (e) {
      process.stderr.write(`dashboard-recompute: unparsable line in ${file}: ${/** @type {Error} */ (e).message}\n`);
    }
  }
  return out;
}

/** Every `work/<project>/ledger/<YYYY-MM>.jsonl` row, tagged with its project folder unless the row names one. @param {string} bank */
export function readLedgerRows(bank) {
  const out = [];
  const work = join(bank, 'work');
  if (!existsSync(work)) return out;
  for (const project of readdirSync(work).sort()) {
    const dir = join(work, project, 'ledger');
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter(n => /^\d{4}-\d{2}\.jsonl$/.test(n)).sort()) {
      for (const row of readJsonl(join(dir, f))) out.push({ project, ...row });
    }
  }
  return out;
}

/** @param {string} bank @param {string} kind */
export const readHistoryRows = (bank, kind) => readJsonl(join(bank, 'audit', 'history.jsonl')).filter(r => r.kind === kind);

/** @param {number} ms */
export const utcDay = ms => new Date(ms).toISOString().slice(0, 10);

/** ISO week id of the UTC day holding `ms`. @param {number} ms */
export function isoWeekOf(ms) {
  const d = new Date(ms);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + 3);
  const jan4 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((t.getTime() - jan4.getTime()) / 864e5 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Calendar month of an ISO week: the month holding its Thursday. @param {string} week */
export function monthOfIsoWeek(week) {
  const m = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!m) return null;
  const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4));
  const monday = Date.UTC(Number(m[1]), 0, 4 - ((jan4.getUTCDay() + 6) % 7));
  return utcDay(monday + (Number(m[2]) - 1) * 7 * 864e5 + 3 * 864e5).slice(0, 7);
}

/** @param {number[]} xs */
export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Nearest-rank percentile. @param {number[]} xs @param {number} p */
export function nearestRank(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length, Math.ceil(p * s.length)) - 1];
}

/** @param {number} k @param {number} n */
export const ratio = (k, n) => (n ? k / n : null);

/** The rows `node bin/bank.mjs audit report --all --id <id> --json` returns: the numbers the dashboard draws. @param {{ root: string, bank: string }} ctx @param {string} id @returns {Row[]} */
export function dashboardRows({ root, bank }, id) {
  const r = spawnSync(process.execPath, [join(root, 'bin', 'bank.mjs'), 'audit', 'report', '--all', '--id', id, '--json'], {
    env: { ...process.env, MEMORY_BANK: bank },
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`audit report ${id} exited ${r.status}: ${String(r.stderr).slice(0, 200)}`);
  return JSON.parse(r.stdout).results;
}

/** Project name of a checkout: the folder that holds its git common dir, the same in every worktree. @param {string} root */
export function projectNameOf(root) {
  const common = spawnSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', timeout: Number(cfg('timeouts.git_long_ms')) }).stdout.trim();
  return basename(dirname(common));
}
