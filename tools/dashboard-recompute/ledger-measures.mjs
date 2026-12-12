// Independent recomputes of the action-ledger audit measures (dispatch timing, cleanup, review, merge cost) for dashboard-recompute.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cfg } from '../../bin/infra/config.mjs';
import { isoWeekOf, median, nearestRank, ratio, readHistoryRows, readLedgerRows, utcDay } from './raw.mjs';

/** @typedef {import('./compare.mjs').CompareRow} CompareRow */
/** @typedef {Record<string, any>} Row */

const FINDING_KINDS = ['spec', 'bug', 'silent-failure', 'test', 'inventory', 'standards', 'docs'];
const CLEAN_TYPES = ['merge', 'compress', 'demote', 'promote', 'remove'];

/** @template K @template V @param {Map<K, V>} map @param {K} key @param {() => V} make */
function slot(map, key, make) {
  let v = map.get(key);
  if (v === undefined) map.set(key, v = make());
  return v;
}

/** @param {Row[]} ledger @param {number} now @param {number} idleMs */
function pairDispatches(ledger, now, idleMs) {
  const starts = [];
  for (const e of ledger) {
    const start = Date.parse(e.t);
    if (e.action === 'dispatch' && e.meta?.via === 'orca' && Number.isFinite(start)) starts.push({ e, start, end: /** @type {number | null} */ (null) });
  }
  const dones = ledger
    .filter(e => e.action === 'unit:done' && e.meta?.dispatch_id && Number.isFinite(Date.parse(e.t)))
    .map(e => ({ id: e.meta.dispatch_id, ms: Date.parse(e.t) }))
    .sort((a, b) => a.ms - b.ms);
  for (const d of dones) {
    let pick = null;
    for (const s of starts) if (s.e.meta?.dispatch_id === d.id && s.start <= d.ms && (!pick || s.start >= pick.start)) pick = s;
    if (pick && pick.end === null) pick.end = d.ms;
  }
  return starts.map(({ e, start, end }) => ({
    day: utcDay(start),
    week: isoWeekOf(start),
    cli: e.meta?.target_cli || e.cli || '?',
    role: e.role || '?',
    minutes: end === null ? null : (end - start) / 6e4,
    running: end === null && now - start < idleMs,
  }));
}

/** @param {{ bank: string, now: number }} ctx @returns {CompareRow[]} */
export function unitMinutes({ bank }) {
  const groups = new Map();
  for (const p of pairDispatches(readLedgerRows(bank), 0, 0)) {
    if (p.minutes !== null) slot(groups, `${p.week}\t${p.cli}\t${p.role}`, () => /** @type {number[]} */ ([])).push(p.minutes);
  }
  const out = [];
  for (const [k, mins] of groups) {
    const [week, cli, role] = k.split('\t');
    for (const [name, p] of [['p50', 0.5], ['p95', 0.95]]) {
      out.push({ id: `unit-minutes-by-role.${cli}.${role}.${name}`, period: week, value: nearestRank(mins, Number(p)), n: mins.length });
    }
  }
  return out;
}

/** @param {{ bank: string, now: number }} ctx @returns {CompareRow[]} */
export function silentExits({ bank, now }) {
  const groups = new Map();
  for (const p of pairDispatches(readLedgerRows(bank), now, Number(cfg('windows.session_idle_ms')))) {
    if (p.running) continue;
    const g = slot(groups, `${p.day}\t${p.cli}\t${p.role}`, () => ({ silent: 0, total: 0 }));
    g.total++;
    if (p.minutes === null) g.silent++;
  }
  return [...groups].map(([k, g]) => {
    const [day, cli, role] = k.split('\t');
    return { id: `silent-exits-by-role.${cli}.${role}`, period: day, value: g.silent, n: g.total };
  });
}

/** @param {string} detail @returns {number | null} */
function savedTokens(detail) {
  const before = /\bbefore=(\d+)\b/.exec(String(detail ?? ''));
  const after = /\bafter=(\d+)\b/.exec(String(detail ?? ''));
  return before && after ? Number(before[1]) - Number(after[1]) : null;
}

