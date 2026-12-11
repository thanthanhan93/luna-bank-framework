// Audit history entity: the one owner of the history file `audit/history.jsonl` (audit spec R6), its week key and the row append/read.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, openSync, readSync, closeSync, statSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { WORK_DIR, AUDIT_DIR } from './layers.mjs';
import { KIND_TABLE, checkRow } from './audit-kinds.mjs';
import { parseJsonLines } from '../infra/util.mjs';
import { statStamp } from '../infra/stamp.mjs';

export const HISTORY_REL = join(AUDIT_DIR, 'history.jsonl');
export const ISO_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
/** @param {string} bank @param {string} week */
export const judgeDir = (bank, week) => join(bank, AUDIT_DIR, 'judge', week);
const LEGACY_AUDIT_REL = join(WORK_DIR, 'global', 'audit');
/** @param {string} bank */
const historyPath = bank => join(bank, HISTORY_REL);

/** @param {Record<string, unknown>} r */
const stripCommon = r => { const f = { ...r }; delete f.v; delete f.kind; delete f.key; delete f.week; delete f.at; return f; };

export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  const y = t.getUTCFullYear(), w = Math.ceil(((/** @type {number} */ (/** @type {unknown} */ (t)) - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

export const lastEndedWeek = (now = Date.now()) => isoWeek(new Date(now - 7 * 864e5));

/** @param {string} week @param {number} n */
export function shiftWeek(week, n) {
  const b = weekBounds(week);
  if (!b || !Number.isInteger(n)) return null;
  return isoWeek(new Date(b.startMs + n * 7 * 864e5));
}

/** @param {string} week */
export function weekBounds(week) {
  if (typeof week !== 'string' || !ISO_WEEK_RE.test(week)) return null;
  const [y, w] = week.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4), dow = new Date(jan4).getUTCDay() || 7;
  const startMs = jan4 - (dow - 1) * 864e5 + (w - 1) * 7 * 864e5;
  if (isoWeek(new Date(startMs)) !== week) return null;
  return { startMs, endMs: startMs + 7 * 864e5 };
}

/** Predicate: does `history` already hold a row of `kind` for this claude-code session id? A collector asks it before reading a transcript. @param {Array<Record<string, any>>} history @param {string} kind @returns {(sid: string) => boolean} */
export function claudeSessionRecorded(history, kind) {
  const recorded = new Set(history.filter(r => r.kind === kind && r.platform === 'claude-code').map(r => r.session));
  return sid => recorded.has(sid);
}

/** @param {string} bank @param {{ check?: boolean }} [opts] @returns {any[]} */
export function readHistory(bank, { check = false } = {}) {
  const f = historyPath(bank);
  let raw = '';
  try { raw = readFileSync(f, 'utf8'); } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err?.code !== 'ENOENT') console.error(`bank: ${f}: ${err.message}`); return []; }
  const out = parseJsonLines(raw, f).filter(o => o && typeof o === 'object' && !Array.isArray(o) && typeof o.kind === 'string' && Object.hasOwn(KIND_TABLE, o.kind));
  if (check) for (const r of out) { const p = checkRow(r.kind, stripCommon(r), r.v); if (p.length) throw new Error(`audit history: ${r.kind} ${r.key}: ${p[0]}`); }
  return out;
}

/** @type {Map<string, { stamp: string, rows: any[] }>} */
const historyCache = new Map();
export const clearHistoryCache = () => historyCache.clear();

/** Same rows as `readHistory(bank)`, parsed again only after the history file changes; callers must not mutate the rows. @param {string} bank @returns {any[]} */
export function readHistoryCached(bank) {
  const f = historyPath(bank), stamp = statStamp([f]), hit = historyCache.get(f);
  if (hit?.stamp === stamp) return hit.rows;
  const rows = readHistory(bank);
  historyCache.set(f, { stamp, rows });
  return rows;
}

const SNAPSHOT_LINE = /"kind"\s*:\s*"snapshot"/;
/** @param {string} bank */
export function lastSnapshotAt(bank) {
  const f = historyPath(bank);
  let raw = '';
  try { raw = readFileSync(f, 'utf8'); } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err?.code !== 'ENOENT') console.error(`bank: ${f}: ${err.message}`); return null; }
  let best = /** @type {number | null} */ (null), bad = 0;
  for (const l of raw.split('\n')) {
    if (!SNAPSHOT_LINE.test(l)) continue;
    try {
      const r = JSON.parse(l);
      if (r && r.kind === 'snapshot' && !r.partial) { const t = Date.parse(r.at); if (Number.isFinite(t) && (best === null || t > best)) best = t; }
    } catch { bad++; }
  }
  if (bad) console.error(`bank: ${f}: ${bad} malformed snapshot line(s) skipped`);
  return best;
}

/** @param {string} file */
const endsWithNewline = file => {
  let fd;
  try {
    const size = statSync(file).size;
    if (size === 0) return true;
    fd = openSync(file, 'r');
    const b = Buffer.alloc(1);
    readSync(fd, b, 0, 1, size - 1);
    return b[0] === 0x0a;
  } catch { return true; } finally { if (fd !== undefined) closeSync(fd); }
};

