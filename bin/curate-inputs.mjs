// curate inputs: write the run-dir input files the drafter prompts read (Task 14c).
// index.txt = INDEX rows (global + project, via indexOutput); rules.json = [{path, summary}]
// (global + project, via rulesOf); skills.txt = skill names one per line.
// decisions-rule.txt / decisions-note.txt = bounded slices of the curate decision ledger
// (curate/decisions.jsonl via readLedger, one file per layer via sliceFor; header-only when empty).
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { indexOutput, rulesOf } from './context.mjs';
import { writeJson } from './curate-lib.mjs';
import { readLedger, sliceFor } from './curate-ledger.mjs';

// Pure: names of directories (at any depth under dirs) holding a SKILL.md; symlinked dirs
// count (statSync follows); deduped, sorted. Exported for tests.
export function skillNames(dirs) {
  const names = new Set();
  const walk = (d, depth) => {
    if (depth > 5) return;
    let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = join(d, e.name);
      let dir; try { dir = statSync(p).isDirectory(); } catch { continue; }
      if (!dir) continue;
      if (existsSync(join(p, 'SKILL.md'))) names.add(e.name); else walk(p, depth + 1);
    }
  };
  for (const d of dirs) walk(d, 0);
  return [...names].sort();
}

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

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
  const skills = skillNames(opts.skillsDirs || [
    join(fileURLToPath(new URL('..', import.meta.url)), 'agent-skills'), // repo skills
    join(homedir(), '.claude', 'skills'), // installed skills (symlinked dirs count)
  ]);
  writeFileSync(join(R.dir, 'skills.txt'), skills.map(s => `${s}\n`).join(''));
  return 0;
}
