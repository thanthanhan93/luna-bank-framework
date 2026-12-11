// Change impact report for a PR (gh, ledger, backlog, measures). Used by: bin/feature/audit/report.mjs.
import { BANK } from '../../infra/roots.mjs';
import { project as projectOf } from '../../infra/git.mjs';
import { prView, mergedPrs } from '../../infra/gh.mjs';
import { readHistory, isoWeek } from '../../entity/audit-history.mjs';
import { readActions } from '../../entity/action-ledger.mjs';
import { readProjectItems } from '../../entity/backlog.mjs';
import { DAY_RE, ISO_WEEK_RE, MONTH_RE } from './measure-kit.mjs';

const ID_DAY_RE = /^(.+?)\.(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?:\.(.+))?$/;
const ID_MONTH_RE = /^(.+?)\.(\d{4}-(?:0[1-9]|1[0-2]))(?:\.(.+))?$/;
const CODE_PREFIXES = ['bin/', 'adapters/', 'hooks/', 'tools/'];

/** @param {Array<string | { path?: string }> | null | undefined} files */
function classifyChangeType(files) {
  if (!Array.isArray(files)) return { value: null, reason: 'no files' };
  const paths = files.map(f => (typeof f === 'string' ? f : f?.path || '')).filter(Boolean);
  const hasPrompt = paths.some(p => p.startsWith('prompts/'));
  const hasCode = paths.some(p => CODE_PREFIXES.some(pre => p.startsWith(pre)));
  if (hasPrompt && hasCode) return { value: 'prompt+code', reason: null };
  if (hasPrompt) return { value: 'prompt', reason: null };
  if (hasCode) return { value: 'code', reason: null };
  return { value: 'other', reason: null };
}

/** @param {Array<Record<string, unknown>>} actions @param {string} branch */
function summarizeLedgerBranch(actions, branch) {
  if (!branch) return { item: null, itemReason: 'no head branch', clis: [], cliReason: 'no head branch', sessions: [], rowCount: 0 };
  const rows = actions.filter(r => r.branch === branch);
  if (!rows.length) return { item: null, itemReason: 'no ledger rows', clis: [], cliReason: 'no ledger rows', sessions: [], rowCount: 0 };
  /** @type {Map<string, number>} */
  const itemCounts = new Map();
  /** @type {Map<string, string>} */
  const latestItemAt = new Map();
  /** @type {Set<string>} */
  const clis = new Set();
  /** @type {Set<string>} */
  const sessions = new Set();
  for (const r of rows) {
    if (r.item) {
      const item = /** @type {string} */ (r.item);
      itemCounts.set(item, (itemCounts.get(item) ?? 0) + 1);
      if (!latestItemAt.has(item) || String(r.t ?? '') > /** @type {string} */ (latestItemAt.get(item))) latestItemAt.set(item, String(r.t ?? ''));
    }
    if (r.cli && r.cli !== '?') clis.add(/** @type {string} */ (r.cli));
    if (r.session && r.session !== '?') sessions.add(/** @type {string} */ (r.session));
  }
  const ranked = [...itemCounts.entries()].sort((a, b) => b[1] - a[1] || /** @type {string} */ (latestItemAt.get(b[0])).localeCompare(/** @type {string} */ (latestItemAt.get(a[0]))) || a[0].localeCompare(b[0]));
  const item = ranked[0]?.[0] ?? null;
  const cliList = [...clis].sort();
  return {
    item,
    itemReason: item ? null : 'no item in ledger rows',
    clis: cliList,
    cliReason: cliList.length ? null : 'no cli in ledger rows',
    sessions: [...sessions].sort(),
    rowCount: rows.length,
  };
}

/** @typedef {'day' | 'week' | 'month'} PeriodKind */

/** @param {string} isoDate @param {PeriodKind} kind */
const periodForDate = (isoDate, kind) => (kind === 'day' ? isoDate.slice(0, 10) : kind === 'month' ? isoDate.slice(0, 7) : isoWeek(new Date(isoDate)));

