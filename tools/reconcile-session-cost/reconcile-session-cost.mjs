// Tool: reconciles 9Router session cost against transcript token usage. Run: node tools/reconcile-session-cost/reconcile-session-cost.mjs. Used by: owner.
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cfg } from '../../bin/infra/config.mjs';
import { underTmp } from '../../bin/infra/fs.mjs';
import { project, resolveDir } from '../../bin/infra/git.mjs';
import { opencodeDbPath } from '../../bin/infra/opencode-db.mjs';
import { BANK, ROOT } from '../../bin/infra/roots.mjs';

const JOIN_MS = cfg('timeouts.router_join_ms');
const ROUTER_DB = cfg('paths.router_db') || join(homedir(), '.9router/db/data.sqlite');
const ROUND_EPS = 1e-9;

function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((/** @type {number} */ (/** @type {unknown} */ (t)) - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

const skipTmp = (cwd, bank) => underTmp(cwd) && !underTmp(bank);
const projects = new Map();
const projectOf = cwd => {
  if (!cwd) return '';
  if (!projects.has(cwd)) {
    const d = resolveDir(cwd);
    projects.set(cwd, d ? project(d) : '');
  }
  return projects.get(cwd);
};

const topModel = names => {
  const c = new Map();
  for (const n of names) if (n) c.set(n, (c.get(n) || 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
};

function readJsonl(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').flatMap(l => {
      if (!l) return [];
      try { return [JSON.parse(l)]; } catch { return []; }
    });
  } catch { return []; }
}

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

function claudeCalls(records) {
  const seen = new Map();
  for (const e of records) {
    if (e.type !== 'assistant' || !e.message?.usage) continue;
    seen.set(e.message.id || e.uuid, { ts: e.timestamp, model: e.message.model, usage: e.message.usage });
  }
  return [...seen.values()];
}

async function loadRouterRows(fromIso, toIso, db = ROUTER_DB) {
  if (!existsSync(db)) return null;
  let h;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    h = new DatabaseSync(db, { readOnly: true });
    const lo = new Date(Date.parse(fromIso) - JOIN_MS).toISOString();
    const hi = new Date(Date.parse(toIso) + JOIN_MS).toISOString();
    const rows = h.prepare(
      'select timestamp, provider, model, completionTokens, cost from usageHistory where timestamp between ? and ? order by timestamp',
    ).all(lo, hi);
    return rows.map(r => ({
      t: Date.parse(r.timestamp),
      served: `${r.provider}/${r.model}`,
      out: r.completionTokens,
      cost: r.cost,
      used: false,
    }));
  } catch {
    return null;
  } finally {
    try { h?.close(); } catch {}
  }
}

function joinRouter(calls, rows) {
  if (!rows) return { cost: null, served: {}, unmatched: calls.length };
  let cost = 0;
  let unmatched = 0;
  const served = {};
  for (const c of calls) {
    const t = Date.parse(c.ts);
    const out = c.usage.output_tokens || 0;
    let best = null;
    for (const r of rows) {
      if (r.used || r.out !== out) continue;
      const d = Math.abs(r.t - t);
      if (d <= JOIN_MS && (!best || d < best.d)) best = { r, d };
    }
    if (!best) { unmatched++; continue; }
    best.r.used = true;
    cost += best.r.cost || 0;
    served[best.r.served] = (served[best.r.served] || 0) + 1;
  }
  return { cost, served, unmatched };
}

