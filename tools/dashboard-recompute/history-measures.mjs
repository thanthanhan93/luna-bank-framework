// Independent recomputes of the audit measures stored in audit/history.jsonl or git (curate runs, sessions per role, stock flow, hook latency, adapter fixes) for dashboard-recompute.
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { cfg } from '../../bin/infra/config.mjs';
import { isoWeekOf, median, monthOfIsoWeek, nearestRank, ratio, readHistoryRows, utcDay } from './raw.mjs';

/** @typedef {import('./compare.mjs').CompareRow} CompareRow */
/** @typedef {Record<string, any>} Row */

/** @template K @template V @param {Map<K, V>} map @param {K} key @param {() => V} make */
function slot(map, key, make) {
  let v = map.get(key);
  if (v === undefined) map.set(key, v = make());
  return v;
}

/** @param {Row} r */
const dayOfRow = r => (typeof r.day === 'string' && r.day ? r.day : Number.isFinite(Date.parse(r.at)) ? utcDay(Date.parse(r.at)) : null);

/** @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function curateDuration({ bank }) {
  const days = new Map();
  for (const r of readHistoryRows(bank, 'curate-run')) {
    const day = dayOfRow(r);
    if (!day) continue;
    const newest = slot(days, day, () => new Map());
    const prev = newest.get(r.run);
    if (!prev || String(r.at) >= String(prev.at)) newest.set(r.run, r);
  }
  const out = [];
  for (const [day, runs] of days) {
    const list = [...runs.values()];
    const durations = list.map(r => r.durationMs).filter(Number.isFinite);
    out.push({ id: 'curate-duration-and-manual-share.duration-median', period: day, value: median(durations), n: durations.length });
    out.push({ id: 'curate-duration-and-manual-share.manual-share', period: day, value: ratio(list.filter(r => r.manual === true).length, list.length), n: list.length });
  }
  return out;
}

/** Every role a session carries in the history `session-role` rows or the worker registry; `worker` is only a placeholder and stays when no named role exists. @param {string} bank */
function sessionRoleSets(bank) {
  const roles = new Map();
  const note = (/** @type {string} */ sid, /** @type {string} */ role) => slot(roles, sid, () => /** @type {Set<string>} */ (new Set())).add(role);
  for (const r of readHistoryRows(bank, 'session-role')) if (typeof r.session === 'string' && typeof r.role === 'string') note(r.session, r.role);
  const registry = join(bank, '.cache', 'role-map-worker-sessions');
  for (const line of existsSync(registry) ? readFileSync(registry, 'utf8').split('\n') : []) {
    const [sid, role] = line.split('\t');
    if (sid) note(sid, role || 'worker');
  }
  for (const set of roles.values()) if (set.size > 1) set.delete('worker');
  return roles;
}

/** Distinct root sessions per period, platform and role: the count of roots with one role, and the most a root with several roles could add. @param {Row[]} sessions @param {Map<string, Set<string>>} roles @param {(r: Row) => string | null} periodOf @returns {CompareRow[]} */
function rootsPerRole(sessions, roles, periodOf) {
  const seen = new Map();
  for (const r of sessions) {
    const period = periodOf(r);
    if (period) slot(seen, `${period}\t${r.platform}`, () => /** @type {Set<string>} */ (new Set())).add(r.parent ?? r.session);
  }
  const cells = new Map();
  for (const [k, roots] of seen) {
    for (const sid of roots) {
      const set = roles.get(sid) ?? new Set(['main']);
      for (const role of set) {
        const c = slot(cells, `${k}\t${role}`, () => ({ certain: 0, possible: 0 }));
        if (set.size === 1) c.certain++; else c.possible++;
      }
    }
  }
  return [...cells].map(([k, c]) => {
    const [period, platform, role] = k.split('\t');
    return { id: `sessions-per-cli-role-week.${platform}.${role}`, period, value: c.certain, n: c.certain, max: c.certain + c.possible, optional: c.certain === 0 };
  });
}

/** @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function sessionsPerRole({ bank }) {
  return rootsPerRole(readHistoryRows(bank, 'session-cost'), sessionRoleSets(bank), r => (typeof r.day === 'string' && r.day ? r.day : r.week ?? null));
}

/** Weekly distinct root sessions per platform and role, the figure the measure's name promises; compared to the sum of its day rows. @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function sessionsPerRoleWeekly({ bank }) {
  return rootsPerRole(readHistoryRows(bank, 'session-cost').filter(r => typeof r.day === 'string' && r.day), sessionRoleSets(bank), r => r.week ?? null);
}

/** Sum of dashboard day rows into their ISO weeks. @param {CompareRow[]} dashboard */
export function sumDaysToWeeks(dashboard) {
  const sums = new Map();
  for (const r of dashboard) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.period)) continue;
    const key = `${r.id}@${isoWeekOf(Date.parse(r.period))}`;
    sums.set(key, (sums.get(key) ?? 0) + (r.value ?? 0));
  }
  return [...sums].map(([k, value]) => {
    const [id, period] = k.split('@');
    return { id, period, value, n: null };
  });
}

