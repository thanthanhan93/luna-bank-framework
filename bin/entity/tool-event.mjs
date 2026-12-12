// Tool event entity: the one owner of tool-event records, their folder, their read and the tool-error class of a failed tool result. Used by: bin/feature/work/tool-event.mjs, bin/feature/audit/collect/tool-events.mjs, bin/feature/audit/measure/tool-errors-per-session.mjs and bin/feature/session/log-stub.mjs.
import { appendFileSync, mkdirSync, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { today, DATE_RE } from '../infra/time.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { dirs } from '../infra/fs.mjs';
import { redact } from '../infra/secrets.mjs';
import { isProjectName } from './project.mjs';
import { initCacheDir, toolEventsDir, toolEventsStateDir } from './cache.mjs';
import { sidSafe } from './guard-signal.mjs';

export const TOOL_EVENT_CLIS = ['claude', 'opencode', 'agy'];
export const ERROR_MAX = 200;

const OUTAGE_RE = /temporarily unavailable, so auto mode cannot determine the safety of/;
const DENIAL_RE = /denied by .*classifier|permission\.rejected|tool use was rejected|hook (?:error|block)|\bdenied\b.*safety check/i;

/**
 * Class of a failed tool result by its tool name and error text, per docs/adr/0035-session-error-signals.md decision 1; only `error` is a tool error.
 * @param {unknown} tool @param {unknown} text @returns {'outage' | 'denial' | 'abort' | 'exit-1' | 'error'}
 */
export function toolErrorClass(tool, text) {
  const t = String(text ?? '');
  if (OUTAGE_RE.test(t)) return 'outage';
  if (DENIAL_RE.test(t)) return 'denial';
  if (t === 'aborted') return 'abort';
  if (/^bash$/i.test(String(tool ?? '')) && /^Exit code 1\b/.test(t)) return 'exit-1';
  return 'error';
}

/** @param {string} bank @param {unknown} [project] */
export const toolEventDir = (bank, project) => join(toolEventsDir(bank), typeof project === 'string' && isProjectName(project) ? project : 'global');

/** @param {unknown} s */
const clip = s => { const c = String(s).slice(0, ERROR_MAX); return /[\ud800-\udbff]$/.test(c) ? c.slice(0, -1) : c; };

/** @param {unknown} v */
// eslint-disable-next-line no-control-regex -- replaces ASCII control chars with spaces
const one = v => String(v).replace(/[\x00-\x1f]/g, ' ');

/** @param {unknown} err */
function cleanError(err) {
  const first = String(err ?? '').split(/\r?\n/).map(l => l.trim()).find(Boolean) ?? '';
  return clip(redact(one(first)));
}

/** @param {unknown} rec @param {unknown} [proj] @param {unknown} [sidOpt] @param {Date} [now] */
function shape(rec, proj, sidOpt, now = new Date()) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
  const d = /** @type {Record<string, unknown>} */ (rec);
  const cli = typeof d.cli === 'string' ? d.cli : '';
  if (!TOOL_EVENT_CLIS.includes(cli)) return null;
  const tool = typeof d.tool === 'string' ? d.tool : '';
  if (!tool) return null;
  const sid = String(d.sid ?? sidOpt ?? '');
  if (!sid) return null;
  const rawProj = d.project ?? proj;
  const project = typeof rawProj === 'string' && isProjectName(rawProj) ? rawProj : 'global';
  const ok = Boolean(d.ok);
  const exit = typeof d.exit === 'number' && Number.isFinite(d.exit) ? d.exit : null;
  const ts = typeof d.ts === 'string' && Number.isFinite(Date.parse(d.ts)) ? d.ts : now.toISOString();
  /** @type {{ ts: string, sid: string, cli: string, tool: string, ok: boolean, exit: number | null, error?: string, project: string }} */
  const row = { ts, sid, cli, tool, ok, exit, ...(ok ? {} : { error: cleanError(d.error) }), project };
  return row;
}

/** @param {string} bank @param {Date} now */
function pruneToolEvents(bank, now) {
  const maxAgeMs = cfg('windows.tool_event_days') * DAY_MS;
  const cutoff = today(new Date(now.getTime() - maxAgeMs));
  const root = toolEventsDir(bank);
  for (const p of dirs(root)) {
    let files = /** @type {string[]} */ ([]);
    try { files = readdirSync(join(root, p)); } catch {}
    for (const f of files) if (f.endsWith('.jsonl') && DATE_RE.test(f.slice(0, 10)) && f.slice(0, 10) < cutoff) { try { rmSync(join(root, p, f), { force: true }); } catch {} }
  }
  const stateDir = toolEventsStateDir(bank);
  const cutoffMs = now.getTime() - maxAgeMs;
  let stateFiles = /** @type {string[]} */ ([]);
  try { stateFiles = readdirSync(stateDir); } catch {}
  for (const f of stateFiles) {
    if (!f.endsWith('.json')) continue;
    const p = join(stateDir, f);
    try { if (statSync(p).mtimeMs < cutoffMs) rmSync(p, { force: true }); } catch {}
  }
}

/** @param {unknown} rec @param {{ bank?: string, project?: string, sid?: string, now?: Date }} [opts] */
export function appendToolEvent(rec, { bank = BANK, project, sid, now = new Date() } = {}) {
  const row = shape(rec, project, sid, now);
  if (!row || !existsSync(bank)) return false;
  const dir = toolEventDir(bank, row.project);
  const tsDate = new Date(row.ts);
  const fileDate = Number.isFinite(tsDate.getTime()) ? tsDate : now;
  const file = join(dir, `${today(fileDate)}-${sidSafe(row.sid).slice(0, 8) || 'nosid'}.jsonl`);
  try {
    initCacheDir(bank, { ignoreGitignoreError: true });
    mkdirSync(dir, { recursive: true });
    if (!existsSync(file)) pruneToolEvents(bank, now);
    appendFileSync(file, JSON.stringify(row) + '\n');
    return true;
  } catch (e) { console.error(`bank: tool-event: ${e instanceof Error ? e.message : String(e)}`); return false; }
}

/** @param {string} [bank] @param {{ project?: string, sinceMs?: number, warn?: (m: string) => void }} [opts] */
export function readToolEvents(bank = BANK, { project, sinceMs, warn = m => console.error(`bank: ${m}`) } = {}) {
  const out = /** @type {Array<{ ts: string, sid: string, cli: string, tool: string, ok: boolean, exit: number | null, error?: string, project: string }>} */ ([]);
  const root = toolEventsDir(bank);
  /** @param {string} dir */
  const scan = dir => {
    let files;
    try { files = readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort(); } catch { return; }
    for (const f of files) {
      let text;
      try { text = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
      let bad = 0;
      for (const line of text.split('\n')) {
        if (!line) continue;
        try {
          const obj = JSON.parse(line);
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            if (Number.isFinite(sinceMs) && !(Date.parse(obj.ts) >= /** @type {number} */ (sinceMs))) continue;
            out.push(obj);
          } else bad++;
        } catch { bad++; }
      }
      if (bad) warn(`tool events: ${join(dir, f)}: ${bad} malformed line(s) skipped`);
    }
  };
  if (project !== undefined) scan(toolEventDir(bank, project));
  else for (const p of dirs(root).sort()) scan(join(root, p));
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}
