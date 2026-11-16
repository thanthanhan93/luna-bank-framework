// Audit history entity: the one owner of the history file `audit/history.jsonl` (audit spec R6), its week key and the row append/read.
// One JSON object per line: { v, kind, key, week: 'YYYY-Www', at: <ISO time written>, ...fields }. Kinds, versions, keys and field schemas: bin/entity/audit-kinds.mjs.
import { appendFileSync, existsSync, mkdirSync, openSync, readSync, closeSync, statSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { WORK_DIR } from './layers.mjs';
import { KIND_TABLE, checkRow } from './audit-kinds.mjs';

export const HISTORY_REL = join(WORK_DIR, 'global', 'audit', 'history.jsonl');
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
    try { const o = JSON.parse(l); if (o && typeof o === 'object' && !Array.isArray(o) && Object.hasOwn(KIND_TABLE, o.kind)) out.push(o); } catch {}
  }
  if (check) for (const r of out) { const p = checkRow(r.kind, stripCommon(r), r.v); if (p.length) throw new Error(`audit history: ${r.kind} ${r.key}: ${p[0]}`); }
  return out;
}

export function lastSnapshotAt(bank) {
  let best = null;
  for (const r of readHistory(bank)) if (r.kind === 'snapshot' && !r.partial) { const t = Date.parse(r.at); if (Number.isFinite(t) && (best === null || t > best)) best = t; }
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
