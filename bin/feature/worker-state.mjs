// Worker-state feature: joins Orca worker state to running backlog items and derives list flags. Used by: bin/feature/backlog.mjs.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { orcaJson } from '../infra/orca.mjs';
import { cacheRoot, initCacheDir } from '../entity/cache.mjs';
import { items as readBacklogItems, claimedBy, worktreeBranch } from '../entity/backlog.mjs';
import { readActions } from '../entity/action-ledger.mjs';

const TERMINAL_STATES = new Set(['succeeded', 'failed', 'stopped']);
const SHOW_CACHE_FILE = 'orca-worker-show.json';
/** @type {Map<string, { depth: number, creatorDispatchId: string | null }>} */
const showMemCache = new Map();

/** @param {string} bank @returns {Record<string, { depth: number, creatorDispatchId: string | null }>} */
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

/** @param {string} bank @param {Record<string, { depth: number, creatorDispatchId: string | null }>} obj */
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

/** @param {string} proj @param {{ bank?: string, orca?: (args: string[]) => any, items?: any[] }} [opts] */
export function workerStates(proj, { bank = BANK, orca = orcaJson, items } = {}) {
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

  /** @type {Record<string, { depth: number, creatorDispatchId: string | null }> | null} */
  let diskCache = null;
  let diskDirty = false;
  /** @param {any} w */
  const fetchShow = w => {
    const terminal = TERMINAL_STATES.has(w.state);
    const memKey = `${bank}\0${w.dispatchId}`;
    if (terminal) {
      if (showMemCache.has(memKey)) return showMemCache.get(memKey);
      if (!diskCache) diskCache = readShowDiskCache(bank);
      if (diskCache[w.dispatchId]) {
        showMemCache.set(memKey, diskCache[w.dispatchId]);
        return diskCache[w.dispatchId];
      }
    }
    const res = orca(['orchestration', 'worker-show', '--dispatch', w.dispatchId, '--full']);
    const d = res?.dispatch;
    if (!d) return null;
    const info = { depth: d.depth, creatorDispatchId: d.creatorDispatchId ?? null };
    if (terminal) {
      showMemCache.set(memKey, info);
      if (!diskCache) diskCache = readShowDiskCache(bank);
      diskCache[w.dispatchId] = info;
      diskDirty = true;
    }
    return info;
  };

  const roleByDispatch = new Map();
  for (const row of readActions({ project: proj, bank })) {
    if (row.action === 'dispatch' && row.meta?.dispatch_id) {
      roleByDispatch.set(row.meta.dispatch_id, row.role || '?');
    }
  }

  const out = new Map();
  const leadsById = new Map();
  const children = [];

  for (const w of workers) {
    const show = fetchShow(w);
    if (!show) continue;
    const role = roleByDispatch.get(w.dispatchId) || '?';
    if (show.depth === 1) {
      if (!w.itemId) continue;
      const lead = { dispatchId: w.dispatchId, role, state: w.state, liveness: w.liveness, worktree: w.worktree, children: [] };
      leadsById.set(w.dispatchId, lead);
      let entry = out.get(w.itemId);
      if (!entry) out.set(w.itemId, entry = { leads: [] });
      entry.leads.push(lead);
    } else if (show.depth > 1) {
      children.push({
        creatorDispatchId: show.creatorDispatchId,
        node: { dispatchId: w.dispatchId, role, state: w.state, liveness: w.liveness, worktree: w.worktree },
      });
    }
  }

  if (diskDirty && diskCache) writeShowDiskCache(bank, diskCache);

  for (const { creatorDispatchId, node } of children) {
    const lead = creatorDispatchId ? leadsById.get(creatorDispatchId) : null;
    if (lead) lead.children.push(node);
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
