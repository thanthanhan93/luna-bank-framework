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

/** Harness skills dir under one home, ignoring CLAUDE_CONFIG_DIR: <home>/.claude/skills. @param {string} home */
export const harnessSkillsHome = home => join(home, ...CLAUDE_SKILLS_REL);

// Skills dir read by Claude Code and opencode: $CLAUDE_CONFIG_DIR/skills when set, else ~/.claude/skills.
export const skillsHome = (env = process.env, home = HOME) => {
  const d = cfg('paths.claude_config_dir', env);
  return d ? join(d, 'skills') : harnessSkillsHome(home);
};

// Project skills dir of a checkout read by Claude Code and opencode: <checkout>/.claude/skills.
/** @param {string} checkout */
export const projectSkillsHome = checkout => join(checkout, ...CLAUDE_SKILLS_REL);

export const skillsRoot = (bank = BANK) => join(bank, SKILLS_DIR);
/** @param {string} scope @param {string} [bank] */
export const skillsDir = (scope, bank = BANK) => join(skillsRoot(bank), scope);
/** @param {string} dir @param {string} name */
export const skillFile = (dir, name) => join(dir, name, 'SKILL.md');
/** @param {string} scope @param {string} name */
export const skillRel = (scope, name) => join(SKILLS_DIR, scope, name, 'SKILL.md');

/** @param {string} p */
const rp = p => { try { return realpathSync(p); } catch { return ''; } };
/** @param {string} p */
const lst = p => { try { return lstatSync(p); } catch { return null; } };

/** @param {string} name @param {string} [bank] */
export const learnedSkillItem = (name, bank = BANK) => {
  if (typeof name !== 'string' || !/^[\w.-]+$/.test(name)) return '';
  const scope = dirs(skillsRoot(bank)).find(s => existsSync(skillFile(skillsDir(s, bank), name)));
  return scope ? `${SKILLS_DIR}/${scope}/${name}` : '';
};

/** @param {string} linkPath @param {string} [bank] */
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
    const line = /** @type {RegExpMatchArray} */ (p.raw.match(FM_RE))[1].split(/\r?\n/).find(l => /^description:/.test(l));
    if (fm.description && !isQuotedDescLine(/** @type {string} */ (line))) bad.push(`${rel}: description must be one line in double quotes, with no " or \\ inside`);
    else if (desc.length > SKILL_DESC_MAX) bad.push(`${rel}: description is ${desc.length} chars (max ${SKILL_DESC_MAX})`);
    if (fm.source && isUrlSource(fm.source)) bad.push(`${rel}: source must be external evidence, not a url`);
    const trig = matchCommandProblem(fm);
    if (trig) bad.push(`${rel}: ${trig}`);
  }
  return bad;
};

/** @param {Record<string, unknown>} fm */
export const matchCommand = fm => (typeof fm?.['match-command'] === 'string' && fm['match-command'] ? new RegExp(fm['match-command'], 'm') : null);
/** @param {string} cmd */
export const commandText = cmd => cmd
  .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s*$)/gm, '<<$2')
  .replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');
/** @param {RegExp} re @param {string} cmd */
export const runsCommand = (re, cmd) => re.test(commandText(cmd));
/** @param {Record<string, unknown>} fm */
export const matchCommandProblem = fm => {
  const v = fm?.['match-command'];
  if (v === undefined) return '';
  if (typeof v !== 'string' || !v || /[\r\n]/.test(v)) return `match-command must be one quoted regex`;
  try { matchCommand(fm); return ''; } catch (e) { const err = /** @type {Error} */ (e); return `match-command is not a valid regex: ${err.message}`; }
};

export const learnedSkills = (bank = BANK) => dirs(skillsRoot(bank)).flatMap(scope => dirs(skillsDir(scope, bank)).flatMap(name => {
  const f = skillFile(skillsDir(scope, bank), name);
  if (!existsSync(f)) return [];
  const p = load(f);
  return p?.fm ? [{ scope, name, fm: p.fm }] : [];
}));

export const SKILL_BUDGET_ENV = 'SLASH_COMMAND_TOOL_CHAR_BUDGET';
export const SKILL_BUDGET_FALLBACK = 8000;
const LISTING_ENTRY_OVERHEAD = 4;

