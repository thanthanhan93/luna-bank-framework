// curate inputs: write the run-dir input files the drafter prompts read (Task 14c).
// index.txt = INDEX rows (global + project, via indexOutput); rules.json = [{path, summary}]
// (global + project, via rulesOf); skills.txt = `<name> | <owner> | <path> | <first description line>` per skill.
// decisions-rule.txt / decisions-note.txt / decisions-skill.txt = bounded slices of the curate decision ledger
// (curate/decisions.jsonl via readLedger, one file per layer via sliceFor; header-only when empty).
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { FM_RE } from './frontmatter.mjs';
import { indexOutput, rulesOf } from './context.mjs';
import { BANK, FRAMEWORK_SKILLS_DIR, SYSTEM_SKILLS_DIR, dirs } from './paths.mjs';
import { isOurs, skillsHome } from './skills.mjs';
import { writeJson } from './curate-lib.mjs';
import { readLedger, sliceFor } from './curate-ledger.mjs';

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

// Directories (at any depth under dir) holding a SKILL.md, as [name, dirPath]; symlinked dirs count (statSync follows).
function skillDirs(dir) {
  const out = [];
  const walk = (d, depth) => {
    if (depth > 5) return;
    let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = join(d, e.name);
      let isDir; try { isDir = statSync(p).isDirectory(); } catch { continue; }
      if (!isDir) continue;
      if (existsSync(join(p, 'SKILL.md'))) out.push([e.name, p]); else walk(p, depth + 1);
    }
  };
  walk(dir, 0);
  return out;
}

const rp = p => { try { return realpathSync(p); } catch { return p; } };
const under = (p, dir) => (rp(p) + sep).startsWith(rp(dir) + sep);
const OWNER_RANK = { bank: 0, framework: 1, system: 2 };

// skills.txt lines `<name> | <owner> | <path> | <first description line>`; owner `bank:<scope>`, `framework` or `system`.
// sources = {skillsHome, systemDir, frameworkDir}; bank skills are read from <bank>/skills/<scope>/<name>/SKILL.md,
// scope `global` and the run's project only (the scopes verify/apply accept via layerOf).
// Order bank, framework, system (then name); deduped by realpath; the same name under two owners keeps both lines.
export function skillLines(sources, bank, project) {
  const seen = new Set(), rows = [];
  const add = (owner, name, dir, path) => {
    const real = rp(dir);
    if (seen.has(real)) return;
    seen.add(real);
    rows.push({ owner, name, line: `${name} | ${owner} | ${path} | ${firstDescLine(readFileSync(join(dir, 'SKILL.md'), 'utf8'))}` });
  };
  for (const scope of dirs(join(bank, 'skills')).filter(s => s === 'global' || s === project))
    for (const name of dirs(join(bank, 'skills', scope)))
      if (existsSync(join(bank, 'skills', scope, name, 'SKILL.md')))
        add(`bank:${scope}`, name, join(bank, 'skills', scope, name), `skills/${scope}/${name}/SKILL.md`);
  for (const [name, d] of skillDirs(sources.frameworkDir)) add('framework', name, d, join(d, 'SKILL.md'));
  for (const [name, d] of skillDirs(sources.skillsHome)) {
    if (isOurs(d, bank) || under(d, join(bank, 'skills'))) continue; // learned skill: listed from the bank
    add(under(d, sources.frameworkDir) ? 'framework' : 'system', name, d, join(d, 'SKILL.md'));
  }
  for (const [name, d] of skillDirs(sources.systemDir)) add('system', name, d, join(d, 'SKILL.md'));
  const rank = o => OWNER_RANK[o.split(':')[0]];
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return rows.sort((a, b) => rank(a.owner) - rank(b.owner) || cmp(a.name, b.name) || cmp(a.owner, b.owner)).map(r => r.line);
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
  writeFileSync(join(R.dir, 'decisions-skill.txt'), sliceFor(led, 'skill'));
  const skills = skillLines({
    skillsHome: opts.skillsHome ?? skillsHome(),
    systemDir: opts.systemDir ?? SYSTEM_SKILLS_DIR,
    frameworkDir: opts.frameworkDir ?? FRAMEWORK_SKILLS_DIR,
  }, BANK, R.project);
  writeFileSync(join(R.dir, 'skills.txt'), skills.map(s => `${s}\n`).join(''));
  return 0;
}
