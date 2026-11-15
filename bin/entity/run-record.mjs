// Run-record entity: the one owner of the orchestrate run record (audit recorder R2, field list in docs/spec/audit/README.md Piece 3): its path `work/<p>/runs/<id>.json`, its id, its fields and the open-run lookup. Curate runs live in run.mjs.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { readJson, writeJson } from '../infra/util.mjs';
import { runStamp } from './run.mjs';

export const EVENTS = ['stop', 'decision']; // `stop`: the run halted (reason); `decision`: the user was asked to decide (what)
export const runsDir = proj => join(BANK, 'work', proj, 'runs');
const recPath = (proj, id) => join(runsDir(proj), `${id}.json`);

// Every record of a project, oldest first (ids start with a UTC stamp); an unreadable file is skipped and reported.
export function runRecords(proj) {
  let fs; try { fs = readdirSync(runsDir(proj)).filter(f => f.endsWith('.json')).sort(); } catch { return []; }
  return fs.flatMap(f => { try { return [readJson(join(runsDir(proj), f))]; } catch (e) { console.error(`bank: run: skipped ${f}: ${e.message}`); return []; } });
}
// The newest record of a branch, open or ended; null without one.
export const latestRun = (proj, branch) => runRecords(proj).filter(r => r.branch === branch).at(-1) || null;

const save = (proj, r) => { writeJson(recPath(proj, r.run), r); return r; };

// Starts a run for the branch, or returns its open run when the same session starts again, with the new steps when given. Another session's open run stays end-less.
export function startRun(proj, { branch, item, kind, model, platform, session, requested, steps }, now = new Date()) {
  const open = latestRun(proj, branch);
  if (open && !open.ended && (open.session || '') === (session || '')) return save(proj, steps.length ? { ...open, steps } : open);
  const base = `${runStamp(now)}-${item || branch.replace(/[^\w.-]+/g, '-')}`;
  let run = base;
  for (let n = 2; existsSync(recPath(proj, run)); n++) run = `${base}-${n}`;
  return save(proj, { run, item, branch, kind, model, platform, session, requested: requested || now.toISOString(), started: now.toISOString(), steps, events: [], ended: null, verifiedHead: '', head: '', pr: null, accepted: null });
}

// Appends a stop or decision event to the branch's open run; throws without one.
export function addEvent(proj, branch, type, reason, now = new Date()) {
  const r = latestRun(proj, branch);
  if (!r || r.ended) throw new Error(`no open run for branch ${branch}; run \`bank run start\` first`);
  return save(proj, { ...r, events: [...r.events, { type, at: now.toISOString(), reason }] });
}

// Ends the branch's open run; an already ended run is returned unchanged (idempotent). Throws without any run.
export function endRun(proj, branch, { verifiedHead, head, pr }, now = new Date()) {
  const r = latestRun(proj, branch);
  if (!r) throw new Error(`no run for branch ${branch}; run \`bank run start\` first`);
  if (r.ended) return r;
  return save(proj, { ...r, ended: now.toISOString(), verifiedHead, head, pr });
}

// Accepted on first delivery: the PR merged at the head delivered at `run end` (no commit after delivery). Sets only unsettled records of this item and PR; a record whose `run end` could not read the PR (pr null) matches by the PR's head branch.
export function settleRuns(proj, item, pr, mergedHead, branch) {
  for (const r of runRecords(proj)) {
    if (r.item !== item || !(r.pr === pr || (r.pr === null && r.branch === branch)) || r.accepted !== null || !r.head || !mergedHead) continue;
    save(proj, { ...r, accepted: r.head === mergedHead });
  }
}