function listClaudeSessions(root) {
  const out = [];
  if (!existsSync(root)) return out;
  for (const dir of readdirSync(root)) {
    const dirPath = join(root, dir);
    let files;
    try { files = readdirSync(dirPath).filter(f => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const p = join(dirPath, f);
      try { if (!statSync(p).isFile()) continue; } catch { continue; }
      const records = readJsonl(p);
      const sid = records.find(o => typeof o.sessionId === 'string')?.sessionId ?? f.replace(/\.jsonl$/, '');
      const cwd = records.find(o => typeof o.cwd === 'string')?.cwd ?? '';
      out.push({ session: sid, file: p, cwd, records });
    }
  }
  return out;
}

async function collectClaude(targetWeek, bank) {
  const claudeRoot = join(cfg('paths.claude_config_dir') || join(homedir(), '.claude'), 'projects');
  const rows = [];
  for (const s of listClaudeSessions(claudeRoot)) {
    if (skipTmp(s.cwd, bank)) continue;
    const groups = new Map();
    groups.set('main', { calls: claudeCalls(s.records), metaModels: [] });
    const subDir = join(dirname(s.file), basename(s.file, '.jsonl'), 'subagents');
    if (existsSync(subDir)) {
      for (const f of readdirSync(subDir).filter(x => x.endsWith('.jsonl')).sort()) {
        const subPath = join(subDir, f);
        const meta = readJson(subPath.replace(/\.jsonl$/, '.meta.json'));
        const agent = meta?.agentType || 'unknown';
        const g = groups.get(agent) || { calls: [], metaModels: [] };
        g.calls.push(...claudeCalls(readJsonl(subPath)));
        if (meta?.model) g.metaModels.push(meta.model);
        groups.set(agent, g);
      }
    }
    const ts = [...groups.values()].flatMap(g => g.calls.map(c => c.ts)).filter(Boolean).sort();
    if (!ts.length) continue;
    const week = isoWeek(new Date(ts.at(-1)));
    if (week !== targetWeek) continue;

    const routerRows = await loadRouterRows(ts[0], ts.at(-1));
    for (const [agent, g] of groups) {
      if (!g.calls.length) continue;
      const j = joinRouter(g.calls, routerRows);
      const tokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 };
      for (const c of g.calls) {
        const u = c.usage;
        tokens.in += u.input_tokens || 0;
        tokens.out += u.output_tokens || 0;
        tokens.cacheRead += u.cache_read_input_tokens || 0;
        tokens.cacheWrite += u.cache_creation_input_tokens || 0;
      }
      const served = topModel(Object.entries(j.served).flatMap(([m, n]) => Array(n).fill(m)));
      const model = served || topModel([...g.calls.map(c => c.model), ...g.metaModels]);
      rows.push({
        week,
        platform: 'claude-code',
        session: basename(s.file, '.jsonl'),
        parent: null,
        agent,
        model,
        project: projectOf(s.cwd),
        cost: j.cost,
        costEstimated: false,
        tokens,
        unmatched: j.unmatched,
      });
    }
  }
  return rows;
}

function rootOf(s, byId) {
  const seen = new Set([s.session]);
  let cur = s;
  while (cur.parent) {
    if (seen.has(cur.parent) || !byId.has(cur.parent)) return s;
    seen.add(cur.parent);
    cur = byId.get(cur.parent);
  }
  return cur;
}

async function collectOpencode(targetWeek, bank) {
  const db = opencodeDbPath();
  if (!existsSync(db)) return null;
  let h;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    h = new DatabaseSync(db, { readOnly: true });
    const cols = 'id, parent_id, directory, agent, model, cost, tokens_input, tokens_output, tokens_cache_read, tokens_cache_write, time_created, time_updated';
    const lastMsg = "(SELECT max(time_created) FROM session_message m WHERE m.session_id = s.id AND m.type IN ('user', 'assistant'))";
    let raw;
    try {
      raw = h.prepare(`SELECT ${cols}, ${lastMsg} AS last_message_ms FROM session_v2 s`).all();
    } catch {
      raw = h.prepare(`SELECT ${cols}, NULL AS last_message_ms FROM session_v2 s`).all();
    }
    const modelName = m => {
      try {
        const o = JSON.parse(m);
        return o?.id ? `${o.providerID ? o.providerID + '/' : ''}${o.id}` : String(m ?? '');
      } catch { return String(m ?? ''); }
    };
    const all = raw.map(r => {
      const updatedMs = r.time_updated ?? r.time_created;
      return {
        session: r.id,
        parent: r.parent_id ?? null,
        directory: r.directory ?? '',
        agent: r.agent ?? null,
        model: modelName(r.model),
        cost: r.cost ?? 0,
        tokens: {
          in: r.tokens_input ?? 0,
          out: r.tokens_output ?? 0,
          cacheRead: r.tokens_cache_read ?? 0,
          cacheWrite: r.tokens_cache_write ?? 0,
        },
        lastMs: r.last_message_ms ?? updatedMs,
      };
    });
    const byId = new Map(all.map(s => [s.session, s]));
    const out = [];
    for (const s of all) {
      if (skipTmp(s.directory, bank)) continue;
      const week = isoWeek(new Date(rootOf(s, byId).lastMs));
      if (week !== targetWeek) continue;
      out.push({
        week,
        platform: 'opencode',
        session: s.session,
        parent: s.parent,
        agent: s.agent,
        model: s.model,
        project: s.directory ? projectOf(s.directory) : '',
        cost: s.cost,
        costEstimated: false,
        tokens: s.tokens,
        unmatched: 0,
      });
    }
    return out;
  } catch {
    return null;
  } finally {
    try { h?.close(); } catch {}
  }
}

