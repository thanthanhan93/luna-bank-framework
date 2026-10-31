// Stale-unit handling for staged runs: find units whose log changed since prep, drop them and what they sourced.
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { unitHash } from './frontmatter.mjs';
import { BANK } from './paths.mjs';
import { readJson, writeJson } from './util.mjs';
import { logOf, reportSrc, reportPath, noteRoot, safePath, WRITES } from './curate-lib.mjs';

// Names in R.files whose bank file is missing or whose hash differs from prep (same test as unitProblems).
export function staleLogs(R) {
  const out = new Set();
  for (const [f, h] of Object.entries(R.files || {})) {
    const p = join(BANK, `work/${R.project}/log/${f}`);
    if (!existsSync(p) || unitHash(readFileSync(p, 'utf8')) !== h) out.add(f);
  }
  return out;
}

const hits = (claims, logs) => [].concat(claims || []).some(id => logs.has(logOf(id)));

// Remove units touching `logs` from R and units.json; with cascade also the writer notes and drafts they sourced.
export function dropUnits(R, logs, opts = { cascade: true }) {
  const filesOf = u => [u.log, u.stub].filter(Boolean);
  const dropped = (R.units || []).filter(u => filesOf(u).some(f => logs.has(f)));
  const gone = new Set([...logs, ...dropped.flatMap(filesOf)]);
  R.units = (R.units || []).filter(u => !dropped.includes(u));
  R.noise = (R.noise || []).filter(f => !logs.has(f));
  R.files = Object.fromEntries(Object.entries(R.files || {}).filter(([f]) => !gone.has(f)));
  const uf = join(R.dir, 'units.json');
  writeJson(uf, { ...readJson(uf), units: R.units, noise: R.noise, files: R.files });
  const out = { units: dropped.map(u => u.log), notes: [], drafts: [] };
  if (!opts.cascade) return out;
  const mf = join(R.dir, 'writer', 'manifest.json');
  if (existsSync(mf)) {
    const entries = readJson(mf);
    if (Array.isArray(entries)) {
      const keep = [];
      for (const e of entries) {
        if (e && reportSrc(e).some(f => gone.has(f))) {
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
