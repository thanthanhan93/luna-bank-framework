// Bank lint (`bank check`): frontmatter, links, size caps, secrets, log format. Used by: bin/cmd/check.mjs, bin/feature/setup.mjs, bin/feature/curate/commit.mjs (checkData)
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { BANK, inRoot, OUT_MAX } from '../infra/roots.mjs';
import { git, project } from '../infra/git.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { mds, mdsDeep, dirs, load2, load, lines } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { color } from '../infra/color.mjs';
import { sessionOf, logDate, archivedLog } from '../entity/log.mjs';
import { signalDir, sidSafe } from '../entity/guard-signal.mjs';
import { DATE_RE, today, isSessionDir } from '../infra/time.mjs';
import { protocol, protocolOutput, glossary, glossaryOutput, PROTOCOL, rulesOutput, worksOutput, indexOutput, skillsOutput, indexOver, INDEX_MAX, OUT_WARN, CONTEXT_WARN, RULES_WARN, SKILLS_DESC_WARN } from './context.mjs';
import { isStub } from '../entity/stub.mjs';
import { items, doneItems } from '../entity/backlog.mjs';
import { rulesOf } from '../entity/rule.mjs';
import { noteDir, noteRel, isInvalid, isInvalidFactLine, extractFactSource, isOverview } from '../entity/note.mjs';
import { lintSkills, skillsWarnings, readSkillOverrides, skillsDir, skillFile, fullDesc } from '../entity/skill.mjs';
import { readGuards, guardFoldersWithoutDecl } from '../entity/guard.mjs';
import { guardProblems, folderProblems } from '../entity/guard-lint.mjs';
import { eventsOf } from '../entity/guard-view.mjs';
import { runFixtures } from './guard-check.mjs';
import { LAYERS, CONTEXT_LAYERS, WORK_DIR, DOCS_DIR, layerDirs } from '../entity/layers.mjs';
import { offSet } from '../entity/context-switch.mjs';
import { SECRETS, scanExempt } from '../infra/secrets.mjs';
import { sliceMarkdownSections } from './curate/sections.mjs';
import { ROLE_SECTIONS } from './curate/role-prompt.mjs';
import { registryProblems, versionProblems, PSTACK_MODELS_REL } from '../entity/pstack-models.mjs';
import { parseLedgerLines, LEDGER_REL } from '../entity/ledger.mjs';
const ruleChars = scope => rulesOf(scope).reduce((a, [, x]) => a + x.body.trim().length, 0); // rule bodies as printed (after frontmatter)
const descChars = scope => dirs(skillsDir(scope)).reduce((a, n) => a + fullDesc(load2(skillFile(skillsDir(scope), n))).length, 0); // learned-skill descriptions a session of scope is shown

const FRAMEWORK_DIR = fileURLToPath(new URL('../..', import.meta.url));

// refs dir derived from the PROTOCOL URL (same protocol/ directory; both files sit in bin/)
const BANK_REF = fileURLToPath(new URL('../protocol/', PROTOCOL)).replace(/\/$/, '');
export const checkProtocolRefs = (rawProto, refDir = BANK_REF) => {
  const bad = [], named = new Set();
  for (const [, ref] of rawProto.matchAll(/\$\{BANK_REF\}\/([a-zA-Z0-9._-]+\.md)/g)) {
    named.add(ref);
    if (!existsSync(join(refDir, ref))) bad.push(`protocol/protocol.md: ref \${BANK_REF}/${ref} missing`);
  }
  // a ref no trigger names is never read
  for (const f of existsSync(refDir) ? readdirSync(refDir) : []) if (f.endsWith('.md') && f !== 'protocol.md' && f !== 'glossary.md' && !named.has(f)) bad.push(`protocol/${f}: not named in protocol.md; add a "Read \${BANK_REF}/${f}" trigger`);
  return bad;
};

