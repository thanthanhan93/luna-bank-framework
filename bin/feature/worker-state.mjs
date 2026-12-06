// Worker-state feature: joins Orca worker state to running backlog items and derives list flags. Used by: bin/feature/backlog.mjs.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { orcaJson } from '../infra/orca.mjs';
import { DATE_RE } from '../infra/time.mjs';
import { cacheRoot, initCacheDir } from '../entity/cache.mjs';
import { items as readBacklogItems, claimedBy, worktreeBranch } from '../entity/backlog.mjs';
import { readActions } from '../entity/action-ledger.mjs';

const TERMINAL_STATES = new Set(['succeeded', 'failed', 'stopped']);
const SHOW_CACHE_FILE = 'orca-worker-show.json';

/** @typedef {{ depth: number, creatorDispatchId: string | null, retryOfDispatchId: string | null, followUpOf?: string | null, dispatchedAt: string | null, completedAt: string | null }} ShowInfo */
/** @type {Map<string, ShowInfo>} */
const showMemCache = new Map();

/** @param {string} bank @returns {Record<string, ShowInfo>} */
function readShowDiskCache(bank) {
  const f = join(cacheRoot(bank), SHOW_CACHE_FILE);
  let out = {};
  try {
    const v = JSON.parse(readFileSync(f, 'utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) out = v;
  } catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    if (err?.code !== 'ENOENT') console.error(`bank: ${f}: ${err.message}`);
  }
  return out;
}

/** @param {string} bank @param {Record<string, ShowInfo>} obj */
function writeShowDiskCache(bank, obj) {
  initCacheDir(bank);
  const f = join(cacheRoot(bank), SHOW_CACHE_FILE);
  const tmp = `${f}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(obj, null, 1) + '\n');
  renameSync(tmp, f);
}

/** @param {string} [workspace] */
function stripWorkspacePrefix(workspace) {
  if (!workspace) return '';
  const idx = workspace.indexOf('::');
  return idx >= 0 ? workspace.slice(idx + 2) : workspace;
}

/** @param {string | null | undefined} ts @returns {number | null} */
function parseTimestampMs(ts) {
  if (!ts) return null;
  const s = String(ts).trim();
  const isSqliteUtc = s.length === 19 && DATE_RE.test(s.slice(0, 10)) && /^ \d{2}:\d{2}:\d{2}$/.test(s.slice(10));
  const normalized = isSqliteUtc ? `${s.replace(' ', 'T')}Z` : s;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

/** @param {string} [model] */
export function shortenModel(model = '') {
  if (!model) return '';
  return String(model)
    .replace(/^gemini-[\d.]+-/, '')
    .replace(/^claude-/, '')
    .replace(/-medium$/, '-med');
}

/**
 * @param {any} w
 * @param {ShowInfo} show
 * @param {{ role: string, cli: string, model: string, t: string } | undefined} meta
 * @param {number} nowMs
 */
function buildWorkerNode(w, show, meta, nowMs) {
  const startMs = parseTimestampMs(show.dispatchedAt) ?? parseTimestampMs(meta?.t);
  const completedMs = parseTimestampMs(show.completedAt);
  const startedAt = startMs !== null ? new Date(startMs).toISOString() : '';
  const completedAt = completedMs !== null ? new Date(completedMs).toISOString() : null;
  const runMs = startMs === null
    ? null
    : completedMs !== null
      ? Math.max(0, completedMs - startMs)
      : (!TERMINAL_STATES.has(w.state) ? Math.max(0, nowMs - startMs) : null);
  const model = meta?.model || '';
  return {
    dispatchId: w.dispatchId,
    cli: meta?.cli || '?',
    role: meta?.role || '?',
    state: w.state,
    liveness: w.liveness,
    worktree: w.worktree,
    model,
    modelShort: shortenModel(model),
    startedAt,
    completedAt,
    runMs,
    retryOfDispatchId: show.retryOfDispatchId ?? null,
    followUpOf: show.followUpOf ?? null,
    _startMs: startMs,
  };
}

/** @param {ReturnType<typeof buildWorkerNode>} lead @param {ReturnType<typeof buildWorkerNode>[]} childNodes */
function orderLeadRows(lead, childNodes) {
  const all = [lead, ...childNodes];
  const byId = new Map(all.map(n => [n.dispatchId, n]));

  /** @param {ReturnType<typeof buildWorkerNode>} n @returns {string} */
  const parentOf = n => n.retryOfDispatchId || n.followUpOf || '';

  /** @param {string} id */
  const rootOriginalOf = id => {
    let cur = byId.get(id);
    const seen = new Set([id]);
    while (cur && parentOf(cur) && byId.has(parentOf(cur)) && !seen.has(parentOf(cur))) {
      seen.add(parentOf(cur));
      cur = byId.get(parentOf(cur));
    }
    return cur && cur.dispatchId !== id ? cur.dispatchId : null;
  };

  /** @param {ReturnType<typeof buildWorkerNode>} a @param {ReturnType<typeof buildWorkerNode>} b */
  const byStart = (a, b) => {
    const am = a._startMs ?? Number.MAX_SAFE_INTEGER;
    const bm = b._startMs ?? Number.MAX_SAFE_INTEGER;
    return am - bm || a.dispatchId.localeCompare(b.dispatchId);
  };

  /** @type {Map<string, ReturnType<typeof buildWorkerNode>[]>} */
  const retriesByRoot = new Map();
  const topLevel = [];
  for (const node of all) {
    const rootId = parentOf(node) ? rootOriginalOf(node.dispatchId) : null;
    if (rootId) {
      let list = retriesByRoot.get(rootId);
      if (!list) retriesByRoot.set(rootId, list = []);
      list.push(node);
    } else {
      topLevel.push(node);
    }
  }
  topLevel.sort(byStart);

  /** @param {ReturnType<typeof buildWorkerNode>} n */
  const stripInternal = n => {
    const copy = /** @type {Omit<ReturnType<typeof buildWorkerNode>, '_startMs'> & { _startMs?: number | null }} */ ({ ...n });
    delete copy._startMs;
    return copy;
  };

  const rows = [];
  for (let i = 0; i < topLevel.length; i++) {
    const orig = topLevel[i];
    const baseNum = i + 1;
    rows.push({ ...stripInternal(orig), num: `${baseNum}.`, isRetry: false });
    const retries = (retriesByRoot.get(orig.dispatchId) || []).sort(byStart);
    for (let j = 0; j < retries.length; j++) {
      const letter = String.fromCharCode(98 + j);
      rows.push({ ...stripInternal(retries[j]), num: `${baseNum}${letter}`, isRetry: true });
    }
  }
  return rows;
}

/** @param {string} proj @param {{ bank?: string, orca?: (args: string[]) => any, items?: any[], now?: number }} [opts] */
export function workerStates(proj, { bank = BANK, orca = orcaJson, items, now = Date.now() } = {}) {
  const listRes = orca(['orchestration', 'worker-list']);
  if (!listRes || !Array.isArray(listRes.workers)) return null;

  const itemList = items ?? readBacklogItems(proj, { states: false });
  const byCheckout = new Map();
  const byOwner = new Map();
  for (const it of itemList) {
    if (it.checkout) byCheckout.set(it.checkout, it.id);
    if (it.owner) byOwner.set(it.owner, it.id);
  }

  /** @param {string} worktree */
  const resolveItemId = worktree => {
    if (!worktree) return '';
    const branch = worktreeBranch(worktree);
    if (branch) return byOwner.get(branch) || claimedBy(proj, branch, bank) || '';
    return byCheckout.get(worktree) || '';
  };

  const workers = [];
  for (const w of listRes.workers) {
    if (!w?.dispatchId) continue;
    const worktree = stripWorkspacePrefix(w.workspace);
    const itemId = resolveItemId(worktree);
    workers.push({ ...w, worktree, itemId });
  }
  if (!workers.some(w => w.itemId)) return new Map();

  /** @type {Record<string, ShowInfo> | null} */
  let diskCache = null;
  let diskDirty = false;
  /** @param {any} w */
  const fetchShow = w => {
    const terminal = TERMINAL_STATES.has(w.state);
    const memKey = `${bank}\0${w.dispatchId}`;
    if (terminal) {
      if (showMemCache.has(memKey)) return showMemCache.get(memKey);
      if (!diskCache) diskCache = readShowDiskCache(bank);
      const cached = diskCache[w.dispatchId];
      if (cached && Object.hasOwn(cached, 'dispatchedAt') && Object.hasOwn(cached, 'followUpOf')) {
        showMemCache.set(memKey, cached);
        return cached;
      }
    }
    const res = orca(['orchestration', 'worker-show', '--dispatch', w.dispatchId, '--full']);
    const d = res?.dispatch;
    if (!d) return null;
    /** @type {ShowInfo} */
    const info = {
      depth: d.depth,
      creatorDispatchId: d.creatorDispatchId ?? null,
      retryOfDispatchId: d.retryOfDispatchId ?? null,
      followUpOf: d.followUpOf ?? null,
      dispatchedAt: d.dispatchedAt ?? null,
      completedAt: d.completedAt ?? null,
    };
    if (terminal) {
      showMemCache.set(memKey, info);
      if (!diskCache) diskCache = readShowDiskCache(bank);
      diskCache[w.dispatchId] = info;
      diskDirty = true;
    }
    return info;
  };

  /** @type {Map<string, { role: string, cli: string, model: string, t: string, terminal: string }>} */
  const metaByDispatch = new Map();
  const subagentDispatches = [];
  const subagentDones = [];
  for (const row of readActions({ project: proj, bank })) {
    if (row.action === 'dispatch' && row.meta?.dispatch_id) {
      metaByDispatch.set(row.meta.dispatch_id, {
        role: row.role || '?',
        cli: String(row.meta.target_cli || row.cli || '?'),
        model: String(row.meta.model || ''),
        t: String(row.t || ''),
        terminal: String(row.meta.terminal || ''),
      });
    } else if (row.meta?.via === 'subagent') {
      if (row.action === 'dispatch') subagentDispatches.push(row);
      else if (row.action === 'unit:done') subagentDones.push(row);
    }
  }

  const out = new Map();
  const leadsById = new Map();
  const children = [];
  /** @type {Array<{ w: any, show: ShowInfo }>} */
  const depthOne = [];

  for (const w of workers) {
    const show = fetchShow(w);
    if (!show) continue;
    if (show.depth === 1) depthOne.push({ w, show });
    else if (show.depth > 1) children.push({ creatorDispatchId: show.creatorDispatchId, node: buildWorkerNode(w, show, metaByDispatch.get(w.dispatchId), now) });
  }

  if (diskDirty && diskCache) writeShowDiskCache(bank, diskCache);

  const depthOneById = new Map(depthOne.map(d => [d.w.dispatchId, d]));
  /** Root of a followUpOf chain: the first link whose parent is not a depth-1 dispatch here. @param {string} id */
  const chainRootOf = id => {
    let cur = id;
    const seen = new Set([cur]);
    for (;;) {
      const parent = depthOneById.get(cur)?.show.followUpOf;
      if (!parent || !depthOneById.has(parent) || seen.has(parent)) return cur;
      seen.add(parent);
      cur = parent;
    }
  };
  /** @type {Map<string, string>} */
  const rootByMember = new Map(depthOne.map(d => [d.w.dispatchId, chainRootOf(d.w.dispatchId)]));

  for (const { w, show } of depthOne) {
    const rootId = rootByMember.get(w.dispatchId) || w.dispatchId;
    const rootW = depthOneById.get(rootId)?.w ?? w;
    if (!rootW.itemId) continue;
    const meta = metaByDispatch.get(rootId) ?? metaByDispatch.get(w.dispatchId);
    const node = buildWorkerNode(w, show, meta, now);
    if (rootId === w.dispatchId) {
      const lead = { ...node, _children: /** @type {ReturnType<typeof buildWorkerNode>[]} */ ([]) };
      leadsById.set(w.dispatchId, lead);
      let entry = out.get(w.itemId);
      if (!entry) out.set(w.itemId, entry = { leads: [] });
      entry.leads.push(lead);
    }
  }
  for (const { w, show } of depthOne) {
    const rootId = rootByMember.get(w.dispatchId) || w.dispatchId;
    if (rootId === w.dispatchId) continue;
    const lead = leadsById.get(rootId);
    if (!lead) continue;
    const meta = metaByDispatch.get(rootId) ?? metaByDispatch.get(w.dispatchId);
    const node = buildWorkerNode(w, show, meta, now);
    node.followUpOf = rootId;
    lead._children.push(node);
  }

  for (const { creatorDispatchId, node } of children) {
    const lead = creatorDispatchId ? leadsById.get(rootByMember.get(creatorDispatchId) || creatorDispatchId) : null;
    if (lead) lead._children.push(node);
  }

  /** @type {Map<string, any>} */
  const leadByTerminal = new Map();
  for (const { w } of depthOne) {
    const rootId = rootByMember.get(w.dispatchId) || w.dispatchId;
    const lead = leadsById.get(rootId);
    if (!lead) continue;
    const meta = metaByDispatch.get(w.dispatchId);
    const term = (typeof w.terminal === 'string' && w.terminal) || meta?.terminal || '';
    if (term && !leadByTerminal.has(term)) leadByTerminal.set(term, lead);
  }

  /** @type {Array<{ disp: any, idx: number, done: any }>} */
  const subagentRuns = [];
  /** @type {Map<string, number>} */
  const runIdxByChild = new Map();
  for (let idx = 0; idx < subagentDispatches.length; idx++) {
    const disp = subagentDispatches[idx];
    const cs = disp.meta?.child_session;
    if (cs) {
      const existingIdx = runIdxByChild.get(cs);
      if (existingIdx !== undefined) {
        subagentRuns[existingIdx].disp = { ...disp, t: subagentRuns[existingIdx].disp.t || disp.t };
        continue;
      }
      runIdxByChild.set(cs, subagentRuns.length);
    }
    subagentRuns.push({ disp, idx, done: null });
  }
  for (const done of subagentDones) {
    const cs = done.meta?.child_session;
    let match;
    if (cs) {
      for (let i = subagentRuns.length - 1; i >= 0; i--) {
        const r = subagentRuns[i];
        if (!r.done && r.disp.meta?.child_session === cs) { match = r; break; }
      }
    }
    if (!match && done.actor && done.actor !== '?') {
      for (let i = subagentRuns.length - 1; i >= 0; i--) {
        const r = subagentRuns[i];
        if (!r.done && !r.disp.meta?.child_session && r.disp.cli === done.cli && r.disp.actor === done.actor) { match = r; break; }
      }
    }
    if (match) match.done = done;
  }

  for (const { disp, idx, done } of subagentRuns) {
    const actor = disp.actor && disp.actor !== '?' ? String(disp.actor) : '';
    const lead = actor ? (leadByTerminal.get(actor) || null) : null;
    if (!lead) continue;
    const startMs = parseTimestampMs(disp.t);
    const completedMs = done ? parseTimestampMs(done.t) : null;
    const leadLive = !TERMINAL_STATES.has(lead.state) && lead.liveness === 'live';
    let state;
    let liveness;
    if (done) {
      const doneStatus = String(done.meta?.status || 'stopped');
      state = doneStatus === 'failed' ? 'failed' : 'succeeded';
      liveness = 'dead';
    } else if (leadLive) {
      state = 'running';
      liveness = 'live';
    } else {
      state = 'stopped';
      liveness = 'dead';
    }
    const model = String(disp.meta?.model || '');
    const role = String(done?.role && done.role !== '?' ? done.role : (disp.role || '?'));
    const runMs = startMs === null
      ? null
      : completedMs !== null
        ? Math.max(0, completedMs - startMs)
        : (liveness === 'live' ? Math.max(0, now - startMs) : null);
    lead._children.push({
      dispatchId: `sub:${disp.meta?.child_session || idx}:${disp.t || ''}`,
      cli: String(disp.cli || '?'),
      role,
      state,
      liveness,
      worktree: lead.worktree,
      model,
      modelShort: shortenModel(model),
      startedAt: startMs !== null ? new Date(startMs).toISOString() : '',
      completedAt: completedMs !== null ? new Date(completedMs).toISOString() : null,
      runMs,
      retryOfDispatchId: null,
      followUpOf: null,
      isSubagent: true,
      _startMs: startMs,
    });
  }

  for (const entry of out.values()) {
    entry.leads = entry.leads.map((/** @type {any} */ lead) => {
      const childNodes = lead._children;
      const rows = orderLeadRows(lead, childNodes);
      const leadBase = { ...lead };
      delete leadBase._children;
      delete leadBase._startMs;
      const orderedChildren = rows.filter(r => r.dispatchId !== lead.dispatchId);
      const n = rows.filter(r => r.state !== 'failed' && r.state !== 'stopped').length;
      const m = rows.length;
      const anyLive = rows.some(r => r.liveness === 'live');
      const liveChild = orderedChildren.filter(c => c.liveness === 'live').at(-1);
      const liveMs = leadBase.liveness === 'live' ? leadBase.runMs : (liveChild?.runMs ?? null);
      const red = leadBase.state === 'stopped'
        || leadBase.state === 'failed'
        || orderedChildren.some(c => c.state === 'failed' || c.state === 'stopped')
        || !anyLive;
      return { ...leadBase, n, m, liveMs, red, rows, children: orderedChildren };
    });
  }

  return out;
}

/** @param {{ leads?: Array<{ state?: string, liveness?: string, children?: Array<{ state?: string, liveness?: string }> }> } | null | undefined} summary @param {string} status @returns {string[]} */
export function workerFlags(summary, status) {
  if (status !== 'running' || !summary) return [];
  const leads = summary.leads || [];
  const flags = [];
  if (leads.some(l => l.state === 'stopped' || l.state === 'failed')) flags.push('lead stopped');
  let deadChildren = 0;
  let anyLive = false;
  for (const l of leads) {
    if (l.liveness === 'live') anyLive = true;
    for (const c of l.children || []) {
      if (c.liveness === 'live') anyLive = true;
      if (c.state === 'failed' || c.state === 'stopped') deadChildren++;
    }
  }
  if (deadChildren > 0) flags.push(`${deadChildren} worker dead`);
  if (!anyLive) flags.push('no live worker');
  return flags;
}
