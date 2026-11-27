#!/usr/bin/env node
// Audit dashboard generator: builds static HTML from `bank audit report --all --json` and curate cache, and verifies cell data against report JSON.
import { existsSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BANK, ROOT } from '../bin/infra/roots.mjs';
import { DAY_MS, cfg } from '../bin/infra/config.mjs';
import { today, clock } from '../bin/infra/time.mjs';
import { tryJson } from '../bin/infra/util.mjs';
import { mergedPrs } from '../bin/infra/gh.mjs';

const RUN_DIR_RE = /^\d{8}-\d{6}-/;
const TREND_MIN_PERIODS = 3;
const CONTEXT_WARN_CHARS = () => cfg('context.warn_chars');
const PALETTE = ['var(--c1)', 'var(--c4)', 'var(--c2)', 'var(--c3)', 'var(--c1b)', 'var(--c1c)'];

const MEASURES_META = [
  // Overview (9)
  { id: 'session-cost-usd-per-week', tab: 'overview', section: 'kpi', q: 'How much did sessions cost per week?', unitLabel: 'USD / week', good: 'down', goodLabel: 'good = down', unit: 'USD', mode: 'sum-platforms' },
  { id: 'sessions-per-week', tab: 'overview', section: 'kpi', q: 'How many sessions ran per week?', unitLabel: 'sessions / week', good: 'steady', goodLabel: 'good = steady', unit: 'sessions', mode: 'sum-platforms' },
  { id: 'session-cache-hit-share', tab: 'overview', section: 'kpi', q: 'What share of prompt tokens hit cache?', unitLabel: '% cached', good: 'up', goodLabel: 'good = up', unit: '%', scale: 100, mode: 'weighted-platforms' },
  { id: 'curate-success-share', tab: 'overview', section: 'kpi', q: 'What share of curate runs succeeded?', unitLabel: '% runs', good: 'up', goodLabel: 'good = up', unit: '%', scale: 100, mode: 'single' },
  { id: 'guard-block-fires-per-session', tab: 'overview', section: 'kpi', q: 'How often do guard blocks fire per session?', unitLabel: 'fires / session', good: 'down', goodLabel: 'good = down', unit: 'fires/session', mode: 'sum-guard-platforms' },
  { id: 'knowledge-notes-created-per-week', tab: 'overview', section: 'kpi', q: 'How many knowledge notes are created weekly?', unitLabel: 'notes / week', good: 'up', goodLabel: 'good = up', unit: 'notes', mode: 'sum-scopes' },
  { id: 'sessions-per-cli-role-week', tab: 'overview', section: 'breakdown', q: 'Which CLIs and roles ran sessions this week?', unitLabel: 'Left: sessions / week by CLI · Right: latest week sessions by CLI x role', good: 'steady', goodLabel: 'good = steady mix', unit: 'sessions', mode: 'sum-all' },
  { id: 'cost-by-model', tab: 'overview', section: 'breakdown', q: 'How does weekly session cost split by model?', unitLabel: 'X: week · Y: USD ($)', good: 'down', goodLabel: 'good = down', unit: 'USD', mode: 'sum-all' },
  { id: 'cost-by-project', tab: 'overview', section: 'breakdown', q: 'Which projects account for the most session spend?', unitLabel: 'X: USD ($) · Y: project', good: 'down', goodLabel: 'good = down', unit: 'USD', mode: 'sum-all' },

  // Curate (13)
  { id: 'curate-failed-run-share', tab: 'curate', section: 1, q: 'What share of curate runs failed?', unitLabel: 'Unit: % failed runs (snapshot)', good: 'down', goodLabel: 'good = down', unit: '%', scale: 100, mode: 'main-breakdown' },
  { id: 'curate-dropped-items-per-run', tab: 'curate', section: 1, q: 'How many items are dropped per run?', unitLabel: 'Unit: dropped items / run', good: 'down', goodLabel: 'good = down', unit: 'items/run', mode: 'single' },
  { id: 'curate-omissions-per-run', tab: 'curate', section: 1, q: 'How many omissions occur per run?', unitLabel: 'Unit: omissions / run', good: 'down', goodLabel: 'good = down', unit: 'omissions/run', mode: 'single' },
  { id: 'curate-fix-prs-per-month', tab: 'curate', section: 1, q: 'How many fix PRs did curate need per month?', unitLabel: 'X: month · Y: fix PRs (count)', good: 'down', goodLabel: 'good = down', unit: 'PRs', gh: true, mode: 'single' },
  { id: 'curate-duration-and-manual-share', tab: 'curate', section: 1, q: 'How long do curate runs take and how many are manual?', unitLabel: 'Unit: duration & % manual', good: 'down', goodLabel: 'good = down', unit: 'ms', mode: 'duration-manual' },
  { id: 'curate-usd-burned', tab: 'curate', section: 2, q: 'How much USD is burned on curate runs per week?', unitLabel: 'X: week · Y: USD ($)', good: 'down', goodLabel: 'good = down', unit: 'USD', mode: 'single' },
  { id: 'curate-role-cost-and-timeouts', tab: 'curate', section: 2, q: 'Which curate role costs the most per call and times out?', unitLabel: 'Unit: avg $/call & fail %', good: 'down', goodLabel: 'good = down', unit: 'USD', mode: 'role-cost-timeout' },
  { id: 'curate-usd-per-kept-item', tab: 'curate', section: 2, q: 'What is the curate cost per kept item?', unitLabel: 'Unit: USD / kept item', good: 'down', goodLabel: 'good = down', unit: 'USD', mode: 'single' },
  { id: 'curate-written-invalidated-share', tab: 'curate', section: 2, q: 'What share of curate-written notes were invalidated?', unitLabel: 'Unit: % of written notes', good: 'down', goodLabel: 'good = down', unit: '%', scale: 100, mode: 'single' },
  { id: 'curate-accept-share', tab: 'curate', section: 3, q: 'What share of drafted items are accepted?', unitLabel: 'Unit: % of drafted items', good: 'up', goodLabel: 'good = up', unit: '%', scale: 100, mode: 'weighted-layers' },
  { id: 'curate-accepted-items-per-run', tab: 'curate', section: 3, q: 'How many items are accepted per curate run?', unitLabel: 'Unit: items / run', good: 'up', goodLabel: 'good = up', unit: 'items/run', mode: 'accepted-items' },
  { id: 'curate-finding-share-by-kind', tab: 'curate', section: 3, q: 'What share of findings falls into each kind?', unitLabel: 'Unit: % of findings', good: 'down', goodLabel: 'good = down', unit: '%', scale: 100, mode: 'max-row' },
  { id: 'curate-decline-reasons-by-layer', tab: 'curate', section: 3, q: 'Why are rules, notes, and skills declined or skipped?', unitLabel: 'Unit: % declined/skipped by layer', good: 'down', goodLabel: 'good = down', unit: '%', scale: 100, mode: 'decline-reasons' },

  // Orchestrate (13)
  { id: 'orchestrate-handoff-to-merge-hours-median', tab: 'orchestrate', section: 1, q: 'Are orchestrated tasks merging faster?', unitLabel: 'X: week · Y: median hours (handoff-to-merge)', good: 'down', goodLabel: 'good = down', unit: 'hours', orca: true, mode: 'single' },
  { id: 'backlog-throughput-and-merge-time', tab: 'orchestrate', section: 1, q: 'How many backlog items flow from dispatch to merge weekly?', unitLabel: 'X: week · Y: items & median time', good: 'up', goodLabel: 'good = throughput up, time down', unit: 'items', mode: 'backlog-throughput' },
  { id: 'orchestrate-usd-per-run', tab: 'orchestrate', section: 2, q: 'What is the median USD per orchestrated run?', unitLabel: 'Unit: USD / run (all snapshot)', good: 'down', goodLabel: 'good = down', unit: 'USD', orca: true, mode: 'latest-suffix' },
  { id: 'subagent-cost-share', tab: 'orchestrate', section: 2, q: 'What share of session cost goes to subagents?', unitLabel: 'Unit: % of session USD', good: 'steady', goodLabel: 'good = balanced', unit: '%', scale: 100, mode: 'subagent-share' },
  { id: 'orchestrate-prompt-bytes', tab: 'orchestrate', section: 2, q: 'How large are the orchestration prompt files today?', unitLabel: 'Unit: bytes (snapshot)', good: 'down', goodLabel: 'good = down', unit: 'bytes', mode: 'single' },
  { id: 'orchestrate-owner-turns-per-run', tab: 'orchestrate', section: 3, q: 'Does the owner need fewer turns to steer a run?', unitLabel: 'X: week · Y: owner turns / run', good: 'down', goodLabel: 'good = down', unit: 'turns/run', orca: true, mode: 'single' },
  { id: 'autonomy-turn-class-share', tab: 'orchestrate', section: 3, q: 'Are agents handling more turns autonomously?', unitLabel: 'X: week · Y: % of turns', good: 'up', goodLabel: 'good = up (autonomous)', unit: '%', scale: 100, orca: true, mode: 'max-row' },
  { id: 'unwanted-stop-or-workaround-share', tab: 'orchestrate', section: 3, q: 'How often do runs hit unwanted stops or workarounds?', unitLabel: 'X: week · Y: % of runs', good: 'down', goodLabel: 'good = down', unit: '%', scale: 100, orca: true, mode: 'single' },
  { id: 'consistency-run-kind-share', tab: 'orchestrate', section: 3, q: 'How consistent are run kinds across orchestrated work?', unitLabel: 'X: week · Y: % of runs by kind', good: 'steady', goodLabel: 'good = stable mix', unit: '%', scale: 100, orca: true, mode: 'max-row' },
  { id: 'verified-body-complete', tab: 'orchestrate', section: 4, q: 'What share of PRs have a complete verified body?', unitLabel: 'X: week · Y: % complete PRs', good: 'up', goodLabel: 'good = up', unit: '%', scale: 100, orca: true, mode: 'single' },
  { id: 'hq-no-rework-share-proxy', tab: 'orchestrate', section: 4, q: 'What share of PRs had no follow-up rework?', unitLabel: 'Unit: % of merged PRs', good: 'up', goodLabel: 'good = up', unit: '%', scale: 100, gh: true, mode: 'single' },
  { id: 'fix-prs-per-merged-pr', tab: 'orchestrate', section: 4, q: 'How many fix PRs are opened per merged PR?', unitLabel: 'X: month · Y: fix PRs / merged PR', good: 'down', goodLabel: 'good = down', unit: 'ratio', gh: true, mode: 'single' },
  { id: 'role-map-misses-per-week', tab: 'orchestrate', section: 5, q: 'How often does role-map miss and how long do workers wait?', unitLabel: 'X: week · Y: misses & median waitedMs', good: 'down', goodLabel: 'good = down', unit: 'misses', mode: 'single' },

  // Bank memory (18)
  { id: 'knowledge-notes-invalidated-per-week', tab: 'bank-memory', section: 1, q: 'Is bank knowledge growing faster than it decays?', unitLabel: 'X: week · Y: notes count', good: 'down', goodLabel: 'good = created > invalidated', unit: 'notes', mode: 'sum-scopes' },
  { id: 'knowledge-notes-unread-90d', tab: 'bank-memory', section: 1, q: 'How many active notes went unread in 90 days?', unitLabel: 'Unit: notes & % of active notes', good: 'down', goodLabel: 'good = down', unit: 'notes', mode: 'list-platforms' },
  { id: 'knowledge-read-count', tab: 'bank-memory', section: 1, q: 'How many knowledge reads happen per week?', unitLabel: 'X: week · Y: reads / week', good: 'up', goodLabel: 'good = up', unit: 'reads', mode: 'sum-platforms' },
  { id: 'knowledge-summary-defects-share', tab: 'bank-memory', section: 1, q: 'What share of bank notes have summary defects?', unitLabel: 'Unit: % of active notes', good: 'down', goodLabel: 'good = down', unit: '%', scale: 100, mode: 'weighted-scopes' },
  { id: 'bank-search-calls-per-session', tab: 'bank-memory', section: 2, q: 'How often do agents search the bank per session?', unitLabel: 'X: week · Y: calls / session', good: 'up', goodLabel: 'good = up', unit: 'calls/session', mode: 'weighted-platforms' },
  { id: 'bank-search-zero-hit-share', tab: 'bank-memory', section: 2, q: 'What share of bank searches return zero hits?', unitLabel: 'X: week · Y: % zero-hit searches', good: 'down', goodLabel: 'good = down', unit: '%', scale: 100, mode: 'weighted-platforms' },
  { id: 'session-start-chars', tab: 'bank-memory', section: 3, q: 'Is session-start context staying below the bloat threshold?', unitLabel: 'X: week · Y: chars at session start', good: 'down', goodLabel: 'good = down', unit: 'chars', mode: 'max-scope' },
  { id: 'session-start-composition', tab: 'bank-memory', section: 3, q: 'What makes up the session-start context each week?', unitLabel: 'X: week · Y: chars (rules, works, index, skills)', good: 'down', goodLabel: 'good = down', unit: 'chars', mode: 'start-composition' },
  { id: 'skill-miss-share', tab: 'bank-memory', section: 4, q: 'What share of skill triggers miss and which never loaded?', unitLabel: 'Unit: % missed', good: 'down', goodLabel: 'good = down', unit: '%', scale: 100, mode: 'skill-miss' },
  { id: 'cleanup-actions-per-month', tab: 'bank-memory', section: 5, q: 'Which cleanup actions run each month and how many tokens do they save?', unitLabel: 'Actions & tokens saved by type', good: 'steady', goodLabel: 'good = regular cleanup', unit: 'events', mode: 'cleanup-actions' },
  { id: 'cleanup-tokens-saved-per-batch', tab: 'bank-memory', section: 5, q: 'How many tokens does each cleanup batch save?', unitLabel: 'Tokens saved per cleanup batch', good: 'up', goodLabel: 'good = steady savings', unit: 'tokens', mode: 'cleanup-batches' },
  { id: 'guard-inject-fires-per-session', tab: 'bank-memory', section: 6, q: 'How often do guard injections fire per session?', unitLabel: 'X: week · Y: fires / session', good: 'steady', goodLabel: 'good = steady', unit: 'fires/session', mode: 'sum-guard-platforms' },
  { id: 'guard-pass-fail-and-top-5', tab: 'bank-memory', section: 6, q: 'Which guards fire most and how often do they pass or fail?', unitLabel: 'Unit: % pass/fail & top 5 firing guards', good: 'down', goodLabel: 'good = fail down', unit: '%', scale: 100, mode: 'guard-top5' },
  { id: 'corrects-lines-per-month', tab: 'bank-memory', section: 7, q: 'How many correction lines are logged per month?', unitLabel: 'X: month · Y: lines', good: 'down', goodLabel: 'good = down', unit: 'lines', mode: 'month-total' },
  { id: 'recorded-mistakes', tab: 'bank-memory', section: 7, q: 'How many mistakes are recorded per month?', unitLabel: 'X: month · Y: count', good: 'down', goodLabel: 'good = down', unit: 'count', mode: 'month-total' },
  { id: 'tool-errors-per-session', tab: 'bank-memory', section: 7, q: 'How many tool errors occur per session and which ones dominate?', unitLabel: 'Left: errors/session per week · Right: top 6 tool error signatures', good: 'down', goodLabel: 'good = down', unit: 'errors/session', mode: 'single' },
  { id: 'rule-skill-stock', tab: 'bank-memory', section: 8, q: 'How much rule and learned-skill stock is in the bank?', unitLabel: 'X: week · Y: total tokens (count)', good: 'down', goodLabel: 'good = lean, not bloated', unit: 'tokens', mode: 'rule-skill-stock' },
  { id: 'rule-skill-stock-flow', tab: 'bank-memory', section: 8, q: 'How many stock tokens are added vs removed each month?', unitLabel: 'X: month · Y: tokens (k tok)', good: 'steady', goodLabel: 'good = cleanup keeps pace', unit: 'tokens', mode: 'stock-flow' },
];