/** @param {Row[]} ledger */
function cleanEvents(ledger) {
  return ledger
    .filter(e => typeof e.action === 'string' && e.action.startsWith('clean:') && CLEAN_TYPES.includes(e.action.slice(6)) && Number.isFinite(Date.parse(e.t)))
    .map(e => ({ type: e.action.slice(6), ms: Date.parse(e.t), saved: savedTokens(e.detail), project: e.project ?? '', session: typeof e.session === 'string' ? e.session.trim() : '' }));
}

/** @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function cleanupActions({ bank }) {
  const days = new Map();
  for (const e of cleanEvents(readLedgerRows(bank))) {
    const d = slot(days, utcDay(e.ms), () => new Map(CLEAN_TYPES.map(t => [t, { count: 0, tokens: 0, withTokens: 0 }])));
    const g = /** @type {{ count: number, tokens: number, withTokens: number }} */ (d.get(e.type));
    g.count++;
    if (e.saved !== null) { g.tokens += e.saved; g.withTokens++; }
  }
  const out = [];
  for (const [day, byType] of days) {
    for (const [type, g] of byType) {
      out.push({ id: `cleanup-actions-per-month.clean-${type}-count`, period: day, value: g.count, n: g.count });
      out.push({ id: `cleanup-actions-per-month.clean-${type}-tokens`, period: day, value: g.tokens, n: g.withTokens });
    }
  }
  return out;
}

/** @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function cleanupBatches({ bank }) {
  const batches = new Map();
  for (const e of cleanEvents(readLedgerRows(bank))) {
    const b = slot(batches, `${e.project}\0${e.session || utcDay(e.ms)}`, () => ({ tokens: 0, count: 0, lastMs: e.ms }));
    b.count++;
    b.tokens += e.saved ?? 0;
    b.lastMs = Math.max(b.lastMs, e.ms);
  }
  const byDay = new Map();
  for (const b of batches.values()) slot(byDay, utcDay(b.lastMs), () => /** @type {typeof b[]} */ ([])).push(b);
  const out = [];
  for (const [day, list] of byDay) {
    list.sort((a, b) => a.lastMs - b.lastMs);
    const total = list.reduce((s, b) => s + b.tokens, 0);
    out.push({ id: 'cleanup-tokens-saved-per-batch.batches', period: day, value: list.length, n: list.length });
    out.push({ id: 'cleanup-tokens-saved-per-batch.tokens-saved', period: day, value: total, n: list.length });
    out.push({ id: 'cleanup-tokens-saved-per-batch.tokens-per-batch', period: day, value: total / list.length, n: list.length });
    list.forEach((b, i) => out.push({ id: `cleanup-tokens-saved-per-batch.batch-${day}${i ? `-${i + 1}` : ''}`, period: day, value: b.tokens, n: b.count }));
  }
  return out;
}

/** Branch-to-item claims: each `<id>.claim` of a project that has its `<id>.md`, plus the `, branch <name>` of closed items' last `Done:` line. @param {string} bank @returns {Map<string, Map<string, string>>} */
function claimMap(bank) {
  const out = new Map();
  const work = join(bank, 'work');
  for (const project of existsSync(work) ? readdirSync(work).sort() : []) {
    const dir = join(work, project, 'backlog');
    if (!existsSync(dir)) continue;
    const byBranch = new Map();
    const done = join(dir, 'done');
    for (const f of existsSync(done) ? readdirSync(done).sort() : []) {
      const m = /^(.+)-(\d{4}-\d{2}-\d{2})\.md$/.exec(f);
      if (!m) continue;
      const doneLine = readFileSync(join(done, f), 'utf8').split(/\r?\n/).filter(l => l.startsWith('Done:')).at(-1) ?? '';
      const branch = /, branch (\S+)\s*$/.exec(doneLine)?.[1];
      if (branch) byBranch.set(branch, m[1]);
    }
    const files = readdirSync(dir);
    for (const f of files.filter(n => n.endsWith('.claim'))) {
      const id = f.slice(0, -6);
      const branch = readFileSync(join(dir, f), 'utf8').split(/\r?\n/)[0]?.trim();
      if (branch && files.includes(`${id}.md`)) byBranch.set(branch, id);
    }
    if (byBranch.size) out.set(project, byBranch);
  }
  return out;
}

/** @param {unknown} b */
const usableBranch = b => typeof b === 'string' && b !== '' && b !== 'main' && b !== 'HEAD' && b !== '?';

