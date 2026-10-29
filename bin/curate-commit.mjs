// curate commit: stamps logs, runs checkData, writes commit body, syncs bank.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { unitHash, setFm } from './frontmatter.mjs';
import { BANK } from './paths.mjs';
import { checkData } from './check.mjs';
import { isStub } from './logs.mjs';
import { syncBank } from './sync.mjs';
import { readJson } from './util.mjs';
import { closedTargets } from './backlog.mjs';
import {
  WRITES,
  readReports,
  lessonGroups,
  groupSrc,
  unitProblems,
  summaryLines,
  outcomeLines,
  claimText,
} from './curate-lib.mjs';

export async function commit(R, ctx) {
  const { git } = ctx;
  const p = R.project;
  const draftsFile = join(R.dir, 'drafts.json'),
    applyFile = join(R.dir, 'apply.json');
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
    const srcMap = new Map(
      (Array.isArray(drafts) ? drafts : [])
        .filter(d => d?.src)
        .map(d => [d.target, d.src]),
    );
    const lg = lessonGroups(R);
    dec = (readJson(applyFile) || []).map(e => ({
      path: e.target,
      outcome: (e.outcome === 'written' || e.outcome === 'moved') ? 'approved' : 'declined',
      src: srcMap.get(e.target) || groupSrc(lg, e.target),
    }));
  }
  const approved = new Set(dec.filter(d => d.outcome === 'approved').map(d => d.path));
  if (existsSync(join(R.dir, 'committed.txt'))) {
    const committedSha = readFileSync(join(R.dir, 'committed.txt'), 'utf8').trim();
    console.error(`bank: curate commit: run ${R.run} already committed (${committedSha})`);
    return 1;
  }
  if (!existsSync(join(R.dir, 'summary.txt'))) {
    console.error('bank: curate commit: run curate verify first');
    return 1;
  }
  for (const d of dec) {
    if (!['approved', 'declined', 'kept'].includes(d.outcome)) {
      console.error(`bank: curate commit: bad decision outcome '${d.outcome}' for ${d.path}`);
      return 1;
    }
  }
  const up = unitProblems(R);
  if (up.length) {
    for (const m of up) console.error(`bank: curate commit: ${m}`);
    return 1;
  }
  for (const x of approved) {
    if (!x.startsWith('rules/') || x.includes('..')) {
      console.error(`bank: curate commit: approved rule path not allowed: ${x}`);
      return 1;
    }
  }
  const files = [
    ...new Set([
      ...R.units.flatMap(u => [u.log, u.stub].filter(Boolean)),
      ...R.noise,
    ]),
  ].map(f => `work/${p}/log/${f}`);
  for (const rel of files) {
    // logs get `curated: <run> <hash>`: a later edit makes them uncurated again;
    // stubs keep the plain run id; setFm is idempotent, a rerun restamps the same text
    const f = join(BANK, rel);
    let u = setFm(readFileSync(f, 'utf8'), { curated: R.run });
    if (!isStub(rel.split('/').pop())) {
      // hash the setFm-normalised text, so the stamp verifies
      u = setFm(u, { curated: `${R.run} ${unitHash(u).slice(0, 12)}` });
    }
    writeFileSync(f, u);
  }
  const { bad, warn } = checkData(); // errors are shown, never halt
  for (const m of [...bad, ...warn]) {
    console.log(m.startsWith('warn:') ? m : `warn: ${m}`);
  }
  const reports = readReports(R);
  const rd = f => existsSync(join(R.dir, f)) ? readJson(join(R.dir, f)) : [];
  const todosDoneFile = join(R.dir, 'todos-done.json');
  const todos = existsSync(todosDoneFile) ? readJson(todosDoneFile) : [];
  const drops = rd('drops.json');
  const nk = reports.filter(r => WRITES.includes(r.status)).length;
  const nr = dec.filter(d => d.outcome === 'approved').length;
  const closed = closedTargets(p, todos);
  const head = `curate: ${p}: ${nk} knowledge, ${nr} rules, ${todos.length} todo, ${files.length} logs`;
  const sum = summaryLines(reports, todos, closed, claimText(join(R.dir, 'dedup-in-fact.json')));
  const body = [
    head,
    '',
    ...sum,
    ...outcomeLines(R, reports, todos, drops, dec, closed),
    ...dec.map(d => `rules ${d.path}: ${d.outcome} (src: ${d.src || '?'})`),
    `run: ${R.run}`,
  ].join('\n') + '\n';
  const msg = join(R.dir, 'body.txt');
  writeFileSync(msg, body);
  if (await syncBank(msg)) {
    console.error('bank: curate commit: bank sync failed; logs stay stamped, rerun curate commit');
    return 1;
  }
  // sync exits 0 on a failed commit (index.lock, hook, identity) and may rebase our commit:
  // find it by its run: line, anchored so run id `a` never matches `a-2`
  const sha = git('log', '-1', '--grep', `^run: ${R.run}$`, '--format=%h').trim();
  if (!sha) {
    console.error(`bank: curate commit: no commit with run: ${R.run} (see bank sync line above); rerun curate commit`);
    return 1;
  }
  writeFileSync(join(R.dir, 'committed.txt'), sha + '\n');
  console.log(`committed ${sha}: ${head}`);
  return 0;
}
