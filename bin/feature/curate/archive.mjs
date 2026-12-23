// Curate archive move and archive proof.
import { runFiles } from '../../entity/run.mjs';
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { readJson } from '../../infra/util.mjs';
import { logOf } from '../../entity/log.mjs';
import { LAYER, isDraftLayer } from '../../entity/ledger.mjs';
import { linkNew } from './publish.mjs';

/**
 * @typedef {{ dir?: string, units?: { log?: string, stub?: string }[], noise?: string[] }} ArchiveRun
 * @typedef {{ target?: string, kind?: string | null, status?: string, skip?: unknown, claims?: unknown[], src?: unknown, log?: unknown, reason?: string }} ArchiveEntry
 * @typedef {{ applied?: ArchiveEntry[], declined?: ArchiveEntry[], vetoed?: ArchiveEntry[], dropped?: ArchiveEntry[], refused?: ArchiveEntry[] }} ArchiveApply
 * @typedef {{ applied: ArchiveEntry[], declined: ArchiveEntry[], vetoed: ArchiveEntry[], dropped: { target: string, src: string[] }[], allRefused: { target: string, src: string[] }[], invalidLogs: string[], unreadable: boolean }} ArchiveOutcomes
 * @typedef {{ allFiles: string[], outcomeSrcFiles: (e: ArchiveEntry) => string[] }} ArchiveCtx
 */

/** @param {string} p */
const exists = p => { try { fs.lstatSync(p); return true; } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err.code === 'ENOENT') return false; throw e; } };
/** @param {string} a @param {string} b */
const sameFile = (a, b) => { try { const x = fs.statSync(a), y = fs.statSync(b); return x.dev === y.dev && x.ino === y.ino; } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err.code === 'ENOENT') return false; throw e; } };
/** @param {string} d */
const fsyncDir = d => { const fd = fs.openSync(d, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } };
/** @param {string} f @param {number} i */
const suffixed = (f, i) => i ? f.replace(/(\.md)?$/, `-${i}$1`) : f;

