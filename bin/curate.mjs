// Curate script layer: prep --units, validate, stage, commit, restore. Spec: docs/proposals/2026-10-24-curate-role-split.md (decisions 3, 6, 8, 9, 10).
// Loaded from bank.mjs by dynamic import; must NOT import bank.mjs (top-level-await cycle). Everything bank-specific arrives via ctx.
// The LLM roles (extractor, writer) only write JSON/notes into the run dir and knowledge/; this file is the only writer of backlog, markers and the commit.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, utimesSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { unitHash, isCuratedText } from './frontmatter.mjs';

const LABELS = ['fact', 'lesson', 'todo', 'drop'], STATUSES = ['new', 'updated', 'invalidated', 'dup', 'already-in-bank'], WRITES = ['new', 'updated', 'invalidated'];
const RUN_RE = /^\d{8}-\d{6}-\w[\w.-]*$/;
const SLUG = '[a-z0-9][a-z0-9-]*', one = s => String(s).replace(/\s+/g, ' ').trim();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const readJson = f => JSON.parse(readFileSync(f, 'utf8'));
const writeJson = (f, o) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, JSON.stringify(o, null, 1) + '\n'); };
const sessionOf = t => t.match(/^session:\s*(\S+)/m)?.[1] || '';
export { unitHash }; // shared with bank.mjs via frontmatter.mjs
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

// Validate one batch object. unitsInfo: [{log, lines, stub?, stubLines?}]; a candidate may set `log` to the unit's stub (line checked against stubLines); has(rel): bank-relative file exists. Returns {errors: ['<log>: <problem>'], cands}.
export function validateBatch(obj, unitsInfo, proj, has, okId) {
  const errors = [], cands = [], scoped = new RegExp(`^(${esc(proj)}|${SLUG})/${SLUG}$`);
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
      if (!Number.isInteger(c.line) || c.line < 1 || c.line > max) bad(`line ${JSON.stringify(c.line)} not an integer in 1..${max}`);
      if (typeof c.claim !== 'string' || !c.claim.trim()) bad('empty claim');
      if (c.label === 'drop') {
        if (typeof c.reason !== 'string' || !c.reason.trim()) bad('drop without reason');
        if (c.target != null || c.match != null) bad('drop must have null target and match');
      } else {
        const t = c.target, isTodo = c.label === 'todo', p = typeof t === 'string' && !isTodo && scoped.test(t) ? t.split('/')[0] : null;
        // D4: another project's point goes to that project when it exists; otherwise dropped, run goes on.
        if (p && p !== proj && p !== 'global' && !has(`knowledge/${p}`) && !has(`work/${p}`)) return cands.push({ ...c, label: 'drop', reason: `unknown-project:${p}`, target: null, match: null, log: clog });
        if (typeof t !== 'string' || !(isTodo ? okId(t) : scoped.test(t))) bad(`${c.label} target '${t}' must match ${isTodo ? SLUG : `<project>/${SLUG}`}`);
        else if (c.match !== 'existing' && c.match !== 'new') bad(`match '${c.match}' must be existing|new`);
        else if (c.match === 'existing') {
          const rel = c.label === 'fact' ? `knowledge/${t}.md` : c.label === 'lesson' ? `rules/${t}.md` : `work/${proj}/backlog/${t}.md`;
          if (!has(rel)) bad(`match=existing but ${rel} is missing`);
        }
      }
      cands.push({ ...c, log: clog });
    });
  }
  return { errors, cands };
}

// `git status --porcelain -z` text -> [{line, path}] (line: the `XY path` entry; rename: new path, the extra source field is consumed).
export const parseStatus = t => { const f = t.split('\0'), out = []; for (let i = 0; i < f.length; i++) { if (!f[i]) continue; out.push({ line: f[i], path: f[i].slice(3) }); if (/^[RC]/.test(f[i])) i++; } return out; };

// Writer reports + todo candidates -> summary lines (also the commit body head).
export function summaryLines(reports, todos) {
  return [...reports.map(r => `${r.status} ${r.slug}: ${one(r.summary || '')} (src: ${[].concat(r.src || []).join(', ')})`),
    ...todos.map(t => `todo ${t.target}: ${one(t.claim)} (src: ${t.log})`)];
}

