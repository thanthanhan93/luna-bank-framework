// curate verify --final: drop the drafts that still carry an item error after the role retry.
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { runFiles } from '../../entity/run.mjs';
import { appendFinding, CLASSES } from '../../entity/findings.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { safePath } from '../../infra/fs.mjs';
import { reportSrc } from './reports.mjs';

/**
 * @param {Array<Record<string, string>>} list
 * @param {string} key
 */
const firstBy = (list, key) => {
  /** @type {Map<string, Record<string, string>>} */
  const m = new Map();
  for (const x of list) if (!m.has(x[key])) m.set(x[key], x);
  return m;
};

/**
 * @param {{ dir: string }} R
 * @param {{ drafter: Array<{ class: string, target?: string, message: string }> }} errs
 */
export function dropItems(R, errs) {
  const F = runFiles(R.dir);
  const items = firstBy(/** @type {Array<Record<string, string>>} */ (errs.drafter.filter(e => e.class === CLASSES.item && e.target)), 'target');
  /** @type {Array<{ target: string, reason: string, src: string[] }>} */
  const dropped = [];
  const file = F.drafts;
  if (items.size && existsSync(file)) {
    const list = readJson(file);
    if (Array.isArray(list)) {
      const gone = list.filter(x => items.has(x?.target));
      writeFileSync(file, JSON.stringify(list.filter(x => !gone.includes(x)), null, 2) + '\n');
      for (const x of gone) {
        const f = safePath(F.draftDir, x.target);
        if (f) rmSync(f, { force: true });
        const hit = items.get(x.target);
        if (!hit) continue;
        const reason = `verify: ${hit.message}`;
        dropped.push({ target: x.target, reason, src: reportSrc(x) });
        appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'verify', role: 'drafter', severity: 'dropped', message: `dropped ${x.target}: ${reason}`, target: x.target })));
        console.log(`dropped ${x.target}: ${reason}`);
      }
    }
  }
  if (!dropped.length) return;
  const prev = existsSync(F.dropped) ? readJson(F.dropped) : [];
  const byTarget = new Map();
  for (const x of [...(Array.isArray(prev) ? prev : []), ...dropped]) {
    const had = byTarget.get(x?.target);
    byTarget.set(x?.target, had ? { ...had, src: [...new Set([...(had.src || []), ...(x.src || [])])] } : x);
  }
  writeJson(F.dropped, [...byTarget.values()]);
}
