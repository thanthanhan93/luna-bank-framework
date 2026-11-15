// Backlog sync: the only caller of bin/infra/gh.mjs in the work layer; moves items whose link landed to done/ and writes the sync cache. Used by: bin/feature/backlog.mjs (sync verb, Task 8)
import { existsSync, mkdirSync, renameSync, appendFileSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { today } from '../infra/time.mjs';
import { prsByHead, defaultBranch } from '../infra/gh.mjs';
import { items, linkOf, itemPath, claimPath, donePath, doneLine, causeWarning } from '../entity/backlog.mjs';
import { readSyncCache, writeSyncCache, syncKey } from '../entity/cache.mjs';
import { settleRuns } from '../entity/run-record.mjs';

// true after the move; false when dest exists (already done, file untouched) or src is gone (a racing sync moved it). Other errors throw.
export function moveToDone(src, dest) {
  if (existsSync(dest)) return false;
  mkdirSync(dirname(dest), { recursive: true });
  try { renameSync(src, dest); } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
  return true;
}

// { moved: [{ id, pr, date, branch, openTodos }], lines }; never throws on a gh, move or cache-write failure.
export function syncBacklog(proj) {
  const moved = [], lines = [], cache = readSyncCache(BANK), now = new Date().toISOString();
  for (const item of items(proj, { states: false })) {
    const id = item.id, key = syncKey(proj, id);
    try {
      const link = linkOf(proj, id);
      if (!link) { delete cache[key]; continue; }
      if (!link.checkout || !existsSync(link.checkout)) continue;
      const def = defaultBranch(link.checkout), res = prsByHead(link.checkout, link.branch);
      if (!def.ok || !res.ok) {
        const prev = cache[key];
        cache[key] = prev ? { ...prev, ghOk: false } : { pr: null, prState: null, base: null, at: now, ghOk: false };
        continue;
      }
      const landing = res.prs.filter(p => p.baseRefName === def.name), open = landing.find(p => p.state === 'OPEN');
      const linked = Date.parse(link.linked);
      const merged = landing.filter(p => p.state === 'MERGED' && Date.parse(p.mergedAt) > linked).sort((x, y) => Date.parse(y.mergedAt) - Date.parse(x.mergedAt))[0];
      if (open) { cache[key] = { pr: open.number, prState: 'OPEN', base: open.baseRefName, at: now, ghOk: true }; continue; }
      if (merged) {
        try { settleRuns(proj, id, merged.number, merged.headRefOid, link.branch); } catch (e) { console.error(`bank: backlog sync: ${id}: run record: ${e.message}`); } // reported; the move still runs
        const date = merged.mergedAt.slice(0, 10);
        if (moveToDone(itemPath(proj, id), donePath(proj, id, today()))) {
          try { appendFileSync(donePath(proj, id, today()), `\n${doneLine(`PR ${merged.number} merged ${date}`, link.branch)}\n`); }
          finally { rmSync(claimPath(proj, id), { force: true }); } // the item is already in done/: drop its link even when the Done line fails
          moved.push({ id, pr: merged.number, date, branch: link.branch, openTodos: item.todos.length });
          lines.push(`moved ${id}: PR ${merged.number} merged ${date}, ${item.todos.length} open Todo lines left`);
          const warn = causeWarning(id, item.kind, item.body);
          if (warn) lines.push(warn);
        }
        delete cache[key];
        continue;
      }
      const last = landing.sort((x, y) => y.number - x.number)[0];
      cache[key] = last ? { pr: last.number, prState: last.state, base: last.baseRefName, at: now, ghOk: true }
        : { pr: null, prState: null, base: res.prs[0]?.baseRefName || '', at: now, ghOk: true };
    } catch (e) { console.error(`bank: backlog sync: ${id}: ${e.message}`); } // one item failing must not stop the others
  }
  try { writeSyncCache(BANK, cache); } catch (e) { console.error(`bank: backlog sync: cache: ${e.message}`); } // the cache is rebuildable; the write failure is still reported
  return { moved, lines };
}
