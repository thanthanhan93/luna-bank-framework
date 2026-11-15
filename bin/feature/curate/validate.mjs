// curate validate: checks batch JSONs from extractors and writes claims-<kind>.json
// (repo-grep/writer inputs) and drops.json for the run.
import { runFiles } from '../../entity/run.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { load2 } from '../../infra/fs.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { validateBatch } from './schema.mjs';
import { appendFinding } from '../../entity/findings.mjs';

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
    }));
    const f = runFiles(R.dir).extractOut(k);
    const e = [], srcs = [];
    let obj;
    try {
      obj = readJson(f);
    } catch (x) {
      e.push(existsSync(f) ? `invalid JSON: ${x.message}` : `missing batch-${k}.json`);
    }
    if (!e.length) {
      const v = validateBatch(obj, info, R.project, has);
      e.push(...v.errors);
      srcs.push(...v.srcs);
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
      e.forEach((m, i) => appendFinding(R.dir, { step: 'validate', severity: 'error', message: `batch-${k}: ${m}`, src: srcs[i] }));
    }
  }

  if (failed.length) {
    for (const m of errs) console.log(m);
    console.log(`failed: ${failed.join(',')}`);
    return 1;
  }

  const claimObj = x => ({ id: x.id, line: x.line, section: x.section, claim: x.claim, scope: x.scope, log: x.log });

  const facts = [...c.fact.values()].flat();
  writeJson(runFiles(R.dir).claimsFact, facts.map(claimObj));
  writeJson(runFiles(R.dir).claimsLesson, c.lesson.map(x => ({ ...claimObj(x), ...(x.quote ? { quote: x.quote } : {}) })));
  writeJson(runFiles(R.dir).drops, c.drop);
  for (const x of c.drop) appendFinding(R.dir, { step: 'validate', severity: 'dropped', message: `dropped ${x.reason} ${x.id}: ${x.claim}`, src: `${x.log}:${x.line}` });

  const factCount = facts.length;
  console.log(
    `validated ${n} batches: ${factCount} facts in ${c.fact.size} scopes, ` +
    `${c.lesson.length} lessons, ${c.drop.length} drops`
  );
  return 0;
}
