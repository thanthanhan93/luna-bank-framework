// Curate script layer: prep, validate, verify, commit. Spec: docs/proposals/2026-10-24-curate-role-split.md (decisions 3, 6, 8, 9, 10).
// Loaded from bank.mjs by dynamic import (lazy: hook startup cost). May import leaf modules, never bank.mjs.
// The LLM roles (extractor, writer) only write JSON/notes into the run dir and knowledge/; this file is the only writer of backlog, markers and the commit.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { unitHash, isCuratedText, parse, setFm } from './frontmatter.mjs';
import { BANK, gitBank, dirs, mds, load2, project } from './paths.mjs';
import { backlogCmd, slug, okId } from './backlog.mjs';
import { checkData } from './check.mjs';
import { isStub, logState, stubNoise } from './logs.mjs';
import { syncBank } from './sync.mjs';

const LABELS = ['fact', 'lesson', 'todo', 'drop'], DROP_REASONS = ['in-repo', 'not-durable'], STATUSES = ['new', 'updated', 'dup', 'skip'], WRITES = ['new', 'updated'];
const DRAFT_SKIPS = ['no-evidence', 'user-ordered'];
const RUN_RE = /^\d{8}-\d{6}-\w[\w.-]*$/;
const SLUG = '[a-z0-9][a-z0-9-]*', one = s => String(s).replace(/\s+/g, ' ').trim();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const readJson = f => JSON.parse(readFileSync(f, 'utf8'));
const writeJson = (f, o) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, JSON.stringify(o, null, 1) + '\n'); };
const sessionOf = t => t.match(/^session:\s*(\S+)/m)?.[1] || '';
export { unitHash }; // re-exported from frontmatter.mjs for tests
const numbered = t => t.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');

// ---- pure helpers (exported for tests) ----

// Pair each log with the stub of the same session:; stubs left over are orphans. logs/stubs: [{f, session}].
export function pairUnits(logs, stubs) {
  const used = new Set(), units = [];
  for (const l of logs) { const st = l.session ? stubs.find(s => s.session === l.session) : null; if (st) used.add(st.f); units.push({ log: l.f, stub: st?.f || null }); }
  return { units, orphans: stubs.filter(s => !used.has(s.f)).map(s => s.f) };
}

// Unit text as the extractor reads it (same shape as eval/curate-pilot/run.mjs unitText).
export const unitText = (u, logText, stubText) => `=== UNIT ${u.log} ===\n--- log ${u.log} (line-numbered) ---\n${numbered(logText)}\n` + (u.stub ? `--- stub ${u.stub} (line-numbered) ---\n${numbered(stubText)}\n` : '');

// Validate one batch object. unitsInfo: [{log, lines, stub?, stubLines?}]; a candidate may set `log` to the unit's stub (line checked against stubLines); has(rel): bank-relative file exists.
// Extractor schema: {line, claim, label, scope, reason}; drop reason in-repo|not-durable; `target`/`match` rejected. Every cand gets id `<log>:<line>:<k>` (k = order among claims on one line).
// Returns {errors: ['<log>: <problem>'], cands}.
export function validateBatch(obj, unitsInfo, proj, has) {
  const errors = [], cands = [], seen = new Map(), slugRe = new RegExp(`^${SLUG}$`);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { errors: ['(batch): not a JSON object keyed by log file'], cands };
  const logs = new Set(unitsInfo.map(u => u.log));
  for (const k of Object.keys(obj)) if (!logs.has(k)) errors.push(`${k}: key is not a unit of this batch`);
  for (const u of unitsInfo) {
    const arr = obj[u.log];
    if (!Array.isArray(arr) || !arr.length) { errors.push(`${u.log}: no key or empty candidate list`); continue; }
    arr.forEach((c, i) => {
      const bad = m => errors.push(`${u.log}: #${i + 1}: ${m}`);
      if (!c || typeof c !== 'object') return bad('not an object');
      if (!LABELS.includes(c.label)) return bad(`label '${c.label}' not in ${LABELS.join('|')}`);
      const fromStub = c.log != null && u.stub && c.log === u.stub, max = fromStub ? u.stubLines : u.lines, clog = fromStub ? u.stub : u.log;
      if (c.log != null && c.log !== u.log && !fromStub) return bad(`log '${c.log}' is not this unit's log or stub`);
      const lineOk = Number.isInteger(c.line) && c.line >= 1 && c.line <= max;
      if (!lineOk) bad(`line ${JSON.stringify(c.line)} not an integer in 1..${max}`);
      if (typeof c.claim !== 'string' || !c.claim.trim()) bad('empty claim');
      for (const key of ['target', 'match']) if (key in c) bad(`'${key}' is not allowed`);
      let out = { ...c, log: clog };
      if (c.label === 'drop') {
        if (typeof c.reason !== 'string' || !c.reason.trim()) bad('drop without reason');
        else if (!DROP_REASONS.includes(c.reason)) bad(`drop reason '${c.reason}' not in ${DROP_REASONS.join('|')}`);
      } else {
        const s = c.scope;
        if (typeof s !== 'string' || !(s === proj || s === 'global' || slugRe.test(s))) bad(`${c.label} scope '${s}' must be <project>|global`);
        // D4: another project's point goes to that project when it exists; otherwise dropped, run goes on.
        else if (s !== proj && s !== 'global' && !has(`knowledge/${s}`) && !has(`work/${s}`)) out = { ...out, label: 'drop', reason: `unknown-project:${s}` };
      }
      if (lineOk) { const key = `${clog}:${c.line}`, n = (seen.get(key) || 0) + 1; seen.set(key, n); out.id = `${key}:${n}`; }
      cands.push(out);
    });
  }
  return { errors, cands };
}

