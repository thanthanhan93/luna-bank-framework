// curate commit: moves resolved logs to archive, runs checkData, writes commit body, syncs bank.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { checkData } from '../bank/check.mjs';
import { syncBank, secretOf } from '../bank/sync.mjs';
import { readJson, one } from '../../infra/util.mjs';
import { archiveProof, archiveSourceFiles } from './archive.mjs';
import { lessonGroups, groupSrc, outcomeLines, claimScopes } from './reports.mjs';
import { layerOf } from './target.mjs';
import { recordDecisions, LAYER, isDraftLayer, LEDGER_REL } from '../../entity/ledger.mjs';
import { today } from '../../infra/time.mjs';
import { runFiles } from '../../entity/run.mjs';

export const CURATE_COMMIT_PREFIX = 'curate: ';

/**
 * @typedef {{ dir: string, project: string, run: string | number }} CommitRun
 * @typedef {{ dir?: string, project?: string, run?: string | number }} SkipRun
 * @typedef {{ git: (...args: string[]) => string }} CommitCtx
 * @typedef {{ target: string, kind?: string | null, status?: string, reason?: string }} CommitApplyEntry
 * @typedef {{ applied?: CommitApplyEntry[], declined?: CommitApplyEntry[], vetoed?: CommitApplyEntry[] }} CommitApply
 * @typedef {{ target: string, skip?: string, reason?: string, summary?: string, claims?: string[], src?: string }} CommitDraft
 * @typedef {{ path: string, outcome: string, src: string }} CommitDecision
 */

/** @param {CommitApply | unknown[] | null | undefined} ap */
function applyLines(ap) {
  if (!ap || typeof ap !== 'object' || Array.isArray(ap)) return [];
  const applied = Array.isArray(ap.applied) ? ap.applied : [];
  const declined = Array.isArray(ap.declined) ? ap.declined : [];
  const vetoed = Array.isArray(ap.vetoed) ? ap.vetoed : [];
  const lines = [];
  const rules = applied.filter(e => e?.kind === LAYER.rule);
  if (rules.length) {
    const by = ['new', 'updated']
      .map(s => [s, rules.filter(e => e?.status === s).length])
      .filter(([, n]) => n)
      .map(([s, n]) => `${s}: ${n}`);
    lines.push(`applied: ${rules.length} rules (${by.join(', ')})`);
  }
  for (const e of applied.filter(e => e?.kind === LAYER.skill)) lines.push(`applied: ${e.target} (${e.status === 'updated' ? 'edit' : 'new'})`);
  for (const d of declined) lines.push(`declined ${d?.target}: ${one(d?.reason || '?')}`);
  for (const v of vetoed) lines.push(`vetoed ${v?.target}: ${v?.status}`);
  return lines;
}

/**
 * @param {SkipRun} R
 * @param {CommitDraft[]} drafts
 * @param {Map<string, unknown>} lg
 * @returns {import('../../entity/ledger.mjs').Decision[]}
 */
export function skipDecisions(R, drafts, lg) {
  const out = [];
  const cs = R.dir ? claimScopes({ dir: R.dir }) : [];
  for (const d of Array.isArray(drafts) ? drafts : []) {
    if (!d || typeof d !== 'object' || !d.skip) continue;
    out.push({ layer: layerOf(d.target, R.project, cs), target: d.target, skip: d.skip, kind: 'skip', reason: one(d.reason), summary: one(d.summary || ''), claims: d.claims, src: d.src || groupSrc(lg, d.target), run: R.run, date: today() });
  }
  return /** @type {import('../../entity/ledger.mjs').Decision[]} */ (out);
}

/** @param {string} msg */
const fail = msg => { console.error(`bank: curate commit: ${msg}`); return 1; };

/** @template T @param {T[] | unknown} v @returns {T[]} */
const listOf = v => Array.isArray(v) ? v : [];

/**
 * @param {CommitApply | null | undefined} ap
 */
function outcomesOf(ap) {
  const ok = ap && !Array.isArray(ap);
  return { applied: ok && Array.isArray(ap.applied) ? ap.applied : [], declined: ok && Array.isArray(ap.declined) ? ap.declined : [] };
}

/**
 * @param {CommitDraft[]} drafts
 * @param {CommitApplyEntry[]} applied
 * @param {CommitApplyEntry[]} declined
 */
function hasUndecidedDraft(drafts, applied, declined) {
  const decided = new Set([...applied.filter(e => isDraftLayer(e?.kind)), ...declined].map(e => e?.target));
  return listOf(drafts).findIndex(d => !d?.skip && !decided.has(d?.target));
}

/**
 * @param {CommitDraft[]} drafts
 * @param {Map<string, unknown>} lg
 * @param {CommitApplyEntry[]} applied
 * @param {CommitApplyEntry[]} declined
 * @returns {CommitDecision[]}
 */
function decisionsOf(drafts, lg, applied, declined) {
  const srcMap = new Map(listOf(drafts).filter(d => d?.src).map(d => [d.target, d.src]));
  /** @param {string} t */
  const srcOf = t => srcMap.get(t) || groupSrc(lg, t);
  return [
    ...applied.filter(e => isDraftLayer(e?.kind)).map(e => ({ path: e.target, outcome: 'approved', src: srcOf(e.target) })),
    ...declined.map(e => ({ path: e?.target, outcome: 'declined', src: srcOf(e?.target) })),
  ];
}

