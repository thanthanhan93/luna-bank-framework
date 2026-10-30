// curate validate: checks batch JSONs from extractors and produces dedup input files.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, load2 } from './paths.mjs';
import { readJson, writeJson } from './util.mjs';
import { validateBatch } from './curate-lib.mjs';

export function validate(R, ctx) {
  const { has } = ctx;
  const n = Math.ceil(R.units.length / R.batch);
  const errs = [];
  const failed = [];
  const c = { fact: new Map(), lesson: [], todo: [], drop: [] };

  for (let k = 1; k <= n; k++) {
    const nl = f => load2(join(BANK, 'work', R.project, 'log', f)).split('\n').length;
    const info = R.units.slice((k - 1) * R.batch, k * R.batch).map(u => ({
      log: u.log,
      lines: nl(u.log),
      stub: u.stub || null,
      ...(u.stub ? { stubLines: nl(u.stub) } : {}),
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

  const TAG = /\s*\(backlog ([a-z0-9][a-z0-9-]*)\)\s*$/;
  const todos = c.todo.map(x => ({ ...x, tag: x.claim.match(TAG)?.[1] || null }));
  const din = x => ({ id: x.id, scope: x.scope, claim: x.claim });

  writeJson(join(R.dir, 'dedup-in-fact.json'), [...c.fact.values()].flat().map(din));
  writeJson(join(R.dir, 'dedup-in-lesson.json'), c.lesson.map(din));
  writeJson(join(R.dir, 'dedup-in-todo.json'), todos.map(x => ({ ...din(x), tag: x.tag, intent: x.intent })));
  // drops are never re-read: the commit step stamps the source logs curated, so a wrong drop is unrecoverable
  writeJson(join(R.dir, 'drops.json'), c.drop);

  const factCount = [...c.fact.values()].flat().length;
  console.log(
    `validated ${n} batches: ${factCount} facts in ${c.fact.size} scopes, ` +
    `${c.lesson.length} lessons, ${c.todo.length} todos, ${c.drop.length} drops`
  );
  return 0;
}
