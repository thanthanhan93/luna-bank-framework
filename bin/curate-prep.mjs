// curate prep: group fresh session logs and stubs into batches and write run manifests.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { unitHash, isCuratedText, parse } from './frontmatter.mjs';
import { BANK, dirs, mds, load2, project } from './paths.mjs';
import { isStub, logState, isSettled, stubNoise, sessionOf, stubId } from './logs.mjs';
import { writeJson } from './util.mjs';
import { writeStatus, openRuns, STATES } from './curate-runs.mjs';
import { pairUnits, unitText, sliceSections, EXTRACT_SECTIONS, runStamp } from './curate-lib.mjs';

export function prep(ctx) {
  const { o, cacheDir } = ctx;
  const all = !!o.all, batch = o.batch === undefined ? 3 : Number(o.batch);
  if (!Number.isInteger(batch) || batch < 1) {
    console.error('bank: curate prep: --batch needs an integer >= 1');
    return 2;
  }
  const projs = all ? dirs(join(BANK, 'work')).sort() : [typeof o.project === 'string' ? o.project : project()];
  if (!all && !/^\w[\w.-]*$/.test(projs[0] || '')) {
    console.error('bank: curate prep needs a project (git repo or --project <name>) or --all');
    return 2;
  }
  const latest = o.latest === undefined ? 0 : Number(o.latest);
  if (!Number.isInteger(latest) || latest < 0) {
    console.error('bank: curate prep: --latest needs an integer >= 1');
    return 2;
  }
  const staged = !!o.stage, skip = o['skip-session'];
  if (skip !== undefined && (typeof skip !== 'string' || skip.length < 8)) {
    console.error('bank: curate prep: --skip-session needs a session id (full or a prefix of >= 8 chars)');
    return 2;
  }
  mkdirSync(join(BANK, '.cache'), { recursive: true });
  if (!existsSync(join(BANK, '.cache', '.gitignore'))) {
    writeFileSync(join(BANK, '.cache', '.gitignore'), '*\n'); // same self-ignore as bank.db
  }
  const stamp = runStamp();
  const open = openRuns(cacheDir);
  for (const p of projs) {
    const dir = join(BANK, 'work', p, 'log'), now = Date.now();
    let skipped = 0;
    const held = new Set(open.filter(r => r.project === p && !r.manual).flatMap(r => r.files));
    const E = mds(dir).map(f => {
      const t = load2(join(dir, f)), pp = parse(t);
      return { f, text: t, session: sessionOf(t), fm: pp.fm, S: logState(join(dir, f), f, pp, now) };
    })
      .filter(e => !isCuratedText(e.text))
      .filter(e => !held.has(e.f))
      .filter(e => !skip || !(
        e.session.startsWith(skip) ||
        (isStub(e.f) && stubId(e.f) === skip.slice(0, 8))
      ) || (skipped++, false));
    if (skipped) console.log(`skip session ${skip}: ${skipped} files`);
    if (!E.length) { console.log(`${p}: nothing to curate`); continue; }
    const logs = E.filter(e => !isStub(e.f)), stubs = E.filter(e => isStub(e.f)), byF = Object.fromEntries(E.map(e => [e.f, e]));
    const { units, orphans } = pairUnits(logs, stubs), keep = [], noise = [];
    for (const u of units) {
      const l = byF[u.log], s = u.stub && byF[u.stub];
      if (isSettled(l.S) && !(s?.S?.liveTr)) keep.push(u);
    }
    for (const f of orphans) {
      const e = byF[f];
      if (!isSettled(e.S) || e.S.liveTr) continue;
      if (stubNoise(e.text)) noise.push(f);
      else keep.push({ log: f, stub: null, orphan: true });
    }
    // A unit whose every extract section is blank (e.g. a stub without a `signals:` heading, or a
    // log with no Lessons/Failures/Facts) has nothing to curate: the extractor would return [] and
    // validation would deadlock the run. Route it to noise so the extractor never sees an empty unit.
    const curatable = [];
    for (const u of keep) {
      const l = byF[u.log], s = u.stub && byF[u.stub];
      const logSections = u.orphan ? EXTRACT_SECTIONS.stub : EXTRACT_SECTIONS.log;
      const blank = !sliceSections(l.text, logSections).length &&
        (!u.stub || !sliceSections(s.text, EXTRACT_SECTIONS.stub).length);
      if (blank) noise.push(...[u.log, u.stub].filter(Boolean));
      else curatable.push(u);
    }
    keep.length = 0;
    keep.push(...curatable);
    // log names are YYYY-MM-DD-HHMM: sort by name = time, so batches run in time order and --latest keeps the newest N (orphans included)
    keep.sort((a, b) => a.log < b.log ? -1 : a.log > b.log ? 1 : 0);
    if (latest && keep.length > latest) keep.splice(0, keep.length - latest);
    if (!keep.length && !noise.length) { console.log(`${p}: nothing to curate (all fresh)`); continue; }
    const started = Date.now(), base = `${stamp}-${p}`;
    // Run ids are second-resolution: bump a numeric suffix so two preps in one second never alias into one run dir.
    let run = base;
    for (let n = 2; existsSync(join(cacheDir, run)); n++) run = `${base}-${n}`;
    const rdir = join(cacheDir, run), nb = Math.ceil(keep.length / batch);
    mkdirSync(rdir, { recursive: true });
    const files = Object.fromEntries(
      [...keep.flatMap(u => [u.log, u.stub].filter(Boolean)), ...noise].map(f => [f, unitHash(readFileSync(join(dir, f), 'utf8'))])
    );
    const startCommit = ctx.git('rev-parse', 'HEAD').trim();
    writeJson(join(rdir, 'units.json'), { project: p, run, batch, units: keep, noise, files, started, startCommit, ...(staged ? { staged: true } : {}) });
    writeStatus(rdir, { state: STATES.running, project: p, ...(staged ? {} : { manual: true }) }); // manual: the gate sees a /curate in progress, notices and cooldowns ignore it
    for (let k = 0; k < nb; k++) {
      writeFileSync(
        join(rdir, `batch-${k + 1}.prompt.md`),
        keep.slice(k * batch, (k + 1) * batch).map(u => unitText(u, byF[u.log].text, u.stub ? byF[u.stub].text : '')).join('\n')
      );
    }
    if (o.json) console.log(JSON.stringify({ run, dir: rdir, units: keep.length, batches: nb })); // machine-readable line for the bg driver
    else console.log(`run ${run} ${p}: ${keep.length} units in ${nb} batches, ${noise.length} noise, dir ${rdir}`);
  }
  return 0;
}
