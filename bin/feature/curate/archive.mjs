// Curate archive move and archive proof.
// Moves resolved source files from work/<project>/log/ to work/<project>/log/archive/ without overwriting an archived name.
// Preserves source files with unresolved/dropped claims in work/<project>/log/.
import { runFiles } from '../../entity/run.mjs';
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { readJson } from '../../infra/util.mjs';
import { logOf } from '../../entity/log.mjs';
import { LAYER, isDraftLayer } from '../../entity/ledger.mjs';
import { linkNew } from './publish.mjs';

const exists = p => { try { fs.lstatSync(p); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } };
const sameFile = (a, b) => { try { const x = fs.statSync(a), y = fs.statSync(b); return x.dev === y.dev && x.ino === y.ino; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } };
const fsyncDir = d => { const fd = fs.openSync(d, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } };
const suffixed = (f, i) => i ? f.replace(/(\.md)?$/, `-${i}$1`) : f;

export function writeReceipt(path, r) {
  const dir = dirname(path);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${path}.tmp.${process.pid}.${Date.now()}`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, JSON.stringify(r, null, 1) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, path);
  fsyncDir(dir);
}

// All source files (logs, stubs, noise) recorded in a run.
export function runSourceFiles(R) {
  const units = Array.isArray(R?.units) ? R.units : [];
  const noise = Array.isArray(R?.noise) ? R.noise : [];
  return [
    ...new Set([
      ...units.flatMap(u => [u?.log, u?.stub].filter(Boolean)),
      ...noise,
    ]),
  ];
}

// Resolve source files referenced by an outcome report/draft entry.
export function outcomeSrcFiles(entry) { return srcFilesOf(entry); }
function srcFilesOf(entry) {
  if (Array.isArray(entry?.claims) && entry.claims.length) {
    return [...new Set(entry.claims.filter(c => typeof c === 'string').map(logOf).filter(Boolean))];
  }
  if (Array.isArray(entry?.src) && entry.src.length) {
    return [...new Set(entry.src.map(x => typeof x === 'string' ? x.trim() : x).filter(Boolean))];
  }
  if (typeof entry?.src === 'string' && entry.src.trim()) {
    return [entry.src.trim()];
  }
  if (typeof entry?.log === 'string' && entry.log.trim()) {
    return [entry.log.trim()];
  }
  return [];
}

const UNREADABLE = Symbol('unreadable');
const readOr = f => { try { return readJson(f); } catch { return UNREADABLE; } }; // unreadable outcome file: its entries are unknown, so archiveProof keeps every file

// Archive proof:
// A source file moves to log/archive/ only when every outcome sourced by its claims
// was applied, declined, or skipped. If any outcome was dropped (conflict), refused,
// or remains undecided, or a candidate of it was dropped as invalid at validate, the file stays in log/ for a later run.
// A file that yielded no claims (noise stub, blank unit) is archived.
// Fail-closed: an unresolvable outcome with no determinable source files retains all run source files.
// held: outcomes (report or draft entries) whose written file sync holds back as a possible secret; their sources stay.
export function archiveProof(R, ap, reports = [], drafts = [], held = []) {
  const allFiles = runSourceFiles(R);
  const known = new Set(allFiles);
  const outcomeSrcFiles = e => srcFilesOf(e).filter(f => known.has(f)); // a name not in this run (junk claim id) is no source: the entry falls back to every file
  const applied = ap && !Array.isArray(ap) && Array.isArray(ap.applied) ? ap.applied : [];
  const declined = ap && !Array.isArray(ap) && Array.isArray(ap.declined) ? ap.declined : [];
  const apDropped = ap && !Array.isArray(ap) && Array.isArray(ap.dropped) ? ap.dropped : [];
  const refused = ap && !Array.isArray(ap) && Array.isArray(ap.refused) ? ap.refused : [];
  const vetoed = ap && !Array.isArray(ap) && Array.isArray(ap.vetoed) ? ap.vetoed : [];

  const dropFile = R?.dir ? runFiles(R.dir).dropped : null;
  const diskDrops = dropFile && exists(dropFile) ? (readOr(dropFile) || []) : [];
  const combine = entries => {
    const byTarget = new Map();
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object' || !entry.target) continue;
      const sources = byTarget.get(entry.target) || new Set();
      for (const source of outcomeSrcFiles(entry)) sources.add(source);
      byTarget.set(entry.target, sources);
    }
    return [...byTarget].map(([target, sources]) => ({ target, src: [...sources] }));
  };
  const dropped = combine([...(Array.isArray(diskDrops) ? diskDrops : []), ...apDropped]);

  // A candidate validate --final dropped as invalid keeps its log; an unknown-project drop is a decision and does not.
  const vdFile = R?.dir ? runFiles(R.dir).drops : null;
  const vDrops = vdFile && exists(vdFile) ? (readOr(vdFile) || []) : [];
  const invalidLogs = (Array.isArray(vDrops) ? vDrops : [])
    .filter(x => typeof x?.reason === 'string' && x.reason.startsWith('invalid:'))
    .map(x => x.log);

  const refFile = R?.dir ? runFiles(R.dir).refused : null;
  const diskRefused = refFile && exists(refFile) ? (readOr(refFile) || []) : [];
  const unreadable = [diskDrops, vDrops, diskRefused].includes(UNREADABLE);
  const allRefused = combine([...(Array.isArray(diskRefused) ? diskRefused : []), ...refused]);

  const appliedNotes = new Set(applied.filter(e => e?.kind === LAYER.note).map(e => e?.target));
  const refusedNotes = new Set(allRefused.map(e => e?.target));
  const vetoedNotes = new Set(vetoed.map(e => e?.target));

  const appliedDrafts = new Set(applied.filter(e => isDraftLayer(e?.kind)).map(e => e?.target));
  const declinedDrafts = new Set(declined.map(e => e?.target));
  const droppedDrafts = new Set(dropped.map(e => e?.target));

  const unresolvedFiles = new Set();

  for (const r of Array.isArray(reports) ? reports : []) {
    if (!r || typeof r !== 'object') continue;
    const src = outcomeSrcFiles(r);
    let resolved = false;
    if (r.status === 'skip') {
      resolved = true;
    } else if (r.status === 'new' || r.status === 'updated') {
      if (refusedNotes.has(r.target) || vetoedNotes.has(r.target)) {
        resolved = false;
      } else if (appliedNotes.has(r.target)) {
        resolved = true;
      } else if (!R?.staged) {
        resolved = true;
      }
    }
    if (!resolved) {
      if (!src.length) for (const f of allFiles) unresolvedFiles.add(f);
      else for (const f of src) unresolvedFiles.add(f);
    }
  }

  for (const d of Array.isArray(drafts) ? drafts : []) {
    if (!d || typeof d !== 'object') continue;
    const src = outcomeSrcFiles(d);
    let resolved = false;
    if (d.skip) {
      resolved = true;
    } else if (droppedDrafts.has(d.target)) {
      resolved = false;
    } else if (appliedDrafts.has(d.target) || declinedDrafts.has(d.target)) {
      resolved = true;
    }
    if (!resolved) {
      if (!src.length) for (const f of allFiles) unresolvedFiles.add(f);
      else for (const f of src) unresolvedFiles.add(f);
    }
  }

  for (const dr of dropped) {
    if (!dr || typeof dr !== 'object') continue;
    let src = outcomeSrcFiles(dr);
    if (!src.length && dr.target) {
      const match = (Array.isArray(drafts) ? drafts : []).find(d => d?.target === dr.target)
        || (Array.isArray(reports) ? reports : []).find(r => r?.target === dr.target);
      if (match) src = outcomeSrcFiles(match);
    }
    if (!src.length) for (const f of allFiles) unresolvedFiles.add(f);
    else for (const f of src) unresolvedFiles.add(f);
  }

  for (const log of invalidLogs) for (const f of log ? [log] : allFiles) unresolvedFiles.add(f);

  for (const h of held) {
    const src = outcomeSrcFiles(h);
    for (const f of src.length ? src : allFiles) unresolvedFiles.add(f);
  }

  for (const rf of allRefused) {
    if (!rf || typeof rf !== 'object') continue;
    let src = outcomeSrcFiles(rf);
    if (!src.length && rf.target) {
      const match = (Array.isArray(reports) ? reports : []).find(r => r?.target === rf.target)
        || (Array.isArray(drafts) ? drafts : []).find(d => d?.target === rf.target);
      if (match) src = outcomeSrcFiles(match);
    }
    if (!src.length) for (const f of allFiles) unresolvedFiles.add(f);
    else for (const f of src) unresolvedFiles.add(f);
  }

  if (unreadable) for (const f of allFiles) unresolvedFiles.add(f);

  // Unit atomicity: a unit's log and stub belong together.
  // If either file of a unit is kept in log/ (unresolved), the other must also stay.
  for (const u of Array.isArray(R?.units) ? R.units : []) {
    if (u?.log && u?.stub) {
      if (unresolvedFiles.has(u.log) || unresolvedFiles.has(u.stub)) {
        unresolvedFiles.add(u.log);
        unresolvedFiles.add(u.stub);
      }
    }
  }

  const toArchive = allFiles.filter(f => !unresolvedFiles.has(f));
  const toKeep = allFiles.filter(f => unresolvedFiles.has(f));

  return { toArchive, toKeep };
}

// Archive one file: hard-link it under the first free name in archive/ (never overwrites), then
// unlink the log/ name. A rerun after a crash between the two finds the link (same inode) and only
// unlinks. Accepted risk: a writer that replaces log/<file> between link and unlink loses that write.
export function archiveOne({ logDir, file }) {
  const archive = join(logDir, 'archive');
  fs.mkdirSync(archive, { recursive: true });
  const src = join(logDir, file);
  if (!exists(src)) return { file, gone: true };
  let name = null;
  for (let i = 0; !name; i++) {
    const cand = suffixed(file, i);
    if (sameFile(src, join(archive, cand))) { name = cand; break; }
    try { linkNew(src, join(archive, cand)); name = cand; }
    catch (e) {
      if (e.code !== 'EEXIST') throw new Error(`archive cannot move ${file}: ${e.message}`, { cause: e });
    }
  }
  fs.unlinkSync(src);
  return { file, dest: name };
}

// Move a batch of resolved files of a project to log/archive/.
export function archiveSourceFiles(bankRoot, project, files) {
  const logDir = join(bankRoot, 'work', project, 'log');
  return files.map(file => archiveOne({ logDir, file })).filter(r => !r.gone);
}
