// Server-side reader for Live Rules dashboard data from guard signals and review ledger events. Used by: bin/feature/live/serve.mjs.
import { readGuards } from '../../entity/guard.mjs';
import { readSignals } from '../../entity/guard-signal.mjs';
import { readActions, FINDING_KINDS } from '../../entity/action-ledger.mjs';
import { projectList } from '../../entity/project.mjs';
import { DAY_MS } from '../../infra/config.mjs';
import { BANK } from '../../infra/roots.mjs';
import { today } from '../../infra/time.mjs';
import { readGraphifyUse, rulesWindowBounds } from './live-graphify-use.mjs';

export { rulesWindowBounds };

const VALID_FINDING_KINDS = new Set(/** @type {readonly string[]} */ (FINDING_KINDS));

/**
 * @param {{
 *   bank?: string,
 *   win?: string,
 *   now?: number,
 * }} [opts]
 */
export function readLiveRules({
  bank = BANK,
  win = 'today',
  now = Date.now(),
} = {}) {
  const normWin = win === '7d' || win === '2w' || win === '1m' ? win : 'today';
  const { curStart, prevStart } = rulesWindowBounds(normWin, now);

  let guards = /** @type {ReturnType<typeof readGuards>} */ ([]);
  try { guards = readGuards(bank); } catch {}
  let signals = /** @type {ReturnType<typeof readSignals>} */ ([]);
  /**
   * One local day of slack for the local-date boundary: a signal file dated before the
   * previous window's start holds no row the loop keeps.
   */
  const signalsSinceDate = today(new Date(prevStart - DAY_MS));
  try { signals = readSignals(bank, { sinceDate: signalsSinceDate }); } catch {}

  /** @type {Map<string, { id: string, scope: string, defaultEffect: string, runs: number, fires: number, block: number, inject: number, errors: number, prevFires: number, prevBlock: number, prevInject: number, prevErrors: number }>} */
  const guardMap = new Map();
  for (const g of guards) {
    if (!guardMap.has(g.id)) {
      guardMap.set(g.id, {
        id: g.id,
        scope: g.scope,
        defaultEffect: String(g.fm?.effect || ''),
        runs: 0,
        fires: 0,
        block: 0,
        inject: 0,
        errors: 0,
        prevFires: 0,
        prevBlock: 0,
        prevInject: 0,
        prevErrors: 0,
      });
    }
  }

  let curGuardErrors = 0;
  let prevGuardErrors = 0;
  for (const r of signals) {
    const ms = Date.parse(r.ts);
    if (!Number.isFinite(ms) || ms < prevStart || ms > now) continue;
    const isCur = ms >= curStart;
    if (!r.guard || r.guard === '-') continue;
    if (r.kind === 'error') {
      if (isCur) curGuardErrors++;
      else prevGuardErrors++;
    }
    let entry = guardMap.get(r.guard);
    if (!entry) {
      entry = {
        id: r.guard,
        scope: r.project || 'global',
        defaultEffect: '',
        runs: 0,
        fires: 0,
        block: 0,
        inject: 0,
        errors: 0,
        prevFires: 0,
        prevBlock: 0,
        prevInject: 0,
        prevErrors: 0,
      };
      guardMap.set(r.guard, entry);
    }
    const eff = r.effect === 'block' || r.effect === 'inject'
      ? r.effect
      : (entry.defaultEffect === 'block' || entry.defaultEffect === 'inject' ? entry.defaultEffect : 'inject');
    if (isCur) {
      if (r.kind === 'run') entry.runs++;
      else if (r.kind === 'fire') {
        entry.fires++;
        if (eff === 'block') entry.block++;
        else entry.inject++;
      } else if (r.kind === 'error') {
        entry.errors++;
      }
    } else if (r.kind === 'fire') {
      entry.prevFires++;
      if (eff === 'block') entry.prevBlock++;
      else entry.prevInject++;
    } else if (r.kind === 'error') {
      entry.prevErrors++;
    }
  }

  const guardRows = [...guardMap.values()].map((g) => ({
    id: g.id,
    scope: g.scope,
    effect: g.defaultEffect,
    runs: g.runs,
    fires: g.fires,
    block: g.block,
    inject: g.inject,
    errors: g.errors,
  }));
  const prevGuardSummary = {
    blocks: [...guardMap.values()].reduce((a, g) => a + g.prevBlock, 0),
    injects: [...guardMap.values()].reduce((a, g) => a + g.prevInject, 0),
    errors: prevGuardErrors,
    neverFiring: [...guardMap.values()].filter((g) => g.prevFires === 0).length,
  };

  /** @type {Record<string, number>} */
  const findingsByKind = {};
  let curFindingsTotal = 0;
  let curReviewCount = 0;
  let prevFindingsTotal = 0;
  let prevReviewCount = 0;

  for (const p of projectList(bank)) {
    const rows = readActions({ project: p, since: '62d', bank, now: new Date(now) });
    for (const r of rows) {
      if (r.action !== 'review') continue;
      const ms = Date.parse(r.t);
      if (!Number.isFinite(ms) || ms < prevStart || ms > now) continue;
      const fbk = r.meta?.findings_by_kind;
      const isCur = ms >= curStart;
      if (isCur) curReviewCount++;
      else prevReviewCount++;
      if (!fbk || typeof fbk !== 'object') continue;
      for (const [rawKind, rawN] of Object.entries(fbk)) {
        const count = Number(rawN);
        if (!Number.isFinite(count) || count <= 0) continue;
        const kind = VALID_FINDING_KINDS.has(rawKind) ? rawKind : 'other';
        if (isCur) {
          curFindingsTotal += count;
          findingsByKind[kind] = (findingsByKind[kind] ?? 0) + count;
        } else {
          prevFindingsTotal += count;
        }
      }
    }
  }

  let graphify = null;
  try {
    graphify = readGraphifyUse({ bank, win: normWin, now });
  } catch (err) {
    console.error(`live-rules: graphify-use failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    win: normWin,
    now,
    graphify,
    guards: {
      rows: guardRows,
      errors: curGuardErrors,
      prev: prevGuardSummary,
    },
    findings: {
      total: curFindingsTotal,
      reviews: curReviewCount,
      prevTotal: prevFindingsTotal,
      prevReviews: prevReviewCount,
      byKind: findingsByKind,
    },
  };
}