const META_BY_ID = new Map(MEASURES_META.map(m => [m.id, m]));

const plain = s => String(s ?? '').replace(/[\u2013\u2014]/g, '-');
const esc = s => plain(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function isoWeek(d = new Date()) {
  const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dow);
  const y = dt.getUTCFullYear();
  const w = Math.ceil(((dt - Date.UTC(y, 0, 1)) / DAY_MS + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

export function defaultOutputPath(bank = BANK, now = Date.now()) {
  return join(bank, 'work', 'luna-bank-framework', 'docs', 'audit-measures-dashboard', `${today(new Date(now))}-audit-measures-dashboard.html`);
}

function parseJson(s) {
  try { return JSON.parse(s); } catch { return null; }
}

function readJsonLines(file) {
  let raw = '';
  try { raw = readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    const s = line.trim();
    if (!s) continue;
    const obj = parseJson(s);
    if (obj && typeof obj === 'object') out.push(obj);
  }
  return out;
}

function classifyFinding(f) {
  const msg = String(f.message ?? '');
  if (/summary|80/.test(msg)) return 'summary > 80 chars';
  if (/quote|log line|evidence/.test(msg)) return 'quote / evidence';
  if (/frontmatter|format/.test(msg)) return 'frontmatter';
  if (/duplicate|already|overlap/.test(msg)) return 'duplicate';
  if (/path|missing|exists/.test(msg)) return 'file / path';
  return f.step || 'other';
}

export function readCurateCache(bank, now = Date.now()) {
  const root = join(bank, '.cache', 'curate');
  const empty = { totalRuns: 0, okRuns: 0, failRuns: 0, manualRuns: 0, totalCost: 0, failedCost: 0, totalDurationMs: 0, durCount: 0, runs: [], daily: [], failClasses: new Map(), failSteps: new Map(), roleStats: new Map(), roleCalls: 0, retryCalls: 0, retryCost: 0, retryByRole: new Map(), claimsFact: 0, claimsLesson: 0, notesNew: 0, notesUpdated: 0, notesSkip: 0, draftsTotal: 0, draftsSkipped: 0, appliedCount: 0, declinedCount: 0, vetoedCount: 0, declineReasons: new Map(), reviewMinSamples: [], findingsCount: 0, findingsSev: new Map(), findingsByKind: new Map() };
  if (!existsSync(root)) return empty;

  const runs = readJsonLines(join(root, 'runs.jsonl'));
  const failClasses = new Map();
  const failSteps = new Map();
  const byDay = new Map();
  let okRuns = 0, failRuns = 0, manualRuns = 0, totalCost = 0, failedCost = 0, totalDurationMs = 0, durCount = 0;

  for (const r of runs) {
    const ok = r.state === 'ready' || r.state === 'ok';
    if (ok) okRuns++;
    else {
      failRuns++;
      const cls = r.class || 'unknown';
      failClasses.set(cls, (failClasses.get(cls) ?? 0) + 1);
      const st = r.step || 'unknown';
      failSteps.set(st, (failSteps.get(st) ?? 0) + 1);
      if (Number.isFinite(r.costUsd)) failedCost += r.costUsd;
    }
    if (r.manual) manualRuns++;
    if (Number.isFinite(r.costUsd)) totalCost += r.costUsd;
    if (Number.isFinite(r.durationMs)) { totalDurationMs += r.durationMs; durCount++; }

    const day = r.at ? today(new Date(r.at)) : (typeof r.run === 'string' && /^\d{8}/.test(r.run) ? `${r.run.slice(0, 4)}-${r.run.slice(4, 6)}-${r.run.slice(6, 8)}` : null);
    if (day) {
      if (!byDay.has(day)) byDay.set(day, { day, total: 0, ok: 0, fail: 0, cost: 0, failCost: 0 });
      const d = byDay.get(day);
      d.total++;
      if (ok) d.ok++; else d.fail++;
      if (Number.isFinite(r.costUsd)) { d.cost += r.costUsd; if (!ok) d.failCost += r.costUsd; }
    }
  }

  const todayKey = today(new Date(now));
  const daily = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map(d => ({ ...d, isToday: d.day === todayKey }));

  const roleStats = new Map();
  const retryByRole = new Map();
  let roleCalls = 0, retryCalls = 0, retryCost = 0;
  let claimsFact = 0, claimsLesson = 0;
  let notesNew = 0, notesUpdated = 0, notesSkip = 0;
  let draftsTotal = 0, draftsSkipped = 0;
  let appliedCount = 0, declinedCount = 0, vetoedCount = 0;
  const declineReasons = new Map();
  const reviewMinSamples = [];
  const findingsSev = new Map();
  const findingsByKind = new Map();
  let findingsCount = 0;

  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch {}

  for (const ent of entries) {
    if (!ent.isDirectory() || !RUN_DIR_RE.test(ent.name)) continue;
    const dir = join(root, ent.name);

    for (const rr of readJsonLines(join(dir, 'roles.jsonl'))) {
      if (typeof rr.role !== 'string' || !rr.role) continue;
      roleCalls++;
      const role = rr.role;
      const rs = roleStats.get(role) ?? { role, calls: 0, ok: 0, cost: 0 };
      rs.calls++;
      if (rr.ok) rs.ok++;
      if (Number.isFinite(rr.costUsd)) rs.cost += rr.costUsd;
      roleStats.set(role, rs);
      if ((rr.attempt ?? 1) > 1) {
        retryCalls++;
        if (Number.isFinite(rr.costUsd)) retryCost += rr.costUsd;
        retryByRole.set(role, (retryByRole.get(role) ?? 0) + 1);
      }
    }

    const cf = tryJson(join(dir, 'validate', 'claims-fact.json')) ?? tryJson(join(dir, 'claims-fact.json'));
    if (Array.isArray(cf)) claimsFact += cf.length;
    const cl = tryJson(join(dir, 'validate', 'claims-lesson.json')) ?? tryJson(join(dir, 'claims-lesson.json'));
    if (Array.isArray(cl)) claimsLesson += cl.length;

    const man = tryJson(join(dir, 'write', 'manifest.json')) ?? tryJson(join(dir, 'writer', 'manifest.json'));
    if (Array.isArray(man)) {
      for (const m of man) {
        if (m.status === 'new') notesNew++;
        else if (m.status === 'updated') notesUpdated++;
        else if (m.status === 'skip') notesSkip++;
      }
    }

    const dr = tryJson(join(dir, 'draft', 'drafts.json')) ?? tryJson(join(dir, 'drafts.json'));
    if (Array.isArray(dr)) {
      draftsTotal += dr.length;
      for (const d of dr) if (d.skip) draftsSkipped++;
    }

    const ap = tryJson(join(dir, 'apply', 'apply.json')) ?? tryJson(join(dir, 'apply.json'));
    if (Array.isArray(ap)) {
      for (const item of ap) {
        if (item.outcome === 'applied') appliedCount++;
        else if (item.outcome === 'declined') {
          declinedCount++;
          const rsn = item.reason || 'other';
          declineReasons.set(rsn, (declineReasons.get(rsn) ?? 0) + 1);
        } else if (item.outcome === 'vetoed') vetoedCount++;
      }
    } else if (ap && typeof ap === 'object') {
      const app = Array.isArray(ap.applied) ? ap.applied : [];
      const dec = Array.isArray(ap.declined) ? ap.declined : [];
      const vet = Array.isArray(ap.vetoed) ? ap.vetoed : [];
      appliedCount += app.length;
      declinedCount += dec.length;
      vetoedCount += vet.length;
      for (const item of [...app, ...dec, ...vet]) {
        if (Number.isFinite(item.shownAt) && Number.isFinite(item.appliedAt) && item.appliedAt >= item.shownAt) {
          const min = (item.appliedAt - item.shownAt) / 60000;
          if (min <= 120) reviewMinSamples.push(min);
        }
      }
      for (const d of dec) {
        const rsn = d.reason || 'other';
        declineReasons.set(rsn, (declineReasons.get(rsn) ?? 0) + 1);
      }
    }

    for (const f of readJsonLines(join(dir, 'findings.jsonl'))) {
      findingsCount++;
      const sev = f.severity || 'unknown';
      findingsSev.set(sev, (findingsSev.get(sev) ?? 0) + 1);
      const kind = classifyFinding(f);
      findingsByKind.set(kind, (findingsByKind.get(kind) ?? 0) + 1);
    }
  }

  return {
    totalRuns: runs.length, okRuns, failRuns, manualRuns, totalCost, failedCost, totalDurationMs, durCount,
    runs, daily, failClasses, failSteps, roleStats, roleCalls, retryCalls, retryCost, retryByRole,
    claimsFact, claimsLesson, notesNew, notesUpdated, notesSkip, draftsTotal, draftsSkipped,
    appliedCount, declinedCount, vetoedCount, declineReasons, reviewMinSamples, findingsCount, findingsSev, findingsByKind,
  };
}

const REPORT_TIMEOUT_MS = Number(process.env.BANK_AUDIT_TIMEOUT_MS) || 60000;

function spawnBank(args, { bank = BANK, timeoutMs = REPORT_TIMEOUT_MS } = {}) {
  const outFile = join(tmpdir(), `bank-audit-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  const fd = openSync(outFile, 'w');
  let res;
  try {
    res = spawnSync(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), ...args], {
      cwd: ROOT,
      env: { ...process.env, MEMORY_BANK: bank },
      stdio: ['ignore', fd, 'pipe'],
      encoding: 'utf8',
      timeout: timeoutMs,
    });
  } finally {
    closeSync(fd);
  }
  let stdout = '';
  try { stdout = readFileSync(outFile, 'utf8'); } catch {}
  try { unlinkSync(outFile); } catch {}
  return { ...res, stdout };
}

export function fetchAuditReport({ bank = BANK, offline = false } = {}) {
  const args = ['audit', 'report', '--all', '--json'];
  if (offline) args.push('--offline');
  const res = spawnBank(args, { bank });
  if (res.status !== 0) throw new Error(`bank audit report failed (${res.status}): ${res.stderr}`);
  const parsed = parseJson(res.stdout);
  if (!parsed) throw new Error(`bank audit report emitted invalid JSON: ${res.stdout.slice(0, 200)}`);
  return parsed;
}

export function pickImpactPrs(cwd = ROOT, count = cfg('audit.dashboard_pr_count')) {
  const limit = Number.isFinite(Number(count)) && Number(count) > 0 ? Number(count) : 5;
  let prs = [];
  try { prs = mergedPrs(cwd, limit); } catch { return []; }
  return prs.slice(0, limit).map(p => ({ number: p.number, title: p.title, mergedAt: p.mergedAt, headRefName: p.headRefName }));
}

export function fetchPrImpacts({ bank = BANK, prs = pickImpactPrs() } = {}) {
  return prs.map(p => {
    const prNumber = typeof p === 'number' ? p : p.number;
    const res = spawnBank(['audit', 'report', '--pr', String(prNumber), '--json'], { bank });
    const parsed = parseJson(res.stdout);
    if (res.status !== 0 || !parsed) {
      return { prNumber, pr: null, error: `bank audit report --pr ${prNumber} exited ${res.status}: ${(res.stderr || res.stdout || 'no output').trim().slice(0, 200)}` };
    }
    return parsed;
  });
}

const baseIdOf = id => {
  if (META_BY_ID.has(id)) return id;
  for (const m of MEASURES_META) if (id.startsWith(`${m.id}.`)) return m.id;
  return id.split('.')[0];
};

function rowPeriodKey(r, baseId) {
  const p = String(r.period ?? 'all');
  if (/^\d{4}-W\d{2}$/.test(p)) return { period: p, windowType: 'week' };
  if (/^\d{4}-\d{2}$/.test(p)) return { period: p, windowType: 'month' };
  if (p === 'days-0-0') {
    const suffix = r.id.startsWith(`${baseId}.`) ? r.id.slice(baseId.length + 1) : '';
    const m = suffix.match(/^(\d{4}-\d{2})(?:\.|$)/);
    if (m) return { period: m[1], windowType: 'month' };
  }
  if (p.startsWith('days-')) return { period: p, windowType: 'days' };
  if (p.startsWith('last-')) return { period: p, windowType: 'last' };
  return { period: p, windowType: 'all' };
}

function pickCanonicalRow(baseId, rows, period) {
  const exact = rows.find(r => r.id === baseId) ?? rows.find(r => r.id === `${baseId}.${period}`);
  if (exact) return exact;
  return [...rows].sort((a, b) => {
    const an = a.value === null ? -1 : 1, bn = b.value === null ? -1 : 1;
    if (an !== bn) return bn - an;
    if ((b.n ?? 0) !== (a.n ?? 0)) return (b.n ?? 0) - (a.n ?? 0);
    return a.id < b.id ? -1 : 1;
  })[0];
}

function formatVal(v, meta) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  const scaled = meta?.scale ? v * meta.scale : v;
  if (meta?.unit === '%') return scaled.toFixed(1);
  if (meta?.unit === 'USD') return scaled >= 100 ? Math.round(scaled).toLocaleString('en-US') : scaled.toFixed(2);
  if (meta?.unit === 'chars' || meta?.unit === 'bytes' || meta?.unit === 'tokens') {
    return scaled >= 10000 ? `${(scaled / 1000).toFixed(1)}k` : Math.round(scaled).toLocaleString('en-US');
  }
  if (meta?.unit === 'ms') {
    const sec = Math.round(scaled / 1000);
    if (sec >= 60) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
    return `${sec}s`;
  }
  if (Number.isInteger(scaled)) return scaled.toLocaleString('en-US');
  return Math.abs(scaled) >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
}

function summarizePeriodValue(meta, rows, period) {
  const mode = meta?.mode ?? 'single';
  const valid = rows.filter(r => r.value !== null && Number.isFinite(r.value));
  const totalN = rows.reduce((s, r) => s + (r.n ?? 0), 0);

  if (mode === 'latest-suffix') {
    const r = [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true })).at(-1);
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'single') {
    const r = rows.find(x => x.id === meta.id) ?? rows[0];
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'main-breakdown') {
    const main = rows.find(r => r.id === meta.id) ?? rows[0];
    return { value: main?.value ?? null, n: main?.n ?? 0 };
  }
  if (mode === 'month-total') {
    const main = rows.find(r => r.id === `${meta.id}.${period}`) ?? rows[0];
    return { value: main?.value ?? null, n: main?.n ?? 0 };
  }
  if (mode === 'cleanup-actions') {
    const countRows = rows.filter(r => r.id.endsWith('-count') && Number.isFinite(r.value));
    if (!countRows.length) return { value: null, n: 0 };
    const total = countRows.reduce((s, r) => s + r.value, 0);
    return { value: total, n: total };
  }
  if (mode === 'cleanup-batches') {
    const saved = rows.find(r => r.id === `${meta.id}.tokens-saved`);
    const batches = rows.find(r => r.id === `${meta.id}.batches`);
    return { value: saved?.value ?? null, n: batches?.value ?? saved?.n ?? 0 };
  }
  if (mode === 'sum-platforms' || mode === 'sum-scopes' || mode === 'sum-all') {
    if (!valid.length) return { value: null, n: totalN };
    const sum = valid.reduce((s, r) => s + r.value, 0);
    const canon = pickCanonicalRow(meta.id, rows, period);
    const n = mode === 'sum-all' ? Math.max(...rows.map(r => r.n ?? 0), totalN) : totalN;
    return { value: sum, n: meta.id === 'cost-by-project' ? totalN : (canon?.n && mode === 'sum-all' ? totalN : n) };
  }
  if (mode === 'weighted-platforms' || mode === 'weighted-scopes' || mode === 'weighted-layers') {
    const w = valid.filter(r => r.n > 0);
    const wSum = w.reduce((s, r) => s + r.n, 0);
    const value = wSum ? w.reduce((s, r) => s + r.value * r.n, 0) / wSum : (valid.length ? valid[0].value : null);
    return { value, n: totalN };
  }
  if (mode === 'max-scope') {
    if (!valid.length) return { value: null, n: rows.length };
    const top = [...valid].sort((a, b) => b.value - a.value)[0];
    return { value: top.value, n: rows.length };
  }
  if (mode === 'list-platforms') {
    const r = pickCanonicalRow(meta.id, rows, period);
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'sum-guard-platforms') {
    if (!valid.length) return { value: null, n: 0 };
    const byPf = new Map();
    for (const r of valid) {
      const pf = r.id.slice(meta.id.length + 1).split('.').pop();
      const cur = byPf.get(pf) ?? { sum: 0, n: r.n };
      cur.sum += r.value;
      byPf.set(pf, cur);
    }
    const vals = [...byPf.values()];
    return { value: Math.max(...vals.map(v => v.sum)), n: vals.reduce((s, v) => s + v.n, 0) };
  }
  if (mode === 'duration-manual') {
    const dur = rows.find(r => r.id === `${meta.id}.duration-median`);
    const man = rows.find(r => r.id === `${meta.id}.manual-share`);
    const r = dur?.value !== null && dur?.value !== undefined ? dur : man;
    return { value: r?.value ?? null, n: Math.max(dur?.n ?? 0, man?.n ?? 0) };
  }
  if (mode === 'role-cost-timeout') {
    const costs = valid.filter(r => r.id.includes('.avg-cost.'));
    if (!costs.length) return { value: null, n: 0 };
    const top = [...costs].sort((a, b) => b.value - a.value)[0];
    return { value: top.value, n: costs.reduce((s, r) => s + (r.n ?? 0), 0) };
  }
  if (mode === 'accepted-items') {
    const meds = valid.filter(r => r.id.includes('.median.'));
    if (!meds.length) return { value: null, n: 0 };
    return { value: meds.reduce((s, r) => s + r.value, 0), n: meds[0]?.n ?? 0 };
  }
  if (mode === 'decline-reasons') {
    const shares = valid.filter(r => r.id.includes('.declined-share.'));
    if (!shares.length) return { value: null, n: 0 };
    const w = shares.filter(r => r.n > 0);
    const wSum = w.reduce((s, r) => s + r.n, 0);
    const val = wSum ? w.reduce((s, r) => s + r.value * r.n, 0) / wSum : shares[0].value;
    return { value: val, n: wSum || shares.length };
  }
  if (mode === 'backlog-throughput') {
    const m = valid.find(r => r.id.endsWith('.merge'));
    const d = valid.find(r => r.id.endsWith('.dispatch'));
    const b = valid.find(r => r.id.endsWith('.backlog-done'));
    const r = m ?? d ?? b;
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'subagent-share') {
    const r = rows.find(x => x.id === meta.id) ?? rows[0];
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'start-composition') {
    const totals = new Map();
    for (const r of valid) {
      const rest = r.id.slice(meta.id.length + 1);
      const parts = rest.split('.');
      const scope = parts.slice(0, -1).join('.');
      totals.set(scope, (totals.get(scope) ?? 0) + r.value);
    }
    const vals = [...totals.values()];
    return { value: vals.length ? Math.max(...vals) : null, n: totals.size };
  }
  if (mode === 'skill-miss') {
    const main = rows.find(r => r.id === meta.id);
    const never = rows.find(r => r.id === `${meta.id}.never-loaded-share`);
    const r = main?.value !== null && main?.value !== undefined ? main : never;
    return { value: r?.value ?? null, n: r?.n ?? 0 };
  }
  if (mode === 'guard-top5') {
    const fail = rows.find(r => r.id === `${meta.id}.fail-share`);
    const pass = rows.find(r => r.id === `${meta.id}.pass-share`);
    const r = fail?.value !== null && fail?.value !== undefined ? fail : pass;
    const tops = rows.filter(x => x.id.includes('.top.'));
    const topN = tops.reduce((s, x) => s + (x.value ?? 0), 0);
    return { value: r?.value ?? null, n: r?.n || topN };
  }
  if (mode === 'rule-skill-stock') {
    const tokKeys = ['rule-tokens', 'skill-desc-tokens', 'skill-body-tokens'];
    const cntKeys = ['rule-count', 'skill-count'];
    const get = sfx => rows.find(r => r.id === `${meta.id}.total.${sfx}`)?.value;
    const hasTot = tokKeys.some(k => get(k) !== undefined);
    const tokSum = tokKeys.reduce((s, k) => s + (get(k) ?? 0), 0);
    const cntSum = cntKeys.reduce((s, k) => s + (get(k) ?? 0), 0);
    return { value: hasTot ? tokSum : null, n: cntSum };
  }
  if (mode === 'stock-flow') {
    const added = rows.find(r => r.id === `${meta.id}.total.added`);
    const removed = rows.find(r => r.id === `${meta.id}.total.removed`);
    const r = added?.value !== null && added?.value !== undefined ? added : removed;
    return { value: r?.value ?? null, n: Math.max(added?.n ?? 0, removed?.n ?? 0) };
  }
  if (mode === 'max-row') {
    if (!valid.length) return { value: null, n: totalN };
    const top = [...valid].sort((a, b) => b.value - a.value)[0];
    return { value: top.value, n: top.n ?? totalN };
  }
  const r = rows[0];
  return { value: r?.value ?? null, n: r?.n ?? 0 };
}

function buildMeasureViews(reportData, now) {
  const nowDate = new Date(now);
  const curMonth = today(nowDate).slice(0, 7);
  const curWeek = isoWeek(nowDate);
  const runAt = `${today(nowDate)} ${clock(nowDate)}`;
  const skippedSet = new Set(reportData.skipped ?? []);

  const byBase = new Map();
  for (const r of reportData.results ?? []) {
    const base = baseIdOf(r.id);
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push(r);
  }

  return MEASURES_META.map(meta => {
    const baseId = meta.id;
    const rawRows = byBase.get(baseId) ?? [];
    const isSkipped = skippedSet.has(baseId) && rawRows.length === 0;
    const isEmpty = !isSkipped && rawRows.length === 0;
    if (isSkipped || isEmpty) {
      return {
        id: baseId, meta, skipped: isSkipped, empty: isEmpty, windowType: 'none', latestPeriod: '-',
        canonical: null, latestRows: [], periodMap: new Map(), periods: [], allSeries: [], endedPeriods: [], endedSeries: [],
        isRunning: false, isCurrent: false, isPartial: false, missing: [], marks: ['null', ...(meta.gh ? ['gh'] : [])],
        display: { value: null, n: 0 }, runAt, validPeriodCount: 0,
      };
    }

    const periodMap = new Map();
    let windowType = 'all';
    for (const r of rawRows) {
      const pk = rowPeriodKey(r, baseId);
      windowType = pk.windowType;
      if (!periodMap.has(pk.period)) periodMap.set(pk.period, []);
      periodMap.get(pk.period).push(r);
    }

    const periods = [...periodMap.keys()].sort();
    const allSeries = periods.map(p => ({ period: p, ...summarizePeriodValue(meta, periodMap.get(p), p) }));
    const validSeries = allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
    const latestValid = validSeries.at(-1);
    const latestPeriod = latestValid ? latestValid.period : periods[periods.length - 1];
    const latestRows = periodMap.get(latestPeriod);
    const isRolling = latestPeriod.startsWith('last-');
    const isRunning = latestPeriod === curWeek || latestPeriod === curMonth || isRolling;
    const isCurrent = latestRows.some(r => r.current);

    const endedPeriods = periods.filter(p => p !== curWeek && p !== curMonth && p !== 'all' && !p.startsWith('days-') && !p.startsWith('last-'));
    const endedSeries = endedPeriods.map(p => ({ period: p, ...summarizePeriodValue(meta, periodMap.get(p), p) }));

    const display = summarizePeriodValue(meta, latestRows, latestPeriod);
    const canonical = pickCanonicalRow(baseId, latestRows, latestPeriod);
    const missing = [...new Set(latestRows.flatMap(r => r.missing ?? []))];
    const marks = [];
    if (isRunning) marks.push('period not ended');
    if (isCurrent) marks.push('today');
    if (display.value === null) marks.push('null');
    for (const m of missing) marks.push(`missing:${m}`);
    if (meta.gh) marks.push('gh');

    return {
      id: baseId, meta, skipped: false, empty: false, windowType, latestPeriod, isRunning, isCurrent,
      isPartial: isRunning || isCurrent, canonical, latestRows, periodMap, periods, allSeries,
      endedPeriods, endedSeries, missing, marks, display, runAt, validPeriodCount: validSeries.length,
    };
  });
}

function measureAttrs(m, extraClass = '') {
  const rawSeries = m.latestRows.map(r => ({ id: r.id, period: r.period, value: r.value, n: r.n }));
  return [
    `class="${extraClass}"`,
    `data-measure-id="${esc(m.id)}"`,
    `data-window-type="${esc(m.windowType)}"`,
    `data-period="${esc(m.latestPeriod)}"`,
    `data-raw-id="${esc(m.canonical?.id ?? m.id)}"`,
    `data-raw-period="${esc(m.canonical?.period ?? '-')}"`,
    `data-raw-value="${m.canonical ? (m.canonical.value === null ? 'null' : String(m.canonical.value)) : 'null'}"`,
    `data-raw-n="${m.canonical ? String(m.canonical.n) : '0'}"`,
    `data-latest-series="${esc(JSON.stringify(rawSeries))}"`,
    `data-ended-periods="${esc((m.endedPeriods ?? []).join(','))}"`,
    `data-partial="${m.isPartial ? 'true' : 'false'}"`,
    `data-marks="${esc(m.marks.join(','))}"`,
    `data-run-at="${esc(m.runAt)}"`,
    `data-skipped="${m.skipped ? 'true' : 'false'}"`,
    `data-empty="${m.empty ? 'true' : 'false'}"`,
  ].join(' ');
}

const shortPeriod = (p, isRunning = false) => {
  if (/^\d{4}-W(\d{2})$/.test(p)) return `W${p.slice(-2)}${isRunning ? '*' : ''}`;
  if (/^\d{4}-(\d{2})$/.test(p)) {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${names[Number(p.slice(5, 7)) - 1] ?? p}${isRunning ? '*' : ''}`;
  }
  return p;
};

const fmtUnitVal = (v, meta) => {
  const s = formatVal(v, meta);
  if (s === '-') return '-';
  if (meta.unit === '%') return `${s}%`;
  if (meta.unit === 'USD') return `$${s}`;
  if (meta.unit === 'hours') return `${s}h`;
  return s;
};

function statusBadge(m, { compact = false } = {}) {
  const parts = [];
  if (m.meta.orca && m.display.value === null) parts.push('<span class="orca-badge">real data: none yet (orca-run)</span>');
  else if (m.skipped) parts.push('<span class="orca-badge">skipped in --offline</span>');
  const p = m.latestPeriod && m.latestPeriod !== '-' ? shortPeriod(m.latestPeriod, m.isRunning) : 'snapshot';
  if (compact) {
    parts.push(`<span class="bs">${esc(p)}</span>`);
    return parts.join(' ');
  }
  const val = formatVal(m.display.value, m.meta);
  const unit = m.display.value === null ? '' : ` ${esc(m.meta.unit)}`;
  parts.push(`<span class="bs">${esc(p)} · <span class="v" data-shown-val>${esc(val)}</span>${unit} · n=<span data-shown-n>${m.display.n}</span></span>`);
  return parts.join(' ');
}

function renderPanelHead(m, badgeHtml = '') {
  return `<div class="phead"><h3>${esc(m.meta.q)}</h3>${badgeHtml || statusBadge(m)}</div>
  <div class="hint"><span class="unit-pill">${esc(m.meta.unitLabel)}</span><span class="good-pill">${esc(m.meta.goodLabel)}</span><span class="mid">${esc(m.id)}</span></div>`;
}

function renderSparkSvg(series, meta, curPeriod, color) {
  const pts = series.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  if (pts.length < TREND_MIN_PERIODS) {
    return `<span class="early-badge">${pts.length === 0 ? 'no data yet' : `trend after ${TREND_MIN_PERIODS} periods (${pts.length} so far)`}</span>`;
  }
  const W = 320, H = 58, PAD = 16;
  const vals = pts.map(p => p.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const coords = pts.map((p, i) => [
    PAD + (i * (W - 2 * PAD)) / (pts.length - 1),
    36 - ((p.value - min) / span) * 20,
    p,
  ]);
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const first = coords[0], last = coords[coords.length - 1];
  const dots = coords.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === coords.length - 1 ? 3.2 : i === 0 ? 2.8 : 2.2}" fill="${color}"/>`).join('');
  return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.id)} trend">
    <line class="axis" x1="12" y1="42" x2="308" y2="42"/>
    <polyline fill="none" stroke="${color}" stroke-width="2" points="${poly}"/>${dots}
    <text class="ax" x="${first[0].toFixed(1)}" y="${(first[1] - 7).toFixed(1)}" text-anchor="start">${esc(fmtUnitVal(first[2].value, meta))}</text>
    <text class="tot" x="${last[0].toFixed(1)}" y="${(last[1] - 7).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(last[2].value, meta))}</text>
    <text class="ax" x="${first[0].toFixed(1)}" y="54" text-anchor="start">${esc(shortPeriod(first[2].period, false))}</text>
    <text class="ax" x="${last[0].toFixed(1)}" y="54" text-anchor="end">${esc(shortPeriod(last[2].period, last[2].period === curPeriod))}</text>
  </svg>`;
}

function renderEarlyTile(m, curPeriod, extraBody = '', extraClass = '') {
  const val = formatVal(m.display.value, m.meta);
  const unit = m.display.value === null || m.skipped ? '' : ` <span style="font-size:14px;font-weight:500;color:var(--mut)">${esc(m.meta.unit)}</span>`;
  const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
  const prevCur = pts.length === 2
    ? `<div class="ks">${esc(shortPeriod(pts[0].period))}: <b>${esc(fmtUnitVal(pts[0].value, m.meta))}</b> -> ${esc(shortPeriod(pts[1].period, pts[1].period === curPeriod))}: <b>${esc(fmtUnitVal(pts[1].value, m.meta))}</b></div>`
    : '';
  const badge = m.meta.orca && m.display.value === null
    ? '<span class="orca-badge">real data: none yet (orca-run)</span>'
    : m.skipped
      ? '<span class="orca-badge">skipped in --offline</span>'
      : m.empty || pts.length === 0
        ? '<span class="early-badge">no data yet</span>'
        : `<span class="early-badge">trend after ${TREND_MIN_PERIODS} ${m.windowType === 'month' ? 'months' : 'weeks'} (${pts.length} so far)</span>`;
  return `<div ${measureAttrs(m, `kpi ka early-tile ${extraClass}`.trim())} style="margin-bottom:16px">
    <div>
      <div class="kt">${esc(m.meta.q)}</div>
      <div class="kv"><span class="v" data-shown-val>${esc(val)}</span>${unit}</div>
      <div class="delta neu"><span class="unit-pill">${esc(m.meta.unitLabel)}</span><span class="good-pill">${esc(m.meta.goodLabel)}</span></div>
    </div>
    ${extraBody}
    ${prevCur}
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;gap:8px;flex-wrap:wrap">
      ${badge}
      <span class="ks">n=<span data-shown-n>${m.display.n}</span> · ${esc(shortPeriod(m.latestPeriod, m.isRunning))}</span>
      <span class="mid">${esc(m.id)}</span>
    </div>
  </div>`;
}

function renderLineChartSvg(pts, meta, curPeriod, { wide = false, threshold = null } = {}) {
  const W = wide ? 1080 : 520, H = 168, L = wide ? 48 : 36, R = W - 16, B = 136, T = 22;
  const vals = pts.map(p => p.value);
  const rawMax = Math.max(...vals, threshold ?? 0, 1e-6);
  const max = rawMax * 1.18;
  const coords = pts.map((p, i) => [
    L + 32 + (i * (R - L - 64)) / Math.max(pts.length - 1, 1),
    B - (p.value / max) * (B - T),
    p,
  ]);
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const thrY = threshold ? B - (threshold / max) * (B - T) : null;
  const thrHtml = thrY !== null
    ? `<line x1="${L}" y1="${thrY.toFixed(1)}" x2="${R}" y2="${thrY.toFixed(1)}" stroke="var(--c3)" stroke-width="1.4" stroke-dasharray="5 3"/><text class="ax" x="${R - 4}" y="${(thrY - 6).toFixed(1)}" text-anchor="end" style="fill:var(--c3);font-weight:600">threshold: ${threshold.toLocaleString('en-US')} ${esc(meta.unit)}</text>`
    : '';
  const els = coords.map(([x, y, p], i) => {
    const isLast = i === coords.length - 1 && p.period === curPeriod;
    const col = isLast ? 'var(--c4)' : 'var(--c1)';
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="${col}"/><text class="tot" x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" text-anchor="middle">${esc(fmtUnitVal(p.value, meta))}</text><text class="ax" x="${x.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p.period, p.period === curPeriod))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.id)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmtUnitVal(max, meta))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(max / 2, meta))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${thrHtml}<polyline fill="none" stroke="var(--c1)" stroke-width="2.4" points="${poly}"/>${els}
  </svg>`;
}

function renderBarChartSvg(pts, meta, curPeriod, { wide = false } = {}) {
  const W = wide ? 1080 : 520, H = 168, L = wide ? 48 : 36, R = W - 16, B = 136, T = 22;
  const max = Math.max(...pts.map(p => p.value), 1e-6) * 1.18;
  const slot = (R - L) / Math.max(pts.length, 1);
  const bw = Math.min(wide ? 56 : 44, Math.max(18, slot * 0.55));
  const bars = pts.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const h = Math.max(2, (p.value / max) * (B - T));
    const y = B - h;
    const isPar = p.period === curPeriod;
    const fill = isPar ? 'var(--c4)' : 'var(--c1)';
    return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${fill}"/><text class="tot" x="${cx.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle">${esc(fmtUnitVal(p.value, meta))}</text><text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p.period, isPar))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.id)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmtUnitVal(max, meta))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(max / 2, meta))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

function renderStackedBarSvg(periods, keys, getVal, meta, curPeriod, { wide = false, unitFmt, totFmt } = {}) {
  const W = wide ? 1080 : 520, H = 178, L = 40, R = W - 16, B = 142, T = 26;
  const totals = periods.map(p => keys.reduce((s, k) => s + (getVal(p, k) ?? 0), 0));
  const max = Math.max(...totals, 1e-6) * 1.15;
  const slot = (R - L) / Math.max(periods.length, 1);
  const bw = Math.min(44, Math.max(18, slot * 0.54));
  const fmt = unitFmt ?? (v => fmtUnitVal(v, meta));
  const fmtTot = totFmt ?? ((v) => fmt(v));
  const bars = periods.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const isPar = p === curPeriod;
    let yCursor = B;
    const segs = keys.map((k, ki) => {
      const val = getVal(p, k) ?? 0;
      const h = (val / max) * (B - T);
      yCursor -= h;
      const label = h >= 16 ? `<text class="inbar" x="${cx.toFixed(1)}" y="${(yCursor + h / 2 + 3).toFixed(1)}" text-anchor="middle">${esc(fmt(val))}</text>` : '';
      return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw / 2).toFixed(1)}" y="${yCursor.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${PALETTE[ki % PALETTE.length]}"/>${label}`;
    }).join('');
    return `${segs}<text class="tot" x="${cx.toFixed(1)}" y="${(yCursor - 6).toFixed(1)}" text-anchor="middle">${esc(fmtTot(totals[i], p, i))}</text><text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p, isPar))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.id)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmt(max))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmt(max / 2))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

function renderPairedBarSvg(periods, getPair, meta, curPeriod, { unitFmt } = {}) {
  const W = 520, H = 168, L = 40, R = W - 16, B = 132, T = 24;
  const pairs = periods.map(p => getPair(p));
  const max = Math.max(...pairs.flatMap(([a, r]) => [a, r]), 1e-6) * 1.18;
  const slot = (R - L) / Math.max(periods.length, 1);
  const bw = Math.min(28, Math.max(12, slot * 0.24));
  const gap = 4;
  const fmt = unitFmt ?? (v => fmtUnitVal(v, meta));
  const bars = periods.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const isPar = p === curPeriod;
    const [added, removed] = pairs[i];
    const hA = Math.max(2, (added / max) * (B - T));
    const hR = Math.max(2, (removed / max) * (B - T));
    const yA = B - hA, yR = B - hR;
    const net = added - removed;
    const netLabel = `${net >= 0 ? '+' : '-'}${fmt(Math.abs(net))}`;
    return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw - gap / 2).toFixed(1)}" y="${yA.toFixed(1)}" width="${bw.toFixed(1)}" height="${hA.toFixed(1)}" rx="4" fill="var(--c1)"/>`
      + `<text class="tot" x="${(cx - bw / 2 - gap / 2).toFixed(1)}" y="${(yA - 6).toFixed(1)}" text-anchor="middle">+${esc(fmt(added))}</text>`
      + `<rect${isPar ? ' class="par"' : ''} x="${(cx + gap / 2).toFixed(1)}" y="${yR.toFixed(1)}" width="${bw.toFixed(1)}" height="${hR.toFixed(1)}" rx="4" fill="var(--c4)"/>`
      + `<text class="tot" x="${(cx + bw / 2 + gap / 2).toFixed(1)}" y="${(yR - 6).toFixed(1)}" text-anchor="middle">-${esc(fmt(removed))}</text>`
      + `<text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(`${shortPeriod(p, isPar)} (${netLabel})`)}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.id)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmt(max))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmt(max / 2))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

const renderSBar = (segs, leg) => `<div class="sbar">${segs.map(s => `<i style="width:${s.pct.toFixed(1)}%;background:${s.color}">${s.pct >= 9 && s.label ? esc(s.label) : ''}</i>`).join('')}</div>${leg?.length ? `<div class="sleg">${leg.map(l => `<span><i style="background:${l.color}"></i>${esc(l.label)} <b>${esc(l.val)}</b></span>`).join('')}</div>` : ''}`;

const renderHBars = rows => `<div class="hbars">${rows.map(r => `<div class="hbrow"><span class="hl">${esc(r.label)}</span><span class="hb"><i style="width:${Math.min(100, Math.max(0, r.pct)).toFixed(1)}%;background:${r.color ?? 'var(--c1)'}"></i></span><b class="hv">${esc(r.val)}</b><em class="hn2">${esc(r.sub ?? '')}</em></div>`).join('')}</div>`;

function renderSnapPanel(m, extraHtml = '') {
  const val = m.skipped ? '-' : formatVal(m.display.value, m.meta);
  const unit = m.display.value === null || m.skipped ? '' : ` ${esc(m.meta.unit)}`;
  return `<div ${measureAttrs(m, 'panel')}>
    ${renderPanelHead(m, statusBadge(m, { compact: true }))}
    <div class="snap-big"><span class="num"><span class="v" data-shown-val>${esc(val)}</span>${unit}</span><span class="den">n=<span data-shown-n>${m.display.n}</span> · ${esc(shortPeriod(m.latestPeriod, m.isRunning))}</span></div>
    ${extraHtml}
  </div>`;
}

function renderTrendOrTile(m, curPeriod, { kind = 'bar', wide = false, threshold = null, extraBody = '' } = {}) {
  const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  if (pts.length < TREND_MIN_PERIODS) return renderEarlyTile(m, curPeriod, extraBody);
  const svg = kind === 'line'
    ? renderLineChartSvg(pts, m.meta, curPeriod, { wide, threshold })
    : renderBarChartSvg(pts, m.meta, curPeriod, { wide });
  return `<div ${measureAttrs(m, 'panel')}>${renderPanelHead(m)}${svg}${extraBody}</div>`;
}

function renderOverviewTab(views, curWeek) {
  const byId = new Map(views.map(v => [v.id, v]));
  const kpiIds = [
    'session-cost-usd-per-week',
    'sessions-per-week',
    'session-cache-hit-share',
    'curate-success-share',
    'guard-block-fires-per-session',
    'knowledge-notes-created-per-week',
  ];
  const kpis = kpiIds.map(id => {
    const m = byId.get(id);
    const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
    const cur = pts.at(-1), prev = pts.length >= 2 ? pts.at(-2) : null;
    let deltaCls = 'neu', deltaTxt = esc(shortPeriod(m.latestPeriod, m.isRunning));
    let kpiCls = '';
    if (cur && prev && prev.value !== 0) {
      const diff = m.meta.unit === '%' ? (cur.value - prev.value) * 100 : cur.value - prev.value;
      const pct = ((cur.value - prev.value) / Math.abs(prev.value)) * 100;
      const arrow = diff > 0 ? '▲' : diff < 0 ? '▼' : '·';
      const isGood = (m.meta.good === 'down' && diff < 0) || (m.meta.good === 'up' && diff > 0);
      const isBad = (m.meta.good === 'down' && diff > 0) || (m.meta.good === 'up' && diff < 0);
      deltaCls = isGood ? 'good' : isBad ? 'bad' : 'neu';
      kpiCls = isGood ? 'kg' : isBad ? 'kw' : '';
      deltaTxt = `${arrow} ${m.meta.unit === '%' ? `${diff >= 0 ? '+' : ''}${diff.toFixed(1)} pp` : `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`} vs ${shortPeriod(prev.period)}`;
    }
    const sparkColor = kpiCls === 'kg' ? 'var(--c4)' : kpiCls === 'kw' ? 'var(--c3)' : 'var(--c1)';
    const valStr = fmtUnitVal(m.display.value, m.meta);
    return `<div ${measureAttrs(m, `kpi ${kpiCls}`.trim())}>
      <div>
        <div class="kt">${esc(m.meta.q)}</div>
        <div class="kv"><span class="v" data-shown-val>${esc(valStr)}</span></div>
        <div class="delta ${deltaCls}">${deltaTxt} <span class="unit-pill">${esc(m.meta.unitLabel)}</span><span class="good-pill">${esc(m.meta.goodLabel)}</span></div>
      </div>
      ${renderSparkSvg(pts, m.meta, curWeek, sparkColor)}
      <div class="ks">n=<span data-shown-n>${m.display.n}</span> · <span class="mid">${esc(m.id)}</span></div>
    </div>`;
  }).join('');

  // Breakdown 1: sessions-per-cli-role-week
  const cliRole = byId.get('sessions-per-cli-role-week');
  const cliSess = byId.get('sessions-per-week');
  const cliRolePeriods = cliSess.periods.filter(p => (cliSess.periodMap.get(p) ?? []).some(r => r.value !== null)).slice(-6);
  const clis = [...new Set(cliSess.latestRows.map(r => r.id.slice('sessions-per-week.'.length)))].filter(Boolean);
  const leftChart = cliRolePeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(cliRolePeriods, clis, (p, c) => cliSess.periodMap.get(p)?.find(r => r.id === `sessions-per-week.${c}`)?.value ?? 0, cliSess.meta, curWeek, { unitFmt: v => String(Math.round(v)) })
      + `<div class="legend" style="margin-top:6px;padding-top:8px">${clis.map((c, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(c)}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">trend after ${TREND_MIN_PERIODS} weeks (${cliRolePeriods.length} so far)</span></div>`;
  const roles = [...new Set(cliRole.latestRows.map(r => r.id.split('.').pop()))].filter(Boolean);
  const matrixClis = [...new Set(cliRole.latestRows.map(r => r.id.slice('sessions-per-cli-role-week.'.length).split('.')[0]))].filter(Boolean);
  const matrixRows = matrixClis.map(cli => {
    const cells = roles.map(role => {
      const v = cliRole.latestRows.find(r => r.id === `sessions-per-cli-role-week.${cli}.${role}`)?.value ?? 0;
      return `<td${v === 0 ? ' class="z"' : ''}>${v}</td>`;
    }).join('');
    const tot = roles.reduce((s, role) => s + (cliRole.latestRows.find(r => r.id === `sessions-per-cli-role-week.${cli}.${role}`)?.value ?? 0), 0);
    return `<tr><td>${esc(cli)}</td>${cells}<td><b>${tot}</b></td></tr>`;
  }).join('');
  const matrix = matrixClis.length
    ? `<div class="tbl-wrap"><table class="crm" aria-label="Sessions by CLI and role"><thead><tr><th>CLI (${esc(shortPeriod(cliRole.latestPeriod, cliRole.isRunning))})</th>${roles.map(r => `<th>${esc(r)}</th>`).join('')}<th>Total</th></tr></thead><tbody>${matrixRows}</tbody></table></div>`
    : '<div class="note">No CLI x role rows recorded yet.</div>';
  const cliRolePanel = `<div ${measureAttrs(cliRole, 'panel')}>${renderPanelHead(cliRole)}<div class="two"><div>${leftChart}</div><div>${matrix}</div></div></div>`;

  // Needs attention
  const attn = [];
  const unread = byId.get('knowledge-notes-unread-90d');
  if (unread.display.value && unread.display.n) {
    const pct = ((unread.display.value / unread.display.n) * 100).toFixed(1);
    attn.push({ dot: 'red', title: 'Unread knowledge backlog:', text: `${unread.display.value} of ${unread.display.n} active notes (${pct}%) unread in 90d (<code>knowledge-notes-unread-90d</code>).`, tag: 'Bank memory' });
  }
  const cfail = byId.get('curate-failed-run-share');
  if (cfail.display.value !== null && cfail.display.value > 0) {
    attn.push({ dot: 'amber', title: 'Curate run failures:', text: `${(cfail.display.value * 100).toFixed(1)}% failed across ${cfail.display.n} runs (<code>curate-failed-run-share</code>).`, tag: 'Curate' });
  }
  const sc = byId.get('session-start-chars');
  const warnChars = CONTEXT_WARN_CHARS();
  if (sc.display.value !== null && sc.display.value > warnChars) {
    attn.push({ dot: 'amber', title: `Session-start context above ${Math.round(warnChars / 1000)}k:`, text: `Max scope at ${formatVal(sc.display.value, sc.meta)} chars (<code>session-start-chars</code>).`, tag: 'Bank memory' });
  }
  const attnBox = `<div class="box"><h2>Needs attention</h2><div class="attn">${attn.length ? attn.map(a => `<div class="attn-item"><span class="dot ${a.dot}"></span><div><b>${esc(a.title)}</b> ${a.text}</div><span class="meta-tag">${esc(a.tag)}</span></div>`).join('') : '<div class="note">No active alerts in current snapshot.</div>'}</div></div>`;

  // Breakdown 2: cost-by-model
  const cbm = byId.get('cost-by-model');
  const cbmPeriods = cbm.periods.filter(p => (cbm.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const topModels = [...cbm.latestRows].filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 4).map(r => r.id.slice('cost-by-model.'.length));
  const cbmBody = cbmPeriods.length >= TREND_MIN_PERIODS && topModels.length
    ? renderStackedBarSvg(cbmPeriods, [...topModels, 'other'], (p, mKey) => {
      const rs = cbm.periodMap.get(p) ?? [];
      if (mKey === 'other') return rs.filter(r => !topModels.includes(r.id.slice('cost-by-model.'.length))).reduce((s, r) => s + (r.value ?? 0), 0);
      return rs.find(r => r.id === `cost-by-model.${mKey}`)?.value ?? 0;
    }, cbm.meta, curWeek, { unitFmt: v => `$${v >= 10 ? Math.round(v) : v.toFixed(1)}` })
      + `<div class="legend">${[...topModels, 'other'].map((m, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(m.split('/').pop())}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">trend after ${TREND_MIN_PERIODS} weeks (${cbmPeriods.length} so far)</span></div>`;
  const cbmPanel = `<div ${measureAttrs(cbm, 'panel')}>${renderPanelHead(cbm)}${cbmBody}</div>`;

  // Breakdown 3: cost-by-project
  const cbp = byId.get('cost-by-project');
  const projRows = [...cbp.latestRows].filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 6);
  const projSum = projRows.reduce((s, r) => s + r.value, 0) || 1;
  const projMax = projRows[0]?.value || 1;
  const cbpPanel = `<div ${measureAttrs(cbp, 'panel')}>${renderPanelHead(cbp)}
    ${renderHBars(projRows.map((r, i) => ({
      label: r.id.slice('cost-by-project.'.length),
      pct: (r.value / projMax) * 100,
      color: PALETTE[i % PALETTE.length],
      val: `$${formatVal(r.value, cbp.meta)}`,
      sub: `${((r.value / projSum) * 100).toFixed(1)}%`,
    })))}
  </div>`;

  return `<section class="tab" id="overview">
    <div class="thead"><div><h2 class="tt">Overview</h2><p class="tq">Weekly pulse across cost, volume, caching, curation, guardrails, and bank growth.</p></div><div class="tm"><span class="chip">9 measures</span></div></div>
    <div class="kpis">${kpis}</div>
    ${cliRolePanel}
    ${attnBox}
    <div class="two">${cbmPanel}${cbpPanel}</div>
  </section>`;
}

function renderCurateTab(views, curWeek) {
  const byId = new Map(views.map(v => [v.id, v]));
  const fail = byId.get('curate-failed-run-share');
  const failPct = (fail.display.value ?? 0) * 100;
  const failClasses = fail.latestRows.filter(r => r.id.includes('.class.') && r.value > 0);
  const failSegs = [
    ...failClasses.map((r, i) => ({ pct: r.value * 100, color: PALETTE[(i + 2) % PALETTE.length], label: `${(r.value * 100).toFixed(0)}%` })),
    { pct: Math.max(0, 100 - failPct), color: 'var(--c4)', label: `${(100 - failPct).toFixed(0)}% ok` },
  ];
  const failLeg = failClasses.map((r, i) => ({ color: PALETTE[(i + 2) % PALETTE.length], label: r.id.split('.class.')[1], val: `${(r.value * 100).toFixed(1)}%` }));
  const failPanel = renderSnapPanel(fail, renderSBar(failSegs, failLeg));

  const dropPanel = renderSnapPanel(byId.get('curate-dropped-items-per-run'));
  const omisPanel = renderSnapPanel(byId.get('curate-omissions-per-run'));
  const fixPrsPanel = renderTrendOrTile(byId.get('curate-fix-prs-per-month'), curWeek, { kind: 'bar' });

  const dur = byId.get('curate-duration-and-manual-share');
  const manRow = dur.latestRows.find(r => r.id.endsWith('.manual-share'));
  const manPct = (manRow?.value ?? 0) * 100;
  const durBody = manRow && manRow.value !== null ? renderSBar([{ pct: manPct, color: 'var(--c2)', label: `${manPct.toFixed(0)}% manual` }, { pct: 100 - manPct, color: 'var(--c1)', label: `${(100 - manPct).toFixed(0)}% auto` }], []) : '';
  const durPanel = renderTrendOrTile(dur, curWeek, { kind: 'line', extraBody: durBody });

  const usdBurnedPanel = renderTrendOrTile(byId.get('curate-usd-burned'), curWeek, { kind: 'bar' });
  const roleCost = byId.get('curate-role-cost-and-timeouts');
  const roleCostRows = roleCost.latestRows.filter(r => r.id.includes('.avg-cost.') && r.value !== null);
  const roleCostMax = Math.max(...roleCostRows.map(r => r.value), 1e-6);
  const roleCostPanel = renderSnapPanel(roleCost, roleCostRows.length ? renderHBars(roleCostRows.map((r, i) => {
    const role = r.id.split('.avg-cost.')[1];
    const failR = roleCost.latestRows.find(x => x.id === `${roleCost.id}.fail-share.${role}`);
    return { label: role, pct: (r.value / roleCostMax) * 100, color: PALETTE[i % PALETTE.length], val: `$${r.value.toFixed(2)}`, sub: failR ? `${(failR.value * 100).toFixed(1)}% fail` : '' };
  })) : '<div class="note">No curate-role rows yet.</div>');

  const usdPerKeptPanel = renderSnapPanel(byId.get('curate-usd-per-kept-item'));
  const inv = byId.get('curate-written-invalidated-share');
  const invPct = (inv.display.value ?? 0) * 100;
  const invPanel = renderSnapPanel(inv, inv.display.value !== null ? renderSBar([{ pct: invPct, color: 'var(--c3)', label: `${invPct.toFixed(1)}%` }, { pct: 100 - invPct, color: 'var(--c4)', label: `${(100 - invPct).toFixed(1)}% active` }], []) : '');

  const acc = byId.get('curate-accept-share');
  const accRows = acc.latestRows.filter(r => r.value !== null);
  const accPanel = renderSnapPanel(acc, accRows.length ? renderHBars(accRows.map((r, i) => ({ label: r.id.slice(`${acc.id}.`.length), pct: r.value * 100, color: PALETTE[i % PALETTE.length], val: `${(r.value * 100).toFixed(1)}%`, sub: `n=${r.n}` }))) : '');

  const accItems = byId.get('curate-accepted-items-per-run');
  const medRows = accItems.latestRows.filter(r => r.id.includes('.median.') && r.value !== null);
  const medMax = Math.max(...medRows.map(r => r.value), 1);
  const accItemsPanel = renderSnapPanel(accItems, medRows.length ? renderHBars(medRows.map((r, i) => {
    const layer = r.id.split('.median.')[1];
    const p90 = accItems.latestRows.find(x => x.id === `${accItems.id}.p90.${layer}`);
    return { label: layer, pct: (r.value / medMax) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value), sub: p90 ? `p90: ${p90.value}` : '' };
  })) : '');

  const findKind = byId.get('curate-finding-share-by-kind');
  const fkRows = findKind.latestRows.filter(r => r.value !== null);
  const findKindPanel = renderSnapPanel(findKind, fkRows.length ? renderSBar(fkRows.map((r, i) => ({ pct: r.value * 100, color: PALETTE[i % PALETTE.length], label: `${(r.value * 100).toFixed(0)}%` })), fkRows.map((r, i) => ({ color: PALETTE[i % PALETTE.length], label: r.id.slice(`${findKind.id}.`.length), val: `${(r.value * 100).toFixed(1)}%` }))) : '<div class="note">No curate-finding rows yet.</div>');

  const dec = byId.get('curate-decline-reasons-by-layer');
  const decShares = dec.latestRows.filter(r => r.id.includes('.declined-share.') && r.value !== null);
  const decReasons = dec.latestRows.filter(r => r.id.includes('.reason.') && r.value > 0).sort((a, b) => b.value - a.value).slice(0, 5);
  const decPanel = renderSnapPanel(dec, `${decShares.length ? renderHBars(decShares.map((r, i) => ({ label: r.id.split('.declined-share.')[1], pct: r.value * 100, color: PALETTE[(i + 2) % PALETTE.length], val: `${(r.value * 100).toFixed(0)}%`, sub: `n=${r.n}` }))) : ''}${decReasons.length ? `<div class="note">Top reasons: ${decReasons.map(r => `<code>${esc(r.id.split('.reason.')[1])}</code> (${r.value})`).join(', ')}</div>` : ''}`);

  return `<section class="tab" id="curate">
    <div class="thead"><div><h2 class="tt">Curate</h2><p class="tq">Automated pipeline extracting facts, lessons, rules, and skills from sessions into the bank.</p></div><div class="tm"><span class="chip">13 measures · 3 sections</span></div></div>
    <div class="grp"><span class="num">1</span><h3>Reliability &amp; run quality</h3><span class="gd">Failure share, dropped items, omissions, and duration</span></div>
    <div class="three">${failPanel}${dropPanel}${omisPanel}</div>
    <div class="two">${fixPrsPanel}${durPanel}</div>
    <div class="grp"><span class="num">2</span><h3>Cost &amp; role breakdown</h3><span class="gd">Weekly burn, unit economics, and role timeout rates</span></div>
    <div class="two">${usdBurnedPanel}${roleCostPanel}</div>
    <div class="two">${usdPerKeptPanel}${invPanel}</div>
    <div class="grp"><span class="num">3</span><h3>Acceptance, findings &amp; decline reasons</h3><span class="gd">Kept items, finding kinds, and owner decline reasons by layer</span></div>
    <div class="two">${accPanel}${accItemsPanel}</div>
    <div class="two">${findKindPanel}${decPanel}</div>
  </section>`;
}

function renderOrchestrateTab(views, curWeek) {
  const byId = new Map(views.map(v => [v.id, v]));
  const handoffPanel = renderTrendOrTile(byId.get('orchestrate-handoff-to-merge-hours-median'), curWeek, { kind: 'line', wide: true });

  const bkl = byId.get('backlog-throughput-and-merge-time');
  const bklBody = bkl.latestRows.length ? renderHBars(bkl.latestRows.filter(r => r.value !== null).map((r, i) => ({
    label: r.id.slice(`${bkl.id}.`.length), pct: r.unit === 'hours' ? 30 : Math.min(100, (r.value / Math.max(...bkl.latestRows.map(x => x.value ?? 0), 1)) * 100),
    color: PALETTE[i % PALETTE.length], val: r.unit === 'hours' ? `${r.value.toFixed(1)}h` : String(r.value), sub: r.unit,
  }))) : '';
  const bklPanel = renderTrendOrTile(bkl, curWeek, { kind: 'bar', wide: true, extraBody: bklBody });

  const usdRunPanel = renderSnapPanel(byId.get('orchestrate-usd-per-run'));
  const sub = byId.get('subagent-cost-share');
  const subPct = (sub.display.value ?? 0) * 100;
  const subBody = sub.display.value !== null ? renderSBar([{ pct: subPct, color: 'var(--c2)', label: `${subPct.toFixed(1)}%` }, { pct: 100 - subPct, color: 'var(--c1)', label: `${(100 - subPct).toFixed(1)}% parent` }], []) : '';
  const subPanel = renderTrendOrTile(sub, curWeek, { kind: 'line', extraBody: subBody });
  const promptBytesPanel = renderSnapPanel(byId.get('orchestrate-prompt-bytes'));

  const ownerTurnsPanel = renderTrendOrTile(byId.get('orchestrate-owner-turns-per-run'), curWeek, { kind: 'line' });
  const autonomyPanel = renderTrendOrTile(byId.get('autonomy-turn-class-share'), curWeek, { kind: 'bar' });
  const unwantedPanel = renderTrendOrTile(byId.get('unwanted-stop-or-workaround-share'), curWeek, { kind: 'line' });
  const runKindPanel = renderTrendOrTile(byId.get('consistency-run-kind-share'), curWeek, { kind: 'bar' });

  const verifiedPanel = renderTrendOrTile(byId.get('verified-body-complete'), curWeek, { kind: 'bar' });
  const noRework = byId.get('hq-no-rework-share-proxy');
  const nrPct = (noRework.display.value ?? 0) * 100;
  const noReworkPanel = renderSnapPanel(noRework, noRework.display.value !== null ? renderSBar([{ pct: nrPct, color: 'var(--c4)', label: `${nrPct.toFixed(1)}%` }, { pct: 100 - nrPct, color: 'var(--c3)', label: `${(100 - nrPct).toFixed(1)}%` }], []) : '');
  const fixPrsMergedPanel = renderTrendOrTile(byId.get('fix-prs-per-merged-pr'), curWeek, { kind: 'bar', wide: true });
  const roleMapPanel = renderTrendOrTile(byId.get('role-map-misses-per-week'), curWeek, { kind: 'bar', wide: true });

  return `<section class="tab" id="orchestrate">
    <div class="thead"><div><h2 class="tt">Orchestrate</h2><p class="tq">Delivery speed, run cost, owner steering load, autonomy, output quality, and worker routing.</p></div><div class="tm"><span class="chip">13 measures · 5 sections</span></div></div>
    <div class="grp"><span class="num">1</span><h3>Delivery speed &amp; flow</h3><span class="gd">Handoff-to-merge latency and weekly backlog throughput</span></div>
    ${handoffPanel}${bklPanel}
    <div class="grp"><span class="num">2</span><h3>Cost</h3><span class="gd">Per-run spend, subagent share, and orchestration prompt size</span></div>
    <div class="two">${usdRunPanel}${subPanel}</div>
    ${promptBytesPanel}
    <div class="grp"><span class="num">3</span><h3>Owner load &amp; autonomy</h3><span class="gd">Owner steering turns, autonomous turn share, unwanted stops, and run mix</span></div>
    <div class="two">${ownerTurnsPanel}${autonomyPanel}</div>
    <div class="two">${unwantedPanel}${runKindPanel}</div>
    <div class="grp"><span class="num">4</span><h3>Output quality</h3><span class="gd">Verified PR bodies, clean merges without rework, and fix PR ratio</span></div>
    <div class="two">${verifiedPanel}${noReworkPanel}</div>
    ${fixPrsMergedPanel}
    <div class="grp"><span class="num">5</span><h3>Worker routing</h3><span class="gd">Role-map misses and worker wait latency</span></div>
    ${roleMapPanel}
  </section>`;
}

function renderBankMemoryTab(views, curWeek, curMonth) {
  const byId = new Map(views.map(v => [v.id, v]));
  const invPanel = renderTrendOrTile(byId.get('knowledge-notes-invalidated-per-week'), curWeek, { kind: 'bar' });
  const unread = byId.get('knowledge-notes-unread-90d');
  const unPct = unread.display.n ? ((unread.display.value ?? 0) / unread.display.n) * 100 : 0;
  const unreadPanel = renderSnapPanel(unread, unread.display.value !== null ? renderSBar([{ pct: unPct, color: 'var(--c3)', label: `${unPct.toFixed(1)}% unread` }, { pct: 100 - unPct, color: 'var(--c4)', label: `${(100 - unPct).toFixed(1)}% read` }], []) : '');
  const readPanel = renderTrendOrTile(byId.get('knowledge-read-count'), curWeek, { kind: 'bar' });
  const defects = byId.get('knowledge-summary-defects-share');
  const defPct = (defects.display.value ?? 0) * 100;
  const defectsPanel = renderSnapPanel(defects, defects.display.value !== null ? renderSBar([{ pct: defPct, color: 'var(--c3)', label: `${defPct.toFixed(1)}%` }, { pct: 100 - defPct, color: 'var(--c4)', label: `${(100 - defPct).toFixed(1)}% clean` }], []) : '');

  const searchCallsPanel = renderTrendOrTile(byId.get('bank-search-calls-per-session'), curWeek, { kind: 'line' });
  const searchZeroPanel = renderTrendOrTile(byId.get('bank-search-zero-hit-share'), curWeek, { kind: 'line' });

  const startCharsPanel = renderTrendOrTile(byId.get('session-start-chars'), curWeek, { kind: 'line', threshold: CONTEXT_WARN_CHARS() });
  const comp = byId.get('session-start-composition');
  const compLayers = ['rules', 'works', 'index', 'skills'];
  const compPeriods = comp.periods.filter(p => (comp.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const compSvg = compPeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(compPeriods, compLayers, (p, layer) => {
      const rs = (comp.periodMap.get(p) ?? []).filter(r => r.id.endsWith(`.${layer}`));
      return rs.length ? Math.max(...rs.map(r => r.value ?? 0)) : 0;
    }, comp.meta, curWeek, { unitFmt: v => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)) })
      + `<div class="legend">${compLayers.map((l, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${l}</span>`).join('')}</div>`
    : null;
  const compPanel = compSvg
    ? `<div ${measureAttrs(comp, 'panel')}>${renderPanelHead(comp)}${compSvg}</div>`
    : renderEarlyTile(comp, curWeek);

  const skill = byId.get('skill-miss-share');
  const neverLoaded = skill.latestRows.filter(r => r.id.includes('.never-loaded.')).map(r => r.id.split('.never-loaded.')[1]);
  const skPct = (skill.display.value ?? 0) * 100;
  const skillBody = `${skill.display.value !== null ? renderSBar([{ pct: 100 - skPct, color: 'var(--c4)', label: '' }, { pct: skPct, color: 'var(--c3)', label: `${skPct.toFixed(1)}%` }], []) : ''}${neverLoaded.length ? `<div class="pill-list">${neverLoaded.slice(0, 8).map(s => `<span>${esc(s)}</span>`).join('')}${neverLoaded.length > 8 ? `<span>+${neverLoaded.length - 8} more</span>` : ''}</div>` : ''}`;
  const skillPanel = renderTrendOrTile(skill, curWeek, { kind: 'line', wide: true, extraBody: skillBody });

  const fmtTok = v => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
  const cleanupAct = byId.get('cleanup-actions-per-month');
  const CLEAN_TYPE_META = [
    { key: 'merge', label: 'Merge / dedupe', color: 'var(--c1)' },
    { key: 'compress', label: 'Compress', color: 'var(--c1b)' },
    { key: 'demote', label: 'Demote (rule -> skill)', color: 'var(--c2)' },
    { key: 'promote', label: 'Promote to framework', color: 'var(--c4)' },
    { key: 'remove', label: 'Remove', color: 'var(--c3)' },
  ];
  let cleanupActPanel;
  if (cleanupAct.empty || cleanupAct.skipped) {
    cleanupActPanel = renderEarlyTile(cleanupAct, curWeek);
  } else {
    const bySuffix = new Map(cleanupAct.latestRows.map(r => [r.id.slice(cleanupAct.id.length + 1), r]));
    const rows = CLEAN_TYPE_META.map(t => ({
      ...t,
      count: bySuffix.get(`clean-${t.key}-count`)?.value ?? 0,
      tokens: bySuffix.get(`clean-${t.key}-tokens`)?.value ?? 0,
    }));
    const maxCnt = Math.max(...rows.map(r => r.count), 1);
    const bars = renderHBars(rows.map(r => ({
      label: r.label,
      pct: (r.count / maxCnt) * 100,
      color: r.color,
      val: String(r.count),
      sub: r.tokens > 0 ? `-${fmtTok(r.tokens)} tok` : (r.tokens < 0 ? `+${fmtTok(Math.abs(r.tokens))} tok` : '0 tok'),
    })));
    const monthNote = cleanupAct.allSeries.length
      ? `<div class="note">By month: ${cleanupAct.allSeries.slice(-6).map(s => `${esc(shortPeriod(s.period, s.period === cleanupAct.latestPeriod && cleanupAct.isRunning))}: <b>${s.value ?? 0}</b>`).join(' · ')}</div>`
      : '';
    cleanupActPanel = `<div ${measureAttrs(cleanupAct, 'panel')}>${renderPanelHead(cleanupAct)}${bars}${monthNote}</div>`;
  }

  const cleanupBatch = byId.get('cleanup-tokens-saved-per-batch');
  const batchRows = cleanupBatch.latestRows.filter(r => r.id.includes('.batch-')).sort((a, b) => (a.id < b.id ? 1 : -1));
  const maxBatchTok = Math.max(...batchRows.map(r => Math.abs(r.value ?? 0)), 1);
  const batchBars = batchRows.length
    ? renderHBars(batchRows.map(r => ({
      label: r.id.split('.batch-')[1],
      pct: (Math.abs(r.value ?? 0) / maxBatchTok) * 100,
      color: 'var(--c4)',
      val: `${(r.value ?? 0) >= 0 ? '-' : '+'}${fmtTok(Math.abs(r.value ?? 0))}`,
      sub: `${r.n ?? 0} items`,
    })))
    : '';
  const meanBatch = cleanupBatch.latestRows.find(r => r.id === `${cleanupBatch.id}.tokens-per-batch`);
  const batchNote = meanBatch && Number.isFinite(meanBatch.value)
    ? `<div class="note">Average <b>-${fmtTok(meanBatch.value)} tok</b> per batch</div>`
    : '';
  const cleanupBatchPanel = renderSnapPanel(cleanupBatch, `${batchBars}${batchNote}`);

  const guardInjPanel = renderTrendOrTile(byId.get('guard-inject-fires-per-session'), curWeek, { kind: 'line' });
  const guardTop = byId.get('guard-pass-fail-and-top-5');
  const top5Rows = guardTop.latestRows.filter(r => r.id.includes('.top.')).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 5);
  const top5Max = Math.max(...top5Rows.map(r => r.value ?? 0), 1);
  const guardTopPanel = renderSnapPanel(guardTop, top5Rows.length ? renderHBars(top5Rows.map((r, i) => ({ label: r.id.split('.top.')[1], pct: ((r.value ?? 0) / top5Max) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value ?? 0), sub: r.unit }))) : '');

  const correctsPanel = renderTrendOrTile(byId.get('corrects-lines-per-month'), curWeek, { kind: 'bar' });
  const mistakesPanel = renderTrendOrTile(byId.get('recorded-mistakes'), curWeek, { kind: 'bar' });
  const toolErr = byId.get('tool-errors-per-session');
  const topErrs = toolErr.latestRows.filter(r => r.id.includes('.top.')).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 6);
  const topErrMax = Math.max(...topErrs.map(r => r.value ?? 0), 1);
  const errBars = topErrs.length ? renderHBars(topErrs.map((r, i) => ({ label: r.id.split('.top.')[1], pct: ((r.value ?? 0) / topErrMax) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value ?? 0), sub: r.unit }))) : '';
  const toolErrPts = toolErr.allSeries.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  const toolErrPanel = toolErrPts.length >= TREND_MIN_PERIODS
    ? (errBars
      ? `<div ${measureAttrs(toolErr, 'panel')}>${renderPanelHead(toolErr)}<div class="two">${renderLineChartSvg(toolErrPts, toolErr.meta, curWeek)}${errBars}</div></div>`
      : `<div ${measureAttrs(toolErr, 'panel')}>${renderPanelHead(toolErr)}${renderLineChartSvg(toolErrPts, toolErr.meta, curWeek, { wide: true })}</div>`)
    : renderEarlyTile(toolErr, curWeek, errBars);

  const stock = byId.get('rule-skill-stock');
  const stockKeys = ['rule-tokens', 'skill-desc-tokens', 'skill-body-tokens'];
  const stockLabels = ['rule (always)', 'skill desc (always)', 'SKILL.md body (trigger)'];
  const stockPeriods = stock.periods.filter(p => (stock.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const stockRowVal = (rows, scope, sfx) => rows.find(r => r.id === `${stock.id}.${scope}.${sfx}`)?.value ?? 0;
  const stockLatest = stock.latestRows ?? [];
  const stockScopes = [...new Set(stockLatest.map(r => r.id.slice(stock.id.length + 1).split('.').slice(0, -1).join('.')).filter(s => s && s !== 'total'))];
  const sumStock = (scopeList, sfx) => scopeList.reduce((s, sc) => s + stockRowVal(stockLatest, sc, sfx), 0);
  const projScopes = stockScopes.filter(s => s !== 'global');
  const stockTableRows = stockLatest.length
    ? [
      { label: 'project', rc: sumStock(projScopes, 'rule-count'), rt: sumStock(projScopes, 'rule-tokens'), sc: sumStock(projScopes, 'skill-count'), sd: sumStock(projScopes, 'skill-desc-tokens'), sb: sumStock(projScopes, 'skill-body-tokens') },
      { label: 'global', rc: sumStock(['global'], 'rule-count'), rt: sumStock(['global'], 'rule-tokens'), sc: sumStock(['global'], 'skill-count'), sd: sumStock(['global'], 'skill-desc-tokens'), sb: sumStock(['global'], 'skill-body-tokens') },
      { label: 'Total', cls: 'tot-row', rc: stockRowVal(stockLatest, 'total', 'rule-count'), rt: stockRowVal(stockLatest, 'total', 'rule-tokens'), sc: stockRowVal(stockLatest, 'total', 'skill-count'), sd: stockRowVal(stockLatest, 'total', 'skill-desc-tokens'), sb: stockRowVal(stockLatest, 'total', 'skill-body-tokens') },
    ].map(r => `<tr${r.cls ? ` class="${r.cls}"` : ''}><td>${esc(r.label)}</td><td>${r.rc} · ${esc(fmtTok(r.rt))}</td><td>${r.sc}</td><td>${esc(fmtTok(r.sd))} tok</td><td>${esc(fmtTok(r.sb))} tok</td></tr>`).join('')
    : '';
  const stockTableHtml = stockTableRows
    ? `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="Rule and skill stock by scope"><thead><tr><th>Scope (${esc(shortPeriod(stock.latestPeriod, stock.isRunning))})</th><th>Rule (cnt · tok)</th><th>Skill cnt</th><th>Skill desc</th><th>SKILL.md body</th></tr></thead><tbody>${stockTableRows}</tbody></table></div>`
    : '';
  const stockSvg = stockPeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(stockPeriods, stockKeys, (p, k) => stockRowVal(stock.periodMap.get(p) ?? [], 'total', k), stock.meta, curWeek, {
      unitFmt: fmtTok,
      totFmt: (tot, p) => {
        const rs = stock.periodMap.get(p) ?? [];
        const cnt = stockRowVal(rs, 'total', 'rule-count') + stockRowVal(rs, 'total', 'skill-count');
        return `${fmtTok(tot)} (${cnt})`;
      },
    }) + `<div class="legend">${stockLabels.map((l, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(l)}</span>`).join('')}</div>`
    : null;
  const stockPanel = stockSvg
    ? `<div ${measureAttrs(stock, 'panel')}>${renderPanelHead(stock)}${stockSvg}${stockTableHtml}</div>`
    : renderEarlyTile(stock, curWeek, stockTableHtml);

  const flow = byId.get('rule-skill-stock-flow');
  const flowPeriods = flow.periods.slice(-6);
  const flowPair = p => {
    const rs = flow.periodMap.get(p) ?? [];
    return [
      rs.find(r => r.id === `${flow.id}.total.added`)?.value ?? 0,
      rs.find(r => r.id === `${flow.id}.total.removed`)?.value ?? 0,
    ];
  };
  const flowSvg = flowPeriods.length >= TREND_MIN_PERIODS
    ? renderPairedBarSvg(flowPeriods, flowPair, flow.meta, curMonth, { unitFmt: fmtTok })
      + `<div class="legend"><span><i style="background:var(--c1)"></i>tokens added</span><span><i style="background:var(--c4)"></i>tokens removed</span></div>`
    : null;
  const flowPanel = flowSvg
    ? `<div ${measureAttrs(flow, 'panel')}>${renderPanelHead(flow)}${flowSvg}</div>`
    : renderEarlyTile(flow, curMonth);

  return `<section class="tab" id="bank-memory">
    <div class="thead"><div><h2 class="tt">Bank memory</h2><p class="tq">Knowledge growth, unread backlog, retrieval, context bloat, skills, cleanup, guards, tool errors, and stock.</p></div><div class="tm"><span class="chip">18 measures · 8 sections</span></div></div>
    <div class="grp"><span class="num">1</span><h3>Knowledge stock &amp; quality</h3><span class="gd">Churn, 90-day unread backlog, read volume, and summary defects</span></div>
    <div class="two">${invPanel}${unreadPanel}</div>
    <div class="two">${readPanel}${defectsPanel}</div>
    <div class="grp"><span class="num">2</span><h3>Retrieval</h3><span class="gd">Bank search usage and zero-hit rate</span></div>
    <div class="two">${searchCallsPanel}${searchZeroPanel}</div>
    <div class="grp"><span class="num">3</span><h3>Session-start context</h3><span class="gd">Injected context size against threshold and layer composition</span></div>
    <div class="two">${startCharsPanel}${compPanel}</div>
    <div class="grp"><span class="num">4</span><h3>Skills</h3><span class="gd">Skill trigger miss share and never-loaded skills</span></div>
    ${skillPanel}
    <div class="grp"><span class="num">5</span><h3>Cleanup</h3><span class="gd">Monthly cleanup actions by type and tokens saved per batch</span></div>
    <div class="two">${cleanupActPanel}${cleanupBatchPanel}</div>
    <div class="grp"><span class="num">6</span><h3>Guards</h3><span class="gd">Guard injection frequency, pass/fail split, and top firing guards</span></div>
    <div class="two">${guardInjPanel}${guardTopPanel}</div>
    <div class="grp"><span class="num">7</span><h3>Mistakes &amp; corrections</h3><span class="gd">Monthly correction lines, recorded mistakes, and tool errors</span></div>
    <div class="two">${correctsPanel}${mistakesPanel}</div>
    ${toolErrPanel}
    <div class="grp"><span class="num">8</span><h3>Rule &amp; skill stock</h3><span class="gd">Weekly rule and learned-skill stock by scope, and monthly tokens added vs removed</span></div>
    <div class="two">${stockPanel}${flowPanel}</div>
  </section>`;
}

const CSS = `:root{
  --bg:#f6f7fb; --card:#fff; --line:#e6e8f0; --line2:#eef0f6; --ink:#0f1222; --mut:#6b7280; --mut2:#9aa1ae;
  --c1:#4f46e5; --c1b:#818cf8; --c1c:#c7d2fe; --c2:#d97706; --c2b:#fcd34d; --c3:#dc2626; --c4:#16a34a;
  --shadow:0 1px 2px rgba(16,24,40,.04),0 2px 8px rgba(16,24,40,.05);
  --shadow2:0 1px 2px rgba(16,24,40,.05),0 8px 24px rgba(16,24,40,.07);
  --r:14px; --r2:10px;
}
@media (prefers-color-scheme: dark){:root{
  --bg:#0e1014; --card:#161920; --line:#252932; --line2:#1e222a; --ink:#e8eaf0; --mut:#98a2b3; --mut2:#6b7280;
  --c1:#818cf8; --c1b:#6366f1; --c1c:#3f3f8f; --c2:#fbbf24; --c2b:#b45309; --c3:#f87171; --c4:#4ade80;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 2px 8px rgba(0,0,0,.35);
  --shadow2:0 1px 2px rgba(0,0,0,.45),0 8px 24px rgba(0,0,0,.4);
}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:radial-gradient(1100px 340px at 18% -120px,color-mix(in srgb,var(--c1) 10%,transparent),transparent 70%),var(--bg);color:var(--ink);
  font:14px/1.5 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",system-ui,sans-serif;
  font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.ban{background:linear-gradient(90deg,#fef3c7,#fffbeb);color:#92400e;font-size:12px;font-weight:600;padding:7px 24px;border-bottom:1px solid #fde68a}
@media (prefers-color-scheme: dark){.ban{background:linear-gradient(90deg,#2a2410,#1d1a0d);color:#fcd34d;border-bottom-color:#3a3416}}
header.top{background:var(--card);border-bottom:1px solid var(--line)}
header.top .inner{max-width:1180px;margin:0 auto;padding:10px 24px;display:flex;justify-content:space-between;align-items:center;gap:16px}
h1{font-size:20px;line-height:1.2;margin:0;letter-spacing:-.025em;font-weight:700}
.grad{background:linear-gradient(100deg,var(--c1),var(--c4) 92%);-webkit-background-clip:text;background-clip:text;color:transparent}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
.chip{font-size:11px;color:var(--mut);border:1px solid var(--line);background:var(--line2);padding:2px 9px;border-radius:999px}
.meta{color:var(--mut);font-size:11.5px;text-align:right;line-height:1.45;white-space:nowrap}
.meta b{color:var(--ink);font-weight:600}
.tabs{position:sticky;top:0;z-index:20;backdrop-filter:blur(14px);background:color-mix(in srgb,var(--card) 90%,transparent);border-bottom:1px solid var(--line);transition:box-shadow .2s}
.tabs.scrolled{box-shadow:0 8px 24px rgba(16,24,40,.08)}
@media (prefers-color-scheme: dark){.tabs.scrolled{box-shadow:0 8px 24px rgba(0,0,0,.45)}}
.tabs .inner{max-width:1180px;margin:0 auto;padding:9px 24px;display:flex;gap:6px;align-items:center;overflow-x:auto}
.seg{position:relative;display:inline-flex;gap:2px;padding:4px;border-radius:999px;background:var(--line2)}
.seg .ind{position:absolute;top:4px;left:0;height:calc(100% - 8px);width:0;border-radius:999px;background:var(--card);box-shadow:var(--shadow);transition:transform .28s cubic-bezier(.4,0,.2,1),width .28s cubic-bezier(.4,0,.2,1)}
.seg button{position:relative;z-index:1;font:inherit;font-size:13px;font-weight:500;padding:6px 14px;border:none;background:transparent;color:var(--mut);border-radius:999px;cursor:pointer;transition:color .18s;white-space:nowrap}
.seg button:hover{color:var(--ink)}
.seg button.on{color:var(--ink);font-weight:600}
.bd{font-style:normal;font-size:10px;font-weight:600;margin-left:6px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--mut2)}
.seg button.on .bd{background:color-mix(in srgb,var(--c1) 14%,transparent);color:var(--c1)}
main{max-width:1180px;margin:0 auto;padding:28px 24px 80px}
section.tab{display:none;scroll-margin-top:72px;padding-top:4px;animation:fade .18s ease-out}
section.tab.on{display:block}
@keyframes fade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
.thead{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin:0 0 18px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.tt{font-size:22px;margin:0;letter-spacing:-.025em;font-weight:700}
.tt::after{content:"";display:block;width:36px;height:3px;border-radius:2px;background:linear-gradient(90deg,var(--c1),var(--c4));margin-top:6px}
.tq{margin:6px 0 0;font-size:12.5px;color:var(--mut);max-width:70ch}
.tm{display:flex;gap:6px;flex-wrap:wrap;flex:none;align-items:center}
.box,.panel,.kpi{background:var(--card);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow)}
.box{padding:16px 20px;margin-bottom:16px}
.box h2{font-size:15px;margin:0;font-weight:680;letter-spacing:-.01em}
.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:16px}
.kpi{padding:14px 16px;position:relative;overflow:hidden;transition:transform .18s,box-shadow .18s;display:flex;flex-direction:column;justify-content:space-between;gap:6px}
.kpi::before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:var(--c1);opacity:.85}
.kpi.kw::before{background:var(--c3)}
.kpi.kg::before{background:var(--c4)}
.kpi.ka::before{background:var(--c2)}
.kpi.early-tile{justify-content:flex-start;gap:10px}
.kpi:hover{transform:translateY(-1px);box-shadow:var(--shadow2)}
.kt{font-size:13px;color:var(--ink);font-weight:650;line-height:1.3}
.kv{font-size:26px;font-weight:750;letter-spacing:-.025em;margin:2px 0;color:var(--ink)}
.ks{font-size:11.5px;color:var(--mut)}
.delta{font-size:11.5px;font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.delta.good{color:var(--c4)}
.delta.bad{color:var(--c3)}
.delta.neu{color:var(--mut)}
.spark{display:block;width:100%;height:auto;margin-top:4px}
.mid{font:10.5px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--mut2);display:inline-block}
.early-badge{display:inline-block;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--c2) 16%,transparent);color:var(--c2);width:fit-content}
.orca-badge{display:inline-block;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--c2) 16%,transparent);color:var(--c2);border:1px solid color-mix(in srgb,var(--c2) 32%,transparent);white-space:nowrap}
.attn{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.attn-item{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:var(--r2);background:var(--line2);border:1px solid var(--line);font-size:13px}
.dot{width:9px;height:9px;border-radius:50%;flex:none;margin-top:5px}
.dot.red{background:var(--c3);box-shadow:0 0 0 3px color-mix(in srgb,var(--c3) 20%,transparent)}
.dot.amber{background:var(--c2);box-shadow:0 0 0 3px color-mix(in srgb,var(--c2) 20%,transparent)}
.attn-item b{font-weight:650;color:var(--ink)}
.attn-item .meta-tag{margin-left:auto;font-size:11px;color:var(--mut);white-space:nowrap;padding:1px 8px;border-radius:999px;background:var(--card);border:1px solid var(--line)}
.grp{margin:24px 0 12px;display:flex;align-items:center;gap:10px}
.grp .num{width:23px;height:23px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11.5px;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--c1),var(--c4));box-shadow:var(--shadow);flex:none}
.grp h3{font-size:15.5px;margin:0;letter-spacing:-.015em;font-weight:680}
.grp .gd{font-size:12px;color:var(--mut)}
.panel{padding:16px 18px;margin-bottom:16px;position:relative;overflow:hidden;transition:transform .18s,box-shadow .18s}
.panel::before{content:"";position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,var(--c1),var(--c4));opacity:.8}
.panel:hover{transform:translateY(-1px);box-shadow:var(--shadow2)}
.phead{display:flex;flex-direction:column;align-items:flex-start;gap:5px;margin-bottom:6px}
.panel h3{font-size:14px;margin:0;letter-spacing:-.015em;font-weight:650}
.panel h3::before{content:"";display:inline-block;width:7px;height:7px;border-radius:2px;background:linear-gradient(135deg,var(--c1),var(--c4));margin-right:8px;vertical-align:1px}
.bs{font-size:10.5px;font-weight:500;color:var(--mut2);white-space:nowrap}
.hint{font-size:11.5px;color:var(--mut);margin:4px 0 12px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.good-pill{font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--c4) 13%,transparent);color:var(--c4)}
.unit-pill{font-size:10.5px;font-weight:500;padding:1px 7px;border-radius:999px;background:var(--line2);color:var(--mut)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.three{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.hbars{display:flex;flex-direction:column;gap:8px}
.hbrow{display:grid;grid-template-columns:150px 1fr 62px 92px;align-items:center;gap:10px;font-size:12.5px}
.hl{color:var(--ink);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hb{background:var(--line2);border-radius:6px;height:10px;overflow:hidden}
.hb i{display:block;height:100%;border-radius:6px}
.hv{text-align:right;font-weight:650}
.hn2{font-size:11px;color:var(--mut);font-style:normal}
.note{font-size:11.5px;color:var(--mut);margin-top:8px;line-height:1.5}
.sbar{display:flex;height:26px;border-radius:8px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--line)}
.sbar i{display:flex;align-items:center;justify-content:center;height:100%;font-style:normal;font-size:11px;font-weight:650;color:#fff;white-space:nowrap;overflow:hidden}
.sleg{display:flex;gap:14px;font-size:12px;margin-top:9px;flex-wrap:wrap;color:var(--mut)}
.sleg b{color:var(--ink);font-weight:650}
.sleg i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:5px}
.chart{width:100%;height:auto;display:block}
.chart .axis{stroke:var(--line)}
.chart .grid{stroke:var(--line2)}
.chart .ax{font-size:10px;fill:var(--mut2)}
.chart .tot{font-size:10.5px;fill:var(--ink);font-weight:600}
.chart .inbar{font-size:9.5px;fill:#fff;font-weight:600}
.chart .par{stroke:var(--mut);stroke-width:1.2;stroke-dasharray:4 3;fill-opacity:.6}
.legend{display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid var(--line2);font-size:12px;color:var(--mut)}
.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:5px}
code{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--line2);padding:1px 5px;border-radius:5px;color:var(--mut)}
.snap-big{display:flex;align-items:baseline;gap:10px;margin:4px 0 8px}
.snap-big .num{font-size:32px;font-weight:750;letter-spacing:-.03em;color:var(--ink)}
.snap-big .den{font-size:12.5px;color:var(--mut)}
.pill-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.pill-list span{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;padding:3px 8px;border-radius:6px;background:var(--line2);border:1px solid var(--line);color:var(--ink)}
.tbl-wrap{overflow-x:auto}
table.crm{width:100%;border-collapse:collapse;font-size:12px}
table.crm th{text-align:right;font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;color:var(--mut);font-weight:600;padding:6px 6px;border-bottom:1px solid var(--line);white-space:nowrap}
table.crm th:first-child{text-align:left}
table.crm td{padding:7px 6px;border-bottom:1px solid var(--line2);text-align:right;color:var(--ink)}
table.crm td:first-child{text-align:left;font-weight:600;white-space:nowrap}
table.crm td.z{color:var(--mut2)}
table.crm tr.tot-row td{font-weight:700;border-top:1px solid var(--line);border-bottom:none}
@media (max-width:960px){
  .two,.three,.kpis{grid-template-columns:1fr}
  header.top .inner{flex-direction:column;align-items:flex-start}
  .meta{text-align:left}
  .thead{flex-direction:column;align-items:flex-start}
  .hbrow{grid-template-columns:120px 1fr 54px 72px}
}`;

export function generateDashboard({ bank = BANK, reportData = null, offline = false, now = Date.now(), outputPath = null } = {}) {
  const report = reportData ?? fetchAuditReport({ bank, offline });
  const curate = readCurateCache(bank, now);
  const views = buildMeasureViews(report, now);
  const nowDate = new Date(now);
  const runAt = `${today(nowDate)} ${clock(nowDate)}`;
  const curWeek = isoWeek(nowDate);
  const curMonth = today(nowDate).slice(0, 7);
  const weekNum = curWeek.split('-W')[1];
  const monthLabel = `${today(nowDate).slice(5, 7)}/${nowDate.getFullYear()}`;
  const offlineBan = offline || (report.skipped ?? []).length > 0
    ? `<div class="ban">Mode <code>--offline</code>: skipped ${(report.skipped ?? []).length} GitHub measures (${esc((report.skipped ?? []).join(', '))}).</div>`
    : '';

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Audit measures dashboard - ${esc(today(nowDate))}</title><style>${CSS}</style></head>
<body>
${offlineBan}<header class="top"><div class="inner">
  <div><h1>Audit: bank and agents <span class="grad">health &amp; trends</span></h1>
  <div class="chips"><span class="chip">luna-bank-framework</span><span class="chip">${MEASURES_META.length} measures · 4 tabs</span><span class="chip">trend at ${TREND_MIN_PERIODS}+ periods</span></div></div>
  <div class="meta">Snapshot <b>${esc(runAt)}</b><br>Current week <b>W${esc(weekNum)}</b> · month <b>${esc(monthLabel)}</b></div>
</div></header>
<div class="tabs" id="tabs"><div class="inner">
  <div class="seg" id="seg"><span class="ind" id="ind"></span>
    <button data-t="overview">Overview<i class="bd" title="9 measures">9</i></button>
    <button data-t="curate">Curate<i class="bd" title="13 measures">13</i></button>
    <button data-t="orchestrate">Orchestrate<i class="bd" title="13 measures">13</i></button>
    <button data-t="bank-memory">Bank memory<i class="bd" title="18 measures">18</i></button>
  </div>
</div></div>
<main>
${renderOverviewTab(views, curWeek)}
${renderCurateTab(views, curWeek)}
${renderOrchestrateTab(views, curWeek)}
${renderBankMemoryTab(views, curWeek, curMonth)}
</main>
<script>
const tabs = [...document.querySelectorAll('.seg button[data-t]')];
const ind = document.getElementById('ind');
function moveInd(b) { if (!b) return; ind.style.width = b.offsetWidth + 'px'; ind.style.transform = 'translateX(' + b.offsetLeft + 'px)'; }
function show(t) {
  document.querySelectorAll('section.tab').forEach(s => s.classList.toggle('on', s.id === t));
  tabs.forEach(b => b.classList.toggle('on', b.dataset.t === t));
  moveInd(tabs.find(b => b.dataset.t === t));
}
tabs.forEach(b => b.onclick = () => { history.replaceState(null, '', '#' + b.dataset.t); show(b.dataset.t); });
const h = location.hash.slice(1);
show(['overview','curate','orchestrate','bank-memory'].includes(h) ? h : 'overview');
window.addEventListener('resize', () => moveInd(document.querySelector('.seg button.on')));
const bar = document.getElementById('tabs');
window.addEventListener('scroll', () => bar.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
</script>
</body></html>\n`;

  const resolvedOut = outputPath ? resolve(outputPath) : defaultOutputPath(bank, now);
  return { html: plain(html), outputPath: resolvedOut, summary: { totalMeasures: views.length, curateRuns: curate.totalRuns, skipped: report.skipped ?? [] } };
}

const decodeAttr = s => s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

function parseMeasureCells(html) {
  const openRe = /<div\s+([^>]*\bdata-measure-id="[^"]+"[^>]*)>/g;
  const matches = [...html.matchAll(openRe)];
  return matches.map((m, idx) => {
    const start = m.index + m[0].length;
    const end = idx + 1 < matches.length ? matches[idx + 1].index : html.length;
    const body = html.slice(start, end);
    const attrs = {};
    for (const a of m[1].matchAll(/\b(data-[a-z-]+)="([^"]*)"/g)) attrs[a[1]] = decodeAttr(a[2]);
    const shownValRaw = body.match(/<span class="v" data-shown-val>([^<]*)<\/span>/)?.[1];
    const shownVal = shownValRaw !== undefined ? decodeAttr(shownValRaw) : null;
    const shownNRaw = body.match(/<span data-shown-n>(\d+)<\/span>/)?.[1];
    const shownN = shownNRaw !== undefined ? Number(shownNRaw) : null;
    return { attrs, shownVal, shownN };
  });
}

export function verifyHtml(html, reportData, { now = Date.now() } = {}) {
  const cells = parseMeasureCells(html);
  const errors = [];
  const results = reportData?.results ?? [];
  const byKey = new Map(results.map(r => [`${r.id}|${r.period}`, r]));
  const expectedViews = new Map(buildMeasureViews(reportData ?? { results: [] }, now).map(v => [v.id, v]));
  const curDate = new Date(now);
  const curMonth = today(curDate).slice(0, 7);
  const curWeek = isoWeek(curDate);
  const windowsChecked = new Set();
  const seenIds = new Set();
  const checked = [];

  for (const cell of cells) {
    const c = cell.attrs;
    const id = c['data-measure-id'];
    if (seenIds.has(id)) errors.push(`${id}: duplicate measure in HTML`);
    seenIds.add(id);

    const expView = expectedViews.get(id);
    if (!expView) {
      errors.push(`${id}: missing from report views`);
      continue;
    }
    if (c['data-skipped'] === 'true') {
      if (!expView.skipped) errors.push(`${id}: marked skipped in HTML but present in report`);
      continue;
    }
    if (expView.skipped) {
      errors.push(`${id}: skipped in report but not marked skipped in HTML`);
      continue;
    }
    if (c['data-empty'] === 'true') {
      if (!expView.empty) errors.push(`${id}: marked empty in HTML but has rows in report`);
      if (cell.shownVal !== '-') errors.push(`${id}: empty measure displayed value mismatch (shown=${cell.shownVal}, expected=-)`);
      if (cell.shownN !== 0) errors.push(`${id}: empty measure displayed n mismatch (shown=${cell.shownN}, expected=0)`);
      continue;
    }
    if (expView.empty) {
      errors.push(`${id}: empty in report but not marked empty in HTML`);
      continue;
    }

    const rawId = c['data-raw-id'];
    const rawPeriod = c['data-raw-period'];
    const rawVal = c['data-raw-value'];
    const rawN = Number(c['data-raw-n']);
    const expected = byKey.get(`${rawId}|${rawPeriod}`);
    if (!expected) {
      errors.push(`${id}: missing report row (${rawId}, ${rawPeriod})`);
      continue;
    }
    const expVal = expected.value === null ? 'null' : String(expected.value);
    if (rawVal !== expVal) errors.push(`${id}: value mismatch (html=${rawVal}, report=${expVal})`);
    if (rawN !== expected.n) errors.push(`${id}: n mismatch (html=${rawN}, report=${expected.n})`);

    const expShownVal = plain(expView.meta.tab === 'overview' && expView.meta.section === 'kpi'
      ? fmtUnitVal(expView.display.value, expView.meta)
      : formatVal(expView.display.value, expView.meta));
    if (cell.shownVal !== expShownVal) {
      errors.push(`${id}: displayed value mismatch (shown=${cell.shownVal}, expected=${expShownVal})`);
    }
    if (cell.shownN !== expView.display.n) {
      errors.push(`${id}: displayed n mismatch (shown=${cell.shownN}, expected=${expView.display.n})`);
    }

    try {
      const series = JSON.parse(c['data-latest-series'] || '[]');
      for (const s of series) {
        const hit = byKey.get(`${s.id}|${s.period}`);
        if (!hit || hit.value !== s.value || hit.n !== s.n) {
          errors.push(`${id}: series entry mismatch for ${s.id}|${s.period}`);
        }
      }
    } catch {
      errors.push(`${id}: invalid data-latest-series JSON`);
    }

    const ended = (c['data-ended-periods'] || '').split(',').filter(Boolean);
    if (ended.some(p => p === curWeek || p === curMonth || p === 'all' || p.startsWith('days-') || p.startsWith('last-'))) {
      errors.push(`${id}: ended periods include non-ended period`);
    }

    windowsChecked.add(c['data-window-type']);
    checked.push({ id, windowType: c['data-window-type'], rawId, rawPeriod, rawVal, rawN, shownVal: cell.shownVal, shownN: cell.shownN });
  }

  for (const id of expectedViews.keys()) {
    if (!seenIds.has(id)) errors.push(`${id}: missing from HTML`);
  }

  return { ok: errors.length === 0, checked, windowsChecked: [...windowsChecked], errors };
}

function parseCliArgs(argv) {
  const opts = { offline: false, verify: false, bank: BANK, now: Date.now(), reportJson: null, outputPath: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--offline') opts.offline = true;
    else if (a === '--verify') {
      opts.verify = true;
      if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.outputPath = argv[++i];
    } else if (a === '--bank') opts.bank = argv[++i];
    else if (a === '--now') {
      const raw = argv[++i];
      opts.now = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
    } else if (a === '--report-json') opts.reportJson = argv[++i];
    else if (a === '--pr-impacts-json') i++;
    else if (!a.startsWith('--') && !opts.outputPath) opts.outputPath = a;
    else throw new Error(`unknown arg: ${a}`);
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const opts = parseCliArgs(process.argv.slice(2));
  const reportData = opts.reportJson ? JSON.parse(readFileSync(resolve(opts.reportJson), 'utf8')) : fetchAuditReport({ bank: opts.bank, offline: opts.offline });

  if (opts.verify) {
    const target = opts.outputPath ? resolve(opts.outputPath) : defaultOutputPath(opts.bank, opts.now);
    const html = readFileSync(target, 'utf8');
    const res = verifyHtml(html, reportData, { now: opts.now });
    if (!res.ok) {
      process.stderr.write(`verify failed:\n${res.errors.join('\n')}\n`);
      process.exit(1);
    }
    process.stdout.write(`verify ok: ${res.checked.length} measures checked (${res.windowsChecked.join(', ')}) in ${target}\n`);
    process.exit(0);
  }

  const { html, outputPath, summary } = generateDashboard({ bank: opts.bank, reportData, offline: opts.offline, now: opts.now, outputPath: opts.outputPath });
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, html);
  process.stdout.write(`${outputPath}\n${JSON.stringify(summary)}\n`);
}
