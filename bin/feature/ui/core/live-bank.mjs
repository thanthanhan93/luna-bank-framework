// Pure shaper for Live Bank screen: bank sync, leftover cleanup items, session-start context, and log stubs by CLI. Used by: bin/feature/ui/views/live-bank.mjs.
import { scopeRow } from './dashboard.mjs';
import { CLIS } from './charts.mjs';

/** @typedef {import('./dashboard.mjs').CheckData} CheckData */
/** @typedef {{ sha: string, at: string, msg: string }} BankCommit */
/** @typedef {{ path: string, status: string }} DirtyFile */
/** @typedef {{ project: string, kind: string, name: string, detail: string, tone: 'act' | 'watch' }} LeftoverItem */
/**
 * @typedef {{
 *   win: string,
 *   now: number,
 *   sync: {
 *     ahead: number | null,
 *     hasUpstream: boolean,
 *     dirty: number,
 *     commits: BankCommit[],
 *     pushed: BankCommit[],
 *     dirtyFiles: DirtyFile[],
 *   },
 *   leftovers: LeftoverItem[],
 *   stubs: {
 *     byCli: Record<string, number>,
 *     endedByCli?: Record<string, number>,
 *     coveredByCli?: Record<string, number>,
 *     unknown: number,
 *     unknownEnded?: number,
 *     unknownCovered?: number,
 *     logsTotal: number,
 *     stubsTotal: number,
 *     endedTotal?: number,
 *     coveredTotal?: number,
 *   },
 * }} LiveBankPayload
 */

/**
 * @param {string} iso
 * @param {number} now
 */
export function ageShort(iso, now) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const mins = Math.max(0, Math.round((now - ms) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  if (h < 24) {
    const rem = mins % 60;
    return rem ? `${h}h ${rem}m` : `${h}h`;
  }
  return `${Math.round(h / 24)}d`;
}

/**
 * @param {CheckData | null | undefined} checkData
 * @param {string} pjv
 */
function pickContextSize(checkData, pjv) {
  const sizes = Array.isArray(checkData?.sizes) ? checkData.sizes : [];
  if (!sizes.length) return null;
  if (pjv) {
    const row = scopeRow(/** @type {CheckData} */ (checkData), pjv);
    if (row) return row;
  }
  return [...sizes].sort((a, b) => b.session - a.session)[0];
}

/**
 * @param {{
 *   apiData?: LiveBankPayload | null,
 *   checkData?: CheckData | null,
 *   stateDirty?: number,
 *   stateAhead?: number | null,
 *   pjv?: string,
 * }} [input]
 */
export function shapeLiveBank({
  apiData = null,
  checkData = null,
  stateDirty = 0,
  stateAhead = null,
  pjv = '',
} = {}) {
  const sync = apiData?.sync || {
    ahead: stateAhead,
    hasUpstream: stateAhead != null,
    dirty: stateDirty,
    commits: [],
    pushed: [],
    dirtyFiles: [],
  };

  const ahead = sync.ahead;
  const dirty = sync.dirty;
  const commits = Array.isArray(sync.commits) ? sync.commits : [];
  const pushed = Array.isArray(sync.pushed) ? sync.pushed : [];
  const dirtyFiles = Array.isArray(sync.dirtyFiles) ? sync.dirtyFiles : [];

  const allLeftovers = Array.isArray(apiData?.leftovers) ? apiData.leftovers : [];
  const leftovers = (pjv ? allLeftovers.filter((l) => l.project === pjv) : allLeftovers)
    .slice()
    .sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'act' ? -1 : 1));

  const ctx = pickContextSize(checkData, pjv);
  const ctxChars = ctx ? ctx.session : null;
  const ctxScope = ctx ? ctx.scope : '';
  const ctxLimit = checkData?.limit ?? 0;
  const ctxOver = ctxChars != null && ctxChars > ctxLimit;

  const stubsByCli = apiData?.stubs?.byCli || {};
  const endedByCli = apiData?.stubs?.endedByCli || {};
  const coveredByCli = apiData?.stubs?.coveredByCli || {};
  const cliRows = CLIS.map((cli) => {
    const stubs = Number(stubsByCli[cli] || 0);
    const ended = Number(endedByCli[cli] || 0);
    const covered = Number(coveredByCli[cli] || 0);
    const pct = ended > 0 ? covered / ended : null;
    return { cli, stubs, ended, covered, pct };
  });
  const stubsTotal = Number(apiData?.stubs?.stubsTotal ?? cliRows.reduce((s, r) => s + r.stubs, 0));
  const logsTotal = Number(apiData?.stubs?.logsTotal ?? 0);
  const unknownStubs = Number(apiData?.stubs?.unknown ?? 0);
  const unknownEnded = Number(apiData?.stubs?.unknownEnded ?? 0);
  const unknownCovered = Number(apiData?.stubs?.unknownCovered ?? 0);
  const unknownPct = unknownEnded > 0 ? unknownCovered / unknownEnded : null;
  const endedTotal = Number(apiData?.stubs?.endedTotal ?? (cliRows.reduce((s, r) => s + r.ended, 0) + unknownEnded));
  const coveredTotal = Number(apiData?.stubs?.coveredTotal ?? (cliRows.reduce((s, r) => s + r.covered, 0) + unknownCovered));
  const openTotal = Math.max(0, stubsTotal - endedTotal);
  const pct = endedTotal > 0 ? coveredTotal / endedTotal : null;

  const kindCounts = /** @type {Record<string, number>} */ ({});
  for (const l of leftovers) kindCounts[l.kind] = (kindCounts[l.kind] || 0) + 1;
  const leftoverSub = Object.entries(kindCounts).map(([k, n]) => `${n} ${k}`).join(', ') || 'clean';

  const parts = [];
  if (ahead != null && ahead > 0) parts.push(`${ahead} commit${ahead === 1 ? '' : 's'} not pushed`);
  else if (ahead === 0) parts.push('bank pushed');
  if (dirty > 0) parts.push(`${dirty} dirty file${dirty === 1 ? '' : 's'}`);
  if (leftovers.length > 0) parts.push(`${leftovers.length} leftover${leftovers.length === 1 ? '' : 's'} to tidy`);
  else if (apiData) parts.push('no leftovers');
  if (ctxChars != null) parts.push(`context ${(ctxChars / 1000).toFixed(1)}k (${ctxScope})`);
  const say = parts.length ? `${parts.join(', ')}.` : 'Reading bank state…';

  return {
    sync: { ahead, hasUpstream: sync.hasUpstream, dirty, commits, pushed, dirtyFiles },
    leftovers,
    leftoverSub,
    ctx: { chars: ctxChars, scope: ctxScope, over: ctxOver, limit: ctxLimit },
    stubs: { cliRows, stubsTotal, logsTotal, unknown: unknownStubs, unknownEnded, unknownCovered, unknownPct, endedTotal, coveredTotal, openTotal, pct },
    say,
  };
}
