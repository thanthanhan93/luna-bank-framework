// Skill entity: the one owner of learned skills <bank>/skills/<scope>/<name>/SKILL.md and of the harness skills dirs (locations, lint, budget warnings, the ours rule, index rendering).
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { BANK, HOME, ROOT } from '../infra/roots.mjs';
import { dirs, load, load2, clip, realOrSelf, underDir } from '../infra/fs.mjs';
import { FM_RE, isQuotedDescLine } from '../infra/frontmatter.mjs';
import { isUrlSource, readJson } from '../infra/util.mjs';
import { cfg } from '../infra/config.mjs';

export const SKILLS_DIR = 'skills';
export const SKILL_DESC_MAX = 250;
export const SYSTEM_SKILLS_DIR = join(HOME, '.agents', 'skills'), FRAMEWORK_SKILLS_DIR = join(ROOT, 'prompts', 'skills'), FRAMEWORK_COMMANDS_DIR = join(ROOT, 'prompts', 'commands'), ARCHIVE_SKILLS_DIR = join(ROOT, 'prompts', 'archive', 'agent-skills');

const CLAUDE_SKILLS_REL = ['.claude', 'skills'];

// Skills dir read by Claude Code and opencode: $CLAUDE_CONFIG_DIR/skills when set, else ~/.claude/skills.
export const skillsHome = (env = process.env, home = HOME) => {
  const d = cfg('paths.claude_config_dir', env);
  return d ? join(d, 'skills') : join(home, ...CLAUDE_SKILLS_REL);
};

// Project skills dir of a checkout read by Claude Code and opencode: <checkout>/.claude/skills.
export const projectSkillsHome = checkout => join(checkout, ...CLAUDE_SKILLS_REL);

export const skillsRoot = (bank = BANK) => join(bank, SKILLS_DIR);
export const skillsDir = (scope, bank = BANK) => join(skillsRoot(bank), scope);
export const skillFile = (dir, name) => join(dir, name, 'SKILL.md');
export const skillRel = (scope, name) => join(SKILLS_DIR, scope, name, 'SKILL.md');

const rp = p => { try { return realpathSync(p); } catch { return ''; } };
const lst = p => { try { return lstatSync(p); } catch { return null; } };

export const learnedSkillItem = (name, bank = BANK) => {
  if (typeof name !== 'string' || !/^[\w.-]+$/.test(name)) return '';
  const scope = dirs(skillsRoot(bank)).find(s => existsSync(skillFile(skillsDir(s, bank), name)));
  return scope ? `${SKILLS_DIR}/${scope}/${name}` : '';
};

export const isOurs = (linkPath, bank = BANK) => {
  if (!lst(linkPath)?.isSymbolicLink()) return false;
  let t; try { t = realpathSync(linkPath); } catch { try { t = resolve(dirname(linkPath), readlinkSync(linkPath)); } catch { return false; } }
  return [rp(bank), bank].some(b => b && (t + sep).startsWith(skillsRoot(b) + sep));
};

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
    const desc = fullDesc(p.raw);
    const line = p.raw.match(FM_RE)[1].split(/\r?\n/).find(l => /^description:/.test(l));
    if (fm.description && !isQuotedDescLine(line)) bad.push(`${rel}: description must be one line in double quotes, with no " or \\ inside`);
    else if (desc.length > SKILL_DESC_MAX) bad.push(`${rel}: description is ${desc.length} chars (max ${SKILL_DESC_MAX})`);
    if (fm.source && isUrlSource(fm.source)) bad.push(`${rel}: source must be external evidence, not a url`);
    const trig = matchCommandProblem(fm);
    if (trig) bad.push(`${rel}: ${trig}`);
  }
  return bad;
};

export const matchCommand = fm => (typeof fm?.['match-command'] === 'string' && fm['match-command'] ? new RegExp(fm['match-command'], 'm') : null);
export const commandText = cmd => cmd
  .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s*$)/gm, '<<$2')
  .replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');
