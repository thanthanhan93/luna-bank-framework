// Collector for kind `orca-dispatch-error`: one row per failed, abandoned or unplanned-stop (stage other than process_stopped) Orca dispatch. Used by: bin/feature/audit/collectors.mjs, bin/feature/live/serve.mjs.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readActions } from '../../../entity/action-ledger.mjs';
import { isoWeek } from '../../../entity/audit-history.mjs';
import { cacheRoot, initCacheDir } from '../../../entity/cache.mjs';
import { projectList } from '../../../entity/project.mjs';
import { orcaJsonAsync } from '../../../infra/orca.mjs';

const DISPATCH_DETAIL_RE = /dispatch=(ctx_[a-z0-9]+)/;
const TERMINAL_STATES = new Set(['succeeded', 'failed', 'stopped', 'abandoned']);
const ERROR_STATES = new Set(['failed', 'abandoned', 'stopped']);
const DIRECT_STAGES = new Set(['terminal_create', 'agent_readiness', 'process_exited', 'terminal_missing']);
const CACHE_FILE = 'orca-dispatch-errors.json';
const CONCURRENCY = 8;

/** @typedef {{ state: string, stage: string, lastError: string }} CachedDispatch */

/** @param {{ state?: string, stage?: string | null, lastError?: string | null }} info @returns {'terminal_create' | 'agent_readiness' | 'process_exited' | 'terminal_missing' | 'abandoned' | 'other' | null} */
export function classifyOrcaError({ state, stage, lastError }) {
  if (stage === 'process_stopped' || /operator close|closed by operator/i.test(String(lastError ?? ''))) return null;
  if (state === 'abandoned') return 'abandoned';
  if (typeof stage === 'string' && DIRECT_STAGES.has(stage)) {
    return /** @type {'terminal_create' | 'agent_readiness' | 'process_exited' | 'terminal_missing'} */ (stage);
  }
  return 'other';
}

/** @param {string} bank @returns {Record<string, CachedDispatch>} */
export function readErrorCache(bank) {
  const f = join(cacheRoot(bank), CACHE_FILE);
  /** @type {Record<string, CachedDispatch>} */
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

/** @param {string} bank @param {Record<string, CachedDispatch>} obj */
function writeErrorCache(bank, obj) {
  initCacheDir(bank);
  const f = join(cacheRoot(bank), CACHE_FILE);
  const tmp = `${f}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(obj, null, 1) + '\n');
  renameSync(tmp, f);
}

/** @template T @param {T[]} items @param {number} limit @param {(item: T) => Promise<void>} fn */
async function mapLimit(items, limit, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      await fn(items[idx]);
    }
  });
  await Promise.all(workers);
}

/** @param {string} id */
const defaultShow = id => orcaJsonAsync(['orchestration', 'worker-show', '--dispatch', id]);

/** @param {{ bank: string, show?: (id: string) => Promise<any>, cacheOnly?: boolean }} ctx */
async function collectErrors({ bank, show = defaultShow, cacheOnly = false }) {
  /** @type {Map<string, { dispatch: string, project: string, item: string | null, cli: string, role: string, ts: string, ms: number }>} */
  const dispatches = new Map();
  for (const project of projectList(bank)) {
    for (const row of readActions({ project, bank })) {
      if (row.action !== 'dispatch') continue;
      const id = (typeof row.meta?.dispatch_id === 'string' && row.meta.dispatch_id)
        || (typeof row.detail === 'string' ? row.detail.match(DISPATCH_DETAIL_RE)?.[1] : null);
      if (!id || dispatches.has(id)) continue;
      const ms = Date.parse(row.t);
      if (!Number.isFinite(ms)) continue;
      dispatches.set(id, {
        dispatch: id,
        project,
        item: typeof row.item === 'string' && row.item && row.item !== '?' ? row.item : null,
        cli: typeof row.cli === 'string' && row.cli ? row.cli : '?',
        role: typeof row.role === 'string' && row.role ? row.role : '?',
        ts: row.t,
        ms,
      });
    }
  }

  const cache = readErrorCache(bank);
  if (!cacheOnly) {
    const uncached = [...dispatches.keys()].filter(id => !Object.hasOwn(cache, id) || !TERMINAL_STATES.has(cache[id]?.state));
    let dirty = false;
    if (uncached.length > 0) {
      await mapLimit(uncached, CONCURRENCY, async id => {
        const res = await show(id);
        if (!res || typeof res !== 'object' || !TERMINAL_STATES.has(res.state)) return;
        cache[id] = {
          state: res.state,
          stage: typeof res.stage === 'string' ? res.stage : '',
          lastError: typeof res.lastError === 'string' ? res.lastError : '',
        };
        dirty = true;
      });
      if (dirty) writeErrorCache(bank, cache);
    }
  }

  const out = [];
  for (const [id, d] of dispatches) {
    const info = Object.hasOwn(cache, id) ? cache[id] : null;
    if (!info || !ERROR_STATES.has(info.state)) continue;
    const cls = classifyOrcaError(info);
    if (!cls) continue;
    out.push({
      kind: 'orca-dispatch-error',
      week: isoWeek(new Date(d.ms)),
      dispatch: id,
      project: d.project,
      item: d.item,
      cli: d.cli,
      role: d.role,
      state: info.state,
      stage: info.stage,
      class: cls,
      error: info.lastError,
      ts: d.ts,
    });
  }
  return out;
}

export default {
  kind: 'orca-dispatch-error',
  /** @param {{ bank: string, show?: (id: string) => Promise<any>, cacheOnly?: boolean }} ctx */
  collect(ctx) { return collectErrors(ctx); },
};