function parseAgyDir(urisJson) {
  try {
    const uris = JSON.parse(urisJson);
    const first = Array.isArray(uris) ? uris[0] : null;
    if (typeof first !== 'string' || !first) return '';
    return first.startsWith('file://') ? fileURLToPath(first) : first;
  } catch { return ''; }
}

async function collectAgy(targetWeek, bank) {
  const dir = cfg('paths.agy_dir') || join(homedir(), '.gemini', 'antigravity-cli');
  const dbPath = join(dir, 'conversation_summaries.db');
  if (!existsSync(dir) || !existsSync(dbPath)) return null;

  let table = [];
  try {
    const parsed = JSON.parse(cfg('audit.agy_price_table'));
    if (Array.isArray(parsed)) table = parsed;
  } catch {}

  const copyDir = mkdtempSync(join(tmpdir(), 'reconcile-agy-'));
  const copyDb = join(copyDir, 'conversation_summaries.db');
  let h;
  let summaries;
  try {
    copyFileSync(dbPath, copyDb);
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(dbPath + suffix)) copyFileSync(dbPath + suffix, copyDb + suffix);
    }
    const { DatabaseSync } = await import('node:sqlite');
    h = new DatabaseSync(copyDb, { readOnly: true });
    summaries = h.prepare('SELECT conversation_id, workspace_uris, parent_conversation_id, agent_name FROM conversation_summaries').all();
  } catch {
    return null;
  } finally {
    try { h?.close(); } catch {}
    try { rmSync(copyDir, { recursive: true, force: true }); } catch {}
  }

  const all = [];
  for (const r of summaries) {
    const file = join(dir, 'brain', r.conversation_id, '.system_generated', 'logs', 'transcript_full.jsonl');
    if (!existsSync(file)) continue;
    const tokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 };
    const modelCounts = [];
    const steps = [];
    let lastMs = null;
    for (const step of readJsonl(file)) {
      if (step.created_at) {
        const ms = Date.parse(step.created_at);
        if (Number.isFinite(ms) && (lastMs === null || ms > lastMs)) lastMs = ms;
      }
      const m = typeof step.model === 'string' && step.model ? step.model : '';
      if (m) modelCounts.push(m);
      const input = Number(step.input_tokens || 0);
      const output = Number(step.output_tokens || 0);
      const cacheRead = Number(step.cache_read_tokens || 0);
      tokens.in += input;
      tokens.out += output;
      tokens.cacheRead += cacheRead;
      if (input > 0 || output > 0 || cacheRead > 0) steps.push({ model: m, in: input, out: output, cacheRead });
    }
    if (lastMs === null) continue;
    const model = topModel(modelCounts);
    let cost = 0;
    for (const s of steps) {
      const m = s.model || model;
      const p = m ? table.find(e => typeof e?.pattern === 'string' && matchesGlob(m, e.pattern)) ?? null : null;
      if (!p) { cost = null; break; }
      cost += (s.in * p.input + s.cacheRead * p.cached + s.out * p.output) / 1e6;
    }
    all.push({
      session: r.conversation_id,
      parent: r.parent_conversation_id || null,
      directory: parseAgyDir(r.workspace_uris),
      agent: r.agent_name || null,
      model,
      cost,
      costEstimated: true,
      tokens,
      lastMs,
    });
  }

  const byId = new Map(all.map(s => [s.session, s]));
  const out = [];
  for (const s of all) {
    if (skipTmp(s.directory, bank)) continue;
    const week = isoWeek(new Date(rootOf(s, byId).lastMs));
    if (week !== targetWeek) continue;
    out.push({
      week,
      platform: 'agy',
      session: s.session,
      parent: s.parent,
      agent: s.agent,
      model: s.model,
      project: s.directory ? projectOf(s.directory) : '',
      cost: s.cost,
      costEstimated: s.costEstimated,
      tokens: s.tokens,
      unmatched: 0,
    });
  }
  return out;
}