/** @param {Row} r */
const stockTokens = r => r.ruleTokens + r.skillDescTokens + r.skillBodyTokens;

/** Stock flow as stored: per scope the newest row of each UTC day, deltas between consecutive days of that scope. @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function stockFlow({ bank }) {
  const scopes = new Map();
  for (const r of readHistoryRows(bank, 'rule-skill-stock')) {
    const ms = Date.parse(r.at);
    if (!Number.isFinite(ms)) continue;
    const days = slot(scopes, r.scope, () => new Map());
    const prev = days.get(utcDay(ms));
    if (!prev || String(r.at) >= String(prev.at)) days.set(utcDay(ms), { at: r.at, tokens: stockTokens(r) });
  }
  const perDay = new Map();
  for (const [scope, days] of scopes) {
    const sorted = [...days].sort((a, b) => a[0].localeCompare(b[0]));
    for (let i = 1; i < sorted.length; i++) {
      const delta = sorted[i][1].tokens - sorted[i - 1][1].tokens;
      const d = slot(perDay, sorted[i][0], () => ({ scopes: new Map(), total: { added: 0, removed: 0, n: 0 } }));
      const s = slot(d.scopes, scope, () => ({ added: 0, removed: 0, n: 0 }));
      for (const g of [s, d.total]) {
        if (delta > 0) g.added += delta; else g.removed -= delta;
        g.n++;
      }
    }
  }
  const out = [];
  for (const [day, d] of perDay) {
    for (const [scope, s] of d.scopes) {
      out.push({ id: `rule-skill-stock-flow.${scope}.added`, period: day, value: s.added, n: s.n });
      out.push({ id: `rule-skill-stock-flow.${scope}.removed`, period: day, value: s.removed, n: s.n });
    }
    out.push({ id: 'rule-skill-stock-flow.total.added', period: day, value: d.total.added, n: d.total.n });
    out.push({ id: 'rule-skill-stock-flow.total.removed', period: day, value: d.total.removed, n: d.total.n });
  }
  return out;
}

/** Stock flow as the spec words it: week-over-week deltas of each scope's newest weekly row, filed under the month of the later week. @param {{ bank: string }} ctx */
export function stockFlowMonthly({ bank }) {
  const scopes = new Map();
  for (const r of readHistoryRows(bank, 'rule-skill-stock')) {
    const weeks = slot(scopes, r.scope, () => new Map());
    const prev = weeks.get(r.week);
    if (!prev || String(r.at) >= String(prev.at)) weeks.set(r.week, { at: r.at, tokens: stockTokens(r) });
  }
  const months = new Map();
  for (const weeks of scopes.values()) {
    const sorted = [...weeks].sort((a, b) => a[0].localeCompare(b[0]));
    for (let i = 1; i < sorted.length; i++) {
      const month = monthOfIsoWeek(sorted[i][0]);
      if (!month) continue;
      const m = slot(months, month, () => ({ added: 0, removed: 0 }));
      const delta = sorted[i][1].tokens - sorted[i - 1][1].tokens;
      if (delta > 0) m.added += delta; else m.removed -= delta;
    }
  }
  return months;
}

/** @param {{ bank: string }} ctx @returns {CompareRow[]} */
export function hookLatency({ bank }) {
  const groups = new Map();
  const cliOf = /** @type {Record<string, string>} */ ({ 'claude-code': 'claude', opencode: 'opencode', agy: 'agy' });
  for (const r of readHistoryRows(bank, 'hook-latency')) {
    const cli = cliOf[r.platform];
    if (!cli || !Array.isArray(r.durations)) continue;
    slot(groups, `${r.week}\t${cli}.${r.hookEvent || 'unknown'}`, () => /** @type {number[]} */ ([])).push(...r.durations.filter((/** @type {unknown} */ x) => typeof x === 'number'));
  }
  const out = [];
  for (const [k, ds] of groups) {
    if (!ds.length) continue;
    const [week, key] = k.split('\t');
    out.push({ id: `hook-latency-by-event.${key}.p50`, period: week, value: median(ds), n: ds.length });
    out.push({ id: `hook-latency-by-event.${key}.p95`, period: week, value: nearestRank(ds, 0.95), n: ds.length });
  }
  return out;
}

/** @param {{ root: string }} ctx @returns {CompareRow[]} */
export function adapterFixRate({ root }) {
  const log = spawnSync('git', ['-C', root, 'log', '--no-merges', '--format=%cI%x09%s', '--', 'adapters/'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: Number(cfg('timeouts.git_long_ms')) });
  if (log.status !== 0) throw new Error(`git log exited ${log.status}`);
  const days = new Map();
  for (const line of log.stdout.split('\n')) {
    const tab = line.indexOf('\t');
    const ms = Date.parse(line.slice(0, tab));
    if (tab < 0 || !Number.isFinite(ms)) continue;
    const g = slot(days, utcDay(ms), () => ({ fix: 0, total: 0 }));
    g.total++;
    if (/^fix(\(|:|!)/.test(line.slice(tab + 1))) g.fix++;
  }
  return [...days].map(([day, g]) => ({ id: 'adapter-fix-commit-rate', period: day, value: ratio(g.fix, g.total), n: g.total }));
}
