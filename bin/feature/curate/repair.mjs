// curate repair: fix the mechanical verify failures in code (orphan or skip-entry staged notes, repeated draft targets) so no agent respawn is paid for them.
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../../infra/util.mjs';
import { WRITES } from './schema.mjs';
import { manifestProblem, readReports, reportPath } from './reports.mjs';

// Staged notes the apply step would never promote: files no manifest entry names, and files of skip entries. Skipped when the manifest is absent or malformed (an empty read would delete every note).
function staleStagedNotes(R) {
  const mf = join(R.dir, 'writer', 'manifest.json');
  if (!R.staged || !existsSync(mf) || manifestProblem(R)) return [];
  const entries = readReports(R).filter(r => r && typeof r.target === 'string');
  const named = new Set(entries.map(reportPath));
  const written = new Set(entries.filter(r => WRITES.includes(r.status)).map(reportPath));
  const root = join(R.dir, 'stage');
  let files = [];
  try { files = readdirSync(join(root, 'knowledge'), { recursive: true }); } catch { /* no stage dir: nothing to repair */ }
  return files.map(String).filter(f => f.endsWith('.md')).map(f => `knowledge/${f}`)
    .filter(p => !written.has(p))
    .map(p => ({ path: p, why: named.has(p) ? 'skip entry' : 'orphan' }));
}

// drafts.json entries repeating a target merge into one: claims union, the first non-skip entry's fields win (a skip entry only when every entry skips). The merged claims ride a draft that carries its own quote, and apply still shows that draft to the user.
export function mergeDraftTargets(drafts) {
  const out = [], at = new Map(), merged = [];
  for (const d of drafts) {
    const ok = d && typeof d === 'object' && typeof d.target === 'string' && Array.isArray(d.claims);
    const i = ok ? at.get(d.target) : undefined;
    if (i === undefined) {
      if (ok) at.set(d.target, out.length);
      out.push(d);
      continue;
    }
    const keep = out[i].skip === undefined || d.skip !== undefined ? out[i] : d;
    out[i] = { ...keep, claims: [...new Set([...out[i].claims, ...d.claims])] };
    merged.push(d.target);
  }
  return { drafts: out, merged };
}

// Prints one `repaired: ...` line per fix; always exit 0 (verify stays the judge).
export function repair(R) {
  for (const { path, why } of staleStagedNotes(R)) {
    rmSync(join(R.dir, 'stage', path), { force: true });
    console.log(`repaired: removed ${why} staged note ${path}`);
  }
  const df = join(R.dir, 'drafts.json');
  if (existsSync(df)) {
    let drafts;
    try { drafts = readJson(df); } catch { return 0; }
    if (Array.isArray(drafts)) {
      const { drafts: next, merged } = mergeDraftTargets(drafts);
      if (merged.length) {
        writeFileSync(df, JSON.stringify(next, null, 2) + '\n');
        for (const t of new Set(merged)) console.log(`repaired: merged repeated draft target ${t}`);
      }
    }
  }
  return 0;
}