export function computeMeasures(rows, week) {
  const pi = week <= '2026-W47' ? ['pi'] : [];
  const gapOf = {
    'claude-code': mine => (mine.some(r => r.cost === null) ? ['router-db'] : []),
    opencode: mine => (mine.length ? [] : ['opencode-db']),
    agy: mine => (!mine.length ? ['agy-data'] : [
      ...(mine.some(r => r.cost === null) ? ['cost'] : []),
      ...(mine.some(r => r.costEstimated) ? ['cost-estimated'] : []),
    ]),
  };

  const perPlatform = (id, pick, unit) =>
    Object.entries(gapOf).map(([pf, g]) => {
      const mine = rows.filter(r => r.platform === pf);
      const sessions = new Set(mine.map(r => r.parent ?? r.session));
      return {
        id: `${id}.${pf}`,
        period: week,
        value: mine.length ? pick(mine, sessions) : null,
        n: sessions.size,
        unit,
        missing: [...pi, ...g(mine)],
      };
    });

  const costSum = rs => {
    const known = rs.filter(r => r.cost !== null);
    return known.length ? known.reduce((a, r) => a + r.cost, 0) : null;
  };
  const cacheHit = rs => {
    const t = rs.reduce((a, r) => ({
      read: a.read + r.tokens.cacheRead,
      all: a.all + r.tokens.in + r.tokens.cacheRead + r.tokens.cacheWrite,
    }), { read: 0, all: 0 });
    return t.all ? t.read / t.all : null;
  };

  const groupBy = (id, keyFn) => {
    const map = new Map();
    for (const r of rows) {
      const k = keyFn(r) || 'unknown';
      const g = map.get(k);
      if (g) g.push(r);
      else map.set(k, [r]);
    }
    return [...map]
      .map(([k, rs]) => {
        const known = rs.filter(r => r.cost !== null);
        return {
          id: `${id}.${k}`,
          period: week,
          value: known.length ? known.reduce((s, r) => s + r.cost, 0) : null,
          n: rs.length,
          unit: 'usd',
          missing: [
            ...pi,
            ...(known.length < rs.length ? ['cost'] : []),
            ...(rs.some(r => r.costEstimated) ? ['cost-estimated'] : []),
          ],
        };
      })
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.id.localeCompare(b.id));
  };

  const isSubagent = r => Boolean(r.parent) || (typeof r.agent === 'string' && r.agent !== '' && r.agent !== 'main');
  const known = rows.filter(r => r.cost !== null);
  const subRows = known.filter(isSubagent);
  const parentRows = known.filter(r => !isSubagent(r));
  const subUsd = subRows.reduce((s, r) => s + r.cost, 0);
  const parentUsd = parentRows.reduce((s, r) => s + r.cost, 0);
  const totalUsd = subUsd + parentUsd;
  const subMissing = [
    ...pi,
    ...(known.length < rows.length ? ['cost'] : []),
    ...(rows.some(r => r.costEstimated) ? ['cost-estimated'] : []),
  ];

  return {
    'session-cost-usd-per-week': perPlatform('session-cost-usd-per-week', costSum, 'usd'),
    'session-cache-hit-share': perPlatform('session-cache-hit-share', cacheHit, 'share'),
    'sessions-per-week': perPlatform('sessions-per-week', (_rs, s) => s.size, 'sessions'),
    'cost-by-project': groupBy('cost-by-project', r => r.project),
    'cost-by-model': groupBy('cost-by-model', r => r.model),
    'subagent-cost-share': rows.length ? [
      { id: 'subagent-cost-share', period: week, value: totalUsd > 0 ? subUsd / totalUsd : null, n: known.length, unit: 'share', missing: subMissing },
      { id: 'subagent-cost-share.subagent-usd', period: week, value: known.length ? subUsd : null, n: subRows.length, unit: 'usd', missing: subMissing },
      { id: 'subagent-cost-share.parent-usd', period: week, value: known.length ? parentUsd : null, n: parentRows.length, unit: 'usd', missing: subMissing },
    ] : [],
  };
}