/** @param {string} period @param {string} mergedAt */
const mergePeriodFor = (period, mergedAt) => periodForDate(mergedAt, DAY_RE.test(period) ? 'day' : MONTH_RE.test(period) ? 'month' : 'week');

/** @param {string} period */
function periodStartMs(period) {
  if (DAY_RE.test(period)) return Date.parse(`${period}T00:00:00Z`);
  if (MONTH_RE.test(period)) return Date.parse(`${period}-01T00:00:00Z`);
  const [y, w] = period.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4);
  const dow = new Date(jan4).getUTCDay() || 7;
  return jan4 - (dow - 1) * 864e5 + (w - 1) * 7 * 864e5;
}

/** @typedef {{ id: string, period: string, value: number | null, n: number, unit: string, error?: string }} DatedRow */

/** @param {Record<string, unknown>} row @returns {DatedRow | null} */
function normalizeDatedRow(row) {
  if (row.error) return null;
  const p = typeof row.period === 'string' ? row.period : '';
  if (ISO_WEEK_RE.test(p) || MONTH_RE.test(p) || DAY_RE.test(p)) return /** @type {DatedRow} */ (row);
  const id = String(row.id || '');
  const m = id.match(ID_DAY_RE) ?? id.match(ID_MONTH_RE);
  if (!m) return null;
  return { .../** @type {DatedRow} */ (row), id: m[3] ? `${m[1]}.${m[3]}` : m[1], period: m[2] };
}

/** @param {string} period @param {number} now */
function isEndedPeriod(period, now) {
  const d = new Date(now);
  if (ISO_WEEK_RE.test(period)) return period < isoWeek(d);
  if (MONTH_RE.test(period)) return period < d.toISOString().slice(0, 7);
  if (DAY_RE.test(period)) return period < d.toISOString().slice(0, 10);
  return false;
}

/**
 * @param {string | null} measureId
 * @param {string | null} mergedAt
 * @param {{ bank: string, now: number, offline: boolean, runReport?: (opts: { bank?: string, now?: number, id?: string | null, all?: boolean, offline?: boolean }) => Promise<Record<string, unknown>> }} opts
 */
async function buildMeasureComparison(measureId, mergedAt, { bank, now, offline, runReport }) {
  if (!measureId) return null;
  if (!mergedAt) return { id: measureId, status: 'not merged', reason: 'not merged', series: [], periodKind: /** @type {PeriodKind} */ ('week') };
  const r = /** @type {{ error?: string, skippedMeasures: string[], results: Array<Record<string, unknown>> }} */ (await /** @type {NonNullable<typeof runReport>} */ (runReport)({ bank, now, id: measureId, all: true, offline }));
  if (r.error) return { id: measureId, status: 'error', reason: r.error, series: [], periodKind: /** @type {PeriodKind} */ ('week') };
  if (r.skippedMeasures.includes(measureId)) return { id: measureId, status: 'skipped', reason: '--offline', series: [], periodKind: /** @type {PeriodKind} */ ('week') };
  const rowErr = r.results.find(row => row.error);
  if (rowErr) return { id: measureId, status: 'error', reason: /** @type {string} */ (rowErr.error), series: [], periodKind: /** @type {PeriodKind} */ ('week') };
  const ended = /** @type {DatedRow[]} */ (r.results.map(normalizeDatedRow).filter(row => row && isEndedPeriod(row.period, now)));
  if (!ended.length) return { id: measureId, status: 'no dated series', reason: null, series: [], periodKind: /** @type {PeriodKind} */ ('week') };
  /** @type {PeriodKind} */
  const periodKind = ended.some(row => DAY_RE.test(row.period)) ? 'day' : ended.some(row => MONTH_RE.test(row.period)) ? 'month' : 'week';

  /** @type {Map<string, DatedRow[]>} */
  const byId = new Map();
  for (const row of ended) byId.set(row.id, [...(byId.get(row.id) ?? []), row]);
  const series = [...byId.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([id, rows]) => {
    /** @type {PeriodKind} */
    const rowKind = rows.some(row => DAY_RE.test(row.period)) ? 'day' : rows.some(row => ISO_WEEK_RE.test(row.period)) ? 'week' : 'month';
    const mp = periodForDate(mergedAt, rowKind);
    const sorted = [...rows].sort((a, b) => periodStartMs(a.period) - periodStartMs(b.period));
    return {
      id,
      mergePeriod: mp,
      before: sorted.filter(x => x.period < mergePeriodFor(x.period, mergedAt)),
      during: sorted.filter(x => x.period === mergePeriodFor(x.period, mergedAt)),
      after: sorted.filter(x => x.period > mergePeriodFor(x.period, mergedAt)),
    };
  });
  return { id: measureId, status: 'ok', reason: null, series, periodKind };
}

