// curate commit: moves resolved logs to archive, runs checkData, writes commit body, syncs bank.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { checkData } from '../check.mjs';
import { syncBank, secretOf } from '../sync.mjs';
import { readJson, one } from '../../infra/util.mjs';
import { WRITES } from './schema.mjs';
import { archiveProof, archiveSourceFiles } from './archive.mjs';
import { readReports, lessonGroups, groupSrc, reportPath, reportSrc, summaryLines, outcomeLines } from './reports.mjs';
import { layerOf } from './target.mjs';
import { recordDecisions, LAYER, isDraftLayer } from '../../entity/ledger.mjs';
import { today } from '../../infra/time.mjs';

// Rule and skill decision body lines from apply.json
// (pinned shape {applied: [{target, kind: 'rule'|'skill'|'note', status: 'new'|'updated'}], declined: [{target, reason}], vetoed: [{target, status}]});
// absent file or sections -> no lines, no error.
export const CURATE_COMMIT_PREFIX = 'curate: ';

export function applyLines(ap) {
  if (!ap || typeof ap !== 'object' || Array.isArray(ap)) return [];
  const applied = Array.isArray(ap.applied) ? ap.applied : [];
  const declined = Array.isArray(ap.declined) ? ap.declined : [];
  const vetoed = Array.isArray(ap.vetoed) ? ap.vetoed : [];
  const lines = [];
  for (const [kind, plural] of [[LAYER.rule, 'rules'], [LAYER.note, 'notes']]) {
    const es = applied.filter(e => e?.kind === kind);
    if (!es.length) continue;
    const by = ['new', 'updated']
      .map(s => [s, es.filter(e => e?.status === s).length])
      .filter(([, n]) => n)
      .map(([s, n]) => `${s}: ${n}`);
    lines.push(`applied: ${es.length} ${plural} (${by.join(', ')})`);
  }
  for (const e of applied.filter(e => e?.kind === LAYER.skill)) lines.push(`applied: ${e.target} (${e.status === 'updated' ? 'edit' : 'new'})`);
  for (const d of declined) lines.push(`declined ${d?.target}: ${one(d?.reason || '?')}`);
  for (const v of vetoed) lines.push(`vetoed ${v?.target}: ${v?.status}`);
  return lines;
}

// Ledger decisions for this run's skips (R2): drafter skips from drafts.json, writer skips
// from the reports (note lines store target = knowledge/<scope>/<slug>.md, R6). Exported for
// tests. Pure: no IO; entries are validated by the caller / recordDecisions.
export function skipDecisions(R, drafts, reports, lg) {
  const out = [];
  for (const d of Array.isArray(drafts) ? drafts : []) {
    if (!d || typeof d !== 'object' || !d.skip) continue;
    out.push({ layer: layerOf(d.target, R.project), target: d.target, skip: d.skip, kind: 'skip', reason: one(d.reason), summary: one(d.summary || ''), claims: d.claims, src: d.src || groupSrc(lg, d.target), run: R.run, date: today() });
  }
  for (const r of Array.isArray(reports) ? reports : []) {
    if (!r || typeof r !== 'object' || r.status !== 'skip') continue;
    out.push({ layer: LAYER.note, target: reportPath(r), skip: r.reason, kind: 'skip', reason: one(r.note || r.reason), summary: one(r.summary), claims: r.claims, src: reportSrc(r)[0] || '(none)', run: R.run, date: today() });
  }
  return out;
}