/** Claude Code settings: user (<config dir>/settings.json), then project (<cwd>/.claude/settings.json, settings.local.json); a later file wins per key of each object setting. */
export const readSettings = (env = process.env, home = HOME, cwd = process.cwd()) => {
  const configDir = cfg('paths.claude_config_dir', env) || join(home, '.claude');
  /** @type {{ configDir: string, skillOverrides: Record<string, string>, env: Record<string, string>, enabledPlugins: Record<string, boolean> }} */
  const out = { configDir, skillOverrides: {}, env: {}, enabledPlugins: {} };
  for (const f of [join(configDir, 'settings.json'), join(cwd, '.claude', 'settings.json'), join(cwd, '.claude', 'settings.local.json')]) {
    try {
      const j = readJson(f);
      for (const k of /** @type {const} */ (['skillOverrides', 'env', 'enabledPlugins'])) Object.assign(out[k], j[k]);
    } catch (err) {
      const e = /** @type {NodeJS.ErrnoException} */ (err);
      if (e.code !== 'ENOENT') process.stderr.write(`bank: skill settings ${f}: ${e.message}\n`);
    }
  }
  return out;
};

export const readSkillOverrides = (env = process.env, home = HOME, cwd = process.cwd()) => readSettings(env, home, cwd).skillOverrides;

/**
 * Enabled plugins resolved through <config dir>/plugins/installed_plugins.json; an enabled plugin with no install entry is reported in `missing`.
 * @param {ReturnType<typeof readSettings>} settings
 */
export const enabledPluginRoots = settings => {
  /** @type {{ name: string, root: string }[]} */
  const roots = [];
  /** @type {string[]} */
  const missing = [];
  let installed = {};
  try { installed = readJson(join(settings.configDir, 'plugins', 'installed_plugins.json')).plugins ?? {}; } catch { installed = {}; }
  for (const [key, on] of Object.entries(settings.enabledPlugins)) {
    if (!on) continue;
    const root = /** @type {Record<string, { installPath?: string }[]>} */ (installed)[key]?.[0]?.installPath;
    if (root && existsSync(root)) roots.push({ name: key.split('@')[0], root }); else missing.push(key);
  }
  return { roots, missing };
};

/** @param {string} dir @returns {[string, string][]} markdown command files of a plugin as [name, file] */
const commandFiles = dir => { try { return readdirSync(dir).filter(f => f.endsWith('.md')).map(f => [f.slice(0, -3), join(dir, f)]); } catch { return []; } };

/**
 * overrides: skill name -> `off` (not listed) or `name-only` (listed without its description); other values list the description in full.
 * budget: the settings env value of SLASH_COMMAND_TOOL_CHAR_BUDGET; unset or not a positive number means the harness fallback.
 * plugins: enabledPluginRoots(...) result; each listed entry costs name + description + 4 chars.
 * @param {{ bank?: string, dest?: string, system?: string, framework?: string | string[], scopes?: string[], overrides?: Record<string, string>, budget?: string, plugins?: { roots: { name: string, root: string }[], missing: string[] } }} [opts]
 */