// Writer report schema (frozen; docs/map.md): {slug, status, path, summary, src}. Returns problems ([] = ok).
export function validateReport(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['not an object'];
  if (typeof r.slug !== 'string' || !r.slug.trim()) e.push('slug missing');
  if (!STATUSES.includes(r.status)) e.push(`status '${r.status}' not in ${STATUSES.join('|')}`);
  const pathOk = typeof r.path === 'string' && /^knowledge\/[^/]+\/[^/]+\.md$/.test(r.path) && !r.path.split('/').some(s => s === '.' || s === '..');
  if (WRITES.includes(r.status) ? !pathOk : r.path != null && !pathOk) e.push(`path '${r.path}' must be knowledge/<scope>/<slug>.md`);
  if (typeof r.summary !== 'string' || !r.summary.trim()) e.push('summary missing');
  if (!Array.isArray(r.src) || !r.src.length || r.src.some(x => typeof x !== 'string' || !x)) e.push('src must be a non-empty array of log file names');
  return e;
}

// Same-run pairing, `files` = one array of reports per writer file. `invalidated` needs, in its own file, a non-invalidated report with a different path (a non-writing status must name a note that `has`);
// `retarget: <scope>/<slug>` (trailing punctuation ignored) needs a report for that note anywhere.
export function companionProblems(files, has = () => true) {
  const fs = files.map(f => [].concat(f).filter(r => r && typeof r === 'object')), all = fs.flat(), out = [], scoped = new RegExp(`^${SLUG}/${SLUG}$`);
  for (const f of fs) for (const r of f) {
    if (r.status === 'invalidated' && !f.some(o => o !== r && o.status !== 'invalidated' && typeof o.path === 'string' && o.path !== r.path && (WRITES.includes(o.status) || has(o.path)))) out.push(`invalidated ${r.slug} has no companion report`);
    const m = typeof r.summary === 'string' && r.summary.match(/^retarget:\s*(\S*)/);
    if (!m) continue;
    const t = m[1].replace(/[.,;:)]+$/, '');
    if (!scoped.test(t)) out.push(`retarget ${r.slug}: target '${t}' must be <scope>/<slug>`);
    else if (!all.some(o => o !== r && o.path === `knowledge/${t}.md`)) out.push(`retarget ${r.slug} -> ${t} has no report for knowledge/${t}.md`);
  }
  return out;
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
export function outcomeLines({ units, noise }, reports, todos, drops, rules) {
  const by = (list, f) => list.filter(f), outs = [];
  for (const u of units) {
    const o = [...by(reports, r => [].concat(r.src || []).some(x => x === u.log || (u.stub && x === u.stub))).map(r => `${WRITES.includes(r.status) ? 'knowledge' : r.status}:${r.slug}`),
      ...by(todos, t => t.log === u.log || t.log === u.stub).map(t => `todo:${t.target}`),
      ...by(rules, r => r.src === u.log || (u.stub && r.src === u.stub)).map(r => `rules:${r.path.split('/').pop()}(${r.outcome})`),
      ...by(drops, d => d.log === u.log || d.log === u.stub).map(d => `dropped:${one(d.reason).slice(0, 60)}`)];
    outs.push(`- ${u.log} -> ${[...new Set(o)].join(', ') || 'none'}`);
  }
  for (const n of noise) outs.push(`- ${n} -> noise`);
  return outs;
}

// ---- command ----

const parseArgs = a => { const o = { _: [] }; for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) { const k = a[i].slice(2); o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; } else o._.push(a[i]); } return o; };

