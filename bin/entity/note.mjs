// Note entity: the one owner of knowledge/<scope>/<slug>.md (paths, listing, INDEX row, required frontmatter, invalidation).
import { join } from 'node:path';
import { realpathSync, lstatSync } from 'node:fs';
import { BANK } from '../infra/roots.mjs';
import { mds, mdsDeep, load, clip } from '../infra/fs.mjs';

export const notesRoot = (bank = BANK) => join(bank, 'knowledge');
export const noteDir = scope => join(notesRoot(), scope);
export const noteRel = (scope, f) => join('knowledge', scope, f);
export const overviewPath = project => join(noteDir(project), 'overview.md');

// A note with `invalid_at` is invalidated: left out of INDEX, search and stale-ref lint.
export const invalidDate = fm => fm?.invalid_at;
export const isInvalid = fm => !!invalidDate(fm);

// Problem lines for one missing-field check (shared by rule and note lint): frontmatter absent, or each key empty, in key order.
export const fieldProblems = (rel, fm, keys) => fm ? keys.filter(k => !fm[k]).map(k => `${rel}: missing frontmatter field '${k}'`) : [`${rel}: missing frontmatter`];

// Lint problems of one note file (rel = knowledge/<scope>/<slug>.md, fm = parsed frontmatter or null).
export const noteProblems = (rel, fm) => fieldProblems(rel, fm, ['source', 'created', 'summary']);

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