export const skillsWarnings = ({ bank = BANK, dest = skillsHome(), system = SYSTEM_SKILLS_DIR, framework = [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR], scopes = dirs(skillsRoot(bank)), overrides = {}, budget: budgetEnv, plugins = { roots: [], missing: [] } } = {}) => {
  const w = [];
  let total = 0;
  const seen = new Set();
  /** @param {string} name @param {string} file @param {string} [real] */
  const count = (name, file, real = file) => {
    const key = realOrSelf(real);
    if (seen.has(key) || !existsSync(file)) return;
    seen.add(key);
    const text = load2(file);
    if (hiddenFromModel(text) || overrides[name] === 'off') return;
    total += name.length + LISTING_ENTRY_OVERHEAD + (overrides[name] === 'name-only' ? 0 : fullDesc(text).length);
  };
  try {
    if (existsSync(dest)) for (const n of readdirSync(dest)) count(n, skillFile(dest, n));
  } catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    w.push(`skills: cannot read ${dest} (${err.code ?? err.message}); description budget not checked`);
  }
  for (const [n, d] of frameworkSkills(framework)) count(n, join(d, 'SKILL.md'));
  for (const { name, root } of plugins.roots) {
    for (const [n, d] of skillDirs(join(root, 'skills'))) count(`${name}:${n}`, join(d, 'SKILL.md'));
    for (const [n, f] of commandFiles(join(root, 'commands'))) count(`${name}:${n}`, f);
  }
  const fromEnv = Number(budgetEnv), set = Number.isFinite(fromEnv) && fromEnv > 0;
  const budget = set ? fromEnv : SKILL_BUDGET_FALLBACK;
  if (total > budget) {
    const where = set ? `${SKILL_BUDGET_ENV} in the Claude settings env` : `${SKILL_BUDGET_ENV} is unset in the Claude settings env, so the harness fallback ${SKILL_BUDGET_FALLBACK}`;
    const skipped = plugins.missing.length ? `; not counted: plugin ${plugins.missing.join(', ')}` : '';
    w.push(`skills: listed skills total ${total} chars (name + description + ${LISTING_ENTRY_OVERHEAD} each, skills dir, framework skills, enabled plugins${skipped}) > budget ${budget} (${where}); Claude Code drops descriptions of the least-invoked skills first\nset ${SKILL_BUDGET_ENV} in the settings env to at least ${total}, or set skillOverrides (name-only / off)`);
  }
  const taken = new Set([...dirs(system), ...frameworkSkills(framework).map(([n]) => n)]);
  for (const scope of scopes) for (const n of dirs(skillsDir(scope, bank))) if (taken.has(n)) w.push(`${SKILLS_DIR}/${scope}/${n}: same name as a system or framework skill`);
  return w;
};

/** @param {string} name @param {unknown} description @param {string} file */
export const skillIndexLine = (name, description, file) => `- ${name}: ${clip(String(description), SKILL_DESC_MAX)} (${file})`;

/** @param {string} skillMd */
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

/** @param {string} skillMd */
export const firstDescLine = skillMd => descLines(skillMd)[0] ?? '';

/** @param {string} skillMd */
export const fullDesc = skillMd => descLines(skillMd).join(' ');

// True when the SKILL.md frontmatter sets `disable-model-invocation: true`: the model never sees the skill, so its description is not listed.
/** @param {string} skillMd */
const hiddenFromModel = skillMd => /^disable-model-invocation:\s*true\s*$/m.test(skillMd.match(FM_RE)?.[1] ?? '');

/** @param {string} dir @returns {[string, string][]} */
function skillDirs(dir) {
  /** @type {[string, string][]} */
  const out = [];
  /** @param {string} d @param {number} depth */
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

/** @template T @param {T | T[]} x @returns {T[]} */
const toArr = x => (Array.isArray(x) ? x : [x]);

/** @param {string | string[]} [dirs] */
export const frameworkSkills = (dirs = [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR]) => toArr(dirs).flatMap(skillDirs);

/** @type {Record<string, number>} */
const OWNER_RANK = { bank: 0, framework: 1, system: 2 };

/**
 * @param {{ frameworkDir: string | string[], commandsDir?: string | string[], skillsHome: string, systemDir: string }} sources
 * @param {string} bank
 * @param {string[]} scopes
 * @returns {string[]}
 */
export function skillLines(sources, bank, scopes) {
  const seen = new Set();
  /** @type {{ owner: string, name: string, line: string }[]} */
  const rows = [];
  /** @param {string} owner @param {string} name @param {string} dir @param {string} path */
  const add = (owner, name, dir, path) => {
    const real = realOrSelf(dir);
    if (seen.has(real)) return;
    seen.add(real);
    rows.push({ owner, name, line: `${name} | ${owner} | ${path} | ${firstDescLine(readFileSync(join(dir, 'SKILL.md'), 'utf8'))}` });
  };
  const fwDirs = [...toArr(sources.frameworkDir), ...(sources.commandsDir ? toArr(sources.commandsDir) : [])].filter(Boolean);
  for (const scope of dirs(skillsRoot(bank)).filter(s => scopes.includes(s)))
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
  /** @param {string} o */
  const rank = o => OWNER_RANK[o.split(':')[0]];
  /** @param {string} a @param {string} b */
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return rows.sort((a, b) => rank(a.owner) - rank(b.owner) || cmp(a.name, b.name) || cmp(a.owner, b.owner)).map(r => r.line);
}
