// Curate archive move and archive proof.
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

function runSourceFiles(R) {
  const units = Array.isArray(R?.units) ? R.units : [];
  const noise = Array.isArray(R?.noise) ? R.noise : [];
  return [
    ...new Set([
      ...units.flatMap(u => [u?.log, u?.stub].filter(Boolean)),
      ...noise,
    ]),
  ];
}

function outcomeSrcFiles(entry) { return srcFilesOf(entry); }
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
const readOr = f => { try { return readJson(f); } catch { return UNREADABLE; } };

const arr = v => Array.isArray(v) ? v : [];
const obj = v => v && typeof v === 'object';

const hold = (unresolved, src, allFiles) => { for (const f of src.length ? src : allFiles) unresolved.add(f); };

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

function readOutcomes(R, ap, outcomeSrcFiles) {
  const apList = k => ap && !Array.isArray(ap) && Array.isArray(ap[k]) ? ap[k] : [];
  const diskList = f => f && exists(f) ? (readOr(f) || []) : [];
  const diskDrops = diskList(R?.dir ? runFiles(R.dir).dropped : null);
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

function holdUnitPairs(R, unresolved) {
  for (const u of arr(R?.units)) {
    if (u?.log && u?.stub && (unresolved.has(u.log) || unresolved.has(u.stub))) {
      unresolved.add(u.log);
      unresolved.add(u.stub);
    }
  }
}

export function archiveProof(R, ap, reports = [], drafts = [], held = []) {
  const allFiles = runSourceFiles(R);
  const known = new Set(allFiles);
  const X = { allFiles, outcomeSrcFiles: e => srcFilesOf(e).filter(f => known.has(f)) };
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

export function archiveSourceFiles(bankRoot, project, files) {
  const logDir = join(bankRoot, 'work', project, 'log');
  return files.map(file => archiveOne({ logDir, file })).filter(r => !r.gone);
}
