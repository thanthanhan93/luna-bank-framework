// Guard signal entity: the one owner of guard signal records, their folder and their read. Used by: the guard dispatcher and `guard list`.
import { appendFileSync, mkdirSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { today, DATE_RE } from '../infra/time.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { dirs } from '../infra/fs.mjs';
import { isProjectName } from './project.mjs';
import { WORK_DIR } from './layers.mjs';
import { cacheRoot, ensureCache } from './cache.mjs';

export const SIGNAL_KINDS = ['run', 'fire', 'error', 'dispatcher'];
export const SIGNAL_EFFECTS = ['block', 'inject'];
export const signalPlatform = stem => (signalStem(stem).sid.startsWith('ses') ? 'opencode' : 'claude-code');
export const SIGNAL_RESULTS = ['changed', 'unchanged', 'failed'];
export const DETAIL_MAX = 200;
export const sidSafe = sid => String(sid ?? '').replace(/\W/g, '');
// Signal file stem `<date>-<sid8>` (appendSignal writes it, readSignals `file` returns it).
export const signalStem = stem => ({ date: stem.slice(0, 10), sid: stem.slice(11) });
export const signalDir = (bank, project) => join(cacheRoot(bank), 'guards', typeof project === 'string' && isProjectName(project) ? project : 'global');

const clip = s => { const c = String(s).slice(0, DETAIL_MAX); return /[\ud800-\udbff]$/.test(c) ? c.slice(0, -1) : c; };

const shape = rec => {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
  if (typeof rec.guard !== 'string' || !rec.guard) return null;
  if (!SIGNAL_KINDS.includes(rec.kind)) return null;
  if (rec.result !== undefined && !SIGNAL_RESULTS.includes(rec.result)) return null;
  const r = { guard: rec.guard, version: String(rec.version ?? ''), kind: rec.kind };
  if (rec.effect !== undefined) r.effect = String(rec.effect);
  if (rec.result !== undefined) r.result = rec.result;
  if (rec.agent_id !== undefined) r.agent_id = String(rec.agent_id);
  if (rec.detail !== undefined) r.detail = clip(rec.detail);
  return r;
};

// The first record of a session file prunes signal files whose date prefix is older than `windows.signal_days`.
function pruneSignals(bank, now) {
  const cutoff = today(new Date(now.getTime() - cfg('windows.signal_days') * DAY_MS));
  const root = join(cacheRoot(bank), 'guards');
  for (const p of dirs(root)) {
    let files = []; try { files = readdirSync(join(root, p)); } catch {}
    for (const f of files) if (f.endsWith('.jsonl') && DATE_RE.test(f.slice(0, 10)) && f.slice(0, 10) < cutoff) { try { rmSync(join(root, p, f), { force: true }); } catch {} }
  }
}

export function appendSignal(rec, { bank = BANK, project, sid, now = new Date() } = {}) {
  const r = shape(rec);
  if (!r || !existsSync(bank)) return false;
  const dir = signalDir(bank, project);
  const file = join(dir, `${today(now)}-${sidSafe(sid).slice(0, 8) || 'nosid'}.jsonl`);
  try {
    ensureCache(bank, { swallow: true });
    mkdirSync(dir, { recursive: true });
    if (!existsSync(file)) pruneSignals(bank, now);
    appendFileSync(file, JSON.stringify({ ts: now.toISOString(), ...r }) + '\n');
    return true;
  } catch { return false; }
}

// withProject: each record also carries `project`, the folder it came from ('global' for a session without a project); withFile: `file`, the signal file stem `<date>-<sid8>` (one file per session and day).
export function readSignals(bank = BANK, { withProject = false, withFile = false, warn = m => console.error(`bank: ${m}`) } = {}) {
  const out = [];
  const scan = (dir, project) => {
    let files; try { files = readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort(); } catch { return; }
    for (const f of files) {
      let text; try { text = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
      let bad = 0;
      for (const line of text.split('\n')) {
        if (!line) continue;
        try {
          const obj = JSON.parse(line);
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) out.push({ ...obj, ...(withProject && { project }), ...(withFile && { file: f.slice(0, -6) }) });
          else bad++;
        } catch { bad++; }
      }
      if (bad) warn(`guard signals: ${join(dir, f)}: ${bad} malformed line(s) skipped`);
    }
  };
  for (const p of dirs(join(cacheRoot(bank), 'guards')).sort()) scan(join(cacheRoot(bank), 'guards', p), p);
  for (const p of dirs(join(bank, WORK_DIR)).sort()) scan(join(bank, WORK_DIR, p, 'guards'), p);
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}
