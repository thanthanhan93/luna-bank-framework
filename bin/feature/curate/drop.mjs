// curate verify --final: drop the items that still carry an item error after the role retry. A writer report leaves
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { runFiles } from '../../entity/run.mjs';
import { appendFinding, CLASSES } from '../../entity/findings.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { safePath } from '../../infra/fs.mjs';
import { reportPath, reportSrc } from './reports.mjs';

const firstBy = (list, key) => {
  const m = new Map();
  for (const x of list) if (!m.has(x[key])) m.set(x[key], x.message);
  return m;
};

export function dropItems(R, errs) {
  const F = runFiles(R.dir);
  const items = role => firstBy(errs[role].filter(e => e.class === CLASSES.item && e.target), 'target');
  const dropped = [];
  const rewrite = (file, staged, role, toTarget) => {
    const bad = items(role);
    if (!bad.size || !existsSync(file)) return;
    const list = readJson(file);
    if (!Array.isArray(list)) return;
    const gone = list.filter(x => bad.has(x?.target));
    writeFileSync(file, JSON.stringify(list.filter(x => !gone.includes(x)), null, 2) + '\n');
    for (const x of gone) {
      const f = staged(x);
      if (f) rmSync(f, { force: true });
      const reason = `verify: ${bad.get(x.target)}`;
      dropped.push({ target: toTarget(x), reason, src: reportSrc(x) });
      appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'verify', role, severity: 'dropped', message: `dropped ${toTarget(x)}: ${reason}`, target: x.target })));
      console.log(`dropped ${toTarget(x)}: ${reason}`);
    }
  };
  rewrite(F.manifest, r => safePath(F.stage, reportPath(r)), 'writer', reportPath);
  rewrite(F.drafts, d => safePath(F.draftDir, d.target), 'drafter', d => d.target);
  if (!dropped.length) return;
  const prev = existsSync(F.dropped) ? readJson(F.dropped) : [];
  const byTarget = new Map();
  for (const x of [...(Array.isArray(prev) ? prev : []), ...dropped]) {
    const had = byTarget.get(x?.target);
    byTarget.set(x?.target, had ? { ...had, src: [...new Set([...(had.src || []), ...(x.src || [])])] } : x);
  }
  writeJson(F.dropped, [...byTarget.values()]);
}
