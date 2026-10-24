// Curate script layer: prep --units, validate (B1; stage, commit, restore follow). Spec: docs/proposals/2026-10-24-curate-role-split.md (decisions 3, 6, 8, 9, 10).
// Loaded from bank.mjs by dynamic import; must NOT import bank.mjs (top-level-await cycle). Everything bank-specific arrives via ctx.
// The LLM roles (extractor, writer) only write JSON/notes into the run dir and knowledge/; this file is the only writer of backlog, markers and the commit.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LABELS = ['fact', 'lesson', 'todo', 'drop'];
const RUN_RE = /^\d{8}-\d{6}-\w[\w.-]*$/, esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SLUG = '[a-z0-9][a-z0-9-]*', one = s => String(s).replace(/\s+/g, ' ').trim();
const readJson = f => JSON.parse(readFileSync(f, 'utf8'));
const writeJson = (f, o) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, JSON.stringify(o, null, 1) + '\n'); };
const sessionOf = t => t.match(/^session:\s*(\S+)/m)?.[1] || '';
const numbered = t => t.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');

// ---- pure helpers (exported for tests) ----

// Pair each log with the stub of the same session:; stubs left over are orphans. logs/stubs: [{f, session}].
export function pairUnits(logs, stubs) {
  const used = new Set(), units = [];
  for (const l of logs) { const st = l.session ? stubs.find(s => s.session === l.session) : null; if (st) used.add(st.f); units.push({ log: l.f, stub: st?.f || null }); }
  return { units, orphans: stubs.filter(s => !used.has(s.f)).map(s => s.f) };
}

// Unit text as the extractor reads it (same shape as eval/curate-pilot/run.mjs unitText).
export const unitText = (u, logText, stubText) => `=== UNIT ${u.log} ===\n--- log ${u.log} (line-numbered) ---\n${numbered(logText)}\n` + (u.stub ? `--- stub ${u.stub} ---\n${stubText}\n` : '');

// Validate one batch object. unitsInfo: [{log, lines}]; has(rel): bank-relative file exists. Returns {errors: ['<log>: <problem>'], cands}.
export function validateBatch(obj, unitsInfo, proj, has, okId) {
  const errors = [], cands = [], scoped = new RegExp(`^(${esc(proj)}|global)/${SLUG}$`);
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
      if (!Number.isInteger(c.line) || c.line < 1 || c.line > u.lines) bad(`line ${JSON.stringify(c.line)} not an integer in 1..${u.lines}`);
      if (typeof c.claim !== 'string' || !c.claim.trim()) bad('empty claim');
      if (c.label === 'drop') {
        if (typeof c.reason !== 'string' || !c.reason.trim()) bad('drop without reason');
        if (c.target != null || c.match != null) bad('drop must have null target and match');
      } else {
        const t = c.target, isTodo = c.label === 'todo';
        if (typeof t !== 'string' || !(isTodo ? okId(t) : scoped.test(t))) bad(`${c.label} target '${t}' must match ${isTodo ? SLUG : `(${proj}|global)/${SLUG}`}`);
        else if (c.match !== 'existing' && c.match !== 'new') bad(`match '${c.match}' must be existing|new`);
        else if (c.match === 'existing') {
          const rel = c.label === 'fact' ? `knowledge/${t}.md` : c.label === 'lesson' ? `rules/${t}.md` : `work/${proj}/backlog/${t}.md`;
          if (!has(rel)) bad(`match=existing but ${rel} is missing`);
        }
      }
      cands.push({ ...c, log: u.log });
    });
  }
  return { errors, cands };
}

// `git status --porcelain` text -> [{line, path}] (rename: new path; quotes stripped).
export const parseStatus = t => t.split('\n').filter(Boolean).map(line => ({ line, path: line.slice(3).split(' -> ').pop().replace(/^"|"$/g, '') }));

// ---- command ----

const parseArgs = a => { const o = { _: [] }; for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) { const k = a[i].slice(2); o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; } else o._.push(a[i]); } return o; };

