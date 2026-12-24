// Bank lint (`bank check`): frontmatter, links, size caps, secrets, log format. Used by: bin/cmd/check.mjs, bin/feature/setup/setup.mjs, bin/feature/curate/commit.mjs (checkData)
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { BANK, CFG, ROOT, inRoot } from '../../infra/roots.mjs';
import { git, gitMs, project } from '../../infra/git.mjs';
import { cfg, DAY_MS } from '../../infra/config.mjs';
import { mds, mdsDeep, filesDeep, dirs, load2, load, lines } from '../../infra/fs.mjs';
import { parse } from '../../infra/frontmatter.mjs';
import { color } from '../../infra/color.mjs';
import { sessionOf, logDate, archivedLog } from '../../entity/log.mjs';
import { signalDir, sidSafe } from '../../entity/guard-signal.mjs';
import { DATE_RE, today, isSessionDir } from '../../infra/time.mjs';
import { protocol, protocolOutput, protocolParts, PROTOCOL_PART_LIMIT, glossary, glossaryOutput, PROTOCOL, rulesOutput, indexOutput, skillsOutput } from '../session/context.mjs';
import { isStub } from '../../entity/stub.mjs';
import { items, doneItems } from '../../entity/backlog.mjs';
import { rulesOf } from '../../entity/rule.mjs';
import { noteDir, noteRel, isInvalid, isInvalidFactLine, extractFactSource, isOverview, summaryWarns } from '../../entity/note.mjs';
import { lintSkills, skillsWarnings, readSettings, enabledPluginRoots, skillsDir, skillFile, fullDesc } from '../../entity/skill.mjs';
import { readGuards, guardFoldersWithoutDecl, guardDeployState, guardsDir } from '../../entity/guard.mjs';
import { guardProblems, folderProblems } from '../../entity/guard-lint.mjs';
import { eventsOf } from '../../entity/guard-view.mjs';
import { runFixtures } from '../guard/guard-check.mjs';
import { LAYERS, CONTEXT_LAYERS, WORK_DIR, DOCS_DIR, layerDirs } from '../../entity/layers.mjs';
import { offSet } from '../../entity/context-switch.mjs';
import { secretHits, scanExempt } from '../../infra/secrets.mjs';
import { sliceMarkdownSections } from '../../infra/sections.mjs';
import { ROLE_SECTIONS } from '../../entity/role-prompt.mjs';
import { registryProblems, versionProblems, PSTACK_MODELS_REL } from '../../entity/pstack-models.mjs';
import { parseLedgerLines, LEDGER_REL } from '../../entity/ledger.mjs';
import { isProjectName } from '../../entity/project.mjs';
const ruleChars = (/** @type {string} */ scope) => /** @type {Array<[string, { body: string }]>} */ (rulesOf(scope)).reduce((a, [, x]) => a + x.body.trim().length, 0);
const descChars = (/** @type {string} */ scope) => dirs(skillsDir(scope)).reduce((a, n) => a + fullDesc(load2(skillFile(skillsDir(scope), n))).length, 0);

/** @returns {CheckResult['shared']} */
export function sharedSizes() {
  return { glossary: glossaryOutput().length, protocol: protocolOutput().length, globalRules: ruleChars('global'), globalSkills: descChars('global') };
}

const FRAMEWORK_DIR = fileURLToPath(new URL('../../..', import.meta.url));
const isDeploySource = () => { try { return realpathSync(join(CFG, 'framework')) === ROOT; } catch { return false; } };

const BANK_REF = fileURLToPath(new URL('../protocol', PROTOCOL)).replace(/\/$/, '');
/** @param {string} rawProto */
export const checkProtocolRefs = (rawProto, refDir = BANK_REF) => {
  const bad = /** @type {string[]} */ ([]), named = new Set();
  for (const [, ref] of rawProto.matchAll(/\$\{BANK_REF\}\/([a-zA-Z0-9._-]+\.md)/g)) {
    named.add(ref);
    if (!existsSync(join(refDir, ref))) bad.push(`prompts/protocol/protocol.md: ref \${BANK_REF}/${ref} missing`);
  }
  for (const f of existsSync(refDir) ? readdirSync(refDir) : []) if (f.endsWith('.md') && f !== 'protocol.md' && f !== 'glossary.md' && !named.has(f)) bad.push(`prompts/protocol/${f}: not named in protocol.md; add a "Read \${BANK_REF}/${f}" trigger`);
  return bad;
};

