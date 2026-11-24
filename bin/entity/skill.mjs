// Skill entity: the one owner of learned skills <bank>/skills/<scope>/<name>/SKILL.md and of the harness skills dirs (locations, lint, budget warnings, the ours rule, index rendering).
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { BANK, HOME, ROOT } from '../infra/roots.mjs';
import { dirs, load, load2, clip, realOrSelf, underDir } from '../infra/fs.mjs';
import { FM_RE, isQuotedDescLine } from '../infra/frontmatter.mjs';
import { isUrlSource, readJson } from '../infra/util.mjs';
import { cfg } from '../infra/config.mjs';

export const SKILLS_DIR = 'skills'; // bank folder of learned skills: <bank>/skills/<scope>/<name>/SKILL.md
export const SKILL_DESC_MAX = 250; // skill frontmatter description cap, chars
export const SYSTEM_SKILLS_DIR = join(HOME, '.agents', 'skills'), FRAMEWORK_SKILLS_DIR = join(ROOT, 'agent-skills'), FRAMEWORK_COMMANDS_DIR = join(ROOT, 'commands'), ARCHIVE_SKILLS_DIR = join(ROOT, 'archive', 'agent-skills');

const CLAUDE_SKILLS_REL = ['.claude', 'skills']; // harness skills dir relative to a home or checkout root

// Skills dir read by Claude Code and opencode: $CLAUDE_CONFIG_DIR/skills when set, else ~/.claude/skills.
export const skillsHome = (env = process.env, home = HOME) => {
  const d = cfg('paths.claude_config_dir', env);
  return d ? join(d, 'skills') : join(home, ...CLAUDE_SKILLS_REL);
};

// Project skills dir of a checkout read by Claude Code and opencode: <checkout>/.claude/skills.
export const projectSkillsHome = checkout => join(checkout, ...CLAUDE_SKILLS_REL);

export const skillsRoot = (bank = BANK) => join(bank, SKILLS_DIR); // <bank>/skills
export const skillsDir = (scope, bank = BANK) => join(skillsRoot(bank), scope); // <bank>/skills/<scope>
export const skillFile = (dir, name) => join(dir, name, 'SKILL.md'); // <dir>/<name>/SKILL.md
export const skillRel = (scope, name) => join(SKILLS_DIR, scope, name, 'SKILL.md'); // bank-relative path of one skill

const rp = p => { try { return realpathSync(p); } catch { return ''; } };
const lst = p => { try { return lstatSync(p); } catch { return null; } };

// Bank item (`skills/<scope>/<name>`) of a learned skill called by name; '' when no scope of the bank holds it.
export const learnedSkillItem = (name, bank = BANK) => {
  if (typeof name !== 'string' || !/^[\w.-]+$/.test(name)) return '';
  const scope = dirs(skillsRoot(bank)).find(s => existsSync(skillFile(skillsDir(s, bank), name)));
  return scope ? `${SKILLS_DIR}/${scope}/${name}` : '';
};

// Ours = symlink whose target lies under <bank>/skills/ (realpath, or resolved readlink when dangling).
export const isOurs = (linkPath, bank = BANK) => {
  if (!lst(linkPath)?.isSymbolicLink()) return false;
  let t; try { t = realpathSync(linkPath); } catch { try { t = resolve(dirname(linkPath), readlinkSync(linkPath)); } catch { return false; } }
  return [rp(bank), bank].some(b => b && (t + sep).startsWith(skillsRoot(b) + sep));
};

// Lint skills/<scope>/<name>/SKILL.md for each scope; error strings prefixed `skills/<scope>/<name>/SKILL.md: `. Name is compared with the folder only.
export const lintSkills = (bank = BANK, scopes = ['global']) => {
  const bad = [];
  for (const scope of scopes) for (const n of dirs(skillsDir(scope, bank))) {
    const rel = skillRel(scope, n);
    if (!existsSync(join(bank, rel))) { bad.push(`${rel}: missing SKILL.md`); continue; }
    const p = load(join(bank, rel));
    if (!p) { bad.push(`${rel}: unreadable SKILL.md`); continue; }
    const { fm } = p;
    if (!fm) { bad.push(`${rel}: missing frontmatter`); continue; }
    for (const k of ['name', 'description', 'source', 'created']) if (!fm[k]) bad.push(`${rel}: missing frontmatter field '${k}'`);
    if (fm.name && fm.name !== n) bad.push(`${rel}: name '${fm.name}' does not match folder '${n}'`);
    const desc = fullDesc(p.raw); // block-scalar (`>`/`|`) text, not the marker
    const line = p.raw.match(FM_RE)[1].split(/\r?\n/).find(l => /^description:/.test(l));
    if (fm.description && !isQuotedDescLine(line)) bad.push(`${rel}: description must be one line in double quotes, with no " or \\ inside`);
    else if (desc.length > SKILL_DESC_MAX) bad.push(`${rel}: description is ${desc.length} chars (max ${SKILL_DESC_MAX})`);
    if (fm.source && isUrlSource(fm.source)) bad.push(`${rel}: source must be external evidence, not a url`);
    const trig = matchCommandProblem(fm);
    if (trig) bad.push(`${rel}: ${trig}`);
  }
  return bad;
};

