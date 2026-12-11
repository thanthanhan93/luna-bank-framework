// Audit history entity: the one owner of the history file `audit/history.jsonl` (audit spec R6) and its row append/read.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, openSync, readSync, closeSync, statSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { WORK_DIR, AUDIT_DIR } from './layers.mjs';
import { KIND_TABLE, checkRow, grainProblems } from './audit-kinds.mjs';
import { parseJsonLines } from '../infra/util.mjs';
import { statStamp } from '../infra/stamp.mjs';
import { isoWeek, weekOfDay } from './period.mjs';


export const HISTORY_REL = join(AUDIT_DIR, 'history.jsonl');
/** @param {string} bank @param {string} week */
export const judgeDir = (bank, week) => join(bank, AUDIT_DIR, 'judge', week);
const LEGACY_AUDIT_REL = join(WORK_DIR, 'global', 'audit');
/** @param {string} bank */
const historyPath = bank => join(bank, HISTORY_REL);

/** @param {Record<string, unknown>} r */
const stripCommon = r => { const f = { ...r }; delete f.v; delete f.kind; delete f.key; delete f.week; delete f.at; return f; };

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
  if (check) for (const r of out) { const p = [...checkRow(r.kind, stripCommon(r), r.v), ...grainProblems(r.kind, r)]; if (p.length) throw new Error(`audit history: ${r.kind} ${r.key}: ${p[0]}`); }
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

/** Validate one collected row and stamp it with its version, key, week and write time; throws on a row of the wrong shape. @param {Record<string, any>} row @param {Date} now @returns {Record<string, any>} */
function stampRow({ kind, week: w, ...f }, now) {
  if (!Object.hasOwn(KIND_TABLE, kind)) throw new Error(`audit history: unknown kind ${kind}`);
  const problems = checkRow(kind, JSON.parse(JSON.stringify(f)));
  if (problems.length) throw new Error(`audit history: ${kind}: ${problems[0]}`);
  const table = /** @type {Record<string, { v: number, key: (r: Record<string, any>) => string }>} */ (KIND_TABLE);
  const at = now.toISOString(), week = w ?? (typeof f.day === 'string' ? weekOfDay(f.day) : null) ?? isoWeek(now);
  if (f.day !== undefined && weekOfDay(f.day) !== week) throw new Error(`audit history: ${kind}: day ${f.day} is not in week ${week}`);
  return { v: table[kind].v, kind, key: table[kind].key({ ...f, week, at }), week, at, ...f };
}

/**
 * Append the rows no stored row of the same kind and key already holds. A week holds one shape per kind: a day row whose week already holds a week-shaped row of its kind (a legacy row without `day`) is not written, so a period never counts a session or event twice.
 * @param {string} bank @param {Record<string, any>[]} rows @param {Date} [now]
 */
export function appendRows(bank, rows, now = new Date()) {
  const stored = readHistory(bank), seen = new Set(stored.map(r => `${r.kind}\n${r.key}`));
  const weekShaped = new Set(stored.filter(r => !r.day).map(r => `${r.kind}\n${r.week}`));
  const out = /** @type {any[]} */ ([]);
  for (const row of rows) {
    const r = stampRow(row, now), id = `${r.kind}\n${r.key}`;
    if (seen.has(id) || (r.day !== undefined && weekShaped.has(`${r.kind}\n${r.week}`))) continue;
    seen.add(id);
    out.push(r);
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

/**
 * Rewrite stored rows in place, keeping their order and every other line: `rewrite(row)` returns the replacement row, or null to keep the row as stored. One atomic replace; returns the number of rows replaced.
 * @param {string} bank @param {(row: Record<string, any>) => Record<string, any> | null} rewrite
 * @param {{ writeFn?: typeof writeFileSync, renameFn?: typeof renameSync, unlinkFn?: typeof unlinkSync }} [ops]
 */
export function rewriteRows(bank, rewrite, ops = {}) {
  const file = historyPath(bank);
  if (!existsSync(file)) return 0;
  let changed = 0;
  const lines = [];
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    if (!l.trim()) continue;
    let o = null;
    try { o = JSON.parse(l); } catch (e) { console.error(`bank: ${file}: malformed line kept: ${/** @type {Error} */ (e).message}`); }
    const next = o && typeof o === 'object' && !Array.isArray(o) ? rewrite(o) : null;
    if (next) changed++;
    lines.push(next ? JSON.stringify(next) : l);
  }
  if (changed > 0) writeAtomic(file, lines.join('\n') + '\n', ops);
  return changed;
}

/**
 * Rewrite the history file with the stored rows named by `drop` (`kind\nkey` ids) removed and `add` rows stamped and appended, in one atomic replace. A malformed line is kept. Returns the rows written.
 * @param {string} bank @param {Set<string>} drop @param {Record<string, any>[]} add @param {Date} [now]
 * @param {{ writeFn?: typeof writeFileSync, renameFn?: typeof renameSync, unlinkFn?: typeof unlinkSync }} [ops]
 */
export function replaceRows(bank, drop, add, now = new Date(), ops = {}) {
  const file = historyPath(bank), kept = /** @type {string[]} */ ([]), seen = new Set();
  let dropped = 0;
  for (const l of existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []) {
    if (!l.trim()) continue;
    let o = null;
    try { o = JSON.parse(l); } catch (e) { console.error(`bank: ${file}: malformed line kept: ${/** @type {Error} */ (e).message}`); }
    const id = o && typeof o === 'object' ? `${o.kind}\n${o.key}` : '';
    if (id && drop.has(id)) { dropped++; continue; }
    if (id) seen.add(id);
    kept.push(l);
  }
  const out = /** @type {any[]} */ ([]);
  for (const row of add) {
    const r = stampRow(row, now), id = `${r.kind}\n${r.key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(r);
  }
  if (!dropped && !out.length) return out;
  const lines = [...kept, ...out.map(r => JSON.stringify(r))];
  writeAtomic(file, lines.length ? lines.join('\n') + '\n' : '', ops);
  return out;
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
