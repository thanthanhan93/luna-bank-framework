// Audit history entity: the one owner of the history file `audit/history.jsonl` (audit spec R6), its week key and the row append/read.
// One JSON object per line: { v, kind, key, week: 'YYYY-Www', at: <ISO time written>, ...fields }. Kinds, versions, keys and field schemas: bin/entity/audit-kinds.mjs.
import { appendFileSync, existsSync, mkdirSync, openSync, readSync, closeSync, statSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { WORK_DIR, AUDIT_DIR } from './layers.mjs';
import { KIND_TABLE, checkRow } from './audit-kinds.mjs';

export const HISTORY_REL = join(AUDIT_DIR, 'history.jsonl');
const LEGACY_AUDIT_REL = join(WORK_DIR, 'global', 'audit');
const historyPath = bank => join(bank, HISTORY_REL);

const stripCommon = ({ v, kind, key, week, at, ...f }) => f;

// ISO 8601 week of a date, in UTC: 'YYYY-Www'. Strings of this shape sort in time order.
export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  const y = t.getUTCFullYear(), w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

// Rows in file order; a missing file is [], a torn line or a row of an unknown kind is skipped. `check` throws on a row failing the schema of its own v (contract tests, report).
export function readHistory(bank, { check = false } = {}) {
  let raw = '';
  try { raw = readFileSync(historyPath(bank), 'utf8'); } catch { return []; }
  const out = [];
  for (const l of raw.split('\n')) {
    if (!l.trim()) continue;
    try { const o = JSON.parse(l); if (o && typeof o === 'object' && !Array.isArray(o) && typeof o.kind === 'string' && Object.hasOwn(KIND_TABLE, o.kind)) out.push(o); } catch {}
  }
  if (check) for (const r of out) { const p = checkRow(r.kind, stripCommon(r), r.v); if (p.length) throw new Error(`audit history: ${r.kind} ${r.key}: ${p[0]}`); }
  return out;
}

// Newest complete snapshot time. Runs on the SessionStart path, so it scans raw lines and parses only those naming kind snapshot, never the whole history.
const SNAPSHOT_LINE = /"kind"\s*:\s*"snapshot"/;
export function lastSnapshotAt(bank) {
  let raw = '';
  try { raw = readFileSync(historyPath(bank), 'utf8'); } catch { return null; }
  let best = null;
  for (const l of raw.split('\n')) {
    if (!SNAPSHOT_LINE.test(l)) continue;
    try {
      const r = JSON.parse(l);
      if (r && r.kind === 'snapshot' && !r.partial) { const t = Date.parse(r.at); if (Number.isFinite(t) && (best === null || t > best)) best = t; }
    } catch {}
  }
  return best;
}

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

// A torn last line from a crashed write is closed with a newline first, so it stays one skipped line and never swallows a new row.
export function appendRows(bank, rows, now = new Date()) {
  const seen = new Set(readHistory(bank).map(r => `${r.kind}\n${r.key}`));
  const at = now.toISOString(), out = [];
  for (const { kind, week: w, ...f } of rows) {
    if (!Object.hasOwn(KIND_TABLE, kind)) throw new Error(`audit history: unknown kind ${kind}`);
    const problems = checkRow(kind, JSON.parse(JSON.stringify(f))); // as stored: an undefined field is not written
    if (problems.length) throw new Error(`audit history: ${kind}: ${problems[0]}`);
    const week = w ?? isoWeek(now), key = KIND_TABLE[kind].key({ ...f, week });
    const id = `${kind}\n${key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ v: KIND_TABLE[kind].v, kind, key, week, at, ...f });
  }
  if (!out.length) return out;
  const file = historyPath(bank);
  mkdirSync(dirname(file), { recursive: true });
  const lead = existsSync(file) && !endsWithNewline(file) ? '\n' : '';
  appendFileSync(file, lead + out.map(r => JSON.stringify(r)).join('\n') + '\n');
  return out;
}

// Moves the old `work/global/audit/` folder to `audit/`: other entries move whole (one that already exists in the new folder stays); the old history's rows the new file lacks (by kind and key; torn lines and unknown kinds skipped) are appended raw, then the old file is truncated, never deleted, so a machine on old code that appends to it later makes a plain edit, not a sync conflict. Never throws, never runs git.
export function migrateAudit(bank) {
  const res = { moved: [], merged: 0 };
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
    const seen = new Set(readHistory(bank).map(r => `${r.kind}\n${r.key}`)), keep = [];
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
  } catch {}
  return res;
}
