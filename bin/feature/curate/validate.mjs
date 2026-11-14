// curate validate: checks batch JSONs from extractors and writes claims-<kind>.json
// (repo-grep/writer inputs) and drops.json for the run.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { load2 } from '../../infra/fs.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { validateBatch } from './schema.mjs';

export function validate(R, ctx) {
  const { has } = ctx;
  const n = R.batches.length;
  const errs = [];
  const failed = [];
  const c = { fact: new Map(), lesson: [], drop: [] };

  for (let k = 1; k <= n; k++) {
    const nl = f => load2(join(BANK, 'work', R.project, 'log', f)).split('\n').length;
    const info = R.batches[k - 1].map(i => R.units[i]).map(u => ({
      log: u.log,
      lines: nl(u.log),
      logText: load2(join(BANK, 'work', R.project, 'log', u.log)),
      stub: u.stub || null,
      ...(u.stub ? { stubLines: nl(u.stub) } : {}),
      ...((u.stub || u.orphan) ? { stubText: load2(join(BANK, 'work', R.project, 'log', u.stub || u.log)), orphan: !!u.orphan } : {}),
    }));
    const f = join(R.dir, `batch-${k}.json`);
    const e = [];
    let obj;
    try {
      obj = readJson(f);
    } catch (x) {
      e.push(existsSync(f) ? `invalid JSON: ${x.message}` : `missing batch-${k}.json`);
    }
    if (!e.length) {
      const v = validateBatch(obj, info, R.project, has);
      e.push(...v.errors);
      for (const x of v.cands) {
        if (x.label === 'fact') {
          (c.fact.get(x.scope) || c.fact.set(x.scope, []).get(x.scope)).push(x);
        } else {
          c[x.label].push(x);
        }
      }
    }
    if (e.length) {
      failed.push(k);
      errs.push(...e.map(m => `batch-${k}: ${m}`));
    }
  }

  if (failed.length) {
    for (const m of errs) console.log(m);
    console.log(`failed: ${failed.join(',')}`);
    return 1;
  }

  const claimObj = x => ({ id: x.id, line: x.line, section: x.section, claim: x.claim, scope: x.scope, log: x.log });

  const facts = [...c.fact.values()].flat();
  writeJson(join(R.dir, 'claims-fact.json'), facts.map(claimObj));
  writeJson(join(R.dir, 'claims-lesson.json'), c.lesson.map(x => ({ ...claimObj(x), ...(x.quote ? { quote: x.quote } : {}) })));
  writeJson(join(R.dir, 'drops.json'), c.drop);

  const factCount = facts.length;
  console.log(
    `validated ${n} batches: ${factCount} facts in ${c.fact.size} scopes, ` +
    `${c.lesson.length} lessons, ${c.drop.length} drops`
  );
  return 0;
}