/** @param {Row} e @param {Map<string, Map<string, string>>} claims @param {Row | null} via */
function itemOf(e, claims, via) {
  const named = e.item && e.item !== '?' ? String(e.item) : via?.item && via.item !== '?' ? String(via.item) : '';
  if (named) return named;
  const branch = usableBranch(e.branch) ? String(e.branch) : via && usableBranch(via.branch) ? String(via.branch) : '';
  return branch ? claims.get(e.project ?? '')?.get(branch) || `branch:${branch}` : '';
}

/** @param {Row[]} ledger @param {Map<string, Map<string, string>>} claims */
function reviewsByItem(ledger, claims) {
  const dispatchBy = new Map();
  const childBy = new Map();
  for (const e of ledger) {
    if (e.action !== 'dispatch') continue;
    if (e.meta?.dispatch_id) dispatchBy.set(`${e.project ?? ''}\0${e.meta.dispatch_id}`, e);
    if (e.meta?.child_session) childBy.set(`${e.project ?? ''}\0${e.meta.child_session}`, e);
  }
  const items = new Map();
  for (const e of ledger) {
    const ms = Date.parse(e.t);
    if (e.action !== 'review' || !Number.isFinite(ms)) continue;
    const p = e.project ?? '';
    const via = (e.meta?.dispatch_id ? dispatchBy.get(`${p}\0${e.meta.dispatch_id}`) : null) ?? (e.meta?.child_session ? childBy.get(`${p}\0${e.meta.child_session}`) : null) ?? null;
    const item = itemOf(e, claims, via);
    if (item) slot(items, `${p}\0${item}`, () => /** @type {{ ms: number, verdict: string | undefined, findings: Record<string, number> | null }[]} */ ([])).push({ ms, verdict: e.meta?.verdict, findings: e.meta?.findings_by_kind ?? null });
  }
  return items;
}

/** @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function reviewRounds({ bank }) {
  const days = new Map();
  for (const list of reviewsByItem(readLedgerRows(bank), claimMap(bank)).values()) {
    const verdicts = list.filter(r => r.verdict).sort((a, b) => a.ms - b.ms);
    if (!verdicts.length) continue;
    const g = slot(days, utcDay(verdicts[0].ms), () => ({ firstPass: 0, rounds: /** @type {number[]} */ ([]) }));
    if (verdicts[0].verdict === 'APPROVE') g.firstPass++;
    g.rounds.push(verdicts.length);
  }
  const out = [];
  for (const [day, g] of days) {
    const n = g.rounds.length;
    out.push({ id: 'review-first-pass-and-rounds.first-pass-approval', period: day, value: ratio(g.firstPass, n), n });
    out.push({ id: 'review-first-pass-and-rounds.rounds-median', period: day, value: median(g.rounds), n });
    out.push({ id: 'review-first-pass-and-rounds.rounds-p95', period: day, value: nearestRank(g.rounds, 0.95), n });
  }
  return out;
}

/** @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function reviewerFindings({ bank }) {
  const ledger = readLedgerRows(bank);
  const claims = claimMap(bank);
  const implementerClis = new Map();
  for (const e of ledger) {
    if (e.action !== 'dispatch' || e.role !== 'implementer') continue;
    const item = itemOf(e, claims, null);
    if (!item) continue;
    const raw = e.meta?.target_cli || e.cli || '';
    slot(implementerClis, `${e.project ?? ''}\0${item}`, () => /** @type {Set<string>} */ (new Set())).add(raw && raw !== '?' ? String(raw) : 'unknown');
  }
  const days = new Map();
  for (const [key, list] of reviewsByItem(ledger, claims)) {
    const counts = /** @type {Record<string, number>} */ ({});
    for (const r of list) {
      for (const [raw, n] of Object.entries(r.findings ?? {})) {
        if (Number.isFinite(Number(n)) && Number(n) > 0) {
          const kind = FINDING_KINDS.includes(raw) ? raw : 'other';
          counts[kind] = (counts[kind] ?? 0) + Number(n);
        }
      }
    }
    const first = Math.min(...list.map(r => r.ms));
    slot(days, utcDay(first), () => /** @type {{ clis: string[], counts: Record<string, number> }[]} */ ([])).push({ clis: [...(implementerClis.get(key) ?? ['unknown'])], counts });
  }
  const out = [];
  for (const [day, items] of days) {
    const kinds = new Map();
    const byCli = new Map();
    for (const it of items) {
      for (const [kind, c] of Object.entries(it.counts)) kinds.set(kind, (kinds.get(kind) ?? 0) + c);
      for (const cli of it.clis) {
        const g = slot(byCli, cli, () => ({ n: 0, kinds: new Map() }));
        g.n++;
        for (const [kind, c] of Object.entries(it.counts)) g.kinds.set(kind, (g.kinds.get(kind) ?? 0) + c);
      }
    }
    for (const [kind, total] of kinds) out.push({ id: `reviewer-findings-by-kind.${kind}`, period: day, value: total / items.length, n: items.length });
    for (const [cli, g] of byCli) for (const [kind, total] of g.kinds) out.push({ id: `reviewer-findings-by-kind.cli.${cli}.${kind}`, period: day, value: total / g.n, n: g.n });
  }
  return out;
}

