// Audit history rows of kind `session-cost` (bin/entity/audit-history.mjs; decision: docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Topic 1).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { underTmp } from '../../infra/fs.mjs';
import { project, resolveDir } from '../../infra/git.mjs';
import { isoWeek, dayOf, comparePeriods } from '../../entity/period.mjs';
import { recentTranscripts } from '../../source/claude.mjs';
import { sessionUsage } from '../../source/opencode-usage.mjs';
import { agyDir as defaultAgyDir } from '../../infra/roots.mjs';
import { sessionUsage as agySessionUsage } from '../../source/agy-usage.mjs';
import { opencodeDbPath } from '../../infra/opencode-db.mjs';
import { agentFiles, readJsonl } from '../../source/session-analysis.mjs';
import { calls } from '../../source/signals.mjs';
import { loadRows, join9 } from '../../source/router.mjs';

const zero = () => ({ in: 0, out: 0, cacheRead: 0, cacheWrite: 0 });
const projects = new Map();
const projectOf = (/** @type {string} */ cwd) => { if (!projects.has(cwd)) { const d = resolveDir(cwd); projects.set(cwd, d ? project(d) : ''); } return projects.get(cwd); };
const topModel = (/** @type {(string | undefined)[]} */ names) => { const c = new Map(); for (const n of names) if (n) c.set(n, (c.get(n) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; };
const skipTmp = (/** @type {string} */ cwd, /** @type {string} */ bank) => underTmp(cwd) && !underTmp(bank);

/** The UTC day and ISO week of a session's last message, or null while that week is still open. @param {number | string} last @param {string} current */
const endedDay = (last, current) => {
  const ms = new Date(last).getTime(), week = isoWeek(new Date(ms));
  return comparePeriods(week, current) < 0 ? { week, day: dayOf(ms) } : null;
};

function readMeta(/** @type {string} */ file) { try { return JSON.parse(readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch { return null; } }

/** @param {string} main @param {string} cwd @param {string | undefined} routerDb @param {string} current */
async function claudeSessionRows(main, cwd, routerDb, current) {
  /** @type {Map<string, { calls: ReturnType<typeof calls>, metaModels: string[] }>} */
  const groups = new Map();
  for (const a of agentFiles(main)) {
    const meta = a.id === 'MAIN' ? null : readMeta(a.file);
    const agent = a.id === 'MAIN' ? 'main' : meta?.agentType || 'unknown';
    const g = groups.get(agent) || { calls: [], metaModels: [] };
    g.calls.push(...calls(readJsonl(a.file)));
    if (meta?.model) g.metaModels.push(meta.model);
    groups.set(agent, g);
  }
  const ts = [...groups.values()].flatMap(g => g.calls.map(c => c.ts)).filter(Boolean).sort();
  if (!ts.length) return [];
  const when = endedDay(ts.at(-1), current);
  if (!when) return [];
  const rows = await loadRows(ts[0], ts.at(-1), routerDb);
  const out = [];
  for (const [agent, g] of groups) {
    if (!g.calls.length) continue;
    const j = join9(g.calls, rows), tokens = zero();
    for (const c of g.calls) { const u = c.usage; tokens.in += u.input_tokens || 0; tokens.out += u.output_tokens || 0; tokens.cacheRead += u.cache_read_input_tokens || 0; tokens.cacheWrite += u.cache_creation_input_tokens || 0; }
    const served = topModel(Object.entries(j.served).flatMap(([m, n]) => Array(n).fill(m)));
    out.push({ kind: 'session-cost', ...when, platform: 'claude-code', session: basename(main, '.jsonl'), agent, model: served || topModel([...g.calls.map(c => c.model), ...g.metaModels]), project: projectOf(cwd), directory: cwd || '', cost: rows === null ? null : j.cost, tokens, unmatched: j.unmatched });
  }
  return out;
}

/** @param {{ bank: string, current: string, root?: string, routerDb?: string, skipSession: (sid: string) => boolean }} opts */
async function claudeRows({ bank, current, root, routerDb, skipSession }) {
  const out = [];
  for (const s of recentTranscripts(0, ...(root ? [root] : []))) {
    if (skipTmp(s.cwd, bank) || skipSession(basename(s.transcript_path, '.jsonl'))) continue;
    out.push(...await claudeSessionRows(s.transcript_path, s.cwd, routerDb, current));
  }
  return out;
}

/** @template {{ session: string, parent: string | null }} T @param {T} s @param {Map<string, T>} byId @returns {T} */
function rootOf(s, byId) {
  const seen = new Set([s.session]);
  let cur = s;
  while (cur.parent) {
    if (seen.has(cur.parent) || !byId.has(cur.parent)) return s;
    seen.add(cur.parent);
    cur = /** @type {T} */ (byId.get(cur.parent));
  }
  return cur;
}

/** @param {{ bank: string, current: string, db: string }} opts */
async function opencodeRows({ bank, current, db }) {
  const all = /** @type {Array<{ session: string, parent: string | null, directory: string, agent: string | null, model: string, cost: number, tokens: { in: number, out: number, cacheRead: number, cacheWrite: number }, lastMessageMs: number }> | null} */ (await sessionUsage(db));
  if (!all) return null;
  const byId = new Map(all.map(s => [s.session, s]));
  const out = [];
  for (const s of all) {
    if (skipTmp(s.directory, bank)) continue;
    const when = endedDay(rootOf(s, byId).lastMessageMs, current);
    if (!when) continue;
    out.push({
      kind: 'session-cost', ...when, platform: 'opencode', session: s.session, parent: s.parent,
      agent: s.agent, model: s.model, project: s.directory ? projectOf(s.directory) : '',
      directory: s.directory || '', cost: s.cost, tokens: s.tokens, unmatched: 0,
    });
  }
  return out;
}

/** @param {{ bank: string, current: string, dir: string }} opts */
async function agyRows({ bank, current, dir }) {
  const all = /** @type {Array<{ session: string, parent: string | null, directory: string, agent: string | null, model: string | null, cost: number | null, costEstimated: boolean, tokens: { in: number, out: number, cacheRead: number, cacheWrite: number }, lastMs: number }> | null} */ (await agySessionUsage(dir));
  if (!all) return null;
  const byId = new Map(all.map(s => [s.session, s]));
  const out = [];
  for (const s of all) {
    if (skipTmp(s.directory, bank)) continue;
    const when = endedDay(rootOf(s, byId).lastMs, current);
    if (!when) continue;
    out.push({
      kind: 'session-cost', ...when, platform: 'agy', session: s.session, parent: s.parent,
      agent: s.agent, model: s.model, project: s.directory ? projectOf(s.directory) : '', directory: s.directory || '',
      cost: s.cost, costEstimated: s.costEstimated, tokens: s.tokens, unmatched: 0,
    });
  }
  return out;
}

/** @param {{ bank?: string, now?: number, root?: string, routerDb?: string, opencodeDb?: string, agyDir?: string, skipSession?: (sid: string) => boolean }} [opts] */
export async function sessionCostRows({ bank = BANK, now = Date.now(), root, routerDb, opencodeDb = opencodeDbPath(), agyDir = defaultAgyDir(), skipSession = () => false } = {}) {
  const current = isoWeek(new Date(now));
  /** @type {string[]} */
  const missing = [];
  const claude = await claudeRows({ bank, current, root, routerDb, skipSession });
  if (claude.some(r => r.cost === null)) missing.push('router-db');
  const oc = await opencodeRows({ bank, current, db: opencodeDb });
  if (oc === null) missing.push('opencode-db');
  const agy = await agyRows({ bank, current, dir: agyDir });
  if (agy === null) missing.push('agy-data');
  return { rows: [...claude, ...(oc ?? []), ...(agy ?? [])], missing };
}