/** @param {string} path @param {unknown} r */
export function writeReceipt(path, r) {
  const dir = dirname(path);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${path}.tmp.${process.pid}.${Date.now()}`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, JSON.stringify(r, null, 1) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, path);
  fsyncDir(dir);
}

/** @param {ArchiveRun} R @returns {string[]} */
function runSourceFiles(R) {
  const units = Array.isArray(R?.units) ? R.units : [];
  const noise = Array.isArray(R?.noise) ? R.noise : [];
  return /** @type {string[]} */ ([
    ...new Set([
      ...units.flatMap(u => [u?.log, u?.stub].filter(Boolean)),
      ...noise,
    ]),
  ]);
}

/** @param {ArchiveEntry | null | undefined} entry @returns {string[]} */
function srcFilesOf(entry) {
  if (Array.isArray(entry?.claims) && entry.claims.length) {
    return /** @type {string[]} */ ([...new Set(entry.claims.filter(c => typeof c === 'string').map(logOf).filter(Boolean))]);
  }
  if (Array.isArray(entry?.src) && entry.src.length) {
    return /** @type {string[]} */ ([...new Set(entry.src.map(x => typeof x === 'string' ? x.trim() : x).filter(Boolean))]);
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
/** @param {string} f */
const readOr = f => { try { return readJson(f); } catch { return UNREADABLE; } };

/** @param {unknown} v @returns {ArchiveEntry[]} */
const arr = v => Array.isArray(v) ? v : [];
/** @param {unknown} v */
const obj = v => v && typeof v === 'object';

/** @param {Set<string>} unresolved @param {string[]} src @param {string[]} allFiles */
const hold = (unresolved, src, allFiles) => { for (const f of src.length ? src : allFiles) unresolved.add(f); };

/** @param {ArchiveEntry[]} entries @param {(e: ArchiveEntry) => string[]} outcomeSrcFiles */
const combineByTarget = (entries, outcomeSrcFiles) => {
  /** @type {Map<string, Set<string>>} */
  const byTarget = new Map();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || !entry.target) continue;
    const sources = byTarget.get(entry.target) || new Set();
    for (const source of outcomeSrcFiles(entry)) sources.add(source);
    byTarget.set(entry.target, sources);
  }
  return [...byTarget].map(([target, sources]) => ({ target, src: [...sources] }));
};

/**
 * @param {ArchiveRun} R
 * @param {ArchiveApply | ArchiveEntry[] | null | undefined} ap
 * @param {(e: ArchiveEntry) => string[]} outcomeSrcFiles
 * @returns {ArchiveOutcomes}
 */
function readOutcomes(R, ap, outcomeSrcFiles) {
  /** @param {keyof ArchiveApply} k */
  const apList = k => ap && !Array.isArray(ap) && Array.isArray(ap[k]) ? ap[k] : [];
  /** @param {string | null} f */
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
    invalidLogs: arr(vDrops).filter(x => typeof x?.reason === 'string' && x.reason.startsWith('invalid:')).map(x => /** @type {string} */ (x.log)),
    unreadable: [diskDrops, vDrops, diskRefused].includes(UNREADABLE),
  };
}

/**
 * @param {ArchiveEntry[]} reports
 * @param {ArchiveOutcomes} o
 * @param {Set<string>} unresolved
 * @param {ArchiveCtx} X
 */
function holdUnresolvedReports(reports, o, unresolved, X) {
  const appliedNotes = new Set(o.applied.filter(e => e?.kind === LAYER.note).map(e => e?.target));
  /** @type {Set<string | undefined>} */
  const refusedNotes = new Set(o.allRefused.map(e => e?.target));
  const vetoedNotes = new Set(o.vetoed.map(e => e?.target));
  for (const r of arr(reports)) {
    if (!obj(r)) continue;
    let resolved = false;
    if (r.status === 'skip') {
      resolved = true;
    } else if (r.status === 'updated') {
      if (refusedNotes.has(r.target) || vetoedNotes.has(r.target)) {
        resolved = false;
      } else if (appliedNotes.has(r.target)) {
        resolved = true;
      }
    }
    if (!resolved) hold(unresolved, X.outcomeSrcFiles(r), X.allFiles);
  }
}

/**
 * @param {ArchiveEntry[]} drafts
 * @param {ArchiveOutcomes} o
 * @param {Set<string>} unresolved
 * @param {ArchiveCtx} X
 */
function holdUnresolvedDrafts(drafts, o, unresolved, X) {
  const appliedDrafts = new Set(o.applied.filter(e => isDraftLayer(e?.kind)).map(e => e?.target));
  const declinedDrafts = new Set(o.declined.map(e => e?.target));
  /** @type {Set<string | undefined>} */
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

/**
 * @param {ArchiveEntry[]} entries
 * @param {ArchiveEntry[]} first
 * @param {ArchiveEntry[]} second
 * @param {Set<string>} unresolved
 * @param {ArchiveCtx} X
 */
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

/** @param {ArchiveRun} R @param {Set<string>} unresolved */
function holdUnitPairs(R, unresolved) {
  for (const u of /** @type {{ log?: string, stub?: string }[]} */ (/** @type {unknown} */ (arr(R?.units)))) {
    if (u?.log && u?.stub && (unresolved.has(u.log) || unresolved.has(u.stub))) {
      unresolved.add(u.log);
      unresolved.add(u.stub);
    }
  }
}

/**
 * @param {ArchiveRun} R
 * @param {ArchiveApply | ArchiveEntry[] | null | undefined} ap
 * @param {ArchiveEntry[]} [reports]
 * @param {ArchiveEntry[]} [drafts]
 * @param {ArchiveEntry[]} [held]
 */
export function archiveProof(R, ap, reports = [], drafts = [], held = []) {
  const allFiles = runSourceFiles(R);
  const known = new Set(allFiles);
  /** @type {ArchiveCtx} */
  const X = { allFiles, outcomeSrcFiles: e => srcFilesOf(e).filter(f => known.has(f)) };
  const o = readOutcomes(R, ap, X.outcomeSrcFiles);
  /** @type {Set<string>} */
  const unresolved = new Set();
  holdUnresolvedReports(reports, o, unresolved, X);
  holdUnresolvedDrafts(drafts, o, unresolved, X);
  holdEntries(o.dropped, drafts, reports, unresolved, X);
  for (const log of o.invalidLogs) hold(unresolved, log ? [log] : [], allFiles);
  for (const h of held) hold(unresolved, X.outcomeSrcFiles(h), allFiles);
  holdEntries(o.allRefused, reports, drafts, unresolved, X);
  if (o.unreadable) for (const f of allFiles) unresolved.add(f);
  holdUnitPairs(R, unresolved);
  return { toArchive: allFiles.filter(f => !unresolved.has(f)), toKeep: allFiles.filter(f => unresolved.has(f)) };
}

/** @param {{ logDir: string, file: string }} opts */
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
      const err = /** @type {NodeJS.ErrnoException} */ (e);
      if (err.code !== 'EEXIST') throw new Error(`archive cannot move ${file}: ${err.message}`, { cause: e });
    }
  }
  fs.unlinkSync(src);
  return { file, dest: name };
}

/** @param {string} file @param {string} name */
const isCopyName = (file, name) => { const i = name.match(/-(\d+)(?:\.md)?$/)?.[1]; return i !== undefined && suffixed(file, Number(i)) === name; };

/**
 * Files with no archive copy among `names`; each name counts for one file, exact names first, then collision-suffixed ones.
 * @param {string[]} files
 * @param {string[]} names
 * @returns {string[]}
 */
export function withoutArchiveCopy(files, names) {
  const free = new Set(names);
  return files.filter(file => !free.delete(file)).filter(file => {
    const copy = [...free].find(n => isCopyName(file, n));
    return copy === undefined || !free.delete(copy);
  });
}

/** @param {string} bankRoot @param {string} project @param {string[]} files */
export function archiveSourceFiles(bankRoot, project, files) {
  const logDir = join(bankRoot, 'work', project, 'log');
  return files.map(file => archiveOne({ logDir, file })).filter(r => !r.gone);
}
