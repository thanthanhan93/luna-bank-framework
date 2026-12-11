// Independent recomputes of the Live dashboard figures that no audit measure carries (session-start context, graphify use by role, leftovers, agy price table) for dashboard-recompute.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cfg, DAY_MS } from '../../bin/infra/config.mjs';
import { bodyOf, parse } from '../../bin/infra/frontmatter.mjs';
import { HOME } from '../../bin/infra/roots.mjs';
import { agyDir } from '../../bin/source/agy.mjs';
import { claudeProjectsDir, recentTranscripts, subagentTranscripts } from '../../bin/source/claude.mjs';
import { projectNameOf, readHistoryRows, readJsonl, readLedgerRows } from './raw.mjs';

/** @typedef {{ verdict: 'verified' | 'wrong' | 'unverifiable', figure: string, details: string[] }} Outcome */
/** @typedef {{ root: string, bank: string, now: number, ui: () => Promise<{ get: (path: string) => Promise<any> }> }} LiveCtx */

/** @param {string} dir @returns {string[]} */
const entries = dir => (existsSync(dir) ? readdirSync(dir).sort() : []);

/** Chars the SessionStart hooks print: `bank context <part>` run from the checkout, measured as the dashboard measures (UTF-16 units). @param {LiveCtx} ctx @param {string} part */
function hookChars({ root, bank }, part) {
  const r = spawnSync(process.execPath, [join(root, 'bin', 'bank.mjs'), 'context', part], { cwd: root, env: { ...process.env, MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: '', ORCA_AGENT_LAUNCH: '' }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.length : null;
}

/** @param {string} bank */
function globalRuleChars(bank) {
  const dir = join(bank, 'rules', 'global');
  return entries(dir).filter(f => f.endsWith('.md')).reduce((sum, f) => {
    return sum + bodyOf(readFileSync(join(dir, f), 'utf8')).trim().length;
  }, 0);
}

/** @param {string} bank */
function globalSkillChars(bank) {
  const dir = join(bank, 'skills', 'global');
  return entries(dir).reduce((sum, name) => {
    const file = join(dir, name, 'SKILL.md');
    if (!existsSync(file)) return sum;
    return sum + String(parse(readFileSync(file, 'utf8')).fm?.description ?? '').trim().length;
  }, 0);
}

/** @param {LiveCtx} ctx @returns {Promise<Outcome>} */
export async function sessionStartContext(ctx) {
  const scope = projectNameOf(ctx.root);
  const parts = { glossary: hookChars(ctx, 'glossary'), protocol: hookChars(ctx, 'protocol'), rules: hookChars(ctx, 'rules'), skills: hookChars(ctx, 'skills') };
  if (Object.values(parts).some(v => v === null)) return { verdict: 'unverifiable', figure: 'a `bank context` hook command failed', details: [] };
  const recomputed = (parts.glossary ?? 0) + (parts.protocol ?? 0) + (parts.rules ?? 0) + (parts.skills ?? 0) + globalRuleChars(ctx.bank) + globalSkillChars(ctx.bank);
  const check = await (await ctx.ui()).get('/api/check');
  const row = (check.sizes ?? []).find((/** @type {{ scope: string }} */ s) => s.scope === scope);
  if (!row) return { verdict: 'unverifiable', figure: `dashboard has no size row for scope ${scope}`, details: [] };
  const top = [...check.sizes].sort((a, b) => b.session - a.session)[0];
  const details = [`KPI headline shows the largest scope: ${top.scope} ${top.session} chars`];
  if (top.scope !== scope) details.push(`scope ${top.scope} needs its own checkout to run its hooks, so the headline itself is not recomputed`);
  return {
    verdict: row.session === recomputed ? 'verified' : 'wrong',
    figure: `scope ${scope}: dashboard ${row.session} chars, recomputed ${recomputed} (glossary ${parts.glossary} + protocol ${parts.protocol} + rules ${parts.rules} + skills ${parts.skills} + global rules ${globalRuleChars(ctx.bank)} + global skills ${globalSkillChars(ctx.bank)})`,
    details,
  };
}

/** @param {string} cmd */
const graphifySegments = cmd => cmd.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""').split(/&&|\|\||;|\n|\|/).filter(seg => /^\s*(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*graphify\s+(?:affected|explain|path)\b/.test(seg)).length;

/** Bash command strings of a transcript line, Claude tool_use blocks or agy tool_calls. @param {Record<string, any>} rec @returns {string[]} */
function commandsOf(rec) {
  const calls = Array.isArray(rec.message?.content) ? rec.message.content.filter((/** @type {{ type?: string }} */ b) => b.type === 'tool_use').map((/** @type {{ name: string, input?: Record<string, any> }} */ b) => ({ name: b.name, args: b.input })) : Array.isArray(rec.tool_calls) ? rec.tool_calls : [];
  return calls.map((/** @type {{ args?: Record<string, any> }} */ c) => c.args?.command ?? c.args?.CommandLine).filter((/** @type {unknown} */ c) => typeof c === 'string');
}

/** @param {string} file @param {number} from @param {number} until */
function countGraphifyCommands(file, from, until) {
  let n = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('graphify')) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const ms = Date.parse(rec.timestamp ?? rec.created_at);
    if (!Number.isFinite(ms) || ms < from || ms > until) continue;
    n += commandsOf(rec).reduce((sum, cmd) => sum + graphifySegments(cmd), 0);
  }
  return n;
}

