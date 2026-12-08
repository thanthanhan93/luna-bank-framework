// Account quota source: reads agy quota via `orca account list --json` and Claude/Codex quota via 9Router. Used by: bin/feature/live/serve.mjs.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cfg } from '../infra/config.mjs';

const ROUTER_ORIGIN = 'http://127.0.0.1:20128';
const AGY_SESSION_MINUTES = 300;
const AGY_WEEKLY_MINUTES = 10080;

const defaultExec = (cmd, args, opts) => new Promise((ok, no) => {
  execFile(cmd, args, opts, (err, stdout) => (err ? no(err) : ok(String(stdout))));
});

const defaultReadFile = path => readFileSync(path, 'utf8');

function pickAgyBucket(usage, windowMinutes) {
  if (!Array.isArray(usage?.buckets)) return null;
  let best = null;
  for (const b of usage.buckets) {
    if (b?.windowMinutes !== windowMinutes || !Number.isFinite(b.usedPercent)) continue;
    if (!best || b.usedPercent > best.usedPercent) best = b;
  }
  return best ? { usedPercent: best.usedPercent, resetsAt: bResetsAt(best) } : null;
}

const bResetsAt = b => (b?.resetsAt ?? null);

function toAgySlot(slot, usage, windowMinutes) {
  if (slot && Number.isFinite(slot.usedPercent)) {
    return { usedPercent: slot.usedPercent, resetsAt: bResetsAt(slot) };
  }
  return pickAgyBucket(usage, windowMinutes);
}

/**
 * Reads antigravity account quotas from `orca account list --json`.
 * @param {{ exec?: (cmd: string, args: string[], opts: { timeout: number }) => Promise<string>, timeoutMs?: number }} [deps]
 */
export async function readAgyQuota(deps = {}) {
  const exec = deps.exec ?? defaultExec;
  const timeoutMs = deps.timeoutMs ?? cfg('timeouts.quota_ms');
  let raw;
  try {
    raw = await exec('orca', ['account', 'list', '--json'], { timeout: timeoutMs });
  } catch {
    return { rows: [], error: 'orca unavailable' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { rows: [], error: 'orca bad json' };
  }
  const accounts = parsed?.result?.antigravity?.accounts;
  if (!Array.isArray(accounts)) return { rows: [], error: 'orca bad shape' };

  const activeAccountId = parsed?.result?.antigravity?.activeAccountId;
  const rows = accounts.map(acc => {
    const rawId = typeof acc?.id === 'string' ? acc.id : (acc?.id != null ? String(acc.id) : '');
    const id = rawId.slice(0, 8);
    const active = Boolean(activeAccountId && rawId && rawId === String(activeAccountId));
    const name = String(acc?.email || acc?.id || 'unknown');
    const usage = acc?.usage;
    if (!usage || typeof usage !== 'object') {
      return { cli: 'agy', id, active, name, session: null, weekly: null, error: 'no usage data' };
    }
    const row = {
      cli: 'agy',
      id,
      active,
      name,
      session: toAgySlot(usage.session, usage, AGY_SESSION_MINUTES),
      weekly: toAgySlot(usage.weekly, usage, AGY_WEEKLY_MINUTES),
    };
    if (typeof usage.error === 'string' && usage.error) row.error = usage.error;
    return row;
  });
  return { rows };
}

function readRouterToken(routerDir, readFile) {
  try {
    const machineId = readFile(join(routerDir, 'machine-id')).trim();
    const cliSecret = readFile(join(routerDir, 'auth', 'cli-secret')).trim();
    if (!machineId || !cliSecret) return null;
    return createHash('sha256').update(machineId + '9r-cli-auth' + cliSecret).digest('hex').substring(0, 16);
  } catch {
    return null;
  }
}

async function readActiveRouterConnections(routerDir) {
  const dbPath = join(routerDir, 'db', 'data.sqlite');
  if (!existsSync(dbPath)) return null;
  let db;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    db = new DatabaseSync(dbPath, { readOnly: true });
    return db.prepare("SELECT id, provider, name, email FROM providerConnections WHERE isActive = 1 AND provider IN ('claude', 'codex')").all();
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch {}
  }
}

