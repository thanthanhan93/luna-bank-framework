// curate inputs: write the run-dir input files the drafter prompts read (Task 14c).
// index.txt = INDEX rows (global + project, via indexOutput); rules.json = [{path, summary}]
// (global + project, via rulesOf); skills.txt = `<name> | <owner> | <path> | <first description line>` per skill.
// decisions-rule.txt / decisions-note.txt / decisions-skill.txt / decisions-guard.txt = bounded slices of the curate decision ledger
// (curate/decisions.jsonl via readLedger, one file per layer via sliceFor; header-only when empty).
// removed.json = [{target, id, scope, date, class, reason, lessons}] one row per removed guard (last removal, via readRemoved; [] when none).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { indexOutput } from '../context.mjs';
import { rulesOf } from '../../entity/rule.mjs';
import { BANK } from '../../infra/roots.mjs';
import { FRAMEWORK_SKILLS_DIR, SYSTEM_SKILLS_DIR, skillsHome, skillLines } from '../../entity/skill.mjs';
import { writeJson, one } from '../../infra/util.mjs';
import { readRemoved } from '../../entity/guard-removed.mjs';
import { readLedger, sliceFor } from '../../entity/ledger.mjs';

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

function removedRows(bank) {
  return readRemoved(bank).filter(r => r.removed.length).map(r => {
    const e = r.removed.at(-1);
    return { target: `guards/${r.scope}/${r.id}/decl.json`, id: r.id, scope: r.scope, date: e.date, class: e.class, reason: one(e.reason), lessons: e.lessons };
  }).sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : 0));
}

export function curateInputs(R, ctx, opts = {}) {
  const led = readLedger(); // throws on a bad ledger line: the dispatcher prints and exits 1
  const rules = [];
  for (const scope of [...new Set(['global', R.project].filter(Boolean))])
    for (const [path, p] of rulesOf(scope)) rules.push({ path, summary: p.fm?.summary || '' });
  rules.sort(byPath);
  writeJson(join(R.dir, 'rules.json'), rules);
  writeFileSync(join(R.dir, 'index.txt'), indexOutput(R.project));
  writeFileSync(join(R.dir, 'decisions-rule.txt'), sliceFor(led, 'rule'));
  writeFileSync(join(R.dir, 'decisions-note.txt'), sliceFor(led, 'note'));
  writeFileSync(join(R.dir, 'decisions-skill.txt'), sliceFor(led, 'skill'));
  writeFileSync(join(R.dir, 'decisions-guard.txt'), sliceFor(led, 'guard'));
  writeJson(join(R.dir, 'removed.json'), removedRows(BANK));
  const skills = skillLines({
    skillsHome: opts.skillsHome ?? skillsHome(),
    systemDir: opts.systemDir ?? SYSTEM_SKILLS_DIR,
    frameworkDir: opts.frameworkDir ?? FRAMEWORK_SKILLS_DIR,
  }, BANK, R.project);
  writeFileSync(join(R.dir, 'skills.txt'), skills.map(s => `${s}\n`).join(''));
  return 0;
}