/** Roles of sessions: history rows, the worker registry, and the ledger's child sessions. @param {string} bank */
function roleOfSessions(bank) {
  const roles = new Map();
  for (const r of readHistoryRows(bank, 'session-role')) if (r.role !== 'worker' || !roles.has(r.session)) roles.set(r.session, r.role);
  const registry = join(bank, '.cache', 'role-map-worker-sessions');
  for (const line of existsSync(registry) ? readFileSync(registry, 'utf8').split('\n') : []) {
    const [sid, role] = line.split('\t');
    if (sid && (!roles.has(sid) || (role && role !== 'worker'))) roles.set(sid, role || 'worker');
  }
  for (const e of readLedgerRows(bank)) if (e.action === 'dispatch' && e.meta?.child_session && e.role && e.role !== '?' && !roles.has(e.meta.child_session)) roles.set(e.meta.child_session, e.role);
  return roles;
}

/** @param {LiveCtx} ctx @returns {Promise<Outcome>} */
export async function graphifyUseByRole(ctx) {
  const api = await (await ctx.ui()).get('/api/live-rules?win=7d');
  const until = api.now;
  const start = new Date(until);
  start.setHours(0, 0, 0, 0);
  const from = start.getTime() - 6 * DAY_MS;
  const roles = roleOfSessions(ctx.bank);
  const perRole = new Map();
  const add = (/** @type {string} */ role, /** @type {number} */ n) => perRole.set(role, (perRole.get(role) ?? 0) + n);
  for (const t of recentTranscripts(from, claudeProjectsDir())) {
    add(roles.get(t.session_id) ?? 'unmapped', countGraphifyCommands(t.transcript_path, from, until));
    for (const sub of subagentTranscripts(t.transcript_path)) add('subagent', countGraphifyCommands(sub, from, until));
  }
  const brain = join(agyDir(), 'brain');
  for (const id of entries(brain)) {
    const file = join(brain, id, '.system_generated', 'logs', 'transcript_full.jsonl');
    if (existsSync(file) && statSync(file).mtimeMs >= from) add(roles.get(id) ?? 'unmapped', countGraphifyCommands(file, from, until));
  }
  const mismatches = [];
  const names = new Set([...perRole.keys(), ...api.graphify.roles.map((/** @type {{ role: string }} */ r) => r.role)]);
  for (const role of names) {
    const shown = api.graphify.roles.find((/** @type {{ role: string }} */ r) => r.role === role)?.graphify ?? 0;
    if ((perRole.get(role) ?? 0) !== shown) mismatches.push(`${role}: dashboard ${shown}, recomputed ${perRole.get(role) ?? 0}`);
  }
  const total = [...perRole.values()].reduce((a, b) => a + b, 0);
  return {
    verdict: mismatches.length ? 'wrong' : 'verified',
    figure: `graphify commands, 7d: dashboard ${api.graphify.total.graphify}, recomputed ${total} over ${[...perRole.keys()].length} roles${mismatches.length ? `; differs: ${mismatches.slice(0, 4).join('; ')}` : ''}`,
    details: ['unit: one graphify command segment (a chain counts each; redirects and a segment with several node names count once)', 'grep counts and guard blocks are not recomputed: classifying a search as a graph-node search needs the code graph and its own parser'],
  };
}

/** @param {string} checkout */
function worktreeBranches(checkout) {
  const r = spawnSync('git', ['-C', checkout, 'worktree', 'list', '--porcelain'], { encoding: 'utf8', timeout: Number(cfg('timeouts.git_long_ms')) });
  if (r.status !== 0) return null;
  return r.stdout.split('\n\n').slice(1).map(b => /^branch refs\/heads\/(.+)$/m.exec(b)?.[1]).filter(Boolean);
}