/** @param {string} bank @param {Record<string, any>[]} rows @param {Date} [now] */
export function appendRows(bank, rows, now = new Date()) {
  const seen = new Set(readHistory(bank).map(r => `${r.kind}\n${r.key}`));
  const at = now.toISOString(), out = /** @type {any[]} */ ([]);
  const table = /** @type {Record<string, { v: number, key: (r: Record<string, any>) => string }>} */ (KIND_TABLE);
  for (const { kind, week: w, ...f } of rows) {
    if (!Object.hasOwn(KIND_TABLE, kind)) throw new Error(`audit history: unknown kind ${kind}`);
    const problems = checkRow(kind, JSON.parse(JSON.stringify(f)));
    if (problems.length) throw new Error(`audit history: ${kind}: ${problems[0]}`);
    const week = w ?? isoWeek(now), key = table[kind].key({ ...f, week, at });
    const id = `${kind}\n${key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ v: table[kind].v, kind, key, week, at, ...f });
  }
  if (!out.length) return out;
  const file = historyPath(bank);
  mkdirSync(dirname(file), { recursive: true });
  const lead = existsSync(file) && !endsWithNewline(file) ? '\n' : '';
  appendFileSync(file, lead + out.map(r => JSON.stringify(r)).join('\n') + '\n');
  return out;
}

/**
 * @param {string} file
 * @param {string} content
 * @param {{ writeFn?: typeof writeFileSync, renameFn?: typeof renameSync, unlinkFn?: typeof unlinkSync }} [ops]
 */
function writeAtomic(file, content, { writeFn = writeFileSync, renameFn = renameSync, unlinkFn = unlinkSync } = {}) {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.tmp-${process.pid}-${randomUUID()}`);
  try {
    writeFn(tmp, content);
    renameFn(tmp, file);
  } catch (e) {
    try { unlinkFn(tmp); } catch {}
    throw e;
  }
}

/**
 * @param {string} bank
 * @param {{ writeFn?: typeof writeFileSync, renameFn?: typeof renameSync, unlinkFn?: typeof unlinkSync }} [ops]
 */
export function migrateRoleInvariantKeys(bank, ops = {}) {
  const file = historyPath(bank);
  if (!existsSync(file)) return 0;
  const raw = readFileSync(file, 'utf8');
  if (!raw.includes('"role-invariants"')) return 0;
  let changed = 0;
  const seen = new Set();
  const keep = [];
  for (const l of raw.split('\n')) {
    if (!l.trim()) continue;
    let o = null;
    try { o = JSON.parse(l); } catch (e) { console.error(`bank: ${file}: malformed line kept: ${/** @type {Error} */ (e).message}`); }
    if (o && typeof o === 'object' && o.kind === 'role-invariants' && typeof o.week === 'string' && o.week) {
      const canonical = KIND_TABLE['role-invariants'].key(o);
      if (seen.has(canonical)) { changed++; continue; }
      seen.add(canonical);
      if (o.key !== canonical) {
        changed++;
        keep.push(JSON.stringify({ ...o, key: canonical }));
        continue;
      }
    }
    keep.push(l);
  }
  if (changed > 0) writeAtomic(file, keep.join('\n') + (keep.length ? '\n' : ''), ops);
  return changed;
}

/** @param {string} bank */
export function migrateAudit(bank) {
  const res = { moved: /** @type {string[]} */ ([]), merged: 0 };
  try {
    const legacy = join(bank, LEGACY_AUDIT_REL), dest = join(bank, AUDIT_DIR), name = 'history.jsonl';
    if (!existsSync(legacy)) return res;
    for (const e of readdirSync(legacy)) {
      if (e === name || existsSync(join(dest, e))) continue;
      mkdirSync(dest, { recursive: true });
      renameSync(join(legacy, e), join(dest, e));
      res.moved.push(e);
    }
    const old = join(legacy, name);
    if (!existsSync(old) || statSync(old).size === 0) return res;
    const seen = new Set(readHistory(bank).map(r => `${r.kind}\n${r.key}`)), keep = /** @type {string[]} */ ([]);
    for (const l of readFileSync(old, 'utf8').split('\n')) {
      let o;
      try { o = JSON.parse(l); } catch { continue; }
      if (!o || typeof o !== 'object' || typeof o.kind !== 'string' || !Object.hasOwn(KIND_TABLE, o.kind) || seen.has(`${o.kind}\n${o.key}`)) continue;
      seen.add(`${o.kind}\n${o.key}`);
      keep.push(l);
    }
    if (keep.length) {
      const file = historyPath(bank);
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, (existsSync(file) && !endsWithNewline(file) ? '\n' : '') + keep.join('\n') + '\n');
    }
    writeFileSync(old, '');
    res.merged = keep.length;
  } catch (e) { const err = /** @type {Error} */ (e); console.error(`bank: migrateAudit: ${err.message}`); }
  return res;
}
