// Recomputes of measure inputs from their original source (curate run log, Claude transcripts, GitHub) for dashboard-recompute.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeProjectsDir, recentTranscripts, subagentTranscripts } from '../../bin/source/claude.mjs';
import { ledgerMergesPerWeek, mergesCovered } from './ledger-measures.mjs';
import { isoWeekOf, median, nearestRank, utcDay } from './raw.mjs';

/** @typedef {import('./compare.mjs').CompareRow} CompareRow */

/** Median curate duration per UTC day of each run's own end, from `.cache/curate/runs.jsonl`: a run's duration is the sum of its lines (one per attempt) and its end is its newest line. @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function curateDurationsFromRunLog({ bank }) {
  const file = join(bank, '.cache', 'curate', 'runs.jsonl');
  const runs = new Map();
  for (const line of existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []) {
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    if (!r?.run || !Number.isFinite(r.at)) continue;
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

/** Claude hook latency of one ISO week straight from the `hook_success` records of every transcript: count, p50 and p95 per hook event on bank hooks. @param {string} week @returns {Map<string, { n: number, p50: number | null, p95: number | null }>} */
export function claudeHookLatencyFromTranscripts(week) {
  const perEvent = new Map();
  const files = new Set();
  for (const t of recentTranscripts(0, claudeProjectsDir())) {
    files.add(t.transcript_path);
    for (const sub of subagentTranscripts(t.transcript_path)) files.add(sub);
  }
  for (const f of files) {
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

/** Merged PRs per ISO week as GitHub lists them for the checkout's repository (one `gh` call per root and process), or null when `gh` cannot answer. @param {string} root @returns {Map<string, number> | null} */
export function githubMergesPerWeek(root) {
  if (githubByRoot.has(root)) return githubByRoot.get(root) ?? null;
  const r = spawnSync('gh', ['pr', 'list', '--state', 'merged', '--limit', '1000', '--json', 'number,mergedAt'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  /** @type {Map<string, number> | null} */
  let perWeek = null;
  if (r.status === 0) {
    perWeek = new Map();
    for (const pr of JSON.parse(r.stdout)) perWeek.set(isoWeekOf(Date.parse(pr.mergedAt)), (perWeek.get(isoWeekOf(Date.parse(pr.mergedAt))) ?? 0) + 1);
  }
  githubByRoot.set(root, perWeek);
  return perWeek;
}

/** Weeks where the project's ledger counts fewer or more merged PRs than GitHub by over `limit`, or merged PRs where GitHub lists none. @param {{ bank: string, root: string }} ctx @param {string} project @param {string[]} weeks @param {number} [limit] */
export function mergeCoverageGaps({ bank, root }, project, weeks, limit) {
  const github = githubMergesPerWeek(root);
  if (!github) return null;
  const ledger = ledgerMergesPerWeek(bank, project);
  return weeks.flatMap(w => {
    const gh = github.get(w) ?? 0;
    const led = ledger.get(w) ?? 0;
    return mergesCovered(led, gh, limit) ? [] : [`${w}: ledger lists ${led} merged ${project} PRs, GitHub ${gh}`];
  });
}