/** @param {string} bank @param {number} now */
function expectedLeftovers(bank, now) {
  const days = Number(cfg('windows.backlog_done_days'));
  const todoMax = Number(cfg('backlog.done_todo_max_count'));
  const sync = existsSync(join(bank, '.cache', 'backlog-sync.json')) ? JSON.parse(readFileSync(join(bank, '.cache', 'backlog-sync.json'), 'utf8')) : {};
  const out = [];
  for (const project of entries(join(bank, 'work'))) {
    const dir = join(bank, 'work', project, 'backlog');
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir);
    const open = files.filter(f => f.endsWith('.md') && f !== 'README.md' && !statSync(join(dir, f)).isDirectory()).map(f => ({ id: f.slice(0, -3), text: readFileSync(join(dir, f), 'utf8') }));
    const parentOf = (/** @type {string} */ text) => /^Parent:[ \t]*(\S+)/m.exec(text.split(/^Todo:/m)[0])?.[1] ?? null;
    const done = entries(join(dir, 'done')).map(f => ({ f, m: /^(.+)-(\d{4})-(\d{2})-(\d{2})\.md$/.exec(f) })).filter(x => x.m);
    const openIds = new Set(open.map(x => x.id));
    for (const { id, text } of open) {
      if (!files.includes(`${id}.claim`) || parse(text).fm?.status === 'done') continue;
      const claim = readFileSync(join(dir, `${id}.claim`), 'utf8').split(/\r?\n/);
      const branch = claim[0].trim();
      const checkout = claim.find(l => l.startsWith('checkout:'))?.slice(9).trim() ?? '';
      const branches = checkout ? worktreeBranches(checkout) : null;
      if (sync[`${project}/${id}`]?.prState === 'OPEN' || branches?.includes(branch)) continue;
      out.push({ project, kind: 'claim', name: parse(text).fm?.key ?? id, detail: '' });
    }
    const blocked = new Set(open.map(x => parentOf(x.text)).filter(Boolean));
    const listed = new Set();
    for (const { f, m } of done) {
      const text = readFileSync(join(dir, 'done', f), 'utf8');
      const parent = !openIds.has(/** @type {RegExpMatchArray} */ (m)[1]) ? parentOf(text) : null;
      if (parent) listed.add(parent);
      const [, id, y, mo, d] = /** @type {RegExpMatchArray} */ (m);
      if (new Date(Number(y), Number(mo) - 1, Number(d)).getTime() < now - days * DAY_MS) continue;
      const todos = text.split(/\r?\n/).map(l => /^\s*-\s*\[ \]\s*(.*)$/.exec(l)).filter(Boolean).map(x => /** @type {RegExpExecArray} */ (x)[1]);
      for (const t of todos.slice(0, todoMax)) out.push({ project, kind: 'done-todo', name: `${id} (${y}-${mo}-${d})`, detail: t.slice(0, 100) });
    }
    for (const id of [...listed].sort()) if (!blocked.has(id) && openIds.has(String(id))) out.push({ project, kind: 'parent', name: String(id), detail: 'all children done' });
  }
  return out;
}

/** @param {LiveCtx} ctx @returns {Promise<Outcome>} */
export async function leftoversToTidy(ctx) {
  const api = await (await ctx.ui()).get('/api/live-bank?win=7d');
  const shown = /** @type {Array<{ project: string, kind: string, name: string, detail: string }>} */ (api.leftovers ?? []);
  const claimKinds = new Set(['claim', 'worktree', 'branch']);
  const keyOf = (/** @type {{ project: string, kind: string, name: string, detail: string }} */ l) => (claimKinds.has(l.kind) ? `${l.project}|claim|${l.name}` : `${l.project}|${l.kind}|${l.name}|${l.detail}`);
  const mine = new Set(expectedLeftovers(ctx.bank, ctx.now).map(keyOf));
  const theirs = new Set(shown.map(keyOf));
  const missing = [...mine].filter(k => !theirs.has(k));
  const extra = [...theirs].filter(k => !mine.has(k));
  return {
    verdict: missing.length || extra.length ? 'wrong' : 'verified',
    figure: `dashboard ${theirs.size} leftovers, recomputed ${mine.size}${missing.length ? `; only recomputed: ${missing.slice(0, 3).join(' ; ')}` : ''}${extra.length ? `; only dashboard: ${extra.slice(0, 3).join(' ; ')}` : ''}`,
    details: [],
  };
}