/** @param {string[]} sessions @param {Array<Record<string, unknown>>} historyRows */
function computeSessionCosts(sessions, historyRows) {
  if (!sessions.length) return { status: 'missing', reason: 'no session ids in ledger', platforms: {}, missing: [] };
  /** @type {Map<string, Array<Record<string, unknown>>>} */
  const bySession = new Map();
  /** @param {unknown} k @param {Record<string, unknown>} row */
  const addIdx = (k, row) => { if (k) { const key = /** @type {string} */ (k); bySession.set(key, [...(bySession.get(key) ?? []), row]); } };
  for (const row of historyRows) {
    if (row.kind !== 'session-cost') continue;
    addIdx(row.session, row);
    if (row.parent) addIdx(row.parent, row);
  }
  /** @type {Record<string, { cost: number | null, unknown: boolean, estimated: boolean }>} */
  const platforms = {};
  /** @type {string[]} */
  const missing = [];
  const seenKeys = new Set();
  for (const id of sessions) {
    const rows = bySession.get(id) ?? [];
    if (!rows.length) { missing.push(id); continue; }
    for (const r of rows) {
      const k = r.key ?? `${r.platform}|${r.session}|${r.agent ?? ''}`;
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      const pf = /** @type {string} */ (r.platform);
      const cur = platforms[pf] ?? { cost: 0, unknown: false, estimated: pf === 'agy' };
      if (r.cost === null) cur.unknown = true;
      else if (!cur.unknown) cur.cost = Number((/** @type {number} */ (cur.cost) + /** @type {number} */ (r.cost)).toFixed(6));
      platforms[pf] = cur;
    }
  }
  for (const cur of Object.values(platforms)) if (cur.unknown) cur.cost = null;
  missing.sort();
  return { status: Object.keys(platforms).length ? 'ok' : 'missing', reason: Object.keys(platforms).length ? null : 'no history rows for sessions', platforms, missing };
}

/** @param {{ number: number, state: string } | null} pr @param {string | null} mergedAt @param {PeriodKind} periodKind @param {string} cwd @param {{ mergedPrs: typeof mergedPrs }} gh */
function findSamePeriodPrs(pr, mergedAt, periodKind, cwd, gh) {
  if (!pr) return { status: 'missing', reason: 'no PR', prs: [] };
  if (pr.state !== 'MERGED' || !mergedAt) return { status: 'missing', reason: 'not merged', prs: [] };
  const all = gh.mergedPrs(cwd, ['number', 'title', 'mergedAt']);
  if (!all) return { status: 'missing', reason: 'merged PRs unavailable', prs: [] };
  const targetPeriod = periodForDate(mergedAt, periodKind);
  const same = all
    .filter(p => p && p.number !== pr.number && p.mergedAt && periodForDate(p.mergedAt, periodKind) === targetPeriod)
    .sort((a, b) => String(a.mergedAt).localeCompare(String(b.mergedAt)) || a.number - b.number)
    .map(p => ({ number: p.number, title: p.title, mergedDate: String(p.mergedAt).slice(0, 10) }));
  return { status: 'ok', reason: null, prs: same };
}

