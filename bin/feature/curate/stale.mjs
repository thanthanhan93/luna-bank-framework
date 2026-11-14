// Stale-unit handling for staged runs: find units whose log changed since prep, drop them and what they sourced.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { unitHash } from '../../infra/frontmatter.mjs';
import { BANK } from '../../infra/roots.mjs';
import { safePath } from '../../infra/fs.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { unitsFile } from '../../entity/run.mjs';
import { logOf, reportSrc, reportPath } from './reports.mjs';
import { WRITES } from './schema.mjs';
import { archivePrivName } from './archive.mjs';

export { safePath };

// One unit file against its prep hash (prep's unitHash over the bank log): 'missing', 'edited during run' or null.
function unitFileIssue(R, f, h) {
  const logDir = join(BANK, `work/${R.project}/log`);
  let p = safePath(logDir, f);
  if ((!p || !existsSync(p)) && R?.dir) {
    const archDir = join(logDir, 'archive');
    let rc = null;
    try {
      const rf = join(R.dir, 'archived.json');
      rc = existsSync(rf) ? JSON.parse(readFileSync(rf, 'utf8')) : null;
    } catch {
      rc = null;
    }
    if (rc && rc[f]) {
      const arch = safePath(archDir, rc[f]);
      if (arch && existsSync(arch)) p = arch;
    }
    if ((!p || !existsSync(p)) && R?.run) {
      const priv = safePath(archDir, archivePrivName(R.run, f));
      if (priv && existsSync(priv)) p = priv;
    }
    if (!p || !existsSync(p)) {
      const plain = safePath(archDir, f);
      if (plain && existsSync(plain) && unitHash(readFileSync(plain, 'utf8')) === h) p = plain;
    }
  }
  if (!p || !existsSync(p)) return 'missing';
  return unitHash(readFileSync(p, 'utf8')) !== h ? 'edited during run' : null;
}

// Names in R.files whose bank file is missing or whose hash differs from prep.
export function staleLogs(R) {
  return new Set(Object.entries(R.files || {}).filter(([f, h]) => unitFileIssue(R, f, h)).map(([f]) => f));
}

// Root holding writer note files: the run's stage dir for a staged run, else the bank.
const noteRoot = R => R.staged ? join(R.dir, 'stage') : BANK;

const hits = (claims, logs) => [].concat(claims || []).some(id => logs.has(logOf(id)));

// Remove units touching `logs` from R and units.json; with cascade also the writer notes and drafts they sourced.
// A note sourced by stale and live units stays: only the stale claims leave its manifest entry (a body edit is not mechanical), listed in out.partial.
// Note files are removed under noteRoot(R): staged runs touch only `<run>/stage/knowledge/`, never the bank.
export function dropUnits(R, logs, { cascade = true } = {}) {
  const filesOf = u => [u.log, u.stub].filter(Boolean);
  const dropped = (R.units || []).filter(u => filesOf(u).some(f => logs.has(f)));
  const gone = new Set([...logs, ...dropped.flatMap(filesOf)]);
  const droppedSet = new Set(dropped);
  R.units = (R.units || []).filter(u => !droppedSet.has(u));
  R.noise = (R.noise || []).filter(f => !logs.has(f));
  R.files = Object.fromEntries(Object.entries(R.files || {}).filter(([f]) => !gone.has(f)));
  const uf = unitsFile(R.dir);
  writeJson(uf, { ...readJson(uf), units: R.units, noise: R.noise, files: R.files });
  const out = { units: dropped.map(u => u.log), notes: [], partial: [], drafts: [] };
  if (!cascade) return out;
  const mf = join(R.dir, 'writer', 'manifest.json');
  if (existsSync(mf)) {
    const entries = readJson(mf);
    if (Array.isArray(entries)) {
      const keep = [];
      for (const e of entries) {
        const src = e ? reportSrc(e) : [];
        if (e && src.some(f => gone.has(f)) && src.some(f => !gone.has(f))) {
          keep.push({ ...e, claims: [].concat(e.claims).filter(id => !gone.has(logOf(id))) });
          if (WRITES.includes(e.status)) out.partial.push(reportPath(e));
        } else if (e && src.some(f => gone.has(f))) {
          if (WRITES.includes(e.status)) {
            out.notes.push(e.target);
            const f = safePath(noteRoot(R), reportPath(e));
            if (f) rmSync(f, { force: true });
          }
        } else keep.push(e);
      }
      writeJson(mf, keep);
    }
  }
  const df = join(R.dir, 'drafts.json');
  if (existsSync(df)) {
    const drafts = readJson(df);
    if (Array.isArray(drafts)) {
      const keep = [];
      for (const d of drafts) {
        if (d && hits(d.claims, gone)) {
          if (!d.skip) out.drafts.push(d.target);
          const f = safePath(R.dir, d.target);
          if (f) rmSync(f, { force: true });
        } else keep.push(d);
      }
      writeJson(df, keep);
    }
  }
  return out;
}