export function curateCmd(sub, args, ctx) {
  const { BANK } = ctx, o = parseArgs(args);
  const git = (...a) => { try { return ctx.git(...a); } catch (e) { throw new Error(`git ${a.find(x => !x.startsWith('--'))}: ${one(e.stderr || e.message)}`); } };
  const lit = (...a) => git('--literal-pathspecs', ...a); // real file names: [ * ? and leading : are not pathspec magic
  const cacheDir = join(BANK, '.cache', 'curate'), has = rel => existsSync(join(BANK, rel));
  try {
    if (sub === 'prep') return prep();
    if (sub === 'restore') return restore();
    const run = typeof o.run === 'string' ? o.run : '';
    if (!RUN_RE.test(run) || !existsSync(join(cacheDir, run, 'units.json'))) { console.error(`bank: curate ${sub}: need --run <id> of an existing run (curate prep --units)`); return 2; }
    const R = { run, dir: join(cacheDir, run), ...readJson(join(cacheDir, run, 'units.json')) };
    return { validate, stage, commit }[sub](R);
  } catch (e) { console.error(`bank: curate ${sub}: ${e.message}`); return 1; }

  function prep() {
    const all = !!o.all, batch = o.batch === undefined ? 3 : Number(o.batch);
    if (!Number.isInteger(batch) || batch < 1) { console.error('bank: curate prep --units: --batch needs an integer >= 1'); return 2; }
    const projs = all ? ctx.dirs(join(BANK, 'work')).sort() : [typeof o.project === 'string' ? o.project : ctx.project()];
    if (!all && !/^\w[\w.-]*$/.test(projs[0] || '')) { console.error('bank: curate prep --units needs a project (git repo or --project <name>) or --all'); return 2; }
    const skip = o['skip-session'];
    if (skip !== undefined && (typeof skip !== 'string' || skip.length < 8)) { console.error('bank: curate prep --units: --skip-session needs a session id (full or a prefix of >= 8 chars)'); return 2; }
    mkdirSync(join(BANK, '.cache'), { recursive: true });
    if (!existsSync(join(BANK, '.cache', '.gitignore'))) writeFileSync(join(BANK, '.cache', '.gitignore'), '*\n'); // same self-ignore as bank.db
    const stamp = new Date().toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');
    for (const p of projs) {
      const dir = join(BANK, 'work', p, 'log'), now = Date.now();
      let skipped = 0;
      const E = ctx.mds(dir).map(f => { const t = ctx.load2(join(dir, f)), pp = ctx.parse(t); return { f, text: t, session: sessionOf(t), fm: pp.fm, S: ctx.logState(join(dir, f), f, pp, now) }; })
        .filter(e => !isCuratedText(e.text)).filter(e => !skip || !(e.session.startsWith(skip) || (ctx.isStub(e.f) && e.f.match(/-stub-([^.]+)\.md$/)?.[1] === skip.slice(0, 8))) || (skipped++, false));
      if (skipped) console.log(`skip session ${skip}: ${skipped} files`);
      if (!E.length) { console.log(`${p}: nothing to curate`); continue; }
      const logs = E.filter(e => !ctx.isStub(e.f)), stubs = E.filter(e => ctx.isStub(e.f)), byF = Object.fromEntries(E.map(e => [e.f, e]));
      const { units, orphans } = pairUnits(logs, stubs), keep = [], noise = [];
      for (const u of units) { const l = byF[u.log], s = u.stub && byF[u.stub]; if (l.S && !l.S.fresh && !(s?.S?.liveTr)) keep.push(u); }
      for (const f of orphans) { const e = byF[f]; if (!e.S || e.S.fresh || e.S.liveTr) continue; if (ctx.stubNoise(e.text)) noise.push(f); else keep.push({ log: f, stub: null, orphan: true }); }
      if (!keep.length && !noise.length) { console.log(`${p}: nothing to curate (all fresh)`); continue; }
      const run = `${stamp}-${p}`, rdir = join(cacheDir, run), nb = Math.ceil(keep.length / batch);
      mkdirSync(rdir, { recursive: true });
      const files = Object.fromEntries([...keep.flatMap(u => [u.log, u.stub].filter(Boolean)), ...noise].map(f => [f, unitHash(readFileSync(join(dir, f), 'utf8'))]));
      writeJson(join(rdir, 'units.json'), { project: p, run, batch, units: keep, noise, files });
      const st = git('status', '--porcelain', '-z', '-uall');
      writeFileSync(join(rdir, 'baseline.txt'), st);
      writeJson(join(rdir, 'baseline-hash.json'), Object.fromEntries(parseStatus(st).map(x => [x.path, hashOf(x.path)])));
      for (let k = 0; k < nb; k++) writeFileSync(join(rdir, `batch-${k + 1}.prompt.md`), keep.slice(k * batch, (k + 1) * batch).map(u => unitText(u, byF[u.log].text, u.stub ? byF[u.stub].text : '')).join('\n'));
      console.log(`run ${run} ${p}: ${keep.length} units in ${nb} batches, ${noise.length} noise, dir ${rdir}`);
    }
    return 0;
  }
  function hashOf(path) { return existsSync(join(BANK, path)) ? git('hash-object', '--', path).trim() : 'deleted'; }

  function validate(R) {
    const fdir = join(R.dir, 'facts'); rmSync(fdir, { recursive: true, force: true }); mkdirSync(fdir, { recursive: true });
    const n = Math.ceil(R.units.length / R.batch), errs = [], failed = [], c = { fact: new Map(), lesson: [], todo: [], drop: [] };
    for (let k = 1; k <= n; k++) {
      const nl = f => ctx.load2(join(BANK, 'work', R.project, 'log', f)).split('\n').length;
      const info = R.units.slice((k - 1) * R.batch, k * R.batch).map(u => ({ log: u.log, lines: nl(u.log), stub: u.stub || null, ...(u.stub ? { stubLines: nl(u.stub) } : {}) }));
      const f = join(R.dir, `batch-${k}.json`), e = [];
      let obj; try { obj = readJson(f); } catch (x) { e.push(existsSync(f) ? `invalid JSON: ${x.message}` : `missing batch-${k}.json`); }
      if (!e.length) { const v = validateBatch(obj, info, R.project, has, ctx.okId); e.push(...v.errors); for (const x of v.cands) x.label === 'fact' ? (c.fact.get(x.target) || c.fact.set(x.target, []).get(x.target)).push(x) : c[x.label].push(x); }
      if (e.length) { failed.push(k); errs.push(...e.map(m => `batch-${k}: ${m}`)); }
    }
    if (failed.length) { for (const m of errs) console.log(m); console.log(`failed: ${failed.join(',')}`); return 1; }
    for (const [t, cs] of c.fact) writeJson(join(R.dir, 'facts', `${t.replace('/', '--')}.json`), { target: t, candidates: cs });
    writeJson(join(R.dir, 'lessons.json'), c.lesson); writeJson(join(R.dir, 'todos.json'), c.todo); writeJson(join(R.dir, 'drops.json'), c.drop);
    console.log(`validated ${n} batches: ${[...c.fact.values()].flat().length} facts in ${c.fact.size} targets, ${c.lesson.length} lessons, ${c.todo.length} todos, ${c.drop.length} drops`);
    return 0;
  }

  function decisions(R) { const f = join(R.dir, 'decisions.json'); return existsSync(f) ? (readJson(f).rules || []) : null; }
  function readReportFiles(R) { const d = join(R.dir, 'writer'); return existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.json')).sort().map(f => [].concat(readJson(join(d, f)))) : []; }
  function readReports(R) { return readReportFiles(R).flat(); }
  function relPath(p) { return p.startsWith(BANK + '/') ? p.slice(BANK.length + 1) : p; }
  // Paths this run changed (status now minus baseline); baseline-dirty paths count only when their content hash moved.
  function changes(R) {
    const base = new Set(parseStatus(readFileSync(join(R.dir, 'baseline.txt'), 'utf8')).map(x => x.line)), bh = readJson(join(R.dir, 'baseline-hash.json'));
    const changed = [], touchedBase = Object.keys(bh).filter(x => hashOf(x) !== bh[x]); // keys, not status: a baseline-dirty path may be deleted or reverted
    for (const { line, path } of parseStatus(git('status', '--porcelain', '-z', '-uall'))) if (!(path in bh) && !base.has(line)) changed.push(path);
    return { changed, touchedBase };
  }
  // Unit files (logs + stubs + noise stubs) must still exist and match their prep hash (commit's own curated: line ignored).
  function unitProblems(R) {
    const out = [];
    for (const [f, h] of Object.entries(R.files || {})) { const rel = `work/${R.project}/log/${f}`; if (!has(rel)) out.push(`unit file missing: ${rel}`); else if (unitHash(readFileSync(join(BANK, rel), 'utf8')) !== h) out.push(`unit file edited during run: ${rel}`); }
    return out;
  }
  function stage(R) {
    const p = R.project;
    if (!existsSync(join(R.dir, 'todos.json'))) { console.error('bank: curate stage: run curate validate first'); return 1; }
    const todos = readJson(join(R.dir, 'todos.json'));
    for (const t of todos) {
      const file = join(BANK, 'work', p, 'backlog', `${t.target}.md`), line = `- [ ] ${one(t.claim)} (src: ${t.log})`;
      if (!existsSync(file)) {
        const out = console.log; console.log = () => {};
        let rc; try { rc = ctx.backlogCmd(p, ['add', one(t.claim).slice(0, 100), '--id', t.target, '--source', t.log]); } finally { console.log = out; }
        if (rc) throw new Error(`backlog add ${t.target} failed (exit ${rc})`);
      }
      const cur = readFileSync(file, 'utf8'), nxt = appendTodo(cur, line);
      if (nxt !== cur) writeFileSync(file, nxt);
    }
    const rfiles = readReportFiles(R), reports = rfiles.flat(), bad = [];
    for (const r of reports) { if (typeof r?.path === 'string') r.path = relPath(r.path); const pr = validateReport(r); if (pr.length) bad.push(`bad writer report ${r?.slug ?? '?'}: ${pr.join('; ')}`); }
    bad.push(...companionProblems(rfiles, has));
    const { changed, touchedBase } = changes(R);
    bad.push(...unitProblems(R));
    const set = new Set(changed), moved = new Set([...changed, ...touchedBase]); // moved: a writer may update a session-written (baseline-dirty) note
    for (const r of reports) if (WRITES.includes(r.status) && !moved.has(r.path)) bad.push(`false receipt: ${r.status} ${r.slug} but ${r.path} has no change`);
    for (const r of reports) if (!WRITES.includes(r.status) && r.path && set.has(r.path)) bad.push(`false receipt: ${r.status} ${r.slug} but ${r.path} changed`);
    if (bad.length) { for (const m of bad) console.log(m); console.log('nothing staged'); return 1; }
    const covered = new Set(reports.flatMap(r => [].concat(r.src || [])));
    for (const l of new Set(((d) => existsSync(d) ? readdirSync(d).flatMap(f => readJson(join(d, f)).candidates.map(c => c.log)) : [])(join(R.dir, 'facts')))) if (!covered.has(l) && !covered.has(R.units.find(u => u.stub === l)?.log)) console.error(`warn: fact candidates of ${l} appear in no writer report src`);
    const sum = summaryLines(reports, todos);
    writeFileSync(join(R.dir, 'summary.txt'), sum.join('\n') + (sum.length ? '\n' : ''));
    if (sum.length) console.log(sum.join('\n')); else console.log('(no knowledge or todo changes)');
    const paths = [...new Set(reports.filter(r => WRITES.includes(r.status)).map(r => r.path))]; // writer notes only, hash-checked by commit; todo targets are not (parallel backlog claim/done is normal; commit takes them whole)
    const hashes = Object.fromEntries(paths.map(x => [x, hashOf(x)]));
    writeJson(join(R.dir, 'staged.json'), hashes);
    console.log(`staged ${paths.length} paths`);
    return 0;
  }

  function commit(R) {
    const p = R.project, dec = decisions(R) || [], approved = new Set(dec.filter(d => d.outcome === 'approved').map(d => d.path));
    if (existsSync(join(R.dir, 'committed.txt'))) { console.error(`bank: curate commit: run ${R.run} already committed (${readFileSync(join(R.dir, 'committed.txt'), 'utf8').trim()})`); return 1; }
    if (!existsSync(join(R.dir, 'staged.json'))) { console.error('bank: curate commit: run curate stage first'); return 1; }
    for (const d of dec) if (!['approved', 'declined', 'kept'].includes(d.outcome)) { console.error(`bank: curate commit: bad decision outcome '${d.outcome}' for ${d.path}`); return 1; }
    const stagedH = readJson(join(R.dir, 'staged.json')), staged = Object.keys(stagedH);
    const { changed, touchedBase } = changes(R);
    const up = unitProblems(R); if (up.length) { for (const m of up) console.error(`bank: curate commit: ${m}`); return 1; }
    const late = staged.filter(x => hashOf(x) !== stagedH[x]);
    if (late.length) { console.error(`bank: curate commit: changed after stage: ${late.join(', ')}; rerun curate stage`); return 1; }
    for (const d of dec) if (d.outcome === 'declined' && (changed.includes(d.path) || touchedBase.includes(d.path))) { console.error(`bank: curate commit: declined rule changed: ${d.path}; undo the edit`); return 1; }
    for (const x of approved) {
      if (!x.startsWith('rules/') || x.includes('..')) { console.error(`bank: curate commit: approved rule path not allowed: ${x}`); return 1; }
      if (!changed.includes(x) && !touchedBase.includes(x)) { console.error(`bank: curate commit: approved rule not written: ${x}; write the file or record outcome as kept`); return 1; }
    }
    const files = [...new Set([...R.units.flatMap(u => [u.log, u.stub].filter(Boolean)), ...R.noise])].map(f => `work/${p}/log/${f}`);
    const dirty = parseStatus(git('status', '--porcelain', '-z', '-uall', '--no-renames', '--', 'knowledge', 'rules')).map(x => x.path), owned = dirty.filter(x => x.endsWith('.md')); // curator owns .md under knowledge/ and rules/ of every project; the secret scan covers .md only, other files stay untouched
    const todoFiles = readJson(join(R.dir, 'todos.json')).map(t => `work/${p}/backlog/${t.target}.md`);
    let paths = [...new Set([...owned, ...files, ...todoFiles, ...staged])].sort();
    const runPaths = [...new Set([...staged, ...files, ...todoFiles, ...approved])];
    const { bad, warn } = ctx.checkData();
    const pathOf = (m, set) => set.filter(x => m.startsWith(x + ':')).sort((a, b) => b.length - a.length)[0]; // longest known path: names may contain ':'
    const hitIn = (set, m) => { const own = pathOf(m, set), k = own ?? (pathOf(m, paths) ? null : m.split(':')[0]), tag = m.match(/^(?:opencode )?context .*\((\S+)\)/)?.[1]; return set.some(x => x === own || (k != null && (x === k || x.startsWith(k + '/'))) || (tag && (x.startsWith(`knowledge/${tag}/`) || x.startsWith(`rules/${tag}/`)))); };
    const halt = bad.filter(m => hitIn(runPaths, m));
    const sec = bad.filter(m => !halt.includes(m) && /: possible secret \(/.test(m) && pathOf(m, paths));
    const held = [...new Set(sec.map(m => pathOf(m, paths)))];
    for (const m of [...bad.filter(m => !halt.includes(m) && !sec.includes(m)), ...warn]) console.log(m.startsWith('warn:') ? m : `warn: ${m}`);
    for (const x of dirty.filter(x => !x.endsWith('.md'))) console.log(`warn: not committed (non-.md): ${x}`);
    if (halt.length) { for (const m of halt) console.log(m); console.error(`bank: curate commit halted by check; nothing committed, index left as is; inspect: git -C ${BANK} diff --cached --stat`); return 1; }
    for (const x of held) console.log(`held back (possible secret): ${x}`);
    const gone = paths.filter(x => !existsSync(join(BANK, x))), inHead = new Set(gone.length ? lit('ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', ...gone).split('\0') : []);
    paths = paths.filter(x => !held.includes(x) && !(gone.includes(x) && !inHead.has(x))); // missing on disk and in HEAD (AD note, moved todo target): git rejects the pathspec
    const reports = readReports(R), rd = f => existsSync(join(R.dir, f)) ? readJson(join(R.dir, f)) : [];
    const todos = rd('todos.json'), drops = rd('drops.json');
    const nk = reports.filter(r => WRITES.includes(r.status)).length, nr = dec.filter(d => d.outcome === 'approved').length;
    const counts = `${nk} knowledge, ${nr} rules, ${todos.length} todo, ${files.length} logs`;
    const named = new Set([...reports.filter(r => WRITES.includes(r.status)).map(r => r.path), ...dec.map(d => d.path)]);
    const sessionWritten = paths.filter(x => /^(knowledge|rules)\//.test(x) && !named.has(x)).map(x => `session-written ${x}`);
    const body = [...summaryLines(reports, todos), ...outcomeLines(R, reports, todos, drops, dec), ...dec.map(d => `rules ${d.path}: ${d.outcome} (src: ${d.src || '?'})`), ...sessionWritten, ...held.map(x => `held-back ${x}: possible secret`), `run: ${R.run}`].join('\n');
    const orig = new Map(), times = new Map(); // pre-stamp texts and atime/mtime, written back if the commit fails
    let pre = new Set();
    try { pre = new Set(lit('diff', '--cached', '--name-only', '-z', '--', ...paths).split('\0')); } catch {} // already staged before this run (parallel session); no HEAD or git error: treat none as staged
    try { // logs get `curated: <run> <hash>`: a later edit makes them uncurated again; stubs keep the plain run id
      for (const rel of files) { const f = join(BANK, rel), t = readFileSync(f, 'utf8'); orig.set(f, t); const st = statSync(f); times.set(f, [st.atime, st.mtime]); let u = ctx.setFm(t, { curated: R.run }); if (!ctx.isStub(rel.split('/').pop())) u = ctx.setFm(u, { curated: `${R.run} ${unitHash(u).slice(0, 12)}` }); writeFileSync(f, u); } // hash the setFm-normalised text, so the stamp verifies
      lit('add', '-A', '--', ...paths);
      lit('commit', '--only', '-m', `curate: ${p}: ${counts}`, '-m', body, '--', ...paths);
    } catch (e) {
      for (const [f, t] of orig) { writeFileSync(f, t); utimesSync(f, ...times.get(f)); } // old mtime: a fresh prep must not see them as fresh
      const undo = paths.filter(x => !pre.has(x)); // every commit path not staged before the run, not only unit files; pre-staged paths keep membership, but add -A may have replaced their staged content with the working-tree version
      try { if (undo.length) lit('reset', '-q', '--', ...undo); } catch {}
      console.error(`bank: curate commit: git commit failed: ${one(e.message)}; unit files restored, rerun curate commit`); return 1;
    }
    const sha = git('rev-parse', '--short', 'HEAD').trim();
    writeFileSync(join(R.dir, 'committed.txt'), sha + '\n');
    console.log(`committed ${sha}: curate: ${p}: ${counts}`);
    return 0;
  }

  function restore() {
    const proj = typeof o.project === 'string' ? o.project : '*', spec = `work/${proj}/log/*.md`, since = typeof o.since === 'string' ? o.since : '';
    const c = o._[0];
    if (!c && !since || c && since || since && !/^\d{4}-\d\d-\d\d$/.test(since)) { console.error('usage: bank.mjs curate restore <commit>|--since <YYYY-MM-DD> [--project p] [--apply]'); return 2; }
    const out = c ? git('diff-tree', '--no-commit-id', '-r', '--name-only', '--diff-filter=D', '--format=%x01%H %ct', c, '--', spec) : git('log', `--since=${since}`, '--diff-filter=D', '--name-only', '--format=%x01%H %ct', '--', spec);
    const found = new Map(); let cur = null; // newest deletion wins
    if (c) { const [h, ct] = git('log', '-1', '--format=%H %ct', c).trim().split(' '); cur = { h, ct: +ct * 1000 }; }
    for (const l of out.split('\n')) {
      if (l.startsWith('\x01')) { const [h, ct] = l.slice(1).split(' '); cur = { h, ct: +ct * 1000 }; continue; }
      if (cur && /^work\/[^/]+\/log\/[^/]+\.md$/.test(l) && !found.has(l)) found.set(l, cur);
    }
    let n = 0; const plan = [];
    for (const [path, { h, ct }] of found) { // pre-check every deletion before writing anything
      if (existsSync(join(BANK, path))) continue;
      let t; try { t = git('show', `${h}^:${path}`); } catch (e) { console.log(`skip ${path}: cannot read parent of ${h.slice(0, 7)} (${one(e.message).slice(0, 80)})`); continue; }
      n++; console.log(`restore ${path} from ${h.slice(0, 7)}`); plan.push({ path, ct, t });
    }
    for (const { path, ct, t } of o.apply ? plan : []) {
      const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
      const text = m ? t.replace(m[0], m[0].replace(/^curated:[^\r\n]*\r?\n/m, '')) : t;
      const f = join(BANK, path); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, text);
      const cl = Date.parse(ctx.parse(text).fm?.closed), when = new Date(Number.isFinite(cl) ? cl : ct); // closed: keeps prep's 45m wait off; no stamp: commit time
      utimesSync(f, when, when);
    }
    console.log(`total ${n}${o.apply ? ' restored' : ' (dry run; rerun with --apply)'}`);
    return 0;
  }
}