/** @param {Record<string, Array<{ file: string, headings: string[] }>>} roleSections */
export function checkRoleSections(roleSections, frameworkDir = FRAMEWORK_DIR) {
  const bad = /** @type {string[]} */ ([]);
  for (const [role, entries] of Object.entries(roleSections || {})) {
    for (const entry of entries) {
      const p = join(frameworkDir, entry.file);
      let content;
      try {
        content = readFileSync(p, 'utf8');
      } catch {
        for (const h of entry.headings) bad.push(`${entry.file}: role ${role} heading '${h}' missing`);
        continue;
      }
      for (const h of entry.headings) {
        if (!sliceMarkdownSections(content, [h])) {
          bad.push(`${entry.file}: role ${role} heading '${h}' missing`);
        }
      }
    }
  }
  return bad;
}

const LOG_HEADINGS = ['Done', 'Failures', 'Lessons', 'Facts', 'Open', 'Handoff'];
const LOG_SHAPES = [['Done', 'Open'], ['Done', 'Failures', 'Lessons', 'Facts', 'Open']];
/** @param {string[]} lines @param {string} h */
const logHeadingAt = (lines, h) => lines.findIndex(l => new RegExp(`^(?:#+\\s+)?${h}:`).test(l));
/** @param {string[]} lines */
function logHeadingsOk(lines) {
  const present = LOG_HEADINGS.filter(h => logHeadingAt(lines, h) >= 0).sort((a, c) => logHeadingAt(lines, a) - logHeadingAt(lines, c));
  const tail = present.includes('Handoff') ? ['Handoff'] : [];
  return LOG_SHAPES.some(shape => {
    const want = [...shape, ...tail];
    return present.length === want.length && want.every((h, i) => present[i] === h);
  });
}
/** @param {string} body @param {string} rel */
export const lintLog = (body, rel) => {
  const b = body.replace(/\n$/, '').split('\n'), w = /** @type {string[]} */ ([]);
  if (!logHeadingsOk(b)) w.push(`warn: ${rel} headings: need Done:, Open: in order with optional Handoff: after Open (historical Done:, Failures:, Lessons:, Facts:, Open:)`);
  if (b.some(l => /^#+\s+(Done|Failures|Lessons|Facts|Open|Handoff):?(\s|$)/.test(l))) w.push(`warn: ${rel} markdown heading: use plain 'Done:', 'Open:', 'Handoff:' (historical 'Failures:', 'Lessons:', 'Facts:')`);
  return w;
};
const TOOL_MOMENTS = new Set(['before-tool', 'after-tool', 'subagent-start']);
/** @param {string} bank @param {ReturnType<typeof readGuards>} guards @param {Set<string>} projects */
function dispatcherAbsence(bank, guards, projects) {
  const out = /** @type {string[]} */ ([]), names = (/** @type {string} */ d) => { try { return readdirSync(d); } catch { return []; } };
  const kept = today(new Date(Date.now() - cfg('windows.signal_days') * DAY_MS));
  for (const g of guards) {
    const created = String(g.fm?.created ?? '');
    if (!DATE_RE.test(created)) continue;
    const ev = eventsOf(g.fm);
    const toolOnly = ev.length > 0 && ev.every(m => TOOL_MOMENTS.has(m));
    let missing = 0, latest = '', latestName = '';
    for (const p of projects) {
      if (g.scope !== 'global' && g.scope !== p) continue;
      const have = [
        ...names(signalDir(bank, p)),
        ...names(signalDir(bank, 'global')),
      ];
      for (const f of mds(join(bank, 'work', p, 'log'))) {
        const text = load2(join(bank, 'work', p, 'log', f)), id = sessionOf(text);
        if (!id || logDate(f) < created || logDate(f) < kept || (toolOnly && /^tool uses:\s*0$/m.test(text))) continue;
        const sid8 = sidSafe(id).slice(0, 8);
        if (have.some(n => n.endsWith(`-${sid8}.jsonl`))) continue;
        missing++;
        if (f > latestName) { latestName = f; latest = sid8; }
      }
    }
    if (missing) out.push(`guards/${g.scope}/${g.id}: no dispatcher record in ${missing} session(s) since ${created} (latest ${latest})`);
  }
  return out;
}

/** @param {string} claudeHome @param {string | null} root */
function hookFiles(claudeHome, root) {
  const home = homedir(), files = /** @type {Array<{ name: string, path: string }>} */ ([]), f = join(claudeHome, 'settings.json');
  files.push({ name: f.startsWith(home + '/') ? `~/${f.slice(home.length + 1)}` : f, path: f });
  if (root) {
    /** @type {string[]} */
    let names = []; try { names = readdirSync(join(root, '.claude')).filter(n => /^settings.*\.json$/.test(n)).sort(); } catch {}
    for (const n of names) if (!files.some(x => x.path === join(root, '.claude', n))) files.push({ name: relative(root, join(root, '.claude', n)), path: join(root, '.claude', n) });
  }
  return files;
}
/** @param {Array<{ name: string, path: string }>} files */
function permissionRuleWarns(files) {
  const out = /** @type {string[]} */ ([]);
  for (const { name, path } of files) {
    let raw; try { raw = readFileSync(path, 'utf8'); } catch { continue; }
    let j; try { j = JSON.parse(raw); } catch { out.push(`${name}: unreadable JSON, settings not checked`); continue; }
    const perms = j?.permissions, n = perms && typeof perms === 'object' ? ['allow', 'deny', 'ask'].reduce((a, k) => a + (Array.isArray(perms[k]) ? perms[k].length : 0), 0) : 0;
    if (n > 0) out.push(`${name}: ${n} permission rules (count only)`);
  }
  return out;
}
function pluginHookWarns(dir = join(cfg('paths.claude_config_dir') || join(homedir(), '.claude'), 'plugins')) {
  let j = null;
  try { j = JSON.parse(readFileSync(join(dir, 'installed_plugins.json'), 'utf8')); } catch {}
  const inst = Array.isArray(j?.plugins?.['luna-bank@luna-bank']) ? j.plugins['luna-bank@luna-bank'] : [];
  const e = inst.find(x => x.scope === 'user') || inst[0];
  if (!e?.installPath) return ['luna-bank plugin not installed: bank hooks do not run on claude (fix: bank setup)'];
  if (!existsSync(join(e.installPath, 'hooks', 'hooks.json'))) return [`luna-bank plugin copy has no hooks: ${e.installPath} (fix: bank setup)`];
  return [];
}
/** @param {string} dest @param {string} target */
function isDirectSymlink(dest, target) {
  try {
    const st = lstatSync(dest);
    if (!st.isSymbolicLink()) return false;
    const raw = resolve(dirname(dest), readlinkSync(dest));
    return realpathSync(dest) === realpathSync(target) &&
      realpathSync(dirname(raw)) === realpathSync(dirname(target)) &&
      basename(raw) === basename(target);
  } catch { return false; }
}
/** @param {string} home @param {string} root */
export function globalInstructionWarns(home = homedir(), root = FRAMEWORK_DIR) {
  const target = join(root, 'prompts', 'global', 'CLAUDE.md');
  if (!existsSync(target)) return [];
  const out = /** @type {string[]} */ ([]);
  for (const [label, dest, homeDir] of [
    ['~/.claude/CLAUDE.md', join(home, '.claude', 'CLAUDE.md'), ''],
    ['~/.gemini/GEMINI.md', join(home, '.gemini', 'GEMINI.md'), join(home, '.gemini')],
  ]) {
    if (homeDir && !existsSync(homeDir)) continue;
    let st = null;
    try { st = lstatSync(dest); } catch {}
    if (!st) out.push(`warn: ${label}: missing (fix: bank setup)`);
    else if (!isDirectSymlink(dest, target)) out.push(`warn: ${label}: not a direct symlink to ${target} (fix: bank setup)`);
  }
  return out;
}
function scopes(allScopes = false) {
  const projects = new Set();
  for (const k of [...layerDirs(), WORK_DIR]) for (const p of dirs(join(BANK, k)).filter(isProjectName)) projects.add(p);
  projects.delete('global');
  const cur = project();
  if (cur && !allScopes) for (const p of [...projects]) if (p !== cur) projects.delete(p);
  return { projects, skillScopes: ['global', ...projects] };
}
const guardsInScope = (sel = scopes().skillScopes) => readGuards(BANK).filter(g => sel.includes(g.scope));
/** @typedef {{ scope: string, rules: number, index: number, lines: number, skills: number, session: number }} CheckSizeRow */
/** @typedef {CheckSizeRow & { parts: { rules: number, index: number, skills: number } }} CheckSize */
/** @typedef {{ bad: string[], warn: string[], sizes: CheckSize[], shared: { glossary: number, protocol: number, globalRules: number, globalSkills: number }, limit: number }} CheckResult */

/** @param {boolean} [allScopes] @param {string} [only] `'global'` or one project name: bad/warn for that scope only; sizes/shared always cover every scope */
export function checkData(allScopes = false, only = '') {
  const bad = /** @type {string[]} */ ([]), warn = /** @type {string[]} */ ([]), sizes = /** @type {CheckSize[]} */ ([]), shared = /** @type {CheckResult['shared']} */ ({});
  if (!protocol()) bad.push('prompts/protocol/protocol.md: missing or empty');
  if (!glossary()) bad.push('prompts/protocol/glossary.md: missing or empty');
  bad.push(...checkProtocolRefs(load2(PROTOCOL)));
  bad.push(...checkRoleSections(ROLE_SECTIONS, FRAMEWORK_DIR));
  bad.push(...registryProblems(load2(join(FRAMEWORK_DIR, PSTACK_MODELS_REL)), FRAMEWORK_DIR));
  bad.push(...versionProblems(FRAMEWORK_DIR));
  const { projects, skillScopes } = scopes(allScopes);
  const selP = only === 'global' ? new Set() : only ? new Set([only]) : projects, selS = only ? ['global', ...selP] : skillScopes;
  const noteWarnChars = cfg('knowledge.note_warn_chars');
  for (const { dir: k, lint } of LAYERS.filter(l => l.lint)) for (const scope of ['global', ...selP]) for (const f of mds(join(BANK, k, scope)).filter(f => inRoot(join(BANK, k), join(BANK, k, scope, f)))) {
    const rel = join(k, scope, f), p = load(join(BANK, rel));
    if (!p) { bad.push(`${rel}: unreadable`); continue; }
    const { fm, body, raw } = p;
    bad.push(...(/** @type {(rel: string, fm: unknown, body: string) => string[]} */ (lint))(rel, fm, body));
    warn.push(...summaryWarns(rel, fm));
    if (k === 'knowledge' && !isOverview(f) && !isInvalid(fm) && raw.length > noteWarnChars) {
      warn.push(`warn: ${rel}: ${raw.length} chars, warn at ${noteWarnChars} (split into sub-subjects if multi-topic)`);
    }
  }
  bad.push(...lintSkills(BANK, selS));
  for (const g of guardsInScope(selS)) {
    const r = guardProblems(`guards/${g.scope}/${g.id}`, g.fm, g.body, g.hasCheck);
    bad.push(...r.bad); warn.push(...r.warn.map(w => `warn: ${w}`));
  }
  bad.push(...folderProblems(readGuards(BANK), guardFoldersWithoutDecl(BANK), selS));
  if (existsSync(guardsDir(BANK)) && isDeploySource()) bad.push(...guardDeployState(FRAMEWORK_DIR).filter(r => r.state !== 'same' && selS.includes(r.scope)).map(r => `guards/${r.scope}/${r.id}: bank copy ${r.state} (fix: bank setup)`));
  warn.push(...dispatcherAbsence(BANK, guardsInScope(selS), selP).map(w => `warn: ${w}`));
  const cd = cfg('paths.claude_config_dir') || join(homedir(), '.claude');
  warn.push(...permissionRuleWarns(hookFiles(cd, git('rev-parse', '--show-toplevel'))).map(w => `warn: ${w}`));
  warn.push(...pluginHookWarns(join(cd, 'plugins')).map(w => `warn: ${w}`));
  warn.push(...globalInstructionWarns());
  for (const p of selP) {
    for (const f of mds(join(BANK, 'work', p, 'log')).filter(f => !isStub(f))) {
      const pl = parse(load2(join(BANK, 'work', p, 'log', f)));
      warn.push(...lintLog(pl.body || '', `work/${p}/log/${f}`));
    }
    warn.push(...workDocsWarns(p));
  }
  const scan = (/** @type {string} */ rel, /** @type {string} */ text) => scanExempt(rel) || secretHits(text).forEach(({ line, name }) => bad.push(`${rel}:${line}: possible secret (${name}); remove or rotate`));
  for (const k of [...layerDirs(), WORK_DIR, DOCS_DIR]) for (const f of mdsDeep(join(BANK, k))) scan(join(k, f), load2(join(BANK, k, f)));
  for (const g of guardsInScope(selS)) {
    const rel = `guards/${g.scope}/${g.id}`, fx = join(g.dir, 'fixtures');
    if (existsSync(join(g.dir, 'check.mjs'))) scan(`${rel}/check.mjs`, load2(join(g.dir, 'check.mjs')));
    if (existsSync(fx)) for (const f of readdirSync(fx).filter(f => f.endsWith('.json')).sort()) scan(`${rel}/fixtures/${f}`, load2(join(fx, f)));
  }
  const ledF = join(BANK, LEDGER_REL);
  if (existsSync(ledF)) {
    const raw = readFileSync(ledF, 'utf8');
    for (const { line, problem } of parseLedgerLines(raw)) if (problem) bad.push(`${LEDGER_REL}:${line}: ${problem}`);
    secretHits(raw).forEach(({ line, name }) => bad.push(`${LEDGER_REL}:${line}: possible secret (${name}); remove or rotate`));
  }
  const pr = protocolOutput(), gl = glossaryOutput();
  shared.glossary = gl.length; shared.protocol = pr.length;
  const sliceMax = cfg('context.slice_max_chars'), warnPct = cfg('context.warn_percent');
  const sliceWarn = Math.floor(sliceMax * warnPct / 100);
  const rulesWarn = cfg('context.rules_warn_chars');
  const contextWarn = cfg('context.total_warn_chars');
  const bound = (/** @type {string} */ label, /** @type {string} */ o) => {
    if (o.length >= sliceMax) bad.push(`${label}: ${o.length} chars, limit ${sliceMax}`);
    else if (o.length >= sliceWarn) warn.push(`warn: ${label}: ${o.length} chars, warn at ${sliceWarn}`);
  };
  bound('context glossary', gl);
  bound('context protocol', pr);
  protocolParts().forEach((part, i) => {
    if (part.length >= PROTOCOL_PART_LIMIT) bad.push(`context protocol --part ${i + 1}: ${part.length} chars, limit ${PROTOCOL_PART_LIMIT}`);
  });
  const gn = ruleChars('global');
  shared.globalRules = gn;
  if (gn > rulesWarn) warn.push(`warn: rules/global: ${gn} chars, warn at ${rulesWarn}`);
  const gd = descChars('global');
  shared.globalSkills = gd;
  for (const p of ['', ...projects]) {
    const tag = p || 'global', selected = !only || tag === 'global' || only === tag;
    const pn = p ? ruleChars(p) : 0;
    if (selected && pn > rulesWarn) warn.push(`warn: rules/${p}: ${pn} chars, warn at ${rulesWarn}`);
    const r = rulesOutput(p), i = indexOutput(p), k = skillsOutput(p), out = { rules: r, skills: k };
    if (selected) for (const { context: name } of CONTEXT_LAYERS.filter(l => l.context !== 'index')) bound(`context ${name} (${tag})`, out[/** @type {keyof typeof out} */ (name)]);
    const off = offSet(BANK), parts = { rules: p && !off.has('rules') ? r.length : 0, index: 0, skills: off.has('skills') ? 0 : k.length };
    const session = shared.glossary + shared.protocol + gn + gd + parts.rules + parts.skills;
    if (selected && session > contextWarn) warn.push(`warn: context session (${tag}): session-start load ${session} chars, warn at ${contextWarn}`);
    sizes.push({ scope: tag, rules: r.length, index: i.length, lines: lines(i), skills: k.length, parts, session });
  }
  const settings = readSettings();
  warn.push(...skillsWarnings({ bank: BANK, scopes: selS, overrides: settings.skillOverrides, budget: settings.env.SLASH_COMMAND_TOOL_CHAR_BUDGET, plugins: enabledPluginRoots(settings) }).map(m => `warn: ${m}`));
  warn.push(...staleRefs([...selP]));
  return { bad, warn, sizes, shared, limit: contextWarn };
}
const DURABLE_DOC_TYPE = /-(proposal|report|spec|adr)\.[^/]+$/;
/** @param {string} p */
function workDocsWarns(p) {
  const root = join(BANK, 'work', p, 'docs');
  if (!existsSync(root)) return [];
  const ids = new Set([...items(p, { states: false }), ...doneItems(p, Infinity)].map(x => x.id));
  const dn = dirs(root);
  return [
    ...readdirSync(root).filter(f => !dn.includes(f)).sort().map(f => `warn: work/${p}/docs/${f}: loose file; move it into an item or session folder`),
    ...dn.filter(d => !ids.has(d) && !isSessionDir(d)).sort().map(d => `warn: work/${p}/docs/${d}/: folder names no backlog item or session`),
    ...filesDeep(root, { soft: true }).filter(f => DURABLE_DOC_TYPE.test(f)).sort().map(f => `warn: work/${p}/docs/${f}: durable type; a work doc type is plan|draft|eval|audit|decision (glossary \`Work doc\`)`),
  ];
}
const issueLines = (/** @type {string} */ l) => { const [head, ...rest] = l.split('\n'); return [head, ...rest.map(h => `  ${h}`)]; };
/** @type {Array<[string, RegExp]>} */
const WARN_GROUPS = [
  ['Guards', /^warn: guards\//],
  ['Log format', /^warn: work\/.*\/log\//],
  ['Summaries', /^warn: (knowledge|rules)\/[^:]*: summary \d+ chars/],
  ['Context size', /^warn: (context |rules\/)/],
  ['Skills', /^warn: skills/],
  ['Settings', /^warn: ~\//],
];
/** @param {string[]} warn */
function groupWarns(warn) {
  /** @type {Map<string, string[]>} */
  const by = new Map([...WARN_GROUPS.map(([n]) => /** @type {[string, string[]]} */ ([n, []])), ['Other', []]]);
  for (const m of warn) /** @type {string[]} */ (by.get(WARN_GROUPS.find(([, re]) => re.test(m))?.[0] ?? 'Other')).push(m);
  return [...by].filter(([, ms]) => ms.length);
}
/** @param {{ bad: string[], warn: string[], sizes: CheckSizeRow[], shared: { glossary: number, protocol: number } }} result */
export function formatCheck({ bad, warn, sizes, shared }) {
  const out = [bad.length || warn.length ? `bank check: ${bad.length} error, ${warn.length} warn` : 'bank check: ok'];
  if (!bad.length && !warn.length) out[0] = color('green', out[0]);
  else out[0] = color(bad.length ? 'red' : 'yellow', out[0]);
  if (bad.length) out.push('', color(['bold', 'red'], 'ERROR'), ...bad.flatMap(issueLines).map(l => color('red', l)));
  if (warn.length) {
    out.push('', color(['bold', 'yellow'], 'WARN'));
    for (const [name, ms] of groupWarns(warn)) out.push(color(['bold', 'cyan'], `[${name}] ${ms.length}`), ...ms.flatMap(issueLines));
  }
  const w = Math.max(5, ...sizes.map(s => s.scope.length));
  const contextWarn = cfg('context.total_warn_chars'), warnPct = cfg('context.warn_percent');
  const pct = (/** @type {CheckSizeRow} */ s) => Math.round(100 * s.session / contextWarn);
  const rowColor = (/** @type {CheckSizeRow} */ s) => (s.session > contextWarn ? 'red' : pct(s) >= warnPct ? 'yellow' : null);
  out.push('', color('bold', 'SIZE (chars)'), `  ${'scope'.padEnd(w)}  ${'rules'.padEnd(6)} ${'index'.padEnd(6)} ${'lines'.padEnd(6)} ${'skills'.padEnd(7)} session / limit`);
  for (const s of sizes) {
    const row = `  ${s.scope.padEnd(w)}  ${String(s.rules).padEnd(6)} ${String(s.index).padEnd(6)} ${String(s.lines).padEnd(6)} ${String(s.skills).padEnd(7)} ${s.session} / ${contextWarn}  (${pct(s)}%)${s.session > contextWarn ? ' !' : ''}`;
    out.push(rowColor(s) ? color(/** @type {string} */ (rowColor(s)), row) : row);
  }
  out.push(`  glossary ${shared.glossary}, protocol ${shared.protocol}`);
  return out.join('\n');
}
const printCheck = (/** @type {CheckResult} */ d) => { console.log(formatCheck(d)); return d.bad.length ? 1 : 0; };
export function check() {
  return printCheck(checkData());
}
export async function checkWithFixtures() {
  const d = checkData();
  for (const g of guardsInScope()) {
    const r = await runFixtures(g);
    if (!r.pass) d.bad.push(`guards/${g.scope}/${g.id}: fixtures failed: ${r.failed.join(', ')}`);
  }
  return printCheck(d);
}

/** @param {string[]} projects */
function staleRefs(projects) {
  const out = /** @type {string[]} */ ([]), cur = project(), root = git('rev-parse', '--show-toplevel');
  const seen = /** @type {Map<string, boolean>} */ (new Map()), ok = /** @type {Map<string, boolean>} */ (new Map());
  const exists = (/** @type {string} */ f) => { if (!seen.has(f)) seen.set(f, existsSync(f)); return seen.get(f); };
  const has = (/** @type {string | null} */ cwd, /** @type {string} */ h) => !!cwd && spawnSync('git', ['cat-file', '-e', `${h}^{commit}`], { cwd, stdio: 'ignore', timeout: gitMs() }).status === 0;
  const commit = (/** @type {string} */ h) => { if (!ok.has(h)) ok.set(h, has(root, h) || has(BANK, h)); return ok.get(h); };
  const LINE = /(?<![\w/.:@<>*$~-])(~?\/?(?:[\w.@-]+\/)*[\w@-][\w.@-]*\.[A-Za-z]\w*):(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)/g;
  const PATH = /(?<![\w/.:@<>*$~})-])(~\/|\/|(?:[\w.@-]+\/)+)[\w.@/-]*/g;
  const COMMIT = /\bcommits?\s+`?([0-9a-f]{7,40})\b/gi;
  for (const p of ['global', ...projects]) for (const f of mds(noteDir(p))) {
    const rel = noteRel(p, f), mine = p === cur;
    if (isInvalid(parse(load2(join(BANK, rel))).fm)) continue;
    let fence = false;
    load2(join(BANK, rel)).split('\n').forEach((l, i) => {
      if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
      if (fence || isInvalidFactLine(l)) return;
      const src = /^source:/.test(l) && i < 10;
      const factSrc = !src ? extractFactSource(l) : '';
      const srcSpan = src ? l : factSrc;
      const w = (/** @type {string} */ ref, /** @type {string} */ why) => out.push(`warn: ${rel}:${i + 1}: ${ref} (${why})`);
      for (const m of l.matchAll(LINE)) w(m[0], 'line ref; ref the file only');
      if (srcSpan) for (const m of srcSpan.matchAll(PATH)) {
        let t = m[0].replace(/[.,;:)\]'"`]+$/, '');
        if (!t || /^[<*{]/.test(srcSpan.slice(m.index + m[0].length)) || /^(knowledge|work|rules)\//.test(t)) continue;
        const abs = t.startsWith('/') || t.startsWith('~/');
        if (!abs && (!mine || !root || !(/\.[A-Za-z]\w*$/.test(t) || t.endsWith('/')))) continue;
        if (abs && !t.startsWith('~/') && (/^\/(private\/)?tmp\//.test(t) || !existsSync('/' + t.split('/')[1]))) continue;
        if (!abs && /^\.\.?\//.test(t)) continue;
        const full = t.startsWith('~/') ? join(homedir(), t.slice(2)) : abs ? t : join(root, t);
        if (!exists(full) && !exists(archivedLog(full))) w(t, 'missing path');
      }
      if (mine) for (const m of l.matchAll(COMMIT)) if (!commit(m[1])) w(m[1], 'unknown commit');
    });
  }
  return out;
}
