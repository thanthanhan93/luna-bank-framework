// curate commit: moves resolved logs to archive, runs checkData, writes commit body, syncs bank.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
import { runFiles } from '../../entity/run.mjs';

export const CURATE_COMMIT_PREFIX = 'curate: ';

function applyLines(ap) {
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

const fail = msg => { console.error(`bank: curate commit: ${msg}`); return 1; };

const listOf = v => Array.isArray(v) ? v : [];

function outcomesOf(ap) {
  const ok = ap && !Array.isArray(ap);
  return { applied: ok && Array.isArray(ap.applied) ? ap.applied : [], declined: ok && Array.isArray(ap.declined) ? ap.declined : [] };
}

function hasUndecidedDraft(drafts, applied, declined) {
  const decided = new Set([...applied.filter(e => isDraftLayer(e?.kind)), ...declined].map(e => e?.target));
  return listOf(drafts).findIndex(d => !d?.skip && !decided.has(d?.target));
}

function decisionsOf(drafts, lg, applied, declined) {
  const srcMap = new Map(listOf(drafts).filter(d => d?.src).map(d => [d.target, d.src]));
  const srcOf = t => srcMap.get(t) || groupSrc(lg, t);
  return [
    ...applied.filter(e => isDraftLayer(e?.kind)).map(e => ({ path: e.target, outcome: 'approved', src: srcOf(e.target) })),
    ...declined.map(e => ({ path: e?.target, outcome: 'declined', src: srcOf(e?.target) })),
  ];
}

function recordSkips(R, drafts, reports, lg) {
  const sk = skipDecisions(R, drafts, reports, lg);
  try {
    recordDecisions(sk);
  } catch (e) {
    return `ledger: ${e.message}`;
  }
  return null;
}

function archiveResolved(R, ap, reports, drafts, dec) {
  const held = [
    ...reports.filter(r => r && typeof r === 'object' && WRITES.includes(r.status) && secretOf(reportPath(r))),
    ...dec.filter(d => d.outcome === 'approved' && secretOf(d.path)),
  ];
  const { toArchive } = archiveProof(R, ap, reports, drafts, held);
  archiveSourceFiles(BANK, R.project, toArchive);
  return toArchive;
}

function printDataWarnings() {
  const { bad, warn } = checkData();
  for (const m of [...bad, ...warn]) {
    console.log(m.startsWith('warn:') ? m : `warn: ${m}`);
  }
}

function commitMessage(R, ap, applied, reports, dec, toArchive) {
  const p = R.project;
  const noteApplied = new Set(applied.filter(e => e?.kind === LAYER.note).map(e => e?.target));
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
  return { head, body };
}

async function syncAndStamp(R, F, git, { head, body }) {
  const msg = F.body;
  mkdirSync(dirname(msg), { recursive: true });
  writeFileSync(msg, body);
  const synced = await syncBank(msg);
  if (synced.code) return fail('bank sync failed; rerun curate commit');
  const sha = git('log', '-1', '--grep', `^run: ${R.run}$`, '--format=%h').trim();
  if (!sha) return fail(`no commit with run: ${R.run} (see bank sync line above); rerun curate commit`);
  writeFileSync(F.committed, sha + '\n');
  console.log(`committed ${sha}: ${head}`);
  if (synced.unpushed) console.error(`bank: curate commit: ${sha} not pushed: ${synced.unpushed}; run bank sync to push`);
  return 0;
}

export async function commit(R, ctx) {
  const F = runFiles(R.dir);
  const drafts = existsSync(F.drafts) ? readJson(F.drafts) : [];
  if ((R.staged || (Array.isArray(drafts) && drafts.some(d => !d?.skip))) && !existsSync(F.apply)) return fail('missing apply.json; run curate apply first');
  const lg = lessonGroups(R);
  const ap = existsSync(F.apply) ? readJson(F.apply) : null;
  const { applied, declined } = outcomesOf(ap);
  const undecided = hasUndecidedDraft(drafts, applied, declined);
  if (undecided >= 0) return fail(`undecided draft: ${drafts[undecided]?.target}`);
  const dec = decisionsOf(drafts, lg, applied, declined);
  if (existsSync(F.committed)) return fail(`run ${R.run} already committed (${readFileSync(F.committed, 'utf8').trim()})`);
  if (!existsSync(F.summary)) return fail('run curate verify first');
  for (const d of dec) {
    if (d.outcome === 'approved' && layerOf(d.path, R.project) === null) return fail(`approved path not allowed: ${d.path}`);
  }
  const reports = readReports(R);
  const ledgerError = recordSkips(R, drafts, reports, lg);
  if (ledgerError) return fail(ledgerError);
  const toArchive = archiveResolved(R, ap, reports, drafts, dec);
  printDataWarnings();
  return syncAndStamp(R, F, ctx.git, commitMessage(R, ap, applied, reports, dec, toArchive));
}