/** @param {Row} e @returns {string | null} */
function mergedPr(e) {
  if (e.action !== 'merge') return null;
  if (e.meta?.pr != null && Number.isFinite(Number(e.meta.pr))) return String(Number(e.meta.pr));
  const detail = String(e.detail ?? '');
  return /^\s*PR\s+(\d+)\b/i.exec(detail)?.[1] ?? /\bMerge pull request #(\d+)\b/.exec(detail)?.[1] ?? /^[0-9a-f]+\s+.*\(#(\d+)\)$/.exec(detail)?.[1] ?? null;
}

/** Session cost rows once per stored key, the newest write winning. @param {string} bank */
function sessionCostRows(bank) {
  const byKey = new Map();
  for (const r of readHistoryRows(bank, 'session-cost')) byKey.set(r.key ?? `${r.platform}|${r.session}|${r.agent}`, r);
  return [...byKey.values()];
}

/** Merged PRs per ISO week of their first ledger merge row, over all projects or one. @param {string} bank @param {string} [project] @returns {Map<string, number>} */
export function ledgerMergesPerWeek(bank, project) {
  const firstMerge = new Map();
  for (const e of readLedgerRows(bank)) {
    const pr = mergedPr(e);
    const ms = Date.parse(e.t);
    if (!pr || !Number.isFinite(ms) || (project && e.project !== project)) continue;
    const key = `${e.project ?? ''}\0${pr}`;
    firstMerge.set(key, Math.min(firstMerge.get(key) ?? Infinity, ms));
  }
  const perWeek = new Map();
  for (const ms of firstMerge.values()) perWeek.set(isoWeekOf(ms), (perWeek.get(isoWeekOf(ms)) ?? 0) + 1);
  return perWeek;
}

/** Largest share by which a week's ledger merge count may differ from GitHub's before the week has no cost per PR. */
export const MERGE_COVERAGE_LIMIT = 0.05;

/** Whether a ledger merge count is within the limit of GitHub's count; a week GitHub lists no PR for is never covered. @param {number} ledger @param {number} github @param {number} [limit] */
export const mergesCovered = (ledger, github, limit = MERGE_COVERAGE_LIMIT) => github > 0 && Math.abs(ledger - github) / github <= limit;

/** Cost per merged PR per week; with `coverage`, a week whose ledger merges of `coverage.project` miss GitHub's count have no value. @param {{ bank: string }} ctx @param {{ project: string, github: Map<string, number> }} [coverage] @returns {CompareRow[]} */
export function costPerMergedPr({ bank }, coverage) {
  const mergesOf = ledgerMergesPerWeek(bank);
  const projectMergesOf = coverage ? ledgerMergesPerWeek(bank, coverage.project) : null;
  const weeks = new Map();
  for (const r of sessionCostRows(bank)) {
    const g = slot(weeks, r.week, () => ({ cost: 0, known: 0 }));
    if (r.cost !== null && r.cost !== undefined) { g.cost += r.cost; g.known++; }
  }
  return [...weeks].map(([week, g]) => {
    const merges = mergesOf.get(week) ?? 0;
    const covered = !coverage || mergesCovered(projectMergesOf?.get(week) ?? 0, coverage.github.get(week) ?? 0);
    return { id: 'cost-per-merged-pr', period: week, value: merges && g.known && covered ? g.cost / merges : null, n: merges };
  });
}
