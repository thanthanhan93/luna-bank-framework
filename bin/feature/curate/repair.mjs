// curate repair: fix pure mechanical role-output syntax in code (a code fence or trailing text after the JSON value, a staged note missing `created:`, orphan or skip-entry staged notes, repeated draft targets, a claim id listed twice in one manifest entry) so no role retry is paid for it.
import { runFiles } from '../../entity/run.mjs';
import { appendFinding } from '../../entity/findings.mjs';
const F = R => runFiles(R.dir);
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../../infra/util.mjs';
import { parse, setFm } from '../../infra/frontmatter.mjs';
import { today } from '../../infra/time.mjs';
import { WRITES } from './schema.mjs';
import { manifestProblem, readReports, reportPath } from './reports.mjs';

// End index (exclusive) of the JSON array or object that opens `t`, or -1 when it never closes.
function valueEnd(t) {
  let depth = 0, str = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) return i + 1;
  }
  return -1;
}

// Role output text -> the one JSON value inside a single code fence or before trailing prose, or null when nothing changes or the fix is not mechanical: two fences, or trailing text holding `[` or `{` (a second value: choosing one would be a judgement, so the role's retry fixes it).
export function cleanJson(text) {
  const fences = [...text.matchAll(/```(?:json)?[ \t]*\r?\n([\s\S]*?)```/g)];
  if (fences.length > 1) return null;
  let t = (fences.length ? fences[0][1] : text).trim();
  if (!/^[[{]/.test(t)) return null;
  try { JSON.parse(t); } catch {
    const end = valueEnd(t);
    if (end < 0 || /[[{]/.test(t.slice(end))) return null;
    t = t.slice(0, end);
    try { JSON.parse(t); } catch { return null; }
  }
  return t === text.trim() ? null : t + '\n';
}

// Staged notes the apply step would never promote: files no manifest entry names, and files of skip entries. Skipped when the manifest is absent or malformed (an empty read would delete every note).
function staleStagedNotes(R) {
  const mf = F(R).manifest;
  if (!R.staged || !existsSync(mf) || manifestProblem(R)) return [];
  const entries = readReports(R).filter(r => r && typeof r.target === 'string');
  const named = new Set(entries.map(reportPath));
  const written = new Set(entries.filter(r => WRITES.includes(r.status)).map(reportPath));
  const root = F(R).stage;
  let files = [];
  try { files = readdirSync(join(root, 'knowledge'), { recursive: true }); } catch { /* no stage dir: nothing to repair */ }
  return files.map(String).filter(f => f.endsWith('.md')).map(f => `knowledge/${f}`)
    .filter(p => !written.has(p))
    .map(p => ({ path: p, why: named.has(p) ? 'skip entry' : 'orphan' }));
}

// Staged written notes whose frontmatter lacks a non-blank `created:`; a note with no frontmatter is left for verify.
function notesMissingCreated(R) {
  if (!R.staged || manifestProblem(R)) return [];
  return readReports(R).filter(r => r && typeof r.target === 'string' && WRITES.includes(r.status)).map(reportPath)
    .filter(p => {
      try { const { fm } = parse(readFileSync(join(F(R).stage, p), 'utf8')); return !!fm && !(typeof fm.created === 'string' && fm.created.trim()); }
      catch { return false; }
    });
}

// drafts.json entries repeating a target merge into one: claims union, the first non-skip entry's fields win (a skip entry only when every entry skips). Repeated targets share one staged file, so the merge loses no body; the merged claims ride the kept entry's own quote and apply still shows that draft to the user.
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

// write/manifest.json entries listing one claim id twice keep it once, first position; a mechanical fix: the same id twice names the same claim. A claim id shared by two entries stays for verify (which group owns it is a judgement). Returns the repeated ids as {entry, id} pairs, [] when nothing changes or the manifest is absent or malformed.
function dedupeManifestClaims(R) {
  const mf = F(R).manifest;
  if (!existsSync(mf) || manifestProblem(R)) return [];
  let entries;
  try { entries = readJson(mf); } catch { return []; }
  const fixed = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object' || !Array.isArray(e.claims)) continue;
    const seen = new Set();
    e.claims = e.claims.filter(id => {
      if (typeof id !== 'string' || !seen.has(id)) { seen.add(id); return true; }
      fixed.push({ entry: e.target, id });
      return false;
    });
  }
  if (fixed.length) writeFileSync(mf, JSON.stringify(entries, null, 2) + '\n');
  return fixed;
}

// Prints one `repaired: ...` line per fix, each also a findings line; always exit 0 (verify stays the judge).
export function repair(R) {
  const said = (message, target) => { console.log(message); appendFinding(R.dir, { step: 'verify', severity: 'repaired', message, target }); };
  for (const { path, why } of staleStagedNotes(R)) {
    rmSync(join(F(R).stage, path), { force: true });
    said(`repaired: removed ${why} staged note ${path}`);
  }
  for (const { entry, id } of dedupeManifestClaims(R)) said(`repaired: removed repeated claim id ${id} in writer entry ${entry}`, entry);
  for (const p of notesMissingCreated(R)) {
    const f = join(F(R).stage, p);
    writeFileSync(f, setFm(readFileSync(f, 'utf8'), { created: today() }));
    said(`repaired: added created: to staged note ${p}`);
  }
  const df = F(R).drafts;
  if (existsSync(df)) {
    let drafts;
    try { drafts = readJson(df); } catch { return 0; }
    if (Array.isArray(drafts)) {
      const { drafts: next, merged } = mergeDraftTargets(drafts);
      if (merged.length) {
        writeFileSync(df, JSON.stringify(next, null, 2) + '\n');
        for (const t of new Set(merged)) said(`repaired: merged repeated draft target ${t}`, t);
      }
    }
  }
  return 0;
}
