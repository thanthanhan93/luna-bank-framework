// Audit history entity: the one owner of the history file `work/global/audit/history.jsonl` (audit spec R6), its row shape and its week key.
// One JSON object per line: { v: 1, kind, key, week: 'YYYY-Www', at: <ISO time written>, ...fields }. `key` is unique within `kind`, so a rerun appends nothing.
// Kinds (fields beyond the common ones):
// - curate-run: key `<run>|<state>` (a run that moves ready -> reviewed gets a second row); week of the run start. run, project, state, step, class, costUsd, costUnknown, roleCosts, durationMs, manual, drafts, newNotes, updates, applied, declined, vetoed, appliedByKind {rule, skill, note}, committed, files, findings ({ bySeverity, byClass } counts of findings.jsonl lines; null when the run has no findings file).
// - guard: key `<week>|<project>|<guard>`; one row per ended ISO week. project, guard, kinds {run, fire, error, dispatcher}, results {changed, unchanged, failed}.
// - context-size: key `<week>|<scope>`; the `bank check` sizes row. scope, rules, works, index, lines, skills, total, session, warn (the CONTEXT_WARN it was compared to).
// - measure: key `<week>|<id>`; one audit script measure (docs/spec/audit/instruments.md, History rows). id (measure id, `.<split>` suffix for a split), row (audit row), value (null when n is 0), n, unit, covers (only the session measures: the ISO week the value covers, the last ended week before the snapshot; `week` is the snapshot week; other measures cover a rolling window or a month in their id, so carry none), missing (fields a proxy or partial number lacks). A measure script that threw writes key `<week>|<id>|error` with value null and `error`, so a later real value in the week still lands.
// - skill-use: key `<week>|<scope>/<skill>`; one row per learned skill per ended ISO week (zeros included; written by bin/feature/skill-use.mjs `weeklyUse`). scope, skill, loads (sessions that loaded it, Claude Code subagents and opencode child sessions merged into their parent), subLoads (of those, only a subagent loaded it), sessions (sessions that ran its match-command) and misses (of those, ran it before loading), both null without match-command.
// - session-cost: key `claude-code|<session>|<agent>` or `opencode|<session>` (no week: a session resumed after its row was written keeps one row, and the calls after that row are not counted); one row per session and agent (Claude Code: per agentType, `main` for the main thread) in the ISO week of the session's last call (opencode: `time_updated`), written only once that week has ended (a session still running or crossing into the current week waits, because a written row is never replaced) (decision: docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Topic 1; written by bin/feature/audit-session-cost.mjs). platform, session, parent (opencode: the parent session id of a child session, else null; Claude Code rows omit it, subagents are already folded into the main session), agent, model, project, directory (the session cwd; kept because project is empty for a removed or non-git directory), cost (USD; null when the router DB is absent), tokens {in, out, cacheRead, cacheWrite}, unmatched (Claude Code calls with no router row; 0 for opencode).
// - snapshot: key `<week>`; written last, marks a completed snapshot; `--due` reads the newest one's `at`. A snapshot where a measure failed has `partial: true` and key `<week>|partial`; `--due` ignores it, so the next session retries.
import { appendFileSync, existsSync, mkdirSync, openSync, readSync, closeSync, statSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { WORK_DIR } from './layers.mjs';

const HISTORY_V = 1;
export const HISTORY_REL = join(WORK_DIR, 'global', 'audit', 'history.jsonl');
const historyPath = bank => join(bank, HISTORY_REL);

const KINDS = Object.freeze({
  'curate-run': r => `${r.run}|${r.state}`,
  guard: r => `${r.week}|${r.project}|${r.guard}`,
  'context-size': r => `${r.week}|${r.scope}`,
  'session-cost': r => (r.platform === 'opencode' ? `opencode|${r.session}` : `${r.platform}|${r.session}|${r.agent}`),
  'skill-use': r => `${r.week}|${r.scope}/${r.skill}`,
  measure: r => (r.error ? `${r.week}|${r.id}|error` : `${r.week}|${r.id}`),
  snapshot: r => (r.partial ? `${r.week}|partial` : r.week),
});

// ISO 8601 week of a date, in UTC: 'YYYY-Www'. Strings of this shape sort in time order.
export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  const y = t.getUTCFullYear(), w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

// Rows in file order; a missing file is [], an unparseable line (a torn write) is skipped.
export function readHistory(bank) {
  let raw = '';
  try { raw = readFileSync(historyPath(bank), 'utf8'); } catch { return []; }
  const out = [];
  for (const l of raw.split('\n')) {
    if (!l.trim()) continue;
    try { const o = JSON.parse(l); if (o && typeof o === 'object' && !Array.isArray(o) && typeof o.kind === 'string') out.push(o); } catch {}
  }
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
    if (!Object.hasOwn(KINDS, kind)) throw new Error(`audit history: unknown kind ${kind}`);
    const week = w ?? isoWeek(now), key = KINDS[kind]({ ...f, week });
    const id = `${kind}\n${key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ v: HISTORY_V, kind, key, week, at, ...f });
  }
  if (!out.length) return out;
  const file = historyPath(bank);
  mkdirSync(dirname(file), { recursive: true });
  const lead = existsSync(file) && !endsWithNewline(file) ? '\n' : '';
  appendFileSync(file, lead + out.map(r => JSON.stringify(r)).join('\n') + '\n');
  return out;
}