/** @param {string} model @returns {string} */
const catalogKey = model => `google:${model.replace(/-(?:low|medium|high|xhigh)$/, '')}`;

/** @param {LiveCtx} ctx @returns {Promise<Outcome>} */
export async function agyPriceTable(ctx) {
  const catalogFile = join(HOME, '.9router', 'model-catalog.json');
  if (!existsSync(catalogFile)) return { verdict: 'unverifiable', figure: `no router price catalog at ${catalogFile}`, details: [] };
  const catalog = JSON.parse(readFileSync(catalogFile, 'utf8')).prices ?? {};
  const table = JSON.parse(String(cfg('audit.agy_price_table')));
  const brain = join(agyDir(), 'brain');
  const { byModel, skipped } = agyCostByModel(readHistoryRows(ctx.bank, 'session-cost'), catalog, session => agyTranscriptSteps(join(brain, session, '.system_generated', 'logs', 'transcript_full.jsonl')));
  const lines = [];
  let compared = 0;
  let stored = 0;
  let reference = 0;
  for (const [model, g] of [...byModel].sort()) {
    compared += g.rows;
    stored += g.stored;
    reference += g.catalog;
    if (Math.abs(g.stored - g.catalog) > 0.01 * Math.max(1, g.catalog)) lines.push(`${model}: stored $${g.stored.toFixed(2)} vs router catalog $${g.catalog.toFixed(2)} over ${g.rows} sessions`);
  }
  if (!compared) return { verdict: 'unverifiable', figure: 'no agy session has a transcript and a router catalog price for every token step', details: [] };
  const left = Object.entries(skipped).filter(([, n]) => n).map(([why, n]) => `${n} rows skipped (${why})`);
  return {
    verdict: lines.length ? 'wrong' : 'verified',
    figure: `agy session cost stored $${stored.toFixed(2)} vs the same steps at the router catalog price $${reference.toFixed(2)} over ${compared} sessions; table has ${table.length} patterns`,
    details: [...lines, ...left],
  };
}

/** @typedef {{ model: string, in: number, out: number, cacheRead: number }} AgyStep */

/** Steps of one agy transcript with their model and token counts, or null when the file is missing. @param {string} file @returns {AgyStep[] | null} */
export function agyTranscriptSteps(file) {
  if (!existsSync(file)) return null;
  return readJsonl(file).map(s => ({ model: typeof s.model === 'string' ? s.model : '', in: Number(s.input_tokens || 0), out: Number(s.output_tokens || 0), cacheRead: Number(s.cache_read_tokens || 0) }));
}

/**
 * Stored agy session cost against the same transcript priced step by step at the router catalog, grouped by the row's model.
 * A step without a model takes the row's model. A row is skipped when its transcript is missing, its token totals differ from the transcript (the session grew after the row was written) or a token step's model has no catalog price.
 * @param {Record<string, any>[]} rows @param {Record<string, { input: number, output: number, cached: number }>} catalog @param {(session: string) => AgyStep[] | null} stepsOf
 */
export function agyCostByModel(rows, catalog, stepsOf) {
  /** @type {Map<string, { stored: number, catalog: number, rows: number }>} */
  const byModel = new Map();
  const skipped = { transcript: 0, grown: 0, unpriced: 0 };
  for (const r of rows) {
    if (r.platform !== 'agy' || !r.model) continue;
    const steps = stepsOf(r.session);
    if (!steps) { skipped.transcript++; continue; }
    const total = (/** @type {'in' | 'out' | 'cacheRead'} */ k) => steps.reduce((a, s) => a + s[k], 0);
    if (total('in') !== r.tokens.in || total('out') !== r.tokens.out || total('cacheRead') !== r.tokens.cacheRead) { skipped.grown++; continue; }
    let reference = 0;
    let priced = true;
    for (const s of steps) {
      if (!s.in && !s.out && !s.cacheRead) continue;
      const p = catalog[catalogKey(s.model || r.model)];
      if (!p) { priced = false; break; }
      reference += (s.in * p.input + s.out * p.output + s.cacheRead * p.cached) / 1e6;
    }
    if (!priced) { skipped.unpriced++; continue; }
    const g = byModel.get(r.model) ?? { stored: 0, catalog: 0, rows: 0 };
    g.rows++;
    g.stored += r.cost ?? 0;
    g.catalog += reference;
    byModel.set(r.model, g);
  }
  return { byModel, skipped };
}