function parseRouterSlot(q) {
  if (!q || typeof q !== 'object') return null;
  if (q.unlimited === true) return { usedPercent: 0, resetsAt: q.resetAt ?? null };
  const total = Number.isFinite(q.total) && q.total > 0
    ? q.total
    : (Number.isFinite(q.used) && Number.isFinite(q.remaining) && q.used + q.remaining > 0 ? q.used + q.remaining : 0);
  let usedPercent = null;
  if (Number.isFinite(q.used) && total > 0) usedPercent = Math.round((q.used / total) * 100);
  else if (Number.isFinite(q.remainingPercentage)) usedPercent = Math.round(100 - q.remainingPercentage);
  if (usedPercent === null) return null;
  return { usedPercent, resetsAt: q.resetAt ?? null };
}

function mapRouterQuotas(provider, quotas) {
  if (!quotas || typeof quotas !== 'object') return null;
  if (provider === 'claude') {
    return {
      session: parseRouterSlot(quotas['session (5h)'] ?? quotas.session),
      weekly: parseRouterSlot(quotas['weekly (7d)'] ?? quotas.weekly),
    };
  }
  return {
    session: parseRouterSlot(quotas.session),
    weekly: parseRouterSlot(quotas.weekly),
  };
}

/**
 * Reads active Claude and Codex account quotas from 9Router.
 * @param {{ routerDir?: string, readFile?: (p: string) => string, fetch?: typeof globalThis.fetch, timeoutMs?: number }} [deps]
 */
export async function readRouterQuota(deps = {}) {
  const routerDir = deps.routerDir ?? join(homedir(), '.9router');
  const readFile = deps.readFile ?? defaultReadFile;
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const timeoutMs = deps.timeoutMs ?? cfg('timeouts.quota_ms');

  const conns = await readActiveRouterConnections(routerDir);
  if (conns === null) return { rows: [], error: '9router unreadable' };
  if (conns.length === 0) return { rows: [] };

  const token = readRouterToken(routerDir, readFile);
  if (!token) {
    return {
      rows: conns.map(c => ({
        cli: String(c.provider),
        name: String(c.name || c.email || c.id),
        session: null,
        weekly: null,
        error: '9router unreadable',
      })),
      error: '9router unreadable',
    };
  }

  const rows = await Promise.all(conns.map(async c => {
    const cli = String(c.provider);
    const name = String(c.name || c.email || c.id);
    try {
      const res = await fetchImpl(`${ROUTER_ORIGIN}/api/usage/${encodeURIComponent(String(c.id))}`, {
        headers: { 'x-9r-cli-token': token },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res?.ok) return { cli, name, session: null, weekly: null, error: '9router unreadable' };
      const data = await res.json();
      const mapped = mapRouterQuotas(cli, data?.quotas);
      if (!mapped) return { cli, name, session: null, weekly: null, error: '9router bad shape' };
      return { cli, name, session: mapped.session, weekly: mapped.weekly };
    } catch {
      return { cli, name, session: null, weekly: null, error: '9router unreadable' };
    }
  }));

  const allFailed = rows.length > 0 && rows.every(r => Boolean(r.error));
  return allFailed ? { rows, error: '9router unreadable' } : { rows };
}

/**
 * Reads quotas from all configured CLI sources (agy, claude, codex) with isolated failures.
 * @param {Parameters<typeof readAgyQuota>[0] & Parameters<typeof readRouterQuota>[0]} [deps]
 */
export async function readAllQuota(deps = {}) {
  const [agy, router] = await Promise.all([readAgyQuota(deps), readRouterQuota(deps)]);
  /** @type {{ agy?: string, router?: string }} */
  const errors = {};
  if (agy.error) errors.agy = agy.error;
  if (router.error) errors.router = router.error;
  return { rows: [...agy.rows, ...router.rows], errors };
}