/** @param {Array<{ id: string, kind?: string | null, cause?: string | null }>} items @param {number} prNumber @param {string} proj */
function findCitingFixItems(items, prNumber, proj) {
  if (!proj) return { status: 'missing', reason: 'no project', items: [] };
  const re = new RegExp(`\\bPR\\s+#?${prNumber}\\b`, 'i');
  const ids = items.filter(x => x.kind === 'fix' && x.cause && re.test(x.cause)).map(x => x.id).sort();
  return { status: 'ok', reason: null, items: ids };
}

/** @param {{ pr?: number | string, bank?: string, cwd?: string, project?: string, now?: number, offline?: boolean, gh?: { prView: typeof prView, mergedPrs: typeof mergedPrs }, runReport?: (opts: { bank?: string, now?: number, id?: string | null, all?: boolean, offline?: boolean }) => Promise<Record<string, unknown>> }} [opts] */
export async function prImpact({ pr: prNumber, bank = BANK, cwd = process.cwd(), project: projOpt = '', now = Date.now(), offline = false, gh = { prView, mergedPrs }, runReport } = {}) {
  const n = Number(prNumber);
  const pr = gh.prView(cwd, n, ['number', 'title', 'headRefName', 'mergedAt', 'state', 'files']);
  const proj = projOpt || projectOf(cwd);
  const items = proj ? readProjectItems(proj, bank) : [];
  const citing = findCitingFixItems(items, n, proj);

  if (!pr) {
    return {
      pr: null,
      prReason: `PR #${n} not found`,
      mergeDate: null,
      mergeDateReason: 'no PR',
      item: null,
      itemReason: 'no PR',
      cli: [],
      cliReason: 'no PR',
      sessions: null,
      sessionsReason: 'no PR',
      itemKind: null,
      itemKindReason: 'no PR',
      changeType: null,
      changeTypeReason: 'no PR',
      targetMeasure: { id: null, status: 'missing', reason: 'no PR', series: [], periodKind: /** @type {PeriodKind} */ ('week') },
      sessionCost: { status: 'missing', reason: 'no PR', platforms: {}, missing: [] },
      samePeriodPrs: { status: 'missing', reason: 'no PR', prs: [] },
      fixItemsCitingPr: citing.items,
      fixItemsReason: citing.reason,
    };
  }

  const merged = pr.state === 'MERGED' && Boolean(pr.mergedAt);
  const mergeDate = merged ? String(pr.mergedAt).slice(0, 10) : null;
  const mergeDateReason = merged ? null : 'not merged';
  const actions = proj ? readActions(/** @type {Parameters<typeof readActions>[0]} */ (/** @type {unknown} */ ({ project: proj, bank }))) : [];
  const ledger = proj ? summarizeLedgerBranch(actions, pr.headRefName) : { item: null, itemReason: 'no project', clis: [], cliReason: 'no project', sessions: [], rowCount: 0 };
  const itemRecord = ledger.item ? items.find(x => x.id === ledger.item) ?? null : null;

  const itemKind = itemRecord ? (itemRecord.kind || null) : null;
  const itemKindReason = !ledger.item ? ledger.itemReason : !itemRecord ? 'item file not found' : itemRecord.kind ? null : 'no kind';
  const measureId = itemRecord?.measure || null;
  const measureMissingReason = !ledger.item ? ledger.itemReason : !itemRecord ? 'item file not found' : 'item has no Measure:';
  const targetMeasure = /** @type {NonNullable<Awaited<ReturnType<typeof buildMeasureComparison>>>} */ (measureId
    ? await buildMeasureComparison(measureId, merged ? pr.mergedAt : null, { bank, now, offline, runReport })
    : { id: null, status: 'missing', reason: measureMissingReason, series: [], periodKind: /** @type {PeriodKind} */ ('week') });

  const change = classifyChangeType(pr.files);
  const sessionCost = computeSessionCosts(ledger.sessions, readHistory(bank));
  const samePeriodPrs = findSamePeriodPrs(pr, merged ? pr.mergedAt : null, targetMeasure.periodKind, cwd, gh);

  return {
    pr: { number: pr.number, title: pr.title, headRefName: pr.headRefName, mergedAt: pr.mergedAt ?? null, mergeDate, state: pr.state },
    prReason: null,
    mergeDate,
    mergeDateReason,
    item: ledger.item,
    itemReason: ledger.itemReason,
    cli: ledger.clis,
    cliReason: ledger.cliReason,
    sessions: ledger.sessions.length,
    sessionsReason: null,
    itemKind,
    itemKindReason,
    changeType: change.value,
    changeTypeReason: change.reason,
    targetMeasure,
    sessionCost,
    samePeriodPrs,
    fixItemsCitingPr: citing.items,
    fixItemsReason: citing.reason,
  };
}