function runAuditReport(id, bank, week) {
  const out = execFileSync(process.execPath, [join(ROOT, 'bin/bank.mjs'), 'audit', 'report', '--id', id, '--all', '--json'], {
    cwd: ROOT,
    env: { ...process.env, MEMORY_BANK: bank },
    encoding: 'utf8',
    maxBuffer: 1 << 25,
  });
  const parsed = JSON.parse(out);
  return (parsed.results || []).filter(r => r.period === week);
}

function compareMeasure(expectedList, actualList) {
  const expMap = new Map(expectedList.map(r => [r.id, r]));
  const actMap = new Map(actualList.map(r => [r.id, r]));
  const ids = [...new Set([...expMap.keys(), ...actMap.keys()])];
  return ids.map(id => {
    const exp = expMap.get(id) ?? null;
    const act = actMap.get(id) ?? null;
    if (!exp) return { id, expected: null, actual: act.value, expN: null, actN: act.n, delta: null, verdict: 'MISSING_IN_EXPECTED', expMissing: null, actMissing: act.missing };
    if (!act) return { id, expected: exp.value, actual: null, expN: exp.n, actN: null, delta: null, verdict: 'MISSING_IN_ACTUAL', expMissing: exp.missing, actMissing: null };
    const delta = (exp.value !== null && act.value !== null) ? exp.value - act.value : null;
    const nMatch = exp.n === act.n;
    const missMatch = JSON.stringify(exp.missing) === JSON.stringify(act.missing);
    let verdict;
    if (exp.value === act.value && nMatch && missMatch) verdict = 'MATCH';
    else if (delta !== null && Math.abs(delta) <= ROUND_EPS && nMatch && missMatch) verdict = 'ROUNDING';
    else verdict = 'MISMATCH';
    return {
      id,
      expected: exp.value,
      actual: act.value,
      expN: exp.n,
      actN: act.n,
      delta,
      verdict,
      expMissing: exp.missing,
      actMissing: act.missing,
    };
  });
}

async function main() {
  const args = process.argv.slice(2);
  let week = '2026-W47';
  let bank = BANK;
  let json = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--week' && args[i + 1]) week = args[++i];
    else if (args[i] === '--bank' && args[i + 1]) bank = args[++i];
    else if (args[i] === '--json') json = true;
  }

  const claude = await collectClaude(week, bank);
  const opencode = await collectOpencode(week, bank);
  const agy = await collectAgy(week, bank);
  const rawRows = [...claude, ...(opencode ?? []), ...(agy ?? [])];
  const expected = computeMeasures(rawRows, week);

  const measureIds = [
    'session-cost-usd-per-week',
    'session-cache-hit-share',
    'sessions-per-week',
    'cost-by-project',
    'cost-by-model',
    'subagent-cost-share',
  ];

  const comparisons = {};
  for (const id of measureIds) {
    const actual = runAuditReport(id, bank, week);
    comparisons[id] = compareMeasure(expected[id], actual);
  }

  const result = {
    week,
    bank,
    rawRowCounts: {
      claude: claude.length,
      opencode: opencode ? opencode.length : null,
      agy: agy ? agy.length : null,
      total: rawRows.length,
    },
    comparisons,
  };

  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`Reconciliation for ${week} (bank: ${bank})`);
  console.log(`Raw rows: total=${rawRows.length} (claude=${claude.length}, opencode=${opencode?.length ?? 'null'}, agy=${agy?.length ?? 'null'})\n`);
  for (const id of measureIds) {
    console.log(`## ${id}`);
    for (const c of comparisons[id]) {
      console.log(`  ${c.id}: expected=${c.expected} (n=${c.expN}) | actual=${c.actual} (n=${c.actN}) | delta=${c.delta} | ${c.verdict}`);
    }
    console.log('');
  }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) main();
