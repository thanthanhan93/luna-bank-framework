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

const arr = v => Array.isArray(v) ? v : [];
const obj = v => v && typeof v === 'object';

// Marks the given source files unresolved; an outcome with no determinable source holds back every run file.
const hold = (unresolved, src, allFiles) => { for (const f of src.length ? src : allFiles) unresolved.add(f); };

// Entries sharing a target merge into one {target, src: [files]}.
const combineByTarget = (entries, outcomeSrcFiles) => {
  const byTarget = new Map();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || !entry.target) continue;
    const sources = byTarget.get(entry.target) || new Set();
    for (const source of outcomeSrcFiles(entry)) sources.add(source);
    byTarget.set(entry.target, sources);
  }
  return [...byTarget].map(([target, sources]) => ({ target, src: [...sources] }));
};

// The outcomes of a run: apply.json lists plus the drop, validate-drop and refused files on disk.
// unreadable: one of those files could not be parsed, so its entries are unknown.
function readOutcomes(R, ap, outcomeSrcFiles) {
  const apList = k => ap && !Array.isArray(ap) && Array.isArray(ap[k]) ? ap[k] : [];
  const diskList = f => f && exists(f) ? (readOr(f) || []) : [];
  const diskDrops = diskList(R?.dir ? runFiles(R.dir).dropped : null);
  // A candidate validate --final dropped as invalid keeps its log; an unknown-project drop is a decision and does not.
  const vDrops = diskList(R?.dir ? runFiles(R.dir).drops : null);
  const diskRefused = diskList(R?.dir ? runFiles(R.dir).refused : null);
  return {
    applied: apList('applied'),
    declined: apList('declined'),
    vetoed: apList('vetoed'),
    dropped: combineByTarget([...arr(diskDrops), ...apList('dropped')], outcomeSrcFiles),
    allRefused: combineByTarget([...arr(diskRefused), ...apList('refused')], outcomeSrcFiles),
    invalidLogs: arr(vDrops).filter(x => typeof x?.reason === 'string' && x.reason.startsWith('invalid:')).map(x => x.log),
    unreadable: [diskDrops, vDrops, diskRefused].includes(UNREADABLE),
  };
}

// A writer report is resolved when it is a skip, or its note was applied; unstaged, the writer already wrote it.
// A refused or vetoed note is not.
function holdUnresolvedReports(R, reports, o, unresolved, X) {
  const appliedNotes = new Set(o.applied.filter(e => e?.kind === LAYER.note).map(e => e?.target));
  const refusedNotes = new Set(o.allRefused.map(e => e?.target));
  const vetoedNotes = new Set(o.vetoed.map(e => e?.target));
  for (const r of arr(reports)) {
    if (!obj(r)) continue;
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
    if (!resolved) hold(unresolved, X.outcomeSrcFiles(r), X.allFiles);
  }
}

// A draft is resolved when it is a skip, or applied or declined and not dropped.
function holdUnresolvedDrafts(drafts, o, unresolved, X) {
  const appliedDrafts = new Set(o.applied.filter(e => isDraftLayer(e?.kind)).map(e => e?.target));
  const declinedDrafts = new Set(o.declined.map(e => e?.target));
  const droppedDrafts = new Set(o.dropped.map(e => e?.target));
  for (const d of arr(drafts)) {
    if (!obj(d)) continue;
    let resolved = false;
    if (d.skip) {
      resolved = true;
    } else if (droppedDrafts.has(d.target)) {
      resolved = false;
    } else if (appliedDrafts.has(d.target) || declinedDrafts.has(d.target)) {
      resolved = true;
    }
    if (!resolved) hold(unresolved, X.outcomeSrcFiles(d), X.allFiles);
  }
}

// A dropped or refused outcome keeps its sources; one without sources borrows those of the report or draft with its target.
function holdEntries(entries, first, second, unresolved, X) {
  for (const e of entries) {
    if (!obj(e)) continue;
    let src = X.outcomeSrcFiles(e);
    if (!src.length && e.target) {
      const match = arr(first).find(x => x?.target === e.target) || arr(second).find(x => x?.target === e.target);
      if (match) src = X.outcomeSrcFiles(match);
    }
    hold(unresolved, src, X.allFiles);
  }
}

// Unit atomicity: a unit's log and stub belong together.
// If either file of a unit is kept in log/ (unresolved), the other must also stay.
function holdUnitPairs(R, unresolved) {
  for (const u of arr(R?.units)) {
    if (u?.log && u?.stub && (unresolved.has(u.log) || unresolved.has(u.stub))) {
      unresolved.add(u.log);
      unresolved.add(u.stub);
    }
  }
}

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
  const X = { allFiles, outcomeSrcFiles: e => srcFilesOf(e).filter(f => known.has(f)) }; // a name not in this run (junk claim id) is no source: the entry falls back to every file
  const o = readOutcomes(R, ap, X.outcomeSrcFiles);
  const unresolved = new Set();
  holdUnresolvedReports(R, reports, o, unresolved, X);
  holdUnresolvedDrafts(drafts, o, unresolved, X);
  holdEntries(o.dropped, drafts, reports, unresolved, X);
  for (const log of o.invalidLogs) hold(unresolved, log ? [log] : [], allFiles);
  for (const h of held) hold(unresolved, X.outcomeSrcFiles(h), allFiles);
  holdEntries(o.allRefused, reports, drafts, unresolved, X);
  if (o.unreadable) for (const f of allFiles) unresolved.add(f);
  holdUnitPairs(R, unresolved);
  return { toArchive: allFiles.filter(f => !unresolved.has(f)), toKeep: allFiles.filter(f => unresolved.has(f)) };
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
