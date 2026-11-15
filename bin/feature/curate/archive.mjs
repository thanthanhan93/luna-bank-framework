// Curate archive move and archive proof.
// Moves resolved source files from work/<project>/log/ to work/<project>/log/archive/ with collision safety and receipt.
// Preserves source files with unresolved/dropped claims in work/<project>/log/.
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { readJson } from '../../infra/util.mjs';
import { logOf } from '../../entity/log.mjs';
import { LAYER, isDraftLayer } from '../../entity/ledger.mjs';
import { linkOrCopy, copyLeftovers } from './publish.mjs';

const exists = p => { try { fs.lstatSync(p); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } };
const sameFile = (a, b) => { try { const x = fs.statSync(a), y = fs.statSync(b); return x.dev === y.dev && x.ino === y.ino; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } };
const fsyncDir = d => { const fd = fs.openSync(d, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } };
const suffixed = (f, i) => i ? f.replace(/(\.md)?$/, `-${i}$1`) : f;

export function readReceipt(path) {
  if (!exists(path)) return {};
  const r = JSON.parse(fs.readFileSync(path, 'utf8'));
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error(`archive receipt malformed: ${path}`);
  return r;
}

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
export function outcomeSrcFiles(entry) {
  if (Array.isArray(entry?.claims) && entry.claims.length) {
    return [...new Set(entry.claims.map(logOf).filter(Boolean))];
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

// Archive proof:
// A source file moves to log/archive/ only when every outcome sourced by its claims
// was applied, declined, or skipped. If any outcome was dropped (conflict), refused,
// or remains undecided, the file stays in log/ for a later run.
// A file that yielded no claims (noise stub, blank unit) is archived.
// Fail-closed: an unresolvable outcome with no determinable source files retains all run source files.
// held: outcomes (report or draft entries) whose written file sync holds back as a possible secret; their sources stay.
export function archiveProof(R, ap, reports = [], drafts = [], held = []) {
  const allFiles = runSourceFiles(R);
  const applied = ap && !Array.isArray(ap) && Array.isArray(ap.applied) ? ap.applied : [];
  const declined = ap && !Array.isArray(ap) && Array.isArray(ap.declined) ? ap.declined : [];
  const apDropped = ap && !Array.isArray(ap) && Array.isArray(ap.dropped) ? ap.dropped : [];
  const refused = ap && !Array.isArray(ap) && Array.isArray(ap.refused) ? ap.refused : [];
  const vetoed = ap && !Array.isArray(ap) && Array.isArray(ap.vetoed) ? ap.vetoed : [];

  const dropFile = R?.dir ? join(R.dir, 'dropped.json') : null;
  const diskDrops = dropFile && exists(dropFile) ? (readJson(dropFile) || []) : [];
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

  const refFile = R?.dir ? join(R.dir, 'refused.json') : null;
  const diskRefused = refFile && exists(refFile) ? (readJson(refFile) || []) : [];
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

// Archive private moving name for crash recovery and uniqueness per run.
export const archivePrivName = (run, file) => `.${run}.${file}.moving`;

// Archive one file safely: private rename -> no-overwrite link -> durable receipt -> unlink private name.
// Never unlinks a path another actor can write.
export function archiveOne({ logDir, run, receiptPath, file, hooks = {} }) {
  const archive = join(logDir, 'archive');
  fs.mkdirSync(archive, { recursive: true });
  const src = join(logDir, file), priv = join(archive, archivePrivName(run, file));
  const rc = readReceipt(receiptPath);
  const dest = rc[file];
  if (dest && !exists(priv)) {
    if (!exists(join(archive, dest))) throw new Error(`archive receipt names a missing file: archive/${dest}`);
    return { file, dest };
  }
  if (!exists(priv)) {
    if (!exists(src)) return { file, gone: true };
    hooks.beforePriv?.();
    try { fs.renameSync(src, priv); }
    catch (e) { throw new Error(`archive cannot safely move ${file}: ${e.message}`, { cause: e }); }
    hooks.afterPriv?.();
  }
  let name = dest && sameFile(priv, join(archive, dest)) ? dest : null;
  for (let i = 0; !name; i++) {
    const cand = suffixed(file, i);
    // A killed copy of an earlier attempt: priv still holds the bytes, so the partial copy goes.
    for (const f of copyLeftovers(archive, cand)) fs.rmSync(join(archive, f), { force: true });
    try { linkOrCopy(priv, join(archive, cand), { resume: true }); name = cand; }
    catch (e) {
      if (e.code !== 'EEXIST') {
        throw new Error(`archive cannot safely publish ${file}: ${e.message}`, { cause: e });
      }
      if (!name && sameFile(priv, join(archive, cand))) name = cand;
    }
  }
  fsyncDir(archive);
  hooks.afterLink?.();
  writeReceipt(receiptPath, { ...readReceipt(receiptPath), [file]: name });
  hooks.afterReceipt?.();
  fs.unlinkSync(priv);
  return { file, dest: name };
}

// Move a batch of files for a project run according to archive proof.
export function archiveSourceFiles(bankRoot, project, files, run, options = {}) {
  const logDir = join(bankRoot, 'work', project, 'log');
  const runDir = options.runDir || (run ? join(bankRoot, '.cache', 'curate', run) : null);
  const receiptPath = options.receiptPath || (runDir ? join(runDir, 'archived.json') : null);
  const archived = [];
  for (const f of files) {
    const res = archiveOne({ logDir, run, receiptPath, file: f, hooks: options.hooks });
    if (!res.gone) archived.push(res);
  }
  return archived;
}

// Stray private moving names of any run, for bank check and recovery.
export const strays = logDir => exists(join(logDir, 'archive'))
  ? fs.readdirSync(join(logDir, 'archive')).filter(f => f.startsWith('.') && f.endsWith('.moving'))
  : [];
