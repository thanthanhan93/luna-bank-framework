// Audit history rows of kind `session-cost` (bin/entity/audit-history.mjs; decision: docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Topic 1).
// One row per session and agent, in the ISO week of the session's last activity once that week has ended, from Claude Code transcripts joined to the 9router DB and from opencode's session_v2. Used by: bin/feature/audit-snapshot.mjs (lazy import).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { underTmp } from '../infra/fs.mjs';
import { project, resolveDir } from '../infra/git.mjs';
import { isoWeek } from '../entity/audit-history.mjs';
import { list } from '../source/claude.mjs';
import { sessionUsage } from '../source/opencode-usage.mjs';
import { opencodeDbPath } from '../infra/opencode-db.mjs';
import { agentFiles, readJsonl } from '../../tools/session-analysis/session-analysis.mjs';
import { calls } from '../../tools/session-analysis/signals.mjs';
import { loadRows, join9 } from '../../tools/session-analysis/router.mjs';

const zero = () => ({ in: 0, out: 0, cacheRead: 0, cacheWrite: 0 });
const projects = new Map();
const projectOf = cwd => { if (!projects.has(cwd)) { const d = resolveDir(cwd); projects.set(cwd, d ? project(d) : ''); } return projects.get(cwd); };
const topModel = names => { const c = new Map(); for (const n of names) if (n) c.set(n, (c.get(n) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; };
const skipTmp = (cwd, bank) => underTmp(cwd) && !underTmp(bank); // test and eval sessions, as the log stub skips them

function readMeta(file) { try { return JSON.parse(readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch { return null; } }

// Rows of one Claude Code session, grouped by agent type (main = the main thread); week = the session's last call, no row while that week has not ended (the session may still run).
async function claudeSessionRows(main, cwd, routerDb, current) {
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
  const week = isoWeek(new Date(ts.at(-1)));
  if (week >= current) return [];
  const rows = await loadRows(ts[0], ts.at(-1), routerDb);
  const out = [];
  for (const [agent, g] of groups) {
    if (!g.calls.length) continue;
    const j = join9(g.calls, rows), tokens = zero();
    for (const c of g.calls) { const u = c.usage; tokens.in += u.input_tokens || 0; tokens.out += u.output_tokens || 0; tokens.cacheRead += u.cache_read_input_tokens || 0; tokens.cacheWrite += u.cache_creation_input_tokens || 0; }
    const served = topModel(Object.entries(j.served).flatMap(([m, n]) => Array(n).fill(m)));
    out.push({ kind: 'session-cost', week, platform: 'claude-code', session: basename(main, '.jsonl'), agent, model: served || topModel([...g.calls.map(c => c.model), ...g.metaModels]), project: projectOf(cwd), directory: cwd || '', cost: rows === null ? null : j.cost, tokens, unmatched: j.unmatched });
  }
  return out;
}

async function claudeRows({ bank, current, root, routerDb }) {
  const out = [];
  for (const s of list(0, ...(root ? [root] : []))) {
    if (skipTmp(s.cwd, bank)) continue;
    for (const r of await claudeSessionRows(s.transcript_path, s.cwd, routerDb, current)) if (r.week < current) out.push(r);
  }
  return out;
}

async function opencodeRows({ bank, current, db }) {
  const all = await sessionUsage(db);
  if (!all) return null;
  return all.filter(s => !skipTmp(s.directory, bank) && isoWeek(new Date(s.updatedMs)) < current).map(s => ({ kind: 'session-cost', week: isoWeek(new Date(s.updatedMs)), platform: 'opencode', session: s.session, parent: s.parent, agent: s.agent, model: s.model, project: s.directory ? projectOf(s.directory) : '', directory: s.directory || '', cost: s.cost, tokens: s.tokens, unmatched: 0 }))
    .filter(r => r.week < current);
}

// { rows, missing }: `missing` names a source that was absent or unreadable (its rows are absent, never invented).
export async function sessionCostRows({ bank = BANK, now = Date.now(), root, routerDb, opencodeDb = opencodeDbPath() } = {}) {
  const current = isoWeek(new Date(now)), missing = [];
  const claude = await claudeRows({ bank, current, root, routerDb });
  if (claude.some(r => r.cost === null)) missing.push('router-db');
  const oc = await opencodeRows({ bank, current, db: opencodeDb });
  if (oc === null) missing.push('opencode-db');
  return { rows: [...claude, ...(oc ?? [])], missing };
}