// `git status --porcelain -z` text -> [{line, path}] (line: the `XY path` entry; rename: new path, the extra source field is consumed).

// Writer report `{target, status, summary}` (docs/proposals/2026-10-26-curate-simplify.md Writer); `claims` = ids of the target's group in dedup-fact.json, attached by the script.
// Derived: slug = last segment of target, path = knowledge/<target>.md, src = log names of the claim ids.
const logOf = id => String(id).replace(/:\d+:\d+$/, '');
export const reportSlug = r => String(r.target).split('/').pop();
export const reportPath = r => `knowledge/${r.target}.md`;
export const reportSrc = r => [...new Set([].concat(r.claims || []).map(logOf))];

// Writer reports + todo candidates -> summary lines (also the commit body head).
// `closed`: todo targets closed under backlog/done/ -> printed `todo-closed`, not as applied.
export function summaryLines(reports, todos, closed = new Set(), claims = new Map()) {
  const lines = [];
  for (const r of reports) {
    if (r.status === 'skip') for (const id of skipIds(r.summary) || []) lines.push(`off-topic ${id}: ${one(claims.get(id) || '')} (src: ${String(id).replace(/:\d+$/, '')})`);
    else lines.push(`${r.status} ${reportSlug(r)}: ${one(r.summary || '')} (src: ${reportSrc(r).join(', ')})`);
  }
  return [...lines, ...todos.map(t => `${closed.has(t.target) ? 'todo-closed' : 'todo'} ${t.target}: ${one(t.claim)} (src: ${t.log})`)];
}

export function skipIds(summary) {
  if (typeof summary !== 'string' || !summary.startsWith('off-topic:')) return null;
  const rest = summary.slice('off-topic:'.length);
  const ids = rest.split(',').map(s => s.trim()).filter(Boolean);
  return ids.length ? ids : null;
}

// Writer report schema (docs/map.md): {target: <scope>/<slug>, status: new|updated|dup|skip, summary}. Returns problems ([] = ok).
export function validateReport(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['not an object'];
  const tOk = typeof r.target === 'string' && /^[^/]+\/[^/]+$/.test(r.target) && !r.target.split('/').some(s => s === '.' || s === '..');
  if (!tOk) e.push(`target '${r.target}' must be <scope>/<slug>`);
  if (!STATUSES.includes(r.status)) e.push(`status '${r.status}' not in ${STATUSES.join('|')}`);
  if (typeof r.summary !== 'string' || !r.summary.trim()) e.push('summary missing');
  return e;
}

// Append `line` to the Todo: section of a backlog item (idempotent: exact line already present -> unchanged).
export function appendTodo(content, line) {
  if (content.split('\n').includes(line)) return content;
  const ls = content.split('\n'), i = ls.findIndex(l => /^Todo:\s*$/.test(l));
  if (i < 0) return content.replace(/\n*$/, '\n') + `Todo:\n${line}\n`;
  let j = i + 1; while (j < ls.length && /^(\s*-\s|\s+\S)/.test(ls[j])) j++;
  ls.splice(j, 0, line);
  return ls.join('\n');
}

// Commit body outcome lines: one per unit log (OUTCOME_RE format) + noise stubs.
export function outcomeLines({ units, noise }, reports, todos, drops, rules, closed = new Set()) {
  const by = (list, f) => list.filter(f), outs = [];
  for (const u of units) {
    const o = [...by(reports, r => reportSrc(r).some(x => x === u.log || (u.stub && x === u.stub))).map(r => `${WRITES.includes(r.status) ? 'knowledge' : r.status}:${reportSlug(r)}`),
      ...by(todos, t => t.log === u.log || t.log === u.stub).map(t => `${closed.has(t.target) ? 'todo-closed' : 'todo'}:${t.target}`),
      ...by(rules, r => r.src === u.log || (u.stub && r.src === u.stub)).map(r => `rules:${r.path.split('/').pop()}(${r.outcome})`),
      ...by(drops, d => d.log === u.log || d.log === u.stub).map(d => `dropped:${one(d.reason).slice(0, 60)}`)];
    outs.push(`- ${u.log} -> ${[...new Set(o)].join(', ') || 'none'}`);
  }
  for (const n of noise) outs.push(`- ${n} -> noise`);
  return outs;
}

// ---- command ----