// Optional frontmatter `match-command`: a regex (JS source, multiline) over a shell command at which the skill should already be loaded; the audit `skill-use` rows read it (bin/feature/skill-use.mjs).
export const matchCommand = fm => (typeof fm?.['match-command'] === 'string' && fm['match-command'] ? new RegExp(fm['match-command'], 'm') : null);
// The text a match-command is tested against: heredoc bodies and quoted strings are emptied, since a commit message or doc that mentions a command does not run it.
export const commandText = cmd => cmd
  .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s*$)/gm, '<<$2')
  .replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');
export const runsCommand = (re, cmd) => re.test(commandText(cmd));
const matchCommandProblem = fm => {
  const v = fm?.['match-command'];
  if (v === undefined) return '';
  if (typeof v !== 'string' || !v) return `match-command must be one quoted regex`;
  try { matchCommand(fm); return ''; } catch (e) { return `match-command is not a valid regex: ${e.message}`; }
};

// Every learned skill of every scope as { scope, name, fm } (unreadable or frontmatter-less files skipped).
export const learnedSkills = (bank = BANK) => dirs(skillsRoot(bank)).flatMap(scope => dirs(skillsDir(scope, bank)).flatMap(name => {
  const f = skillFile(skillsDir(scope, bank), name);
  if (!existsSync(f)) return [];
  const p = load(f);
  return p?.fm ? [{ scope, name, fm: p.fm }] : [];
}));

// Chars the harness lists for skill descriptions: 1% of the context window; the docs give no chars-per-token ratio, so 4 is assumed.
const WINDOW_TOKENS = 200000, CHARS_PER_TOKEN = 4, BUDGET_FRACTION = 0.01;
export const skillBudgetChars = () => WINDOW_TOKENS * CHARS_PER_TOKEN * BUDGET_FRACTION;

// `skillOverrides` of Claude Code settings: user (<config dir>/settings.json), then project (<cwd>/.claude/settings.json, settings.local.json); a later file wins per skill.
export const readSkillOverrides = (env = process.env, home = HOME, cwd = process.cwd()) => {
  const dir = cfg('paths.claude_config_dir', env) || join(home, '.claude'), out = {};
  for (const f of [join(dir, 'settings.json'), join(cwd, '.claude', 'settings.json'), join(cwd, '.claude', 'settings.local.json')]) {
    try { Object.assign(out, readJson(f).skillOverrides); }
    catch (err) { if (err.code !== 'ENOENT') process.stderr.write(`bank: skill settings ${f}: ${err.message}\n`); }
  }
  return out;
};

// Warning strings (never errors): description budget over the skills dir, and learned skills shadowing a system or framework skill.
// overrides: skill name -> `off` (not listed) or `name-only` (listed without its description); other values list the description in full.
export const skillsWarnings = ({ bank = BANK, dest = skillsHome(), system = SYSTEM_SKILLS_DIR, framework = [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR], scopes = dirs(skillsRoot(bank)), overrides = {} } = {}) => {
  const w = [];
  let total = 0;
  try {
    if (existsSync(dest)) for (const n of readdirSync(dest)) {
      const text = load2(skillFile(dest, n));
      if (hiddenFromModel(text) || overrides[n] === 'off') continue;
      total += overrides[n] === 'name-only' ? 0 : fullDesc(text).length;
    }
  } catch (e) { w.push(`skills: cannot read ${dest} (${e.code ?? e.message}); description budget not checked`); }
  const budget = skillBudgetChars();
  if (total > budget) w.push(`skills: descriptions total ${total} chars > budget ${budget} (1% of a 200k-token window, assuming 4 chars/token; counts descriptions only, not names or bodies)\nraise skillListingBudgetFraction or set skillOverrides (name-only / off) for rarely used skills`);
  const taken = new Set([...dirs(system), ...frameworkSkills(framework).map(([n]) => n)]);
  for (const scope of scopes) for (const n of dirs(skillsDir(scope, bank))) if (taken.has(n)) w.push(`${SKILLS_DIR}/${scope}/${n}: same name as a system or framework skill`);
  return w;
};