export function curateCmd(sub, args, ctx) {
  const { BANK } = ctx, o = parseArgs(args);
  const git = (...a) => { try { return ctx.git(...a); } catch (e) { throw new Error(`git ${a[0]}: ${one(e.stderr || e.message)}`); } };
  const cacheDir = join(BANK, '.cache', 'curate'), has = rel => existsSync(join(BANK, rel));
  try {
    if (sub === 'prep') return prep();
    const run = typeof o.run === 'string' ? o.run : '';
    if (!RUN_RE.test(run) || !existsSync(join(cacheDir, run, 'units.json'))) { console.error(`bank: curate ${sub}: need --run <id> of an existing run (curate prep --units)`); return 2; }
    const R = { run, dir: join(cacheDir, run), ...readJson(join(cacheDir, run, 'units.json')) };
    return { validate }[sub](R);
  } catch (e) { console.error(`bank: curate ${sub}: ${e.message}`); return 1; }

  function prep() {
    const all = !!o.all, batch = o.batch === undefined ? 3 : Number(o.batch);
    if (!Number.isInteger(batch) || batch < 1) { console.error('bank: curate prep --units: --batch needs an integer >= 1'); return 2; }
    const projs = all ? ctx.dirs(join(BANK, 'work')).sort() : [typeof o.project === 'string' ? o.project : ctx.project()];
    if (!all && !/^\w[\w.-]*$/.test(projs[0] || '')) { console.error('bank: curate prep --units needs a project (git repo or --project <name>) or --all'); return 2; }
    mkdirSync(join(BANK, '.cache'), { recursive: true });
    if (!existsSync(join(BANK, '.cache', '.gitignore'))) writeFileSync(join(BANK, '.cache', '.gitignore'), '*\n'); // same self-ignore as bank.db
    const stamp = new Date().toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');
    for (const p of projs) {
      const dir = join(BANK, 'work', p, 'log'), now = Date.now();
      const E = ctx.mds(dir).map(f => { const t = ctx.load2(join(dir, f)), pp = ctx.parse(t); return { f, text: t, session: sessionOf(t), fm: pp.fm, S: ctx.logState(join(dir, f), f, pp, now) }; })
        .filter(e => !e.fm?.curated);
      if (!E.length) { console.log(`${p}: nothing to curate`); continue; }
      const logs = E.filter(e => !ctx.isStub(e.f)), stubs = E.filter(e => ctx.isStub(e.f)), byF = Object.fromEntries(E.map(e => [e.f, e]));
      const { units, orphans } = pairUnits(logs, stubs), keep = [], noise = [];
      for (const u of units) { const l = byF[u.log], s = u.stub && byF[u.stub]; if (l.S && !l.S.fresh && !(s?.S?.liveTr)) keep.push(u); }
      for (const f of orphans) { const e = byF[f]; if (!e.S || e.S.fresh || e.S.liveTr) continue; if (ctx.stubNoise(e.text)) noise.push(f); else keep.push({ log: f, stub: null, orphan: true }); }
      if (!keep.length && !noise.length) { console.log(`${p}: nothing to curate (all fresh)`); continue; }
      const run = `${stamp}-${p}`, rdir = join(cacheDir, run), nb = Math.ceil(keep.length / batch);
      mkdirSync(rdir, { recursive: true });
      writeJson(join(rdir, 'units.json'), { project: p, run, batch, units: keep, noise });
      const st = git('status', '--porcelain', '-uall');
      writeFileSync(join(rdir, 'baseline.txt'), st);
      writeJson(join(rdir, 'baseline-hash.json'), Object.fromEntries(parseStatus(st).map(x => [x.path, hashOf(x.path)])));
      for (let k = 0; k < nb; k++) writeFileSync(join(rdir, `batch-${k + 1}.prompt.md`), keep.slice(k * batch, (k + 1) * batch).map(u => unitText(u, byF[u.log].text, u.stub ? byF[u.stub].text : '')).join('\n'));
      console.log(`run ${run} ${p}: ${keep.length} units in ${nb} batches, ${noise.length} noise, dir ${rdir}`);
    }
    return 0;
  }
  function hashOf(path) { return existsSync(join(BANK, path)) ? git('hash-object', '--', path).trim() : 'deleted'; }

  function validate(R) {
    const n = Math.ceil(R.units.length / R.batch), errs = [], failed = [], c = { fact: new Map(), lesson: [], todo: [], drop: [] };
    for (let k = 1; k <= n; k++) {
      const info = R.units.slice((k - 1) * R.batch, k * R.batch).map(u => ({ log: u.log, lines: ctx.load2(join(BANK, 'work', R.project, 'log', u.log)).split('\n').length }));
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
}