/**
 * @param {CommitRun} R
 * @param {CommitDraft[]} drafts
 * @param {Map<string, unknown>} lg
 */
function recordSkips(R, drafts, lg) {
  const sk = skipDecisions(R, drafts, lg);
  try {
    recordDecisions(sk);
  } catch (e) {
    const err = /** @type {Error} */ (e);
    return `ledger: ${err.message}`;
  }
  return null;
}

/**
 * @param {CommitRun} R
 * @param {CommitApply | null | undefined} ap
 * @param {CommitDraft[]} drafts
 * @param {CommitDecision[]} dec
 */
function archiveResolved(R, ap, drafts, dec) {
  const held = dec.filter(d => d.outcome === 'approved' && secretOf(d.path));
  const { toArchive } = archiveProof(R, ap, [], drafts, held);
  archiveSourceFiles(BANK, R.project, toArchive);
  return toArchive;
}

function printDataWarnings() {
  const { bad, warn } = checkData();
  for (const m of [...bad, ...warn]) {
    console.log(m.startsWith('warn:') ? m : `warn: ${m}`);
  }
}

/**
 * @param {CommitRun} R
 * @param {CommitApply | null | undefined} ap
 * @param {CommitDecision[]} dec
 * @param {string[]} toArchive
 */
function commitMessage(R, ap, dec, toArchive) {
  const p = R.project;
  const cs = claimScopes(R);
  /** @param {string} layer */
  const approvedCount = layer => dec.filter(d => d.outcome === 'approved' && layerOf(d.path, p, cs) === layer).length;
  const ruleCount = approvedCount(LAYER.rule), skillCount = approvedCount(LAYER.skill);
  const head = `${CURATE_COMMIT_PREFIX}${p}: ${ruleCount} rules, ${skillCount > 0 ? `${skillCount} skills, ` : ''}${toArchive.length} logs`;
  const body = [
    head,
    '',
    ...applyLines(ap),
    ...outcomeLines(R, dec),
    `run: ${R.run}`,
  ].join('\n') + '\n';
  return { head, body };
}

/**
 * True when the run's changed paths (log dir, decision ledger, approved targets) are clean in the working tree, so another session already committed them.
 * @param {CommitRun} R
 * @param {CommitDecision[]} dec
 * @param {CommitCtx['git']} git
 * @returns {boolean}
 */
function changesCommitted(R, dec, git) {
  const paths = [`work/${R.project}/log`, LEDGER_REL, ...dec.filter(d => d.outcome === 'approved').map(d => d.path)];
  return git('status', '--porcelain', '-uall', '--', ...paths).trim() === '';
}

/**
 * @param {CommitRun} R
 * @param {ReturnType<typeof runFiles>} F
 * @param {CommitCtx['git']} git
 * @param {{ head: string, body: string }} msgInfo
 * @param {CommitDecision[]} dec
 */
async function syncAndStamp(R, F, git, { head, body }, dec, nothing = false) {
  const msg = F.body;
  mkdirSync(dirname(msg), { recursive: true });
  writeFileSync(msg, body);
  const synced = await syncBank(msg);
  if (synced.code) return fail('bank sync failed; rerun curate commit');
  let sha = git('log', '-1', '--grep', `^run: ${R.run}$`, '--format=%h').trim();
  let already = false;
  if (!sha) {
    if (nothing) {
      console.log(`nothing to commit for run ${R.run}`);
      return 0;
    }
    if (changesCommitted(R, dec, git)) {
      sha = git('rev-parse', '--short', 'HEAD').trim();
      already = Boolean(sha);
    }
    if (!already) return fail(`no commit with run: ${R.run} (see bank sync line above); rerun curate commit`);
  }
  writeFileSync(F.committed, sha + '\n');
  console.log(`committed ${sha}: ${head}${already ? ' (already committed by another session)' : ''}`);
  if (synced.unpushed) console.error(`bank: curate commit: ${sha} not pushed: ${synced.unpushed}; run bank sync to push`);
  return 0;
}

/** @param {CommitRun} R @param {CommitCtx} ctx */
export async function commit(R, ctx) {
  const F = runFiles(R.dir);
  const drafts = existsSync(F.drafts) ? readJson(F.drafts) : [];
  if (!existsSync(F.apply)) return fail('missing apply.json; run curate apply first');
  const lg = lessonGroups(R);
  const ap = existsSync(F.apply) ? readJson(F.apply) : null;
  const { applied, declined } = outcomesOf(ap);
  const undecided = hasUndecidedDraft(drafts, applied, declined);
  if (undecided >= 0) return fail(`undecided draft: ${drafts[undecided]?.target}`);
  const dec = decisionsOf(drafts, lg, applied, declined);
  if (existsSync(F.committed)) return fail(`run ${R.run} already committed (${readFileSync(F.committed, 'utf8').trim()})`);
  if (!existsSync(F.summary)) return fail('run curate verify first');
  for (const d of dec) {
    if (d.outcome === 'approved' && layerOf(d.path, R.project, claimScopes(R)) === null) return fail(`approved path not allowed: ${d.path}`);
  }
  const ledgerError = recordSkips(R, drafts, lg);
  if (ledgerError) return fail(ledgerError);
  const toArchive = archiveResolved(R, ap, drafts, dec);
  printDataWarnings();
  const nothing = !dec.length && !toArchive.length && !skipDecisions(R, drafts, lg).length;
  return syncAndStamp(R, F, ctx.git, commitMessage(R, ap, dec, toArchive), dec, nothing);
}
