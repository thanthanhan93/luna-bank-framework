// Recomputes of measure inputs from their original source (curate run log, Claude transcripts, GitHub) for dashboard-recompute.
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cfg } from '../../bin/infra/config.mjs';
import { mergedPrs } from '../../bin/infra/gh.mjs';
import { isoWeekOf, median, nearestRank, readJsonl, readHistoryRows, utcDay } from './raw.mjs';

/** @typedef {import('./compare.mjs').CompareRow} CompareRow */

/** Median curate duration per UTC day of each run's own end, from `.cache/curate/runs.jsonl`: a run's duration is the sum of its lines (one per attempt) and its end is its newest line; lines newer than the newest stored `curate-run` snapshot are left out, since the dashboard cannot show them yet. @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function curateDurationsFromRunLog({ bank }) {
  const file = join(bank, '.cache', 'curate', 'runs.jsonl');
  const snapshotAt = Math.max(-Infinity, ...readHistoryRows(bank, 'curate-run').map(r => Date.parse(r.at)).filter(Number.isFinite));
  const runs = new Map();
  for (const r of readJsonl(file)) {
    if (!r.run || !Number.isFinite(r.at) || r.at > snapshotAt) continue;
    const run = runs.get(r.run) ?? { endedAt: r.at, durationMs: null };
    run.endedAt = Math.max(run.endedAt, r.at);
    if (Number.isFinite(r.durationMs)) run.durationMs = (run.durationMs ?? 0) + r.durationMs;
    runs.set(r.run, run);
  }
  const days = new Map();
  for (const { endedAt, durationMs } of runs.values()) {
    if (durationMs === null) continue;
    const day = utcDay(endedAt);
    days.set(day, [...(days.get(day) ?? []), durationMs]);
  }
  return [...days].map(([day, ds]) => ({ id: 'curate-duration-and-manual-share.duration-median', period: day, value: median(ds), n: ds.length }));
}

/** Every Claude transcript file under the projects folder, found by walking it: `<project>/<session>.jsonl` and `<project>/<session>/subagents/*.jsonl`, with no filter, so a transcript the dashboard listers skip still counts. @returns {string[]} */
function allTranscriptFiles() {
  const root = join(cfg('paths.claude_config_dir') || join(homedir(), '.claude'), 'projects');
  /** @param {string} dir */
  const ls = dir => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
  const files = [];
  for (const project of ls(root).filter(e => e.isDirectory())) {
    const dir = join(root, project.name);
    for (const e of ls(dir)) {
      if (e.isFile() && e.name.endsWith('.jsonl')) files.push(join(dir, e.name));
      else if (e.isDirectory()) for (const s of ls(join(dir, e.name, 'subagents'))) if (s.isFile() && s.name.endsWith('.jsonl')) files.push(join(dir, e.name, 'subagents', s.name));
    }
  }
  return files;
}

/** Claude hook latency of one ISO week straight from the `hook_success` records of every transcript: count, p50 and p95 per hook event on bank hooks. @param {string} week @returns {Map<string, { n: number, p50: number | null, p95: number | null }>} */
export function claudeHookLatencyFromTranscripts(week) {
  const perEvent = new Map();
  for (const f of allTranscriptFiles()) {
    const text = readFileSync(f, 'utf8');
    if (!text.includes('hook_success')) continue;
    for (const line of text.split('\n')) {
      if (!line.includes('hook_success')) continue;
      let rec;
      try { rec = JSON.parse(line); } catch { continue; }
      const a = rec.attachment;
      if (a?.type !== 'hook_success' || typeof a.durationMs !== 'number' || !String(a.command ?? '').includes('bank.mjs') || isoWeekOf(Date.parse(rec.timestamp)) !== week) continue;
      const event = a.hookEvent || 'unknown';
      perEvent.set(event, [...(perEvent.get(event) ?? []), a.durationMs]);
    }
  }
  return new Map([...perEvent].map(([event, ds]) => [event, { n: ds.length, p50: median(ds), p95: nearestRank(ds, 0.95) }]));
}

/** @type {Map<string, Map<string, number> | null>} */
const githubByRoot = new Map();

/** Merged PRs per ISO week as GitHub lists them for the checkout's repository (one `gh` call per root and process), or null when `gh` cannot answer; when the list hits the limit its oldest week is partial and left out.  @param {string} root @returns {Map<string, number> | null} */
export function githubMergesPerWeek(root) {
  if (githubByRoot.has(root)) return githubByRoot.get(root) ?? null;
  const limit = cfg('gh.merged_prs_limit_count');
  const listed = mergedPrs(root, ['number', 'mergedAt'], limit);
  /** @type {Map<string, number> | null} */
  let perWeek = null;
  if (listed) {
    perWeek = new Map();
    for (const pr of listed) perWeek.set(isoWeekOf(Date.parse(pr.mergedAt)), (perWeek.get(isoWeekOf(Date.parse(pr.mergedAt))) ?? 0) + 1);
    if (listed.length >= limit) perWeek.delete([...perWeek.keys()].sort()[0]);
  }
  githubByRoot.set(root, perWeek);
  return perWeek;
}
