// curate repair: fix the mechanical verify failures in code (orphan or skip-entry staged notes; repeated draft targets stay for verify to reject) so no agent respawn is paid for them.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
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

// Prints one `repaired: ...` line per fix; always exit 0 (verify stays the judge).
export function repair(R) {
  for (const { path, why } of staleStagedNotes(R)) {
    rmSync(join(R.dir, 'stage', path), { force: true });
    console.log(`repaired: removed ${why} staged note ${path}`);
  }
  return 0;
}
