// Note entity: the one owner of knowledge/<scope>/<slug>.md (paths, listing, INDEX row, required frontmatter, invalidation).
import { join } from 'node:path';
import { realpathSync, lstatSync } from 'node:fs';
import { BANK } from '../infra/roots.mjs';
import { mds, mdsDeep, load, clip } from '../infra/fs.mjs';

export const notesRoot = (bank = BANK) => join(bank, 'knowledge');
export const noteDir = scope => join(notesRoot(), scope);
export const noteRel = (scope, f) => join('knowledge', scope, f);
export const overviewPath = project => join(noteDir(project), 'overview.md');
export const isOverview = f => f === 'overview.md';

// A note with `invalid_at` is invalidated: left out of INDEX, search and stale-ref lint.
export const invalidDate = fm => fm?.invalid_at;
export const isInvalid = fm => !!invalidDate(fm);

// Per-fact invalidation and source extraction for subject notes.
export const isInvalidFactLine = line => /(?:\(|;\s*)invalid_at:\s*\S/.test(line);

export function extractFactSource(line) {
  const idx = line.indexOf('(source:');
  if (idx < 0) return '';
  let depth = 1, quote = '', i = idx + 8;
  for (; i < line.length && depth > 0; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || (ch === "'" && (i === idx + 8 || /\s/.test(line[i - 1])))) {
      quote = ch;
    } else if (ch === '(') depth++;
    else if (ch === ')') depth--;
  }
  if (depth !== 0) return '';
  return line.slice(idx + 8, i - 1).replace(/;?\s*invalid_at:\s*\S+.*$/, '').trim();
}

export function factSources(body) {
  if (!body) return [];
  const out = [];
  let fence = false;
  for (const l of String(body).split('\n')) {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    const s = extractFactSource(l);
    if (s) out.push(s);
  }
  return out;
}

export function stripInvalidFacts(text) {
  const lines = String(text ?? '').split('\n');
  let inFm = lines[0] === '---', fmDone = !inFm, fence = false;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (i > 0 && inFm && !fmDone) { if (l === '---') fmDone = true; out.push(l); continue; }
    if (fmDone && /^\s*(```|~~~)/.test(l)) { fence = !fence; out.push(l); continue; }
    if (fmDone && !fence && isInvalidFactLine(l)) continue;
    out.push(l);
  }
  return out.join('\n');
}

// Problem lines for one missing-field check (shared by rule and note lint): frontmatter absent, or each key empty, in key order.
export const fieldProblems = (rel, fm, keys) => fm ? keys.filter(k => !fm[k]).map(k => `${rel}: missing frontmatter field '${k}'`) : [`${rel}: missing frontmatter`];

// Lint problems of one note file (rel = knowledge/<scope>/<slug>.md, fm = parsed frontmatter or null, body = optional body text).
// Subject notes may carry `(source: ...)` per fact line in `body` instead of frontmatter `source:`; overviews and legacy notes use frontmatter `source:`.
export function noteProblems(rel, fm, body) {
  if (!fm) return [`${rel}: missing frontmatter`];
  const needSource = !!fm.source || body === undefined || rel.endsWith('/overview.md') || factSources(body).length === 0;
  return fieldProblems(rel, fm, needSource ? ['source', 'created', 'summary'] : ['created', 'summary']);
}

// INDEX rows `- <slug>: <summary>` of one scope: notes with a summary that are not invalidated, in name order. A row is clipped to `width` (default: the session INDEX width).
export function indexItems(scope, width) {
  const items = [];
  for (const f of mds(noteDir(scope))) {
    const p = load(join(noteDir(scope), f)); const fm = p && p.fm;
    if (!fm || isInvalid(fm) || !fm.summary) continue;
    items.push(clip(`- ${f.slice(0, -3)}: ${fm.summary}`, width));
  }
  return items;
}

// Notes under knowledge/ (mdsDeep rules: symlinked dirs not followed, a symlinked .md counts only when its realpath is a file inside knowledge/); a symlink whose realpath is a listed file or an earlier link is dropped.
export function knowledgeFiles(bank) {
  const root = notesRoot(bank), all = mdsDeep(root); if (!all.length) return [];
  const real = realpathSync(root), isLink = f => { try { return lstatSync(join(root, f)).isSymbolicLink(); } catch { return false; } };
  const files = all.filter(f => !isLink(f)), seen = new Set(files.map(f => join(real, f))), out = [...files];
  for (const f of all.filter(isLink)) {
    let rp; try { rp = realpathSync(join(root, f)); } catch { continue; }
    if (seen.has(rp)) continue;
    seen.add(rp); out.push(f);
  }
  return out.sort();
}