// Validates that each heading in ROLE_SECTIONS exists in its referenced file at any heading level 1-6 outside code fences.
export function checkRoleSections(roleSections, frameworkDir = FRAMEWORK_DIR) {
  const bad = [];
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

// Per-log format lint (warn strings): Done/Failures/Lessons/Facts/Open lines in order, no markdown headings. body = text after frontmatter.
export const lintLog = (body, rel) => {
  const b = body.replace(/\n$/, '').split('\n'), w = [];
  const at = ['Done', 'Failures', 'Lessons', 'Facts', 'Open'].map(h => b.findIndex(l => new RegExp(`^(?:#+\\s+)?${h}:`).test(l)));
  if (at.some(i => i < 0) || at.some((i, k) => k && i < at[k - 1])) w.push(`warn: ${rel} headings: need Done:, Failures:, Lessons:, Facts:, Open: in order`);
  if (b.some(l => /^#+\s+(Done|Failures|Lessons|Facts|Open):?(\s|$)/.test(l))) w.push(`warn: ${rel} markdown heading: use plain 'Done:' lines`);
  return w;
};
// A closed session since the guard's `created` date with no signal file means the dispatcher never ran: with any guard declared it writes a heartbeat once per session on every moment (docs/spec/memory/guards.md "6. Read: list, show, absence").
const TOOL_MOMENTS = new Set(['before-tool', 'after-tool', 'subagent-start']); // a subagent starts through a tool call
function dispatcherAbsence(bank, guards, projects) {
  const out = [], names = d => { try { return readdirSync(d); } catch { return []; } };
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
        ...names(join(bank, 'work', p, 'guards')),
        ...names(join(bank, 'work', 'global', 'guards')),
      ];
      for (const f of mds(join(bank, 'work', p, 'log'))) {
        const text = load2(join(bank, 'work', p, 'log', f)), id = sessionOf(text);
        // A stub that counted no tool call is skipped only when the guard targets exclusively tool moments: a non-tool moment (e.g. prompt-submit) is still reached, and before the heartbeat only a targeted moment wrote a record.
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

// Claude Code settings files the bank knows: the claude home one plus the current repo's .claude/settings*.json (opencode hooks live in adapter files the bank installs).
function hookFiles(claudeHome, root) {
  const home = homedir(), files = [], f = join(claudeHome, 'settings.json');
  files.push({ name: f.startsWith(home + '/') ? `~/${f.slice(home.length + 1)}` : f, path: f });
  if (root) {
    let names = []; try { names = readdirSync(join(root, '.claude')).filter(n => /^settings.*\.json$/.test(n)).sort(); } catch {}
    for (const n of names) if (!files.some(x => x.path === join(root, '.claude', n))) files.push({ name: relative(root, join(root, '.claude', n)), path: join(root, '.claude', n) });
  }
  return files;
}
// Permission rule count per settings file (rule text is never printed). Foreign hooks are the user's own business and are not listed; files are never written.
function permissionRuleWarns(files) {
  const out = [];
  for (const { name, path } of files) {
    let raw; try { raw = readFileSync(path, 'utf8'); } catch { continue; }
    let j; try { j = JSON.parse(raw); } catch { out.push(`${name}: unreadable JSON, settings not checked`); continue; }
    const perms = j?.permissions, n = perms && typeof perms === 'object' ? ['allow', 'deny', 'ask'].reduce((a, k) => a + (Array.isArray(perms[k]) ? perms[k].length : 0), 0) : 0;
    if (n > 0) out.push(`${name}: ${n} permission rules (count only)`);
  }
  return out;
}
// Claude Code runs the bank's hooks through the luna-bank plugin (settings.json is never a source for them); a missing or broken install means its hooks, guards included, do not run there.
function pluginHookWarns(dir = join(cfg('paths.claude_config_dir') || join(homedir(), '.claude'), 'plugins')) {
  let j = null;
  try { j = JSON.parse(readFileSync(join(dir, 'installed_plugins.json'), 'utf8')); } catch {}
  const inst = Array.isArray(j?.plugins?.['luna-bank@luna-bank']) ? j.plugins['luna-bank@luna-bank'] : [];
  const e = inst.find(x => x.scope === 'user') || inst[0];
  if (!e?.installPath) return ['luna-bank plugin not installed: bank hooks do not run on claude (fix: bank setup)'];
  if (!existsSync(join(e.installPath, 'hooks', 'hooks.json'))) return [`luna-bank plugin copy has no hooks: ${e.installPath} (fix: bank setup)`];
  return [];
}
// Scope rule shared by the lint and the fixture rerun: global plus the current project; outside a git repo there is no project to pick, so all scopes. allScopes lifts the current-project filter (the UI needs a size row per project).
function scopes(allScopes = false) {
  const projects = new Set();
  for (const k of [...layerDirs(), WORK_DIR]) for (const p of dirs(join(BANK, k))) projects.add(p);
  projects.delete('global');
  const cur = project();
  if (cur && !allScopes) for (const p of [...projects]) if (p !== cur) projects.delete(p);
  return { projects, skillScopes: ['global', ...projects] };
}
const guardsInScope = () => { const { skillScopes } = scopes(); return readGuards(BANK).filter(g => skillScopes.includes(g.scope)); };
export function checkData(allScopes = false) {
  const bad = [], warn = [], sizes = [], shared = {};
  if (!protocol()) bad.push('protocol/protocol.md: missing or empty');
  if (!glossary()) bad.push('protocol/glossary.md: missing or empty');
  bad.push(...checkProtocolRefs(load2(PROTOCOL)));
  bad.push(...checkRoleSections(ROLE_SECTIONS, FRAMEWORK_DIR));
  bad.push(...registryProblems(load2(join(FRAMEWORK_DIR, PSTACK_MODELS_REL)), FRAMEWORK_DIR));
  bad.push(...versionProblems(FRAMEWORK_DIR));
  const { projects, skillScopes } = scopes(allScopes);
  const noteWarnChars = cfg('knowledge.note_warn_chars');
  for (const { dir: k, lint } of LAYERS.filter(l => l.lint)) for (const scope of ['global', ...projects]) for (const f of mds(join(BANK, k, scope)).filter(f => inRoot(join(BANK, k), join(BANK, k, scope, f)))) {
    const rel = join(k, scope, f), p = load(join(BANK, rel));
    if (!p) { bad.push(`${rel}: unreadable`); continue; }
    const { fm, body, raw } = p;
    bad.push(...lint(rel, fm, body));
    if (k === 'knowledge' && !isOverview(f) && !isInvalid(fm) && raw.length > noteWarnChars) {
      warn.push(`warn: ${rel}: ${raw.length} chars, warn at ${noteWarnChars} (split into sub-subjects if multi-topic)`);
    }
  }
  bad.push(...lintSkills(BANK, skillScopes));
  for (const g of guardsInScope()) { // same scope filter as skills: global plus the current project
    const r = guardProblems(`guards/${g.scope}/${g.id}`, g.fm, g.body, g.hasCheck);
    bad.push(...r.bad); warn.push(...r.warn.map(w => `warn: ${w}`));
  }
  bad.push(...folderProblems(readGuards(BANK), guardFoldersWithoutDecl(BANK), skillScopes));
  warn.push(...dispatcherAbsence(BANK, guardsInScope(), projects).map(w => `warn: ${w}`));
  const cd = cfg('paths.claude_config_dir') || join(homedir(), '.claude');
  warn.push(...permissionRuleWarns(hookFiles(cd, git('rev-parse', '--show-toplevel'))).map(w => `warn: ${w}`));
  warn.push(...pluginHookWarns(join(cd, 'plugins')).map(w => `warn: ${w}`));
  for (const p of projects) {
    for (const f of mds(join(BANK, 'work', p, 'log')).filter(f => !isStub(f))) { // warn-only format checks; archived (curated) logs are not listed
      const pl = parse(load2(join(BANK, 'work', p, 'log', f)));
      warn.push(...lintLog(pl.body || '', `work/${p}/log/${f}`));
    }
    warn.push(...workDocsWarns(p));
  }
  // Prints file:line and pattern name, never the match.
  const scan = (rel, text) => scanExempt(rel) || text.split('\n').forEach((l, i) => { for (const [name, re] of SECRETS) if (re.test(l)) bad.push(`${rel}:${i + 1}: possible secret (${name}); remove or rotate`); });
  for (const k of [...layerDirs(), WORK_DIR, DOCS_DIR]) for (const f of mdsDeep(join(BANK, k))) scan(join(k, f), load2(join(BANK, k, f)));
  for (const g of guardsInScope()) { // GUARD.md is covered above; check.mjs and fixtures are not markdown
    const rel = `guards/${g.scope}/${g.id}`, fx = join(g.dir, 'fixtures');
    if (existsSync(join(g.dir, 'check.mjs'))) scan(`${rel}/check.mjs`, load2(join(g.dir, 'check.mjs')));
    if (existsSync(fx)) for (const f of readdirSync(fx).filter(f => f.endsWith('.json')).sort()) scan(`${rel}/fixtures/${f}`, load2(join(fx, f)));
  }
  // Decision ledger: parsed locally (never readLedger: check is read-only and must not migrate or write;
  // parseLedgerLines is pure so check may call it). Secret scan stays on the raw lines.
  const ledF = join(BANK, LEDGER_REL);
  if (existsSync(ledF)) {
    const raw = readFileSync(ledF, 'utf8');
    for (const { line, problem } of parseLedgerLines(raw)) if (problem) bad.push(`${LEDGER_REL}:${line}: ${problem}`);
    raw.split('\n').forEach((l, i) => { for (const [name, re] of SECRETS) if (re.test(l)) bad.push(`${LEDGER_REL}:${i + 1}: possible secret (${name}); remove or rotate`); });
  }
  const pr = protocolOutput(), gl = glossaryOutput(); // scope-independent: checked once; CC hooks run `glossary` and `protocol`, opencode prints both too
  shared.glossary = gl.length; shared.protocol = pr.length;
  const bound = (label, o) => {
    if (o.length >= OUT_MAX) bad.push(`${label}: ${o.length} chars, limit ${OUT_MAX}`);
    else if (o.length >= OUT_WARN) warn.push(`warn: ${label}: ${o.length} chars, warn at ${OUT_WARN}`);
  };
  bound('context glossary', gl);
  bound('context protocol', pr);
  const gn = ruleChars('global');
  shared.globalRules = gn; // read from ~/.claude/rules/bank, outside the `rules` switch
  if (gn > RULES_WARN) warn.push(`warn: rules/global: ${gn} chars, warn at ${RULES_WARN}`); // once, not per scope
  const gd = descChars('global');
  shared.globalSkills = gd; // learned global skills are linked into the skills dir by skills-sync, outside the `skills` switch
  for (const p of ['', ...projects]) {
    const tag = p || 'global';
    const sd = gd + (p ? descChars(p) : 0);
    if (sd > SKILLS_DESC_WARN && (!p || gd <= SKILLS_DESC_WARN)) warn.push(`warn: skills (${tag}): learned descriptions total ${sd} chars, warn at ${SKILLS_DESC_WARN}`); // a global overflow is reported once, not per project
    const pn = p ? ruleChars(p) : 0;
    if (pn > RULES_WARN) warn.push(`warn: rules/${p}: ${pn} chars, warn at ${RULES_WARN}`);
    const r = rulesOutput(p), w = worksOutput(p), i = indexOutput(p), k = skillsOutput(p), out = { rules: r, index: i, skills: k }; // CC hooks run `glossary` + `protocol` + plain `rules` + `skills` + `index` + `works`; opencode runs the same with `rules --global`
    for (const { context: name } of CONTEXT_LAYERS) bound(`context ${name} (${tag})`, out[name]);
    bound(`context works (${tag})`, w);
    const off = offSet(BANK), parts = { rules: p && !off.has('rules') ? r.length : 0, index: off.has('index') ? 0 : i.length, skills: off.has('skills') ? 0 : k.length, works: off.has('works') ? 0 : w.length }; // printed project parts that `context off` left on; the global row has no project rules
    const session = shared.glossary + shared.protocol + gn + gd + parts.rules + parts.skills + parts.index + parts.works; // chars the next session receives
    if (session > CONTEXT_WARN) warn.push(`warn: context session (${tag}): session-start load ${session} chars, warn at ${CONTEXT_WARN}`);
    sizes.push({ scope: tag, rules: r.length, works: w.length, index: i.length, lines: lines(i), skills: k.length, parts, session });
    if (i && lines(i) > INDEX_MAX) bad.push(`context index (${tag}): over ${INDEX_MAX} lines`);
    if (indexOver(p)) warn.push(`warn: context index (${tag}): over the ${INDEX_MAX}-line cap (head and scope headers count), collapsed to one line per scope`);
  }
  warn.push(...skillsWarnings({ bank: BANK, scopes: skillScopes, overrides: readSkillOverrides() }).map(m => `warn: ${m}`));
  warn.push(...staleRefs([...projects]));
  return { bad, warn, sizes, shared };
}
// work/<p>/docs/ holds item folders (<backlog id>/, open or done) and session folders (<YYYY-MM-DD>-<slug>/); anything else warns.
function workDocsWarns(p) {
  const root = join(BANK, 'work', p, 'docs');
  if (!existsSync(root)) return [];
  const ids = new Set([...items(p, { states: false }), ...doneItems(p, Infinity)].map(x => x.id));
  const dn = dirs(root);
  return [
    ...readdirSync(root).filter(f => !dn.includes(f)).sort().map(f => `warn: work/${p}/docs/${f}: loose file; move it into an item or session folder`),
    ...dn.filter(d => !ids.has(d) && !isSessionDir(d)).sort().map(d => `warn: work/${p}/docs/${d}/: folder names no backlog item or session`),
  ];
}
// One issue per line, flush left so `^warn:` greps match; a "\n" inside a message starts its hint, indented below.
const issueLines = l => { const [head, ...rest] = l.split('\n'); return [head, ...rest.map(h => `  ${h}`)]; };
// WARN groups by message prefix, in display order; first match wins, "Other" catches the rest.
const WARN_GROUPS = [
  ['Guards', /^warn: guards\//],
  ['Log format', /^warn: work\/.*\/log\//],
  ['Context size', /^warn: (context |rules\/)/],
  ['Skills', /^warn: skills/],
  ['Settings', /^warn: ~\//],
];
function groupWarns(warn) {
  const by = new Map([...WARN_GROUPS.map(([n]) => [n, []]), ['Other', []]]);
  for (const m of warn) by.get(WARN_GROUPS.find(([, re]) => re.test(m))?.[0] ?? 'Other').push(m);
  return [...by].filter(([, ms]) => ms.length);
}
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
  const pct = s => Math.round(100 * s.session / CONTEXT_WARN);
  const rowColor = s => (s.session > CONTEXT_WARN ? 'red' : pct(s) >= 80 ? 'yellow' : null);
  out.push('', color('bold', 'SIZE (chars)'), `  ${'scope'.padEnd(w)}  ${'rules'.padEnd(6)} ${'index'.padEnd(6)} ${'lines'.padEnd(8)} ${'skills'.padEnd(7)} session / limit`);
  for (const s of sizes) {
    const row = `  ${s.scope.padEnd(w)}  ${String(s.rules).padEnd(6)} ${String(s.index).padEnd(6)} ${`${s.lines}/${INDEX_MAX}`.padEnd(8)} ${String(s.skills).padEnd(7)} ${s.session} / ${CONTEXT_WARN}  (${pct(s)}%)${s.session > CONTEXT_WARN ? ' !' : ''}`;
    out.push(rowColor(s) ? color(rowColor(s), row) : row);
  }
  out.push(`  works: ${sizes.map(s => `${s.scope} ${s.works}`).join(', ')}`, `  glossary ${shared.glossary}, protocol ${shared.protocol}`);
  return out.join('\n');
}
const printCheck = d => { console.log(formatCheck(d)); return d.bad.length ? 1 : 0; };
export function check() {
  return printCheck(checkData());
}
// `bank check` only: reruns each in-scope check.mjs guard's fixtures after the sync lint; checkData() stays sync and fixture-free for setup, serve and curate commit.
export async function checkWithFixtures() {
  const d = checkData();
  for (const g of guardsInScope()) {
    const r = await runFixtures(g);
    if (!r.pass) d.bad.push(`guards/${g.scope}/${g.id}: fixtures failed: ${r.failed.join(', ')}`);
  }
  return printCheck(d);
}

// Knowledge refs name files, never lines. Warn-only; relative paths and commits resolve only for notes of the current project; commits resolve in the code repo or the bank repo.
function staleRefs(projects) {
  const out = [], cur = project(), root = git('rev-parse', '--show-toplevel');
  const seen = new Map(), ok = new Map();
  const exists = f => { if (!seen.has(f)) seen.set(f, existsSync(f)); return seen.get(f); };
  const has = (cwd, h) => !!cwd && spawnSync('git', ['cat-file', '-e', `${h}^{commit}`], { cwd, stdio: 'ignore' }).status === 0;
  const commit = h => { if (!ok.has(h)) ok.set(h, has(root, h) || has(BANK, h)); return ok.get(h); };
  const LINE = /(?<![\w\/.:@<>*$~-])(~?\/?(?:[\w.@-]+\/)*[\w@-][\w.@-]*\.[A-Za-z]\w*):(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)/g;
  const PATH = /(?<![\w\/.:@<>*$~})-])(~\/|\/|(?:[\w.@-]+\/)+)[\w.@\/-]*/g;
  const COMMIT = /\bcommits?\s+`?([0-9a-f]{7,40})\b/gi;
  for (const p of ['global', ...projects]) for (const f of mds(noteDir(p))) {
    const rel = noteRel(p, f), mine = p === cur;
    // Invalidated notes left out of INDEX and search (protocol): stale refs inside are expected, not warned.
    if (isInvalid(parse(load2(join(BANK, rel))).fm)) continue;
    let fence = false;
    load2(join(BANK, rel)).split('\n').forEach((l, i) => {
      if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
      if (fence || isInvalidFactLine(l)) return;
      const src = /^source:/.test(l) && i < 10;
      const factSrc = !src ? extractFactSource(l) : '';
      const srcSpan = src ? l : factSrc;
      const w = (ref, why) => out.push(`warn: ${rel}:${i + 1}: ${ref} (${why})`);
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
