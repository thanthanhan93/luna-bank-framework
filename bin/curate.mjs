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
import {
  LABELS, DROP_REASONS, STATUSES, WRITES, DRAFT_SKIPS, RUN_RE,
  one, esc, readJson, writeJson, sessionOf,
  pairUnits, unitText, validateBatch, logOf, reportSlug, reportPath, reportSrc,
  summaryLines, validateReport, appendTodo, outcomeLines,
} from './curate-lib.mjs';

export {
  pairUnits, unitText, validateBatch,
  reportSlug, reportPath, reportSrc, summaryLines, validateReport,
  appendTodo, outcomeLines,
} from './curate-lib.mjs';
export { unitHash }; // re-exported from frontmatter.mjs for tests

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
  // writer reports with `claims` attached from dedup-fact.json (the script derives src from them)
  function readReports(R) { const gs = factGroups(R); return readReportFiles(R).flat().map(r => r && typeof r === 'object' ? { ...r, claims: gs.get(r.target) || [] } : r); }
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
    const sum = summaryLines(reports, todos, closed);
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
    const body = [head, '', ...summaryLines(reports, todos, closed), ...outcomeLines(R, reports, todos, drops, dec, closed), ...dec.map(d => `rules ${d.path}: ${d.outcome} (src: ${d.src || '?'})`), `run: ${R.run}`].join('\n') + '\n';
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
