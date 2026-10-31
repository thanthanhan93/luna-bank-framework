// curate inputs: write the run-dir input files the drafter prompts read (Task 14c).
// index.txt = INDEX rows (global + project, via indexOutput); rules.json = [{path, summary}]
// (global + project, via rulesOf); skills.txt = `name: <first description line>` per skill.
// decisions-rule.txt / decisions-note.txt = bounded slices of the curate decision ledger
// (curate/decisions.jsonl via readLedger, one file per layer via sliceFor; header-only when empty).
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { FM_RE } from './frontmatter.mjs';
import { indexOutput, rulesOf } from './context.mjs';
import { writeJson } from './curate-lib.mjs';
import { readLedger, sliceFor } from './curate-ledger.mjs';
import { openRuns } from './curate-runs.mjs';
import { readJson } from './util.mjs';

// First line of a SKILL.md frontmatter `description:` (inline, or the first line of a `>`/`|` block); '' when absent.
export function firstDescLine(skillMd) {
  const m = skillMd.match(FM_RE);
  if (!m) return '';
  const ls = m[1].split(/\r?\n/), i = ls.findIndex(l => /^description:/.test(l));
  if (i < 0) return '';
  const inline = ls[i].replace(/^description:\s*/, '').trim();
  if (inline && !/^[>|][+-]?$/.test(inline)) return inline.replace(/^(["'])(.*)\1$/, '$2');
  for (let j = i + 1; j < ls.length && /^\s/.test(ls[j]); j++) if (ls[j].trim()) return ls[j].trim();
  return '';
}

// Pure: directories (at any depth under dirs) holding a SKILL.md, as Map name -> SKILL.md path;
// symlinked dirs count (statSync follows); deduped by name.
function skillFiles(dirs) {
  const names = new Map();
  const walk = (d, depth) => {
    if (depth > 5) return;
    let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = join(d, e.name);
      let dir; try { dir = statSync(p).isDirectory(); } catch { continue; }
      if (!dir) continue;
      if (existsSync(join(p, 'SKILL.md'))) names.set(e.name, join(p, 'SKILL.md')); else walk(p, depth + 1);
    }
  };
  for (const d of dirs) walk(d, 0);
  return names;
}

// Names of installed skills, deduped, sorted. Exported for tests.
export const skillNames = dirs => [...skillFiles(dirs).keys()].sort();

// skills.txt lines `name: <first description line>`, sorted by name. Exported for tests.
export const skillLines = dirs => [...skillFiles(dirs)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([name, f]) => `${name}: ${firstDescLine(readFileSync(f, 'utf8'))}`);

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

// index.txt block per other open run of R's project: its staged new|updated notes, so the writer sees them as existing. Missing or invalid manifest: run skipped.
function stagedRows(R, cacheDir) {
  let out = '';
  for (const o of openRuns(cacheDir)) {
    if (o.project !== R.project || o.run === R.run) continue;
    let mf; try { mf = readJson(join(o.dir, 'writer', 'manifest.json')); } catch { continue; }
    if (!Array.isArray(mf)) continue;
    const rows = mf.filter(e => e && (e.status === 'new' || e.status === 'updated') && typeof e.target === 'string')
      .map(e => `- ${e.target.split('/').pop()}: ${e.summary ?? ''} (staged: knowledge/${e.target}.md)\n`);
    if (rows.length) out += `## staged (unreviewed run ${o.run})\n${rows.join('')}`;
  }
  return out;
}

export function curateInputs(R, ctx, opts = {}) {
  const led = readLedger(); // throws on a bad ledger line: the dispatcher prints and exits 1
  const rules = [];
  for (const scope of [...new Set(['global', R.project].filter(Boolean))])
    for (const [path, p] of rulesOf(scope)) rules.push({ path, summary: p.fm?.summary || '' });
  rules.sort(byPath);
  writeJson(join(R.dir, 'rules.json'), rules);
  const idx = indexOutput(R.project), staged = stagedRows(R, ctx.cacheDir);
  writeFileSync(join(R.dir, 'index.txt'), staged ? `${idx}${idx.endsWith('\n') ? '' : '\n'}${staged}` : idx);
  writeFileSync(join(R.dir, 'decisions-rule.txt'), sliceFor(led, 'rule'));
  writeFileSync(join(R.dir, 'decisions-note.txt'), sliceFor(led, 'note'));
  const skills = skillLines(opts.skillsDirs || [
    join(fileURLToPath(new URL('..', import.meta.url)), 'agent-skills'), // repo skills
    join(homedir(), '.claude', 'skills'), // installed skills (symlinked dirs count)
  ]);
  writeFileSync(join(R.dir, 'skills.txt'), skills.map(s => `${s}\n`).join(''));
  return 0;
}