export const runsCommand = (re, cmd) => re.test(commandText(cmd));
export const matchCommandProblem = fm => {
  const v = fm?.['match-command'];
  if (v === undefined) return '';
  if (typeof v !== 'string' || !v || /[\r\n]/.test(v)) return `match-command must be one quoted regex`;
  try { matchCommand(fm); return ''; } catch (e) { return `match-command is not a valid regex: ${e.message}`; }
};

export const learnedSkills = (bank = BANK) => dirs(skillsRoot(bank)).flatMap(scope => dirs(skillsDir(scope, bank)).flatMap(name => {
  const f = skillFile(skillsDir(scope, bank), name);
  if (!existsSync(f)) return [];
  const p = load(f);
  return p?.fm ? [{ scope, name, fm: p.fm }] : [];
}));

export const skillBudgetChars = () => cfg('context.skills_listing_budget_chars');

// `skillOverrides` of Claude Code settings: user (<config dir>/settings.json), then project (<cwd>/.claude/settings.json, settings.local.json); a later file wins per skill.
export const readSkillOverrides = (env = process.env, home = HOME, cwd = process.cwd()) => {
  const dir = cfg('paths.claude_config_dir', env) || join(home, '.claude'), out = {};
  for (const f of [join(dir, 'settings.json'), join(cwd, '.claude', 'settings.json'), join(cwd, '.claude', 'settings.local.json')]) {
    try { Object.assign(out, readJson(f).skillOverrides); }
    catch (err) { if (err.code !== 'ENOENT') process.stderr.write(`bank: skill settings ${f}: ${err.message}\n`); }
  }
  return out;
};

// overrides: skill name -> `off` (not listed) or `name-only` (listed without its description); other values list the description in full.
export const skillsWarnings = ({ bank = BANK, dest = skillsHome(), system = SYSTEM_SKILLS_DIR, framework = [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR], scopes = dirs(skillsRoot(bank)), overrides = {} } = {}) => {
  const w = [];
  let total = 0;
  const bankRoot = realOrSelf(bank);
  try {
    if (existsSync(dest)) for (const n of readdirSync(dest)) {
      const f = skillFile(dest, n);
      if (!underDir(realOrSelf(f), bankRoot)) continue;
      const text = load2(f);
      if (hiddenFromModel(text) || overrides[n] === 'off') continue;
      total += overrides[n] === 'name-only' ? 0 : fullDesc(text).length;
    }
  } catch (e) { w.push(`skills: cannot read ${dest} (${e.code ?? e.message}); description budget not checked`); }
  const budget = skillBudgetChars();
  if (total > budget) w.push(`skills: bank skill descriptions total ${total} chars > budget ${budget} (1% of a 200k-token window, assuming 4 chars/token; counts bank-served skills only, descriptions not names or bodies)\nraise config context.skills_listing_budget_chars (env BANK_SKILLS_LISTING_BUDGET_CHARS), or set skillOverrides (name-only / off; changes this check's accounting only, not what the harness lists)`);
  const taken = new Set([...dirs(system), ...frameworkSkills(framework).map(([n]) => n)]);
  for (const scope of scopes) for (const n of dirs(skillsDir(scope, bank))) if (taken.has(n)) w.push(`${SKILLS_DIR}/${scope}/${n}: same name as a system or framework skill`);
  return w;
};

export const skillIndexLine = (name, description, file) => `- ${name}: ${clip(String(description), SKILL_DESC_MAX)} (${file})`;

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

export const firstDescLine = skillMd => descLines(skillMd)[0] ?? '';

export const fullDesc = skillMd => descLines(skillMd).join(' ');

// True when the SKILL.md frontmatter sets `disable-model-invocation: true`: the model never sees the skill, so its description is not listed.
const hiddenFromModel = skillMd => /^disable-model-invocation:\s*true\s*$/m.test(skillMd.match(FM_RE)?.[1] ?? '');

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

export const frameworkSkills = (dirs = [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR]) => toArr(dirs).flatMap(skillDirs);

const OWNER_RANK = { bank: 0, framework: 1, system: 2 };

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
    if (isOurs(d, bank) || underDir(d, skillsRoot(bank)) || underDir(d, ARCHIVE_SKILLS_DIR)) continue;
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