const parseArgs = a => { const o = { _: [] }; for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) { const k = a[i].slice(2); o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; } else o._.push(a[i]); } return o; };

export function curateCmd(sub, args) {
  const o = parseArgs(args);
  const git = (...a) => { try { return gitBank(...a); } catch (e) { throw new Error(`git ${a.find(x => !x.startsWith('--'))}: ${one(e.stderr || e.message)}`); } };
  const cacheDir = join(BANK, '.cache', 'curate'), has = rel => existsSync(join(BANK, rel));
  // id => closed under work/<p>/backlog/done/<id>-<YYYY-MM-DD>.md (dir listed once; missing dir = none)
  const doneChecker = p => { const d = join(BANK, 'work', p, 'backlog', 'done'), names = existsSync(d) ? readdirSync(d) : []; return id => { const re = new RegExp(`^${esc(id)}-\\d{4}-\\d{2}-\\d{2}\\.md$`); return names.some(n => re.test(n)); }; };
  // todo targets with no open backlog file that are closed under backlog/done/
  const closedTargets = (p, todos) => { const isDone = doneChecker(p); return new Set(todos.map(t => t.target).filter(id => !has(`work/${p}/backlog/${id}.md`) && isDone(id))); };
  try {
    if (sub === 'prep') return prep();
    const run = typeof o.run === 'string' ? o.run : '';
    if (!RUN_RE.test(run) || !existsSync(join(cacheDir, run, 'units.json'))) { console.error(`bank: curate ${sub}: need --run <id> of an existing run (curate prep)`); return 2; }
    const R = { run, dir: join(cacheDir, run), ...readJson(join(cacheDir, run, 'units.json')) };
    return { validate, verify: o.dedup ? verifyDedup : verify, todos, apply, commit }[sub](R);
  } catch (e) { console.error(`bank: curate ${sub}: ${e.message}`); return 1; }

  function prep() {
    if (o.units !== undefined) { console.error('bank: curate prep: --units was removed; plain `curate prep` runs the units pipeline'); return 2; }
    const all = !!o.all, batch = o.batch === undefined ? 3 : Number(o.batch);
    if (!Number.isInteger(batch) || batch < 1) { console.error('bank: curate prep: --batch needs an integer >= 1'); return 2; }
    const projs = all ? dirs(join(BANK, 'work')).sort() : [typeof o.project === 'string' ? o.project : project()];
    if (!all && !/^\w[\w.-]*$/.test(projs[0] || '')) { console.error('bank: curate prep needs a project (git repo or --project <name>) or --all'); return 2; }
    const latest = o.latest === undefined ? 0 : Number(o.latest);
    if (!Number.isInteger(latest) || latest < 0) { console.error('bank: curate prep: --latest needs an integer >= 1'); return 2; }
    const skip = o['skip-session'];
    if (skip !== undefined && (typeof skip !== 'string' || skip.length < 8)) { console.error('bank: curate prep: --skip-session needs a session id (full or a prefix of >= 8 chars)'); return 2; }
    mkdirSync(join(BANK, '.cache'), { recursive: true });
    if (!existsSync(join(BANK, '.cache', '.gitignore'))) writeFileSync(join(BANK, '.cache', '.gitignore'), '*\n'); // same self-ignore as bank.db
    const stamp = new Date().toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');
    for (const p of projs) {
      const dir = join(BANK, 'work', p, 'log'), now = Date.now();
      let skipped = 0;
      const E = mds(dir).map(f => { const t = load2(join(dir, f)), pp = parse(t); return { f, text: t, session: sessionOf(t), fm: pp.fm, S: logState(join(dir, f), f, pp, now) }; })
        .filter(e => !isCuratedText(e.text)).filter(e => !skip || !(e.session.startsWith(skip) || (isStub(e.f) && e.f.match(/-stub-([^.]+)\.md$/)?.[1] === skip.slice(0, 8))) || (skipped++, false));
      if (skipped) console.log(`skip session ${skip}: ${skipped} files`);
      if (!E.length) { console.log(`${p}: nothing to curate`); continue; }
      const logs = E.filter(e => !isStub(e.f)), stubs = E.filter(e => isStub(e.f)), byF = Object.fromEntries(E.map(e => [e.f, e]));
      const { units, orphans } = pairUnits(logs, stubs), keep = [], noise = [];
      for (const u of units) { const l = byF[u.log], s = u.stub && byF[u.stub]; if (l.S && !l.S.fresh && !(s?.S?.liveTr)) keep.push(u); }
      for (const f of orphans) { const e = byF[f]; if (!e.S || e.S.fresh || e.S.liveTr) continue; if (stubNoise(e.text)) noise.push(f); else keep.push({ log: f, stub: null, orphan: true }); }
      keep.sort((a, b) => a.log < b.log ? -1 : a.log > b.log ? 1 : 0); // log names are YYYY-MM-DD-HHMM: sort by name = time, so batches run in time order and --latest keeps the newest N (orphans included)
      if (latest && keep.length > latest) keep.splice(0, keep.length - latest);
      if (!keep.length && !noise.length) { console.log(`${p}: nothing to curate (all fresh)`); continue; }
      const started = Date.now(), run = `${stamp}-${p}`, rdir = join(cacheDir, run), nb = Math.ceil(keep.length / batch);
      mkdirSync(rdir, { recursive: true });
      const files = Object.fromEntries([...keep.flatMap(u => [u.log, u.stub].filter(Boolean)), ...noise].map(f => [f, unitHash(readFileSync(join(dir, f), 'utf8'))]));
      writeJson(join(rdir, 'units.json'), { project: p, run, batch, units: keep, noise, files, started });
      for (let k = 0; k < nb; k++) writeFileSync(join(rdir, `batch-${k + 1}.prompt.md`), keep.slice(k * batch, (k + 1) * batch).map(u => unitText(u, byF[u.log].text, u.stub ? byF[u.stub].text : '')).join('\n'));
      console.log(`run ${run} ${p}: ${keep.length} units in ${nb} batches, ${noise.length} noise, dir ${rdir}`);
    }
    return 0;
  }
  function validate(R) {
    const n = Math.ceil(R.units.length / R.batch), errs = [], failed = [], c = { fact: new Map(), lesson: [], todo: [], drop: [] };
    for (let k = 1; k <= n; k++) {
      const nl = f => load2(join(BANK, 'work', R.project, 'log', f)).split('\n').length;
      const info = R.units.slice((k - 1) * R.batch, k * R.batch).map(u => ({ log: u.log, lines: nl(u.log), stub: u.stub || null, ...(u.stub ? { stubLines: nl(u.stub) } : {}) }));
      const f = join(R.dir, `batch-${k}.json`), e = [];
      let obj; try { obj = readJson(f); } catch (x) { e.push(existsSync(f) ? `invalid JSON: ${x.message}` : `missing batch-${k}.json`); }
      if (!e.length) { const v = validateBatch(obj, info, R.project, has); e.push(...v.errors); for (const x of v.cands) x.label === 'fact' ? (c.fact.get(x.scope) || c.fact.set(x.scope, []).get(x.scope)).push(x) : c[x.label].push(x); }
      if (e.length) { failed.push(k); errs.push(...e.map(m => `batch-${k}: ${m}`)); }
    }
    if (failed.length) { for (const m of errs) console.log(m); console.log(`failed: ${failed.join(',')}`); return 1; }
    const TAG = /\s*\(backlog ([a-z0-9][a-z0-9-]*)\)\s*$/, todos = c.todo.map(x => ({ ...x, tag: x.claim.match(TAG)?.[1] || null }));
    const din = x => ({ id: x.id, scope: x.scope, claim: x.claim });
    writeJson(join(R.dir, 'dedup-in-fact.json'), [...c.fact.values()].flat().map(din));
    writeJson(join(R.dir, 'dedup-in-lesson.json'), c.lesson.map(din));
    writeJson(join(R.dir, 'dedup-in-todo.json'), todos.map(x => ({ ...din(x), tag: x.tag })));
    writeJson(join(R.dir, 'drops.json'), c.drop);
    console.log(`validated ${n} batches: ${[...c.fact.values()].flat().length} facts in ${c.fact.size} scopes, ${c.lesson.length} lessons, ${c.todo.length} todos, ${c.drop.length} drops`);
    return 0;
  }

  function readReportFiles(R) { const d = join(R.dir, 'writer'); return existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.json')).sort().map(f => [].concat(readJson(join(d, f)))) : []; }
  // dedup-fact.json -> Map target -> claim ids (a repeated target merges)
  function factGroups(R) { const f = join(R.dir, 'dedup-fact.json'), m = new Map(); if (existsSync(f)) for (const g of readJson(f)) if (g && typeof g.target === 'string' && Array.isArray(g.claims)) m.set(g.target, [...(m.get(g.target) || []), ...g.claims]); return m; }
  // dedup-lesson.json -> Map target -> claim ids (a repeated target merges)
  function lessonGroups(R) { const f = join(R.dir, 'dedup-lesson.json'), m = new Map(); if (existsSync(f)) for (const g of readJson(f)) if (g && typeof g.target === 'string' && Array.isArray(g.claims)) m.set(g.target, [...(m.get(g.target) || []), ...g.claims]); return m; }
  // dedup-in-fact.json -> Map id -> claim text (missing file: empty map)
  function claimText(f) { return existsSync(f) ? new Map(readJson(f).map(x => [x.id, x.claim])) : new Map(); }
  // writer reports with `claims` attached from dedup-fact.json (the script derives src from them);
  // a mixed target: a skip report's claims = the ids it lists, a non-skip report loses the target's skipped ids
  function readReports(R) {
    const gs = factGroups(R), rs = readReportFiles(R).flat().map(r => r && typeof r === 'object' ? { ...r, claims: gs.get(r.target) || [] } : r);
    const skipped = new Map();
    for (const r of rs) if (r && typeof r === 'object' && r.status === 'skip') { const s = skipped.get(r.target) || new Set(); for (const id of skipIds(r.summary) || []) s.add(id); skipped.set(r.target, s); }
    return rs.map(r => r && typeof r === 'object' ? { ...r, claims: r.status === 'skip' ? (skipIds(r.summary) || []) : r.claims.filter(id => !skipped.get(r.target)?.has(id)) } : r);
  }
  // Unit files (logs + stubs + noise stubs) must still exist and match their prep hash (commit's own curated: line ignored).
  function unitProblems(R) {
    const out = [];
    for (const [f, h] of Object.entries(R.files || {})) { const rel = `work/${R.project}/log/${f}`; if (!has(rel)) out.push(`unit file missing: ${rel}`); else if (unitHash(readFileSync(join(BANK, rel), 'utf8')) !== h) out.push(`unit file edited during run: ${rel}`); }
    return out;
  }
  function verify(R) {
    const p = R.project;
    if (!Number.isFinite(R.started)) { console.error('bank: curate verify: run predates verify; rerun curate prep'); return 1; }
    const todosDoneFile = join(R.dir, 'todos-done.json'), todos = existsSync(todosDoneFile) ? readJson(todosDoneFile) : [];
    const closed = closedTargets(p, todos);
    const reports = readReports(R), bad = [], gs = factGroups(R), fin = join(R.dir, 'dedup-in-fact.json');
    if (!existsSync(join(R.dir, 'dedup-fact.json')) && existsSync(fin) && readJson(fin).length) bad.push('dedup-fact.json missing');
    const okReports = [];
    for (const r of reports) { const pr = validateReport(r); if (pr.length) bad.push(`bad writer report ${r?.target ?? '?'}: ${pr.join('; ')}`); else if (!gs.has(r.target)) bad.push(`bad writer report ${r.target}: target not in dedup-fact.json`); else okReports.push(r); }
    const reported = new Set(okReports.map(r => r.target));
    for (const [t, ids] of gs) if (!reported.has(t)) for (const id of ids) bad.push(`fact id ${id} in no writer report (target ${t})`);
    for (const r of okReports) {
      if (r.status !== 'skip') continue;
      if (typeof r.summary !== 'string' || !r.summary.startsWith('off-topic:')) { bad.push(`skip report ${r.target} summary must start with 'off-topic: '`); continue; }
      const ids = skipIds(r.summary);
      if (!ids) { bad.push(`skip report ${r.target} has no claim ids`); continue; }
      const group = new Set(gs.get(r.target) || []);
      for (const id of ids) if (!group.has(id)) bad.push(`skip report ${r.target} names claim ${id} not in target's group`);
    }
    const byTarget = new Map();
    for (const r of okReports) { const list = byTarget.get(r.target) || []; list.push(r); byTarget.set(r.target, list); }
    for (const [t, list] of byTarget) {
      if (list.every(r => r.status === 'skip')) {
        const group = gs.get(t) || [];
        const listed = new Set(list.flatMap(r => skipIds(r.summary) || []));
        const unlisted = group.filter(id => !listed.has(id));
        if (unlisted.length) bad.push(`skip-only target ${t} unlisted claims: ${unlisted.join(', ')}`);
      }
    }
    bad.push(...unitProblems(R));
    const mt = rel => { try { return statSync(join(BANK, rel)).mtimeMs; } catch { return null; } }; // null: missing
    const written = new Set(okReports.filter(r => WRITES.includes(r.status)).map(reportPath));
    for (const r of okReports) {
      const path = reportPath(r), m = mt(path), slug = reportSlug(r);
      if (WRITES.includes(r.status) && (m === null || m < R.started)) bad.push(`false receipt: ${r.status} ${slug} but ${path} not written during run`);
      else if (!WRITES.includes(r.status) && m !== null && m >= R.started && !written.has(path)) bad.push(`false receipt: ${r.status} ${slug} but ${path} changed during run`);
    }
    const dff = join(R.dir, 'drafts.json'), dlf = join(R.dir, 'dedup-lesson.json');
    if (existsSync(dff) || existsSync(dlf)) {
      const lessonTargets = new Set((existsSync(dlf) ? readJson(dlf) : []).map(x => x?.target).filter(Boolean));
      if (!existsSync(dff)) {
        if (lessonTargets.size) bad.push('drafts.json missing');
      } else {
        const drafts = readJson(dff);
        if (!Array.isArray(drafts)) bad.push('drafts.json is not an array');
        else {
          const draftTargets = new Set();
          for (const d of drafts) {
            if (!d || typeof d.target !== 'string') { bad.push(`bad draft entry: ${JSON.stringify(d)}`); continue; }
            if (draftTargets.has(d.target)) bad.push(`duplicate draft target ${d.target}`);
            draftTargets.add(d.target);
            if (!lessonTargets.has(d.target)) bad.push(`draft target ${d.target} not in dedup-lesson.json`);
            if (d.skip !== undefined) {
              if (!DRAFT_SKIPS.includes(d.skip)) bad.push(`draft ${d.target}: bad skip reason '${d.skip}'`);
            } else if (!existsSync(join(R.dir, d.target))) {
              bad.push(`draft ${d.target}: staged file missing`);
            }
          }
          for (const t of lessonTargets) if (!draftTargets.has(t)) bad.push(`missing draft for target ${t}`);
        }
      }
    }
    if (bad.length) { for (const m of bad) console.log(m); console.log('verify failed'); return 1; }
    const sum = summaryLines(reports, todos, closed, claimText(fin));
    writeFileSync(join(R.dir, 'summary.txt'), sum.join('\n') + (sum.length ? '\n' : ''));
    if (sum.length) console.log(sum.join('\n')); else console.log('(no knowledge or todo changes)');
    console.log(`verified ${reports.length} reports`);
    return 0;
  }

  // Id-set check shared by verify --dedup and todos: out is an array of {target, claims:[id]}, every id of `want` exactly once, none invented. each(g, e) runs per well-formed group. Returns messages.
  function groupErrors(want, out, each = () => {}) {
    if (!Array.isArray(out)) return ['not an array'];
    const bad = [], e = m => bad.push(m), seen = new Set();
    for (const g of out) {
      if (!g || typeof g.target !== 'string' || !Array.isArray(g.claims)) { e(`bad group ${JSON.stringify(g)}`); continue; }
      for (const id of g.claims) { if (seen.has(id)) e(`duplicate id ${id}`); else if (!want.has(id)) e(`invented id ${id}`); seen.add(id); }
      each(g, e);
    }
    for (const id of want) if (!seen.has(id)) e(`lost id ${id}`);
    return bad;
  }

  // verify --dedup: per kind (fact, lesson) dedup-<kind>.json vs dedup-in-<kind>.json: id set equal, each id once, target/scope_changed scope is `global` or an existing project.
  function verifyDedup(R) {
    const bad = [], okScope = s => s === 'global' || (/^\w[\w.-]*$/.test(s) && (has(`knowledge/${s}`) || has(`work/${s}`)));
    for (const kind of ['fact', 'lesson']) {
      const fin = join(R.dir, `dedup-in-${kind}.json`), fout = join(R.dir, `dedup-${kind}.json`), pre = m => `dedup-${kind}: ${m}`;
      if (!existsSync(fin)) continue;
      const want = new Set(readJson(fin).map(x => x.id));
      if (!existsSync(fout)) { if (want.size) bad.push(pre(`dedup-${kind}.json missing`)); continue; }
      bad.push(...groupErrors(want, readJson(fout), (g, e) => {
        const parts = g.target.split('/'), scope = kind === 'lesson' ? (parts[0] === 'rules' ? parts[1] : undefined) : parts[0];
        if (!scope || !okScope(scope)) e(`unknown scope '${scope ?? ''}' in target ${g.target}`);
        if (g.scope_changed !== undefined) { const dest = typeof g.scope_changed === 'string' ? g.scope_changed.split('->')[1]?.trim() : undefined; if (!dest || !okScope(dest)) e(`unknown scope '${dest ?? ''}' in scope_changed ${JSON.stringify(g.scope_changed)}`); }
      }).map(pre));
    }
    if (bad.length) { for (const m of bad) console.log(m); return 1; }
    console.log('dedup ok');
    return 0;
  }

  // todos: dedup-todo.json (groups of dedup-in-todo.json ids) -> backlog. Open id: append; `new`: backlog add <title> (skipped when the slug item is open), append; closed id or `drop`: outcome todo-closed, nothing written.
  // Everything is checked before the first write. Rerun appends nothing twice (appendTodo skips an existing line, `new` reuses the open item). Writes todos-done.json.
  function todos(R) {
    const p = R.project, fin = join(R.dir, 'dedup-in-todo.json'), fout = join(R.dir, 'dedup-todo.json');
    if (!existsSync(fin)) { console.error('bank: curate todos: run curate validate first'); return 1; }
    const ins = new Map(readJson(fin).map(x => [x.id, x])), isDone = doneChecker(p), openFile = id => join(BANK, 'work', p, 'backlog', `${id}.md`);
    const out = existsSync(fout) ? readJson(fout) : ins.size ? null : [];
    const plan = [], bad = out === null ? ['dedup-todo.json missing'] : groupErrors(new Set(ins.keys()), out, (g, e) => {
      const items = g.claims.map(id => ins.get(id)).filter(Boolean), title = typeof g.title === 'string' ? one(g.title) : '';
      if (g.target === 'drop') return plan.push({ kind: 'closed', g, items });
      if (g.target === 'new') { if (!title || !slug(title)) e(`target new needs a title: ${JSON.stringify(g)}`); else plan.push({ kind: 'new', g, items, title, id: slug(title) }); return; }
      if (!okId(g.target)) e(`bad todo target '${g.target}'`);
      else if (has(`work/${p}/backlog/${g.target}.md`)) plan.push({ kind: 'open', g, items, id: g.target });
      else if (isDone(g.target)) plan.push({ kind: 'closed', g, items });
      else e(`unknown backlog item '${g.target}'`);
    });
    if (bad.length) { for (const m of bad) console.log(`dedup-todo: ${m}`); return 1; }
    const TAG = /\s*\(backlog ([a-z0-9][a-z0-9-]*)\)\s*$/, done = [];
    for (const { kind, g, items, title, id } of plan) for (const x of items) {
      const tag = x.tag || x.claim.match(TAG)?.[1] || null, claim = one(x.claim.replace(TAG, '')), log = logOf(x.id);
      if (kind === 'closed') { done.push({ id: x.id, target: tag || g.target, log, claim, outcome: 'todo-closed' }); continue; }
      const closedTag = kind === 'new' && tag && !has(`work/${p}/backlog/${tag}.md`) && isDone(tag) ? tag : null;
      if (kind === 'new' && !existsSync(openFile(id))) {
        const o = console.log; console.log = () => {};
        let rc; try { rc = backlogCmd(p, ['add', title, '--id', id, '--source', log]); } finally { console.log = o; }
        if (rc) throw new Error(`backlog add ${id} failed (exit ${rc})`);
      }
      const file = openFile(id), line = `- [ ] ${claim}${closedTag ? ` (follow-up of ${closedTag})` : ''} (src: ${log})`, cur = readFileSync(file, 'utf8'), nxt = appendTodo(cur, line);
      if (nxt !== cur) writeFileSync(file, nxt);
      done.push({ id: x.id, target: id, log, claim, outcome: 'todo' });
    }
    writeJson(join(R.dir, 'todos-done.json'), done);
    const lines = done.map(t => `${t.outcome} ${t.target}: ${t.claim} (src: ${t.log})`);
    console.log(lines.length ? lines.join('\n') : '(no todos)');
    console.log(`todos: ${done.filter(t => t.outcome === 'todo').length} applied, ${done.filter(t => t.outcome === 'todo-closed').length} closed`);
    return 0;
  }

  function apply(R) {
    const draftsFile = join(R.dir, 'drafts.json');
    if (o.show) {
      if (!existsSync(draftsFile)) return 0;
      const drafts = readJson(draftsFile);
      const lg = lessonGroups(R);
      let i = 0;
      for (const d of drafts) {
        if (d.skip) continue;
        i++;
        const bankFile = join(BANK, d.target);
        const stagedFile = join(R.dir, d.target);
        const kind = d.from ? 'move' : has(d.target) ? 'EDIT' : 'NEW';
        const oldPath = has(d.target) ? bankFile : '/dev/null';
        console.log(`${i}. ${kind} ${d.target}`);
        if (d.quote) console.log(`quote: ${d.quote}`);
        const claim = lg.get(d.target)?.[0];
        if (claim) console.log(`src: ${claim.split(':')[0]}`);
        let diffOut = '';
        try {
          diffOut = execFileSync('git', ['diff', '--no-index', oldPath, stagedFile], { encoding: 'utf8' });
        } catch (e) {
          diffOut = e.stdout || '';
        }
        if (diffOut) process.stdout.write(diffOut);
      }
      return 0;
    }
    if (o.yes !== undefined) {
      if (!existsSync(draftsFile)) return 0;
      const drafts = readJson(draftsFile);
      const nonSkip = drafts.filter(d => !d.skip);
      for (const d of nonSkip) {
        if (!d.target || !d.target.startsWith('rules/') || d.target.split('/').some(s => s === '..')) {
          console.error(`bank: curate apply: target path outside rules/ or containing '..': ${d.target}`);
          return 1;
        }
      }
      const chosen = new Set(
        String(o.yes).split(',').map(s => Number(s.trim())).filter(n => Number.isInteger(n) && n >= 1)
      );
      const today = new Date().toISOString().slice(0, 10);
      const applyLog = [];
      for (let i = 0; i < nonSkip.length; i++) {
        const d = nonSkip[i];
        const num = i + 1;
        if (chosen.has(num)) {
          const stagedFile = join(R.dir, d.target);
          const raw = readFileSync(stagedFile, 'utf8');
          const dest = join(BANK, d.target);
          const oldCreated = existsSync(dest) ? readFileSync(dest, 'utf8').match(/^---\n[\s\S]*?^created:[ \t]*(.+?)[ \t]*$/m)?.[1] : null; // an EDIT keeps the rule's creation date
          const oldSource = existsSync(dest) ? readFileSync(dest, 'utf8').match(/^---\n[\s\S]*?^source:[ \t]*(.+?)[ \t]*$/m)?.[1] : null; // an EDIT appends to the rule's source
          const quote = d.quote || '';
          const source = !oldSource ? quote : (!quote || oldSource.includes(quote)) ? oldSource : `${oldSource}; ${quote}`;
          const content = setFm(raw, {
            source,
            created: oldCreated || today,
            summary: d.summary || '',
          });
          mkdirSync(join(dest, '..'), { recursive: true });
          writeFileSync(dest, content);
          let outcome = 'written';
          if (d.from && existsSync(join(BANK, d.from))) {
            rmSync(join(BANK, d.from));
            outcome = 'moved';
          }
          applyLog.push({ target: d.target, outcome });
        } else {
          applyLog.push({ target: d.target, outcome: 'declined' });
        }
      }
      writeJson(join(R.dir, 'apply.json'), applyLog);
      return 0;
    }
    return 0;
  }

  function commit(R) {
    const p = R.project;
    const draftsFile = join(R.dir, 'drafts.json'), applyFile = join(R.dir, 'apply.json');
    if (existsSync(draftsFile)) {
      const drafts = readJson(draftsFile);
      if (Array.isArray(drafts) && drafts.some(d => !d?.skip) && !existsSync(applyFile)) {
        console.error('bank: curate commit: missing apply.json; run curate apply first');
        return 1;
      }
    }
    let dec = [];
    if (existsSync(applyFile)) {
      const drafts = existsSync(draftsFile) ? readJson(draftsFile) : [];
      const srcMap = new Map((Array.isArray(drafts) ? drafts : []).filter(d => d?.src).map(d => [d.target, d.src]));
      const lg = lessonGroups(R);
      dec = (readJson(applyFile) || []).map(e => ({
        path: e.target,
        outcome: (e.outcome === 'written' || e.outcome === 'moved') ? 'approved' : 'declined',
        src: srcMap.get(e.target) || (lg.get(e.target)?.[0] ? lg.get(e.target)[0].split(':')[0] : '?'),
      }));
    }
    const approved = new Set(dec.filter(d => d.outcome === 'approved').map(d => d.path));
    if (existsSync(join(R.dir, 'committed.txt'))) { console.error(`bank: curate commit: run ${R.run} already committed (${readFileSync(join(R.dir, 'committed.txt'), 'utf8').trim()})`); return 1; }
    if (!existsSync(join(R.dir, 'summary.txt'))) { console.error('bank: curate commit: run curate verify first'); return 1; }
    for (const d of dec) if (!['approved', 'declined', 'kept'].includes(d.outcome)) { console.error(`bank: curate commit: bad decision outcome '${d.outcome}' for ${d.path}`); return 1; }
    const up = unitProblems(R); if (up.length) { for (const m of up) console.error(`bank: curate commit: ${m}`); return 1; }
    for (const x of approved) if (!x.startsWith('rules/') || x.includes('..')) { console.error(`bank: curate commit: approved rule path not allowed: ${x}`); return 1; }
    const files = [...new Set([...R.units.flatMap(u => [u.log, u.stub].filter(Boolean)), ...R.noise])].map(f => `work/${p}/log/${f}`);
    for (const rel of files) { // logs get `curated: <run> <hash>`: a later edit makes them uncurated again; stubs keep the plain run id; setFm is idempotent, a rerun restamps the same text
      const f = join(BANK, rel); let u = setFm(readFileSync(f, 'utf8'), { curated: R.run });
      if (!isStub(rel.split('/').pop())) u = setFm(u, { curated: `${R.run} ${unitHash(u).slice(0, 12)}` }); // hash the setFm-normalised text, so the stamp verifies
      writeFileSync(f, u);
    }
    const { bad, warn } = checkData(); // errors are shown, never halt
    for (const m of [...bad, ...warn]) console.log(m.startsWith('warn:') ? m : `warn: ${m}`);
    const reports = readReports(R), rd = f => existsSync(join(R.dir, f)) ? readJson(join(R.dir, f)) : [];
    const todosDoneFile = join(R.dir, 'todos-done.json');
    const todos = existsSync(todosDoneFile) ? readJson(todosDoneFile) : [], drops = rd('drops.json');
    const nk = reports.filter(r => WRITES.includes(r.status)).length, nr = dec.filter(d => d.outcome === 'approved').length;
    const closed = closedTargets(p, todos);
    const head = `curate: ${p}: ${nk} knowledge, ${nr} rules, ${todos.length} todo, ${files.length} logs`;
    const sum = summaryLines(reports, todos, closed, claimText(join(R.dir, 'dedup-in-fact.json')));
    const body = [head, '', ...sum, ...outcomeLines(R, reports, todos, drops, dec, closed), ...dec.map(d => `rules ${d.path}: ${d.outcome} (src: ${d.src || '?'})`), `run: ${R.run}`].join('\n') + '\n';
    const msg = join(R.dir, 'body.txt'); writeFileSync(msg, body);
    if (syncBank(msg)) { console.error('bank: curate commit: bank sync failed; logs stay stamped, rerun curate commit'); return 1; }
    // sync exits 0 on a failed commit (index.lock, hook, identity) and may rebase our commit: find it by its run: line, anchored so run id `a` never matches `a-2`
    const sha = git('log', '-1', '--grep', `^run: ${R.run}$`, '--format=%h').trim();
    if (!sha) { console.error(`bank: curate commit: no commit with run: ${R.run} (see bank sync line above); rerun curate commit`); return 1; }
    writeFileSync(join(R.dir, 'committed.txt'), sha + '\n');
    console.log(`committed ${sha}: ${head}`);
    return 0;
  }
}