export async function commit(R, ctx) {
  const { git } = ctx;
  const p = R.project;
  const draftsFile = join(R.dir, 'drafts.json'),
    applyFile = join(R.dir, 'apply.json');
  const drafts = existsSync(draftsFile) ? readJson(draftsFile) : [];
  if ((R.staged || (Array.isArray(drafts) && drafts.some(d => !d?.skip))) && !existsSync(applyFile)) {
    console.error('bank: curate commit: missing apply.json; run curate apply first');
    return 1;
  }
  const lg = lessonGroups(R);
  const srcMap = new Map(
    (Array.isArray(drafts) ? drafts : [])
      .filter(d => d?.src)
      .map(d => [d.target, d.src]),
  );
  const srcOf = t => srcMap.get(t) || groupSrc(lg, t);
  const ap = existsSync(applyFile) ? readJson(applyFile) : null;
  const applied = ap && !Array.isArray(ap) && Array.isArray(ap.applied) ? ap.applied : [];
  const declined = ap && !Array.isArray(ap) && Array.isArray(ap.declined) ? ap.declined : [];
  const decided = new Set([...applied.filter(e => isDraftLayer(e?.kind)), ...declined].map(e => e?.target));
  for (const draft of Array.isArray(drafts) ? drafts : []) {
    if (!draft?.skip && !decided.has(draft?.target)) {
      console.error(`bank: curate commit: undecided draft: ${draft?.target}`);
      return 1;
    }
  }
  // apply.json is the receipt: a non-skip manifest note absent from applied (vetoed)
  // leaves the body and the head count; with no apply.json the raw manifest reports.
  const noteApplied = new Set(applied.filter(e => e?.kind === LAYER.note).map(e => e?.target));
  const dec = [
    ...applied.filter(e => isDraftLayer(e?.kind)).map(e => ({ path: e.target, outcome: 'approved', src: srcOf(e.target) })),
    ...declined.map(e => ({ path: e?.target, outcome: 'declined', src: srcOf(e?.target) })),
  ];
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
  for (const x of approved) {
    if (layerOf(x, p) === null) {
      console.error(`bank: curate commit: approved path not allowed: ${x}`);
      return 1;
    }
  }
  // R2: commit records the run's drafter and writer skips in the ledger (apply writes the
  // user declines); bank sync then commits the ledger file. A rerun after a failed sync
  // re-records: the merge key makes that idempotent (RF4). recordDecisions validates: a
  // problem prints the ledger message and exits 1 before anything is stamped or committed.
  const reports = readReports(R);
  const sk = skipDecisions(R, drafts, reports, lg);
  try {
    recordDecisions(sk);
  } catch (e) {
    console.error(`bank: curate commit: ledger: ${e.message}`);
    return 1;
  }
  // C5: a written file sync will hold back as a possible secret leaves the commit, so its sources stay in log/
  const held = [
    ...reports.filter(r => r && typeof r === 'object' && WRITES.includes(r.status) && secretOf(reportPath(r))),
    ...dec.filter(d => d.outcome === 'approved' && secretOf(d.path)),
  ];
  const { toArchive } = archiveProof(R, ap, reports, drafts, held);
  archiveSourceFiles(BANK, p, toArchive, R.run, { runDir: R.dir });
  const { bad, warn } = checkData(); // output is a note for the user, never halts
  for (const m of [...bad, ...warn]) {
    console.log(m.startsWith('warn:') ? m : `warn: ${m}`);
  }
  const shown = ap
    ? reports.filter(r => !r || typeof r !== 'object' || r.status === 'skip' || noteApplied.has(r.target))
    : reports;
  const nk = shown.filter(r => WRITES.includes(r.status)).length;
  const approvedCount = layer => dec.filter(d => d.outcome === 'approved' && layerOf(d.path, p) === layer).length;
  const ruleCount = approvedCount(LAYER.rule), skillCount = approvedCount(LAYER.skill);
  const head = `${CURATE_COMMIT_PREFIX}${p}: ${nk} knowledge, ${ruleCount} rules, ${skillCount > 0 ? `${skillCount} skills, ` : ''}${toArchive.length} logs`;
  const body = [
    head,
    '',
    ...summaryLines(shown),
    ...applyLines(ap),
    ...outcomeLines(R, shown, dec),
    `run: ${R.run}`,
  ].join('\n') + '\n';
  const msg = join(R.dir, 'body.txt');
  writeFileSync(msg, body);
  const synced = await syncBank(msg);
  if (synced.code) {
    console.error('bank: curate commit: bank sync failed; rerun curate commit');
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
  // the commit stands; a later `bank sync` pushes it (C5: the user sees it is local only)
  if (synced.unpushed) console.error(`bank: curate commit: ${sha} not pushed: ${synced.unpushed}; run bank sync to push`);
  return 0;
}
