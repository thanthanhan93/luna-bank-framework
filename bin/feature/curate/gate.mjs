// Curate start gate: decides whether a background curate run may start (tools, router, file checks, one global lock). Order is fixed so a refused burst of tabs exits before any network call.
import { accessSync, constants } from 'node:fs';
import { join, delimiter } from 'node:path';
import { envMs } from '../../infra/env.mjs';
import { takeLock } from '../../infra/lock.mjs';
import { CURATE_AT, settledLogCount } from '../../entity/log-list.mjs';
import { STATES, openRuns, recentFailure, pruneRuns } from '../../entity/run-state.mjs';

export const GATE_SKIP_NOTICE = ['no-claude', 'no-key', 'no-router']; // reasons the user must see

const onPath = name => (process.env.PATH || '').split(delimiter).some(d => { try { accessSync(join(d, name), constants.X_OK); return true; } catch { return false; } });
// Any HTTP response counts as answering; a network error or the cap counts as no router.
const httpPing = async url => {
  try { await fetch(url, { signal: AbortSignal.timeout(envMs('BANK_ROUTER_PING_MS', 2000)) }); return true; } catch { return false; }
};

// {ok:true} = lock held, the caller releases it. The lock is taken last and pruneRuns runs after it, so a refused gate leaves no lock.
export async function gate({ project, cacheDir, now = Date.now(), which = onPath, env = process.env, ping = httpPing }) {
  if (!which('claude')) return { ok: false, reason: 'no-claude' };
  if (!env.NINEROUTER_KEY || !env.NINEROUTER_URL) return { ok: false, reason: 'no-key' };
  if (settledLogCount(project, now) < CURATE_AT) return { ok: false, reason: 'below-threshold' };
  const open = openRuns(cacheDir, now);
  if (open.some(r => r.state === STATES.running)) return { ok: false, reason: 'running' };
  if (open.some(r => r.state === STATES.ready)) return { ok: false, reason: 'unreviewed' };
  const failed = recentFailure(cacheDir, project, now);
  if (failed) return { ok: false, reason: 'cooldown', ...failed };
  let up = false;
  try { up = !!(await ping(env.NINEROUTER_URL)); } catch {}
  if (!up) return { ok: false, reason: 'no-router' };
  if (!takeLock(cacheDir, now)) return { ok: false, reason: 'locked' };
  pruneRuns(cacheDir, now);
  return { ok: true };
}