// One line of `context skills`: only the description is clipped; the absolute path stays whole.
export const skillIndexLine = (name, description, file) => `- ${name}: ${clip(String(description), SKILL_DESC_MAX)} (${file})`;

// Non-empty lines of a SKILL.md frontmatter `description:` (one line inline, or the lines of a `>`/`|` block); [] when absent.
function descLines(skillMd) {
  const m = skillMd.match(FM_RE);
  if (!m) return [];
  const ls = m[1].split(/\r?\n/), i = ls.findIndex(l => /^description:/.test(l));
  if (i < 0) return [];
  const inline = ls[i].replace(/^description:\s*/, '').trim();
  if (inline && !/^[>|][+-]?$/.test(inline)) return [inline.replace(/^(["'])(.*)\1$/, '$2')];
  const out = [];
  for (let j = i + 1; j < ls.length && (/^\s/.test(ls[j]) || !ls[j].trim()); j++) if (ls[j].trim()) out.push(ls[j].trim());
  return out;
}

// First line of a SKILL.md frontmatter `description:`; '' when absent.
export const firstDescLine = skillMd => descLines(skillMd)[0] ?? '';

// Whole description as the harness lists it (block lines folded with a space); '' when absent.
export const fullDesc = skillMd => descLines(skillMd).join(' ');

// True when the SKILL.md frontmatter sets `disable-model-invocation: true`: the model never sees the skill, so its description is not listed.
const hiddenFromModel = skillMd => /^disable-model-invocation:\s*true\s*$/m.test(skillMd.match(FM_RE)?.[1] ?? '');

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

const toArr = x => (Array.isArray(x) ? x : [x]);

// Leaf skills of the framework dirs (agent-skills/ and commands/) as [name, dirPath]: skills sit in group or command folders, so the walk owns the layout.
export const frameworkSkills = (dirs = [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR]) => toArr(dirs).flatMap(skillDirs);

const OWNER_RANK = { bank: 0, framework: 1, system: 2 };

// skills.txt lines `<name> | <owner> | <path> | <first description line>`; owner `bank:<scope>`, `framework` or `system`.
// sources = {skillsHome, systemDir, frameworkDir}; frameworkDir may be a path or array of paths; bank skills are read from <bank>/skills/<scope>/<name>/SKILL.md,
// scope `global` and the run's project only (the scopes verify/apply accept via layerOf).
// Order bank, framework, system (then name); deduped by realpath; the same name under two owners keeps both lines.
export function skillLines(sources, bank, project) {
  const seen = new Set(), rows = [];
  const add = (owner, name, dir, path) => {
    const real = realOrSelf(dir);
    if (seen.has(real)) return;
    seen.add(real);
    rows.push({ owner, name, line: `${name} | ${owner} | ${path} | ${firstDescLine(readFileSync(join(dir, 'SKILL.md'), 'utf8'))}` });
  };
  const fwDirs = [...toArr(sources.frameworkDir), ...(sources.commandsDir ? toArr(sources.commandsDir) : [])].filter(Boolean);
  for (const scope of dirs(skillsRoot(bank)).filter(s => s === 'global' || s === project))
    for (const name of dirs(skillsDir(scope, bank)))
      if (existsSync(skillFile(skillsDir(scope, bank), name)))
        add(`bank:${scope}`, name, join(skillsDir(scope, bank), name), skillRel(scope, name));
  for (const fd of fwDirs) for (const [name, d] of skillDirs(fd)) add('framework', name, d, join(d, 'SKILL.md'));
  for (const [name, d] of skillDirs(sources.skillsHome)) {
    if (isOurs(d, bank) || underDir(d, skillsRoot(bank)) || underDir(d, ARCHIVE_SKILLS_DIR)) continue; // learned or archived skill: never system
    add(fwDirs.some(fd => underDir(d, fd)) ? 'framework' : 'system', name, d, join(d, 'SKILL.md'));
  }
  for (const [name, d] of skillDirs(sources.systemDir)) {
    if (underDir(d, ARCHIVE_SKILLS_DIR)) continue;
    add('system', name, d, join(d, 'SKILL.md'));
  }
  const rank = o => OWNER_RANK[o.split(':')[0]];
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return rows.sort((a, b) => rank(a.owner) - rank(b.owner) || cmp(a.name, b.name) || cmp(a.owner, b.owner)).map(r => r.line);
}