/** @param {{ period: string, value: number | null, n: number, unit: string }} r */
const fmtRow = r => `${r.period} ${r.value === null ? 'null' : r.value} n=${r.n} ${r.unit}`;

/** @param {Awaited<ReturnType<typeof prImpact>>} d */
export function formatPrImpact(d) {
  /** @type {string[]} */
  const lines = [];
  lines.push(d.pr ? `pr: #${d.pr.number} ${d.pr.title} (head: ${d.pr.headRefName})` : `pr: missing (${d.prReason})`);
  lines.push(d.mergeDate ? `merge date: ${d.mergeDate}` : `merge date: missing (${d.mergeDateReason})`);
  lines.push(d.item ? `item: ${d.item}` : `item: missing (${d.itemReason})`);
  lines.push(d.cli.length ? `cli: ${d.cli.join(', ')}` : `cli: missing (${d.cliReason})`);
  lines.push(d.sessions !== null ? `sessions: ${d.sessions}` : `sessions: missing (${d.sessionsReason})`);
  lines.push(d.itemKind ? `item kind: ${d.itemKind}` : `item kind: missing (${d.itemKindReason})`);
  lines.push(d.changeType ? `change type: ${d.changeType}` : `change type: missing (${d.changeTypeReason})`);

  const tm = d.targetMeasure;
  if (!tm.id) lines.push(`target measure: missing (${tm.reason})`);
  else {
    lines.push(`target measure: ${tm.id}`);
    if (tm.status === 'error') lines.push(`  error: ${tm.reason}`);
    else if (tm.status === 'not merged') lines.push('  missing (not merged)');
    else if (tm.status === 'skipped') lines.push(`  skipped (${tm.reason})`);
    else if (tm.status === 'no dated series') lines.push('  no dated series');
    else if (tm.status === 'ok') {
      for (const s of tm.series) {
        lines.push(`  series: ${s.id}`);
        lines.push(`    before: (${s.before.length} ended) ${s.before.length ? s.before.map(fmtRow).join('; ') : 'none'}`);
        lines.push(`    merge period (excluded): ${s.mergePeriod}`);
        lines.push(`    after: (${s.after.length} ended) ${s.after.length ? s.after.map(fmtRow).join('; ') : 'none'}`);
      }
    }
  }

  const sc = d.sessionCost;
  const pfParts = Object.entries(sc.platforms).sort((a, b) => a[0].localeCompare(b[0])).map(([pf, v]) => {
    const val = v.unknown ? 'unknown' : `${v.cost} usd`;
    return `${pf}: ${val}${v.estimated ? ' (estimated)' : ''}`;
  });
  if (!pfParts.length) lines.push(`session cost: missing (${sc.missing.length ? sc.missing.join(', ') : sc.reason})`);
  else lines.push(`session cost: ${pfParts.join(', ')}${sc.missing.length ? `; missing: ${sc.missing.join(', ')}` : ''}`);

  const sp = d.samePeriodPrs;
  if (sp.status === 'missing') lines.push(`same-period PRs: missing (${sp.reason})`);
  else lines.push(`same-period PRs: ${sp.prs.length ? sp.prs.map(p => `#${p.number} ${p.title} (${p.mergedDate})`).join('; ') : 'none'}`);

  lines.push(d.fixItemsReason ? `fix items citing this PR: missing (${d.fixItemsReason})` : `fix items citing this PR: ${d.fixItemsCitingPr.length ? d.fixItemsCitingPr.join(', ') : 'none'}`);
  return lines;
}
