import { test } from 'node:test';
import { readJson } from './infra/util.mjs';
import { COMMANDS } from './registry.mjs';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mapPath = resolve(root, 'docs/map.md');
const mapText = () => readFileSync(mapPath, 'utf8');
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
const topLevel = new Set(tracked.map(f => f.split('/')[0]));

test('map.md: required headings in fixed order', () => {
  const required = ['## Start here by task', '## Mental model and main flows', '## Annotated directory tree', '## Entry points and external dependencies', '## Boundaries and conventions', '## Invariants and gotchas'];
  const lines = mapText().split('\n');
  let at = -1;
  for (const h of required) {
    const i = lines.indexOf(h);
    assert.ok(i >= 0, `docs/map.md: heading missing: ${h}`);
    assert.ok(i > at, `docs/map.md: heading out of order: ${h}`);
    at = i;
  }
});

test('map.md: repo paths at tracked top-level entries exist', () => {
  const tokens = [...mapText().matchAll(/`([^`]+)`/g)].map(m => m[1]);
  const paths = tokens.filter(t => {
    if (/\s/.test(t) || t.startsWith('bank:') || /[<$~*{}|]/.test(t) || t.startsWith('/')) return false;
    return topLevel.has(t.split('/')[0]);
  });
  assert.ok(paths.length > 10, 'expected repo paths in map.md');
  for (const p of paths) assert.ok(existsSync(resolve(root, p)), `path in map.md does not exist: ${p}`);
});

test('map.md: every backticked name() exists in bin/**/*.mjs (cmd, feature, entity, infra, source, entry) or adapters/opencode/*.js', () => {
  const files = [...walkFiles('bin', (_rel, name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs')).map(f => resolve(root, f)),
    ...readdirSync(resolve(root, 'adapters/opencode')).filter(f => f.endsWith('.js')).map(f => resolve(root, 'adapters/opencode', f))];
  const code = files.map(f => readFileSync(f, 'utf8')).join('\n');
  const fns = [...new Set([...mapText().matchAll(/`([A-Za-z_$][\w$]*)\(\)`/g)].map(m => m[1]))];
  assert.ok(fns.length > 5, 'expected function names in map.md');
  for (const fn of fns) {
    assert.ok(new RegExp(`(?:function\\s+${fn}\\b|\\b${fn}\\s*=)`).test(code), `function not found in code: ${fn}`);
  }
});

test('map.md: every bank.mjs command is listed', () => {
  const cmds = COMMANDS.map(c => c.name);
  assert.ok(cmds.length > 8, 'expected dispatched commands in bin/registry.mjs');
  const m = mapText().match(/\n## Entry points and external dependencies\n([\s\S]*?)(?=\n## |$)/);
  assert.ok(m, 'Entry points section not found');
  assert.ok(m[1].includes('`bin/registry.mjs`'), 'add bin/registry.mjs to docs/map.md Entry points');
  assert.ok(m[1].includes('`bin/cmd/`'), 'add bin/cmd/ to docs/map.md Entry points');
  for (const c of cmds) assert.ok(m[1].includes(`\`${c}\``), `add to docs/map.md under bin/bank.mjs: - \`${c}\`: <function and what it does>`);
});

test('map.md: every top-level repo dir is listed', () => {
  const dirs = new Set(tracked.filter(f => f.includes('/')).map(f => f.split('/')[0]));
  for (const d of dirs) {
    assert.ok(mapText().includes(`\`${d}/\``), `add to docs/map.md tree: - \`${d}/\`: <what it holds>`);
  }
});

test('map.md: every hook event is in the Mental model section', () => {
  const events = Object.keys(readJson(resolve(root, 'hooks/hooks.json')).hooks);
  const m = mapText().match(/\n## Mental model and main flows\n([\s\S]*?)(?=\n## |$)/);
  assert.ok(m, 'Mental model section not found');
  for (const e of events) assert.ok(m[1].includes(`\`${e}\``), `add \`${e}\` (backticked) to docs/map.md Mental model and main flows`);
});

// CODING_STANDARDS.md "Rules for new code", enforced below: layers are folders (bin/cmd, feature, entity, infra, source; layer = folder name, no hand-listed
// modules), imports point down only with no cycles, and one owner per invariant (a shared format/constant lives in exactly one module; everyone else imports it).
const ENTRY = ['bin/bank.mjs', 'bin/registry.mjs']; // [CLI entry, command registry]
const [, ENTRY_REGISTRY] = ENTRY;
const walkFiles = (dir, accept) => { // recursive walk of repo-relative dir -> repo-relative paths where accept(rel, name) is true
  const out = [];
  for (const e of readdirSync(resolve(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...walkFiles(rel, accept));
    else if (accept(rel, e.name)) out.push(rel);
  }
  return out;
};
const isDesignSource = path => path.endsWith('.mjs') && !path.endsWith('.test.mjs') && path.split('/').pop() !== 'testkit.mjs';
const designFiles = () => walkFiles('bin', isDesignSource); // non-test .mjs under bin/, recursive, repo-relative
const src = f => readFileSync(resolve(root, f), 'utf8');
const resolveSpec = (from, spec) => { // 'bin/cmd/x.mjs' + '../paths.mjs' -> 'bin/paths.mjs'
  const parts = from.split('/').slice(0, -1);
  for (const s of spec.split('/')) { if (s === '.') continue; if (s === '..') parts.pop(); else parts.push(s); }
  return parts.join('/');
};
const importSpecs = line => [...line.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"](\.[^'"]*)['"]/g)] // one source line -> [{spec, dynamic, require}] for relative specifiers
  .map(m => ({ spec: m[1], dynamic: /^import\s*\(/.test(m[0]), require: /^require\b/.test(m[0]) }));
const graphFrom = files => { // Map<path, text> -> Map<path, [{t, at, dynamic}]>: relative imports (static `from`, bare `import`, dynamic `import()`) to known files
  const g = new Map([...files.keys()].map(f => [f, []]));
  for (const [f, text] of files) for (const [i, line] of text.split('\n').entries())
    for (const { spec, dynamic, require } of importSpecs(line)) {
      if (require) continue;
      const t = resolveSpec(f, spec);
      if (g.has(t) && t !== f) g.get(f).push({ t, at: `${f}:${i + 1}`, dynamic });
    }
  return g;
};
const graphOf = () => graphFrom(new Map(designFiles().map(f => [f, src(f)])));

const findCycle = g => { // graphFrom result -> first cycle as a path array ([a, b, a]) or null
  const safe = new Set(), path = [], onPath = new Set();
  let cycle = null;
  const dfs = n => {
    if (safe.has(n) || cycle) return;
    path.push(n); onPath.add(n);
    for (const { t } of g.get(n)) {
      if (onPath.has(t)) { cycle = [...path.slice(path.indexOf(t)), t]; return; }
      dfs(t); if (cycle) return;
    }
    path.pop(); onPath.delete(n); safe.add(n);
  };
  for (const n of g.keys()) dfs(n);
  return cycle;
};

// One table of invariants (re: matches the invariant's defining source text, so a private copy is caught even renamed).
// owner = today's single owner file (entries without one have no single owner yet); target = the file that owns it after migration.
// structure[owners] (below) fails on every violation (FAIL_MODE); the strict test `design rules: one owner per invariant` stays for entries that still carry an `owner`.
const INVARIANTS = [
  { owner: 'bin/entity/log.mjs', target: 'bin/entity/log.mjs', invariant: 'log filename format <yyyy-mm-dd>-<hhmm>-<slug>', re: '\\\\d\\{4\\}-\\\\d\\{2\\}-\\\\d\\{2\\}' },
  { target: 'bin/entity/log.mjs', invariant: 'log filename format (\\d\\d form)', re: String.raw`\\d\{4\}-\\d\\d-\\d\\d-\\d\{4\}-` },
  { owner: 'bin/entity/stub.mjs', target: 'bin/entity/stub.mjs', invariant: 'stub filename format (-stub-<id>)', re: String.raw`LOG_NAME_HEAD \+ 'stub-'` },
  { owner: 'bin/infra/frontmatter.mjs', target: 'bin/infra/frontmatter.mjs', invariant: 'frontmatter parse (FM_RE)', re: '\\^---\\\\r\\?\\\\n' },
  { owner: 'bin/infra/secrets.mjs', target: 'bin/infra/secrets.mjs', invariant: 'secret scan regexes (SECRETS)', re: 'AKIA\\[0-9A-Z\\]\\{16\\}' },
  { owner: 'bin/infra/roots.mjs', target: 'bin/infra/roots.mjs', invariant: 'output budget constant (OUT_MAX)', re: 'OUT_MAX\\s*=' },
  { target: 'bin/entity/run.mjs', invariant: 'run id regex (RUN_RE)', re: String.raw`\^\\d\{8\}-\\d\{6\}-` },
  { target: 'bin/entity/run.mjs', invariant: 'units.json path in a run dir', re: String.raw`'units\.json'` },
  { target: 'bin/entity/cache.mjs', invariant: '.cache root builder (join(BANK, .cache))', re: String.raw`join\((BANK|bank), *'\.cache'` },
  { target: 'bin/entity/project.mjs', invariant: 'project-name regex', re: String.raw`\^\\w\[\\w\.-\]\*\$` },
  { target: 'bin/entity/stub.mjs', invariant: "stub marker literal '-stub-'", re: String.raw`'-stub-'` },
  { target: 'bin/entity/log.mjs', invariant: 'session: field parse', re: String.raw`\^session:` },
  { target: 'bin/entity/log.mjs', invariant: 'cwd: field parse', re: String.raw`\^cwd:` },
  // layer dir joins: base BANK/bank/b (or rp(bank)); skills go through the SKILLS_DIR constant (owned by bin/entity/skill.mjs)
  { owner: 'bin/entity/rule.mjs', target: 'bin/entity/rule.mjs', invariant: 'rules layer dir path join', re: String.raw`join\((BANK|bank|b), *[^)]*'rules'` },
  { owner: 'bin/entity/note.mjs', target: 'bin/entity/note.mjs', invariant: 'knowledge layer dir path join', re: String.raw`join\((BANK|bank|b), *[^)]*'knowledge'` },
  { owner: 'bin/entity/note.mjs', target: 'bin/entity/note.mjs', invariant: 'invalid_at filter (invalidated note)', re: String.raw`\bfm\??\.invalid_at` },
  { owner: 'bin/entity/note.mjs', target: 'bin/entity/note.mjs', invariant: 'knowledge/<p>/overview.md path', re: String.raw`join\(noteDir\(\w+\), 'overview\.md'\)|'knowledge'[^\n]*'overview\.md'` },
  { owner: 'bin/entity/backlog.mjs', target: 'bin/entity/backlog.mjs', invariant: 'backlog dir path join (work/<p>/backlog)', re: String.raw`join\(BANK, 'work', proj, 'backlog'\)` },
  { owner: 'bin/entity/backlog.mjs', target: 'bin/entity/backlog.mjs', invariant: 'backlog claim file path (<id>.claim)', re: String.raw`id \+ '\.claim'` },
  { owner: 'bin/entity/backlog.mjs', target: 'bin/entity/backlog.mjs', invariant: 'item id regex ([a-z0-9][a-z0-9-]*)', re: String.raw`\[a-z0-9\]\[a-z0-9-\]\*` },
  { owner: 'bin/entity/ledger.mjs', target: 'bin/entity/ledger.mjs', invariant: 'decision ledger path (curate/decisions.jsonl)', re: String.raw`'curate/decisions\.jsonl'` },
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: 'skills layer dir path join', re: String.raw`join\((BANK|bank|b|rp\(bank\)), *[^)]*('skills'|SKILLS_DIR)` },
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: "skills folder name constant ('skills')", re: String.raw`SKILLS_DIR\s*=\s*'skills'` },
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: 'skill description cap (SKILL_DESC_MAX)', re: String.raw`SKILL_DESC_MAX\s*=` },
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: 'system skills dir (~/.agents/skills)', re: String.raw`join\(HOME, '\.agents', 'skills'\)` },
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: 'framework skills dir (<ROOT>/agent-skills)', re: String.raw`join\(ROOT, 'agent-skills'\)` },
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: 'harness skills dir (skillsHome: .claude/skills)', re: String.raw`'\.claude', 'skills'` },
];

test('design rules: one owner per invariant', () => {
  const bad = [];
  for (const { owner, invariant, re } of INVARIANTS.filter(e => e.owner)) {
    const found = [];
    for (const f of designFiles()) for (const [i, line] of src(f).split('\n').entries())
      if (new RegExp(re).test(line)) found.push(`${f}:${i + 1}`);
    if (!(found.length === 1 && found[0].startsWith(`${owner}:`)))
      bad.push(`invariant '${invariant}' must live only in ${owner}, found in: ${found.join(', ') || 'nowhere (owner lost it)'}`);
  }
  assert.ok(!bad.length, `violates CODING_STANDARDS.md "Rules for new code" (one owner per invariant):\n${bad.join('\n')}`);
});

// Structure tests: docs/proposals/2026-10-31-code-architecture.md 5B. The layer of a file is its folder under bin/ (proposal 2A).
// `FAIL_MODE` lists the rules that fail by default; `NON_STRICT` lists the rules that only print their violations as a migration checklist, each with the step that closes it.
// Read the checklist: `node --test --test-reporter=spec bin/map.test.mjs` (the dot reporter hides `t.diagnostic`).
// `BANK_STRUCTURE_STRICT=1` (or a comma list of rule names) makes every structure rule fail with its violations in the assert message, visible under dot.
const LAYER_DIRS = ['cmd', 'feature', 'entity', 'infra', 'source'];
const layerOf = path => { // 'bin/<layer>/...' -> layer; entry files -> 'entry'; other non-test bin/ root sources -> 'unplaced' (flagged by structure[root]); anything else null
  const m = path.match(/^bin\/([^/]+)(\/|$)/);
  if (!m) return null;
  if (m[2] === '/') return LAYER_DIRS.includes(m[1]) ? m[1] : null;
  if (ENTRY.includes(path)) return 'entry';
  return isDesignSource(path) ? 'unplaced' : null;
};
const STRICT = new Set((process.env.BANK_STRUCTURE_STRICT || '').split(',').filter(Boolean));
const FAIL_MODE = new Set(['owners', 'imports', 'hotpath', 'hotpath-registry', 'cmd-thin', 'boundary', 'root', 'tools', 'layers', 'timeouts', 'envnames', 'adapter-defaults']);
const NON_STRICT = {}; // rules the tree cannot satisfy yet -> the migration step that closes each; empty since step 6
const isStrict = rule => STRICT.has('1') || STRICT.has(rule) || FAIL_MODE.has(rule);
const report = (t, rule, violations, strict = isStrict(rule)) => {
  if (!violations.length) return;
  const msg = `structure[${rule}]: ${violations.length} violation(s) - migration checklist\n${violations.join('\n')}`;
  if (strict) assert.fail(msg);
  t.diagnostic(msg);
};

test('infra move: time, secrets, util live in bin/infra/, no root-level copy', () => {
  for (const m of ['time', 'secrets', 'util']) {
    assert.ok(!existsSync(resolve(root, `bin/${m}.mjs`)), `bin/${m}.mjs must not exist: moved to bin/infra/${m}.mjs`);
    assert.ok(existsSync(resolve(root, `bin/infra/${m}.mjs`)), `bin/infra/${m}.mjs missing`);
  }
});

test('infra move: frontmatter lives in bin/infra/, no root-level copy', () => {
  assert.ok(!existsSync(resolve(root, 'bin/frontmatter.mjs')), 'bin/frontmatter.mjs must not exist: moved to bin/infra/frontmatter.mjs');
  assert.ok(existsSync(resolve(root, 'bin/infra/frontmatter.mjs')), 'bin/infra/frontmatter.mjs missing');
});

test('infra move: paths split into infra/{roots,git,fs}; skill constants live in bin/entity/skill.mjs; bin/paths.mjs is gone', async () => {
  for (const m of ['roots', 'git', 'fs']) assert.ok(existsSync(resolve(root, `bin/infra/${m}.mjs`)), `bin/infra/${m}.mjs missing`);
  assert.ok(!existsSync(resolve(root, 'bin/paths.mjs')), 'bin/paths.mjs must not exist: infra split into bin/infra/, skill constants in bin/entity/skill.mjs');
  const skill = Object.keys(await import('./entity/skill.mjs'));
  for (const k of ['SKILLS_DIR', 'SKILL_DESC_MAX', 'SYSTEM_SKILLS_DIR', 'FRAMEWORK_SKILLS_DIR']) assert.ok(skill.includes(k), `bin/entity/skill.mjs must export ${k}`);
});

test('guard authoring modules are deleted', () => {
  const gone = ['bin/feature/guard-add.mjs', 'bin/feature/guard-edit.mjs', 'bin/feature/guard-remove.mjs', 'bin/entity/guard-write.mjs', 'bin/entity/guard-removed.mjs'];
  for (const f of gone) assert.ok(!existsSync(resolve(root, f)), `${f} must not exist: guards are edited by hand, then bank check`);
});

test('graphFrom: static, dynamic and external specifiers', () => {
  const files = new Map([
    ['bin/a.mjs', "import { x } from './b.mjs';\nconst m = await import('./sub/c.mjs');\nimport fs from 'node:fs';\nimport '../outside.mjs';\n"],
    ['bin/b.mjs', 'export const x = 1;\n'],
    ['bin/sub/c.mjs', "import { x } from '../b.mjs';\n"],
  ]);
  const g = graphFrom(files);
  assert.deepEqual([...g.keys()], ['bin/a.mjs', 'bin/b.mjs', 'bin/sub/c.mjs']);
  assert.deepEqual(g.get('bin/a.mjs'), [
    { t: 'bin/b.mjs', at: 'bin/a.mjs:1', dynamic: false },
    { t: 'bin/sub/c.mjs', at: 'bin/a.mjs:2', dynamic: true },
  ]);
  assert.deepEqual(g.get('bin/b.mjs'), []);
  assert.deepEqual(g.get('bin/sub/c.mjs'), [{ t: 'bin/b.mjs', at: 'bin/sub/c.mjs:1', dynamic: false }]);
});

test('designFiles: recursive non-test sources under bin/', () => {
  const files = designFiles();
  assert.ok(files.length > 10, `expected >10 files, got ${files.length}`);
  assert.ok(files.includes('bin/bank.mjs'));
  assert.ok(files.some(p => p.startsWith('bin/cmd/')));
  assert.ok(files.every(p => p.endsWith('.mjs') && !p.endsWith('.test.mjs') && !p.endsWith('testkit.mjs')), 'walk returned a non-.mjs, test or testkit file');
});

test('layerOf: folder -> layer', () => {
  const table = [
    ['bin/cmd/x.mjs', 'cmd'], ['bin/feature/x.mjs', 'feature'], ['bin/entity/x.mjs', 'entity'],
    ['bin/infra/x.mjs', 'infra'], ['bin/source/x.mjs', 'source'],
    ['bin/bank.mjs', 'entry'], ['bin/registry.mjs', 'entry'],
    ['bin/x.mjs', 'unplaced'], ['bin/testkit.mjs', null], ['bin/x.test.mjs', null],
    ['adapters/pi/bank.ts', null], ['docs/map.md', null],
  ];
  for (const [p, layer] of table) assert.equal(layerOf(p), layer, p);
});

test('report: non-strict warns, strict throws, empty is silent', () => {
  const msgs = [], t = { diagnostic: m => msgs.push(m) };
  report(t, 'demo', [], true);
  assert.equal(msgs.length, 0);
  assert.doesNotThrow(() => report(t, 'demo', ['bin/a.mjs:1: bad'], false));
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /^structure\[demo\]: 1 violation\(s\) - migration checklist\nbin\/a\.mjs:1: bad$/);
  assert.throws(() => report(t, 'demo', ['bin/a.mjs:1: bad'], true), /structure\[demo\]: 1 violation\(s\)/);
});

// Rule 1: folder import direction (proposal 1C table). Deviations from the table, each deliberate:
// - `entry` (bank.mjs, registry.mjs) may import cmd, entry, infra (registry loads cmd; bank.mjs imports registry); nothing else imports an entry file.
// - `entity` may import entity and infra: the table's "down the entity list" order is guarded only by no-cycles.
// - `feature` may import feature (one use case calling another); the hot-path rule below keeps hot features from reaching cold ones.
// - `cmd` -> `infra` edges are the separate rule structure[cmd-thin] (fail mode); structure[imports] skips them.
// Files in layer 'unplaced' or null are skipped on both ends (structure[root] flags unplaced files).
const ALLOWED = { entry: ['cmd', 'entry', 'infra'], cmd: ['feature'], feature: ['feature', 'entity', 'infra', 'source'], entity: ['entity', 'infra'], infra: ['infra'], source: ['infra'] };
const importViolations = g => { // graphFrom result -> [{from, to, msg}] for every placed edge that goes against ALLOWED
  const bad = [];
  for (const [f, es] of g) {
    const from = layerOf(f);
    if (!from || from === 'unplaced') continue;
    for (const { t, at } of es) {
      const to = layerOf(t);
      if (!to || to === 'unplaced' || ALLOWED[from].includes(to)) continue;
      bad.push({ from, to, msg: `${at}: ${from} imports ${to} (${t}) - ${from} may import ${ALLOWED[from].join(', ')}; move the shared piece down a layer` });
    }
  }
  return bad;
};
const isCmdInfra = v => v.from === 'cmd' && v.to === 'infra';
const checkImports = g => { // strict part: cycles plus every layer violation except cmd -> infra
  const cycle = findCycle(g);
  return [...(cycle ? [`cycle ${cycle.join(' -> ')} - break it by moving the shared piece down a layer`] : []), ...importViolations(g).filter(v => !isCmdInfra(v)).map(v => v.msg)];
};
const checkCmdThin = g => importViolations(g).filter(isCmdInfra).map(v => v.msg.replace(/ - cmd may import .*$/, ' - cmd descriptors call one feature; move the infra use into it')); // cmd-thin part

test('structure[imports]: folder import direction', t => {
  report(t, 'imports', checkImports(graphOf()));
});

test('structure[cmd-thin]: cmd imports only feature', t => {
  report(t, 'cmd-thin', checkCmdThin(graphOf()));
});

test('checkImports: layer edges on synthetic graphs', () => {
  const run = files => checkImports(graphFrom(new Map(Object.entries(files))));
  // (a) entity -> feature is upward
  const a = run({ 'bin/entity/a.mjs': "import { b } from '../feature/b.mjs';\n", 'bin/feature/b.mjs': '' });
  assert.equal(a.length, 1);
  assert.match(a[0], /^bin\/entity\/a\.mjs:1: entity imports feature \(bin\/feature\/b\.mjs\) - /);
  // (b) cmd -> feature -> entity -> infra is the allowed chain
  assert.deepEqual(run({
    'bin/cmd/x.mjs': "import '../feature/y.mjs';\n",
    'bin/feature/y.mjs': "import '../entity/z.mjs';\n",
    'bin/entity/z.mjs': "import '../infra/w.mjs';\n",
    'bin/infra/w.mjs': '',
  }), []);
  // (c) feature -> feature is allowed, also across folders (the hot-path rule bounds it for hot features)
  assert.deepEqual(run({
    'bin/feature/c.mjs': "import './curate/a.mjs';\n",
    'bin/feature/curate/a.mjs': "import '../other/d.mjs';\n",
    'bin/feature/other/d.mjs': '',
  }), []);
  // (c2) feature -> cmd is upward; cmd -> entity skips a layer
  const c2 = run({ 'bin/feature/f.mjs': "import '../cmd/x.mjs';\n", 'bin/cmd/x.mjs': "import '../entity/e.mjs';\n", 'bin/entity/e.mjs': '' });
  assert.equal(c2.length, 2);
  assert.match(c2[0], /^bin\/feature\/f\.mjs:1: feature imports cmd \(bin\/cmd\/x\.mjs\) - /);
  assert.match(c2[1], /^bin\/cmd\/x\.mjs:1: cmd imports entity \(bin\/entity\/e\.mjs\) - /);
  // (d) entity may not import source (1C table: entity -> entity, infra)
  const d = run({ 'bin/entity/a.mjs': "import '../source/s.mjs';\n", 'bin/source/s.mjs': '' });
  assert.equal(d.length, 1);
  assert.match(d[0], /^bin\/entity\/a\.mjs:1: entity imports source \(bin\/source\/s\.mjs\) - /);
  // (e) edges to or from unplaced files are skipped
  assert.deepEqual(run({ 'bin/entity/a.mjs': "import '../paths.mjs';\n", 'bin/paths.mjs': "import './feature/f.mjs';\n", 'bin/feature/f.mjs': '' }), []);
  // (f) a cycle is a violation
  const f = run({ 'bin/infra/a.mjs': "import './b.mjs';\n", 'bin/infra/b.mjs': "import './a.mjs';\n" });
  assert.equal(f.length, 1);
  assert.match(f[0], /^cycle bin\/infra\/a\.mjs -> bin\/infra\/b\.mjs -> bin\/infra\/a\.mjs - /);
  // (g) entry -> cmd is allowed; nothing may import an entry file; entry may not import feature
  assert.deepEqual(run({ 'bin/registry.mjs': "import './cmd/a.mjs';\n", 'bin/cmd/a.mjs': '' }), []);
  const g = run({ 'bin/cmd/a.mjs': "import '../registry.mjs';\n", 'bin/registry.mjs': "import './feature/f.mjs';\n", 'bin/feature/f.mjs': '' });
  assert.equal(g.length, 2);
  assert.match(g[0], /cmd imports entry/);
  assert.match(g[1], /entry imports feature/);
  // (h) cmd -> infra is the separate cmd-thin rule, not an imports violation
  const h = graphFrom(new Map(Object.entries({ 'bin/cmd/a.mjs': "import '../infra/i.mjs';\n", 'bin/infra/i.mjs': '' })));
  assert.deepEqual(checkImports(h), []);
  assert.equal(checkCmdThin(h).length, 1);
  assert.match(checkCmdThin(h)[0], /^bin\/cmd\/a\.mjs:1: cmd imports infra \(bin\/infra\/i\.mjs\) - cmd descriptors call one feature/);
  assert.ok(FAIL_MODE.has('cmd-thin') && !('cmd-thin' in NON_STRICT), 'cmd-thin fails by default');
  assert.throws(() => report({ diagnostic() {} }, 'cmd-thin', checkCmdThin(h)), /structure\[cmd-thin\]: 1 violation\(s\)/);
  assert.throws(() => report({ diagnostic() {} }, 'imports', run({ 'bin/entity/a.mjs': "import '../feature/b.mjs';\n", 'bin/feature/b.mjs': '' }), true), /structure\[imports\]: 1 violation\(s\)/);
});

// Rule 1b: no source file in the bin/ root except the entry files (proposal 2A); testkit.mjs and tests are not design sources.
const checkRoot = files => files.filter(f => layerOf(f) === 'unplaced').map(f => `${f}: bin/ root holds only bank.mjs, registry.mjs, testkit.mjs and tests - move it into cmd, feature, entity, infra or source`);

test('structure[root]: no unplaced file in the bin/ root', t => {
  report(t, 'root', checkRoot(designFiles()));
});

test('checkRoot: unplaced root file is flagged on synthetic input', () => {
  const v = checkRoot(['bin/bank.mjs', 'bin/registry.mjs', 'bin/stray.mjs', 'bin/feature/f.mjs']);
  assert.equal(v.length, 1);
  assert.match(v[0], /^bin\/stray\.mjs: bin\/ root holds only /);
  assert.throws(() => report({ diagnostic() {} }, 'root', v, true), /structure\[root\]: 1 violation\(s\)/);
});

// Rule 2: invariants live in their target owner file (proposal 5B.2); any match outside the target is a violation .
const checkOwners = (table, files) => { // (INVARIANTS, Map<path, text>) -> 'file:line: <invariant> outside <target>' per matching line in a non-target file
  const bad = [];
  for (const { invariant, re, target } of table) {
    const rx = new RegExp(re);
    for (const [f, text] of files) if (f !== target)
      for (const [i, line] of text.split('\n').entries())
        if (rx.test(line)) bad.push(`${f}:${i + 1}: ${invariant} outside ${target}`);
  }
  return bad;
};

test('structure[owners]: invariants live in their target owner', t => {
  const files = new Map(designFiles().map(f => [f, src(f)]));
  for (const { invariant, re } of INVARIANTS)
    if (![...files.values()].some(text => text.split('\n').some(line => new RegExp(re).test(line))))
      assert.fail(`stale pattern: '${invariant}' (${re}) matches no real line; the checklist would silently shrink`);
  report(t, 'owners', checkOwners(INVARIANTS, files));
});

test('structure[owners]: the rule fails by default (FAIL_MODE) and throws on a synthetic violation', () => {
  assert.ok(FAIL_MODE.has('owners'), 'owners must be in FAIL_MODE: every entity owner is strict');
  const v = checkOwners([{ invariant: 'project-name regex', re: 'RX', target: 'bin/entity/project.mjs' }], new Map([['bin/a.mjs', 'x RX\n']]));
  assert.deepEqual(v, ['bin/a.mjs:1: project-name regex outside bin/entity/project.mjs']);
  assert.throws(() => report({ diagnostic() {} }, 'owners', v), /structure\[owners\]: 1 violation\(s\)/);
  assert.doesNotThrow(() => report({ diagnostic() {} }, 'owners', []));
});

test('checkOwners: copies outside the target file on synthetic input', () => {
  const table = [{ invariant: 'run id', re: String.raw`\^\\d\{8\}-`, target: 'bin/entity/run.mjs' }];
  // (a) copy in bin/x.mjs plus the owner in its target: only the copy is reported
  const a = checkOwners(table, new Map([
    ['bin/x.mjs', 'const a = 1;\nconst R = /^\\d{8}-/;\n'],
    ['bin/entity/run.mjs', 'export const RUN_RE = /^\\d{8}-/;\n'],
  ]));
  assert.equal(a.length, 1);
  assert.match(a[0], /^bin\/x\.mjs:2: /);
  // (b) the only match sits in the target: no violation
  assert.deepEqual(checkOwners(table, new Map([['bin/entity/run.mjs', 'export const RUN_RE = /^\\d{8}-/;\n'], ['bin/y.mjs', 'nothing\n']])), []);
  // (c) exact format: file:line: <invariant> outside <target>
  assert.deepEqual(checkOwners(table, new Map([['bin/z.mjs', 'a\nb\n/^\\d{8}-/\n']])), ['bin/z.mjs:3: run id outside bin/entity/run.mjs']);
});

// Rule 3: hot path (proposal 3B). Hot set is derived from hooks.json and the adapters, never hand-listed.
// Allowed layers inside a hot closure: entity, infra, source, and unplaced (listed once as a diagnostic, not a violation). `source/` is allowed for every hot module pending
// Open question 2 (proposal), and exit-0 of `context` is not tested here.
const hookTokens = hooksJson => { // parsed hooks.json -> word after `bank.mjs` in every command string
  const out = [];
  const walk = v => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (typeof v.command === 'string') { const m = v.command.match(/bank\.mjs"?\s+([\w-]+)/); if (m) out.push(m[1]); }
      Object.values(v).forEach(walk);
    }
  };
  walk(hooksJson);
  return out;
};
const hotSet = (hooksJson, adapterTexts, commandNames) => { // sorted command names named by hooks.json or quoted in an adapter
  const tokens = new Set(hookTokens(hooksJson));
  for (const text of adapterTexts) for (const m of text.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)) tokens.add(m[1] ?? m[2]);
  return commandNames.filter(n => tokens.has(n)).sort();
};
const commandMap = files => { // Map<path, text> -> Map<command name, descriptor path>, read from the registry entries `{name: '<n>', ..., load: () => import('./cmd/<x>.mjs')}`
  const out = new Map();
  for (const m of (files.get(ENTRY_REGISTRY) ?? '').matchAll(/\bname:\s*['"]([\w-]+)['"][\s\S]*?import\(\s*['"]\.\/(cmd\/[\w-]+\.mjs)['"]\s*\)/g)) out.set(m[1], `bin/${m[2]}`);
  return out;
};
const HOT_LAYERS = ['entity', 'infra', 'source', 'unplaced'];
// Q2 (decided): hot features import entity, infra and source (log-stub reads transcripts); a static import of any other feature is a violation.
const walkHot = (g, hot, commands) => { // -> { violations (closure), registry (registry static imports of any cmd), unplaced }
  const violations = [], registry = [], unplaced = new Set();
  for (const { t, at, dynamic } of g.get(ENTRY_REGISTRY) ?? []) // step 5: the registry loads every cmd by dynamic import, so a hot command never pulls a cold module through it
    if (!dynamic && layerOf(t) === 'cmd') registry.push(`${at}: registry statically imports cmd ${t} - load it with () => import('./cmd/<x>.mjs')`);
  for (const name of hot) {
    const d = commands.get(name);
    if (!d || !g.has(d)) continue;
    const seen = new Set([d]), queue = [];
    for (const { t } of g.get(d)) if (!seen.has(t)) { seen.add(t); queue.push([t, [d, t]]); } // direct imports: the cmd's feature, exempt
    while (queue.length) {
      const [n, chain] = queue.shift();
      for (const { t, at, dynamic } of g.get(n)) {
        if (dynamic || seen.has(t)) continue;
        seen.add(t);
        const layer = layerOf(t);
        if (layer === 'unplaced') unplaced.add(t);
        else if (!HOT_LAYERS.includes(layer)) {
          violations.push(`${at}: hot ${name} reaches ${layer} module ${t} (via ${[...chain, t].join(' -> ')})`);
          continue;
        }
        queue.push([t, [...chain, t]]);
      }
    }
  }
  return { violations, registry, unplaced: [...unplaced].sort() };
};
const checkHot = (g, hot, commands) => { const w = walkHot(g, hot, commands); return [...w.registry, ...w.violations]; };

const hooksPath = resolve(root, 'hooks/hooks.json');
const ADAPTERS = ['adapters/opencode/bank.js', 'adapters/pi/bank.ts'];

const parseParityTable = md => { // -> Map<cmd, { claude, opencode, pi }>
  const sec = md.match(/^## Parity\s*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m)?.[1] ?? '';
  const out = new Map();
  for (const line of sec.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map(s => s.trim());
    if (cells.length !== 4 || cells[0] === 'Command' || /^-+$/.test(cells[0])) continue;
    const cmd = cells[0].replace(/^`|`$/g, '').trim();
    if (!cmd) continue;
    out.set(cmd, { claude: cells[1], opencode: cells[2], pi: cells[3] });
  }
  return out;
};

const hookCommands = hooksJson => { // -> Set<normalized cmd>
  const out = new Set();
  const walk = v => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (typeof v.command === 'string') {
        for (const m of v.command.matchAll(/bank\.mjs"?\s+([^;&|\n]+)/g)) {
          const toks = m[1].trim().split(/\s+/).filter(t => !t.startsWith('-'));
          if (toks.length) out.add(toks.slice(0, 2).join(' '));
        }
      }
      Object.values(v).forEach(walk);
    }
  };
  walk(hooksJson);
  return out;
};

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const adapterCallsCommand = (text, cmd) => {
  if (!text || !cmd) return false;
  const parts = cmd.trim().split(/\s+/);
  if (parts.length === 1) {
    const re = new RegExp(`(?<!['"]backlog['"]\\s*,\\s*)['"]${escRe(parts[0])}['"]`);
    return re.test(text);
  }
  const adj = new RegExp(`['"]${escRe(parts[0])}['"]\\s*,\\s*['"]${escRe(parts[1])}['"]`);
  if (adj.test(text)) return true;
  if (parts[0] === 'context') {
    return new RegExp(`['"]context['"]`).test(text) && new RegExp(`['"]${escRe(parts[1])}['"]`).test(text);
  }
  return false;
};

const registeredCommands = () => new Set(
  readdirSync(resolve(root, 'bin/cmd'))
    .filter(f => f.endsWith('.mjs'))
    .map(f => f.slice(0, -4)),
);

const adapterCommands = (text, registered) => {
  const out = new Set();
  if (!text) return out;
  const re = /(?:bank\s*\([^)]*?,\s*|\[[^\]]*?,\s*)['"]([a-z][a-z0-9-]*)['"](?:\s*,\s*['"]([a-z][a-z0-9-]*)['"])?/g;
  for (const m of text.matchAll(re)) {
    const [, cmd, sub] = m;
    if (!registered.has(cmd)) continue;
    if ((cmd === 'audit' || cmd === 'backlog' || cmd === 'context' || cmd === 'guard') && sub) out.add(`${cmd} ${sub}`);
    else if (cmd !== 'context') out.add(cmd);
  }
  return out;
};

const checkParity = (md, hooksJson, adapterMap) => {
  const table = parseParityTable(md);
  const errors = [];
  const hCmds = hookCommands(hooksJson);
  for (const cmd of hCmds) {
    if (!table.has(cmd)) errors.push(`missing row in ## Parity for hooks.json command: ${cmd}`);
  }
  const registered = registeredCommands();
  for (const [cli, text] of Object.entries(adapterMap)) {
    for (const cmd of adapterCommands(text, registered)) {
      if (!table.has(cmd)) errors.push(`missing row in ## Parity for ${cli} command: ${cmd}`);
    }
  }
  for (const [cmd, row] of table) {
    for (const cli of ['claude', 'opencode', 'pi']) {
      const val = row[cli] ?? '';
      const m = val.match(/^(done|gap|n\/a):\s*(.*)$/);
      if (!m) { errors.push(`${cmd} (${cli}): invalid cell "${val}" (must start with done:, gap:, or n/a:)`); continue; }
      if ((m[1] === 'gap' || m[1] === 'n/a') && !m[2].trim()) errors.push(`${cmd} (${cli}): empty reason after ${m[1]}:`);
      const isDone = m[1] === 'done';
      const wired = cli === 'claude' ? hCmds.has(cmd) : adapterCallsCommand(adapterMap[cli] ?? '', cmd);
      if (wired && !isDone) errors.push(`${cmd} (${cli}): CLI calls command but cell is "${val}"`);
      if (isDone && !wired) errors.push(`${cmd} (${cli}): cell is "${val}" but CLI does not call command`);
    }
  }
  return errors;
};

test('structure[parity]: hooks.json and adapters match docs/spec/memory/adapters.md ## Parity', t => {
  const md = src('docs/spec/memory/adapters.md');
  const hooks = readJson(hooksPath);
  const adapterMap = {
    opencode: src('adapters/opencode/bank.js'),
    pi: src('adapters/pi/bank.ts'),
  };
  report(t, 'parity', checkParity(md, hooks, adapterMap), true);
});

test('structure[parity]: parser and matcher handle negative cases and edge inputs', () => {
  const baseMd = '## Parity\n| Command | Claude Code | opencode | pi |\n|---|---|---|---|\n| `sync` | done: SessionEnd | gap: no sync | n/a: none |\n';
  const baseHooks = { hooks: { SessionEnd: [{ hooks: [{ command: 'node bank.mjs sync --bg' }] }] } };
  assert.deepEqual(checkParity(baseMd, baseHooks, { opencode: '', pi: '' }), []);
  // empty reason
  const emptyReasonMd = baseMd.replace('gap: no sync', 'gap:   ');
  assert.ok(checkParity(emptyReasonMd, baseHooks, { opencode: '', pi: '' }).some(e => e.includes('empty reason')));
  // inverse missing wiring (done: without call)
  assert.ok(checkParity(baseMd, { hooks: {} }, { opencode: '', pi: '' }).some(e => e.includes('does not call command')));
  // adapter-only command absent from ## Parity table must fail
  assert.ok(
    checkParity(baseMd, baseHooks, { opencode: "spawn('node', [S, 'log-stub', 'prompt'])", pi: '' }).some(e => e.includes('log-stub')),
  );
  // arbitrary quoted string in adapter is not treated as an invocation
  assert.deepEqual(
    checkParity(baseMd, baseHooks, { opencode: 'const s = "log-stub";', pi: '' }),
    [],
  );
  // distinct backlog sync vs sync
  assert.equal(adapterCallsCommand("spawn('node', [S, 'backlog', 'sync', '--bg'])", 'sync'), false);
  assert.equal(adapterCallsCommand("spawn('node', [S, 'backlog', 'sync', '--bg'])", 'backlog sync'), true);
  // empty strings, quotes, newlines, unicode
  assert.equal(adapterCallsCommand('', ''), false);
  assert.equal(adapterCallsCommand('const s = "sync"; // ✓\n', 'sync'), true);
  assert.deepEqual(parseParityTable(''), new Map());
});

test('structure[hotpath]: hot set derived, hot closure reaches only entity, infra and source', t => {
  const names = COMMANDS.map(c => c.name);
  const hooks = readJson(hooksPath);
  const hot = hotSet(hooks, ADAPTERS.map(src), names);
  assert.ok(hot.length, 'hot set is empty: hooks.json/adapters name no known command');
  for (const tok of hookTokens(hooks)) assert.ok(names.includes(tok), `hooks.json names '${tok}', which is not in COMMANDS (renamed or dropped?)`);
  t.diagnostic(`structure[hotpath]: hot set = ${hot.join(', ')}`);
  const files = new Map(designFiles().map(f => [f, src(f)]));
  const g = graphFrom(files), commands = commandMap(files);
  const { violations, registry, unplaced } = walkHot(g, hot, commands);
  if (unplaced.length) t.diagnostic(`structure[hotpath]: unplaced modules in hot closure: ${unplaced.join(', ')}`);
  report(t, 'hotpath', violations);
  report(t, 'hotpath-registry', registry);
});

test('hooks.json: SessionStart runs curate-bg --quiet last in the startup|resume|clear|compact|fork group', () => {
  const hooks = readJson(hooksPath).hooks.SessionStart;
  const hits = hooks.flatMap(g => g.hooks.map((h, i) => ({ g, h, i }))).filter(({ h }) => h.command.includes('curate-bg --quiet'));
  assert.equal(hits.length, 1, 'exactly one SessionStart command runs curate-bg --quiet');
  const { g, h, i } = hits[0];
  assert.equal(g.matcher, 'startup|resume|clear|compact|fork');
  assert.equal(i, g.hooks.length - 1, 'curate-bg --quiet is the last entry of its group');
  assert.ok(h.command.endsWith('|| true'), 'curate-bg --quiet command ends with || true');
});

test('hotSet: hooks.json commands and quoted adapter literals only', () => {
  const hooks = { hooks: { Stop: [{ hooks: [
    { type: 'command', command: 'node "${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/bin/bank.mjs" context-guard' },
    { type: 'command', command: 'node "$X/bin/bank.mjs" context rules' },
  ] }] } };
  assert.deepEqual(hookTokens(hooks), ['context-guard', 'context']);
  const adapter = "// run setup first\nspawn('node', [SCRIPT, 'sync', '--bg']);\nconst x = \"log-stub\";\n";
  assert.deepEqual(hotSet(hooks, [adapter], ['context', 'context-guard', 'log-stub', 'setup', 'sync', 'ui']), ['context', 'context-guard', 'log-stub', 'sync']);
});

test('commandMap: name -> descriptor path from the registry entries', () => {
  const reg = "export const COMMANDS = [\n  { name: 'a-b', help: ['a-b x'], load: () => import('./cmd/a.mjs') },\n  {\n    name: 'c',\n    help: ['c', 'c y'],\n    load: () => import('./cmd/c-d.mjs'),\n  },\n];\n";
  assert.deepEqual([...commandMap(new Map([['bin/registry.mjs', reg], ['bin/cmd/zz.mjs', "name: 'zz'"]]))], [['a-b', 'bin/cmd/a.mjs'], ['c', 'bin/cmd/c-d.mjs']]);
  assert.deepEqual([...commandMap(new Map())], []);
});

test('structure[hotpath-registry]: the rule fails by default (FAIL_MODE) and throws on a registry with a static cmd import', () => {
  assert.ok(FAIL_MODE.has('hotpath-registry'), 'hotpath-registry must be in FAIL_MODE');
  assert.ok(!('hotpath-registry' in NON_STRICT), 'hotpath-registry must not be listed as NON_STRICT');
  const files = new Map(Object.entries({ 'bin/registry.mjs': "import hCmd from './cmd/h.mjs';\nexport const COMMANDS = [{ name: 'h', help: ['h'], load: () => import('./cmd/h.mjs') }];\n", 'bin/cmd/h.mjs': '' }));
  const { registry } = walkHot(graphFrom(files), ['h'], commandMap(files));
  assert.deepEqual(registry, ["bin/registry.mjs:1: registry statically imports cmd bin/cmd/h.mjs - load it with () => import('./cmd/<x>.mjs')"]);
  assert.throws(() => report({ diagnostic() {} }, 'hotpath-registry', registry), /structure\[hotpath-registry\]: 1 violation\(s\)/);
});

test('registry.mjs imports no bin/cmd module statically, and its own import graph holds no static edge at all', () => {
  const g = graphOf();
  assert.ok(g.get(ENTRY_REGISTRY).length >= COMMANDS.length, 'registry must hold one dynamic import per command');
  assert.deepEqual(g.get(ENTRY_REGISTRY).filter(e => !e.dynamic), []);
  assert.deepEqual(g.get(ENTRY_REGISTRY).map(e => e.t).sort(), tracked.filter(f => f.startsWith('bin/cmd/') && isDesignSource(f)).sort(), 'one dynamic import per bin/cmd file');
});

test('checkHot: registry static imports and hot closure on synthetic graphs', () => {
  const commands = new Map([['h', 'bin/cmd/h.mjs'], ['c', 'bin/cmd/c.mjs']]);
  const run = files => checkHot(graphFrom(new Map(Object.entries(files))), ['h'], commands);
  // (a) registry: a static import of any cmd (hot or cold) is flagged, dynamic ones are not
  const a = run({ 'bin/registry.mjs': "import h from './cmd/h.mjs';\nimport c from './cmd/c.mjs';\n", 'bin/cmd/h.mjs': '', 'bin/cmd/c.mjs': '' });
  assert.deepEqual(a, ["bin/registry.mjs:1: registry statically imports cmd bin/cmd/h.mjs - load it with () => import('./cmd/<x>.mjs')", "bin/registry.mjs:2: registry statically imports cmd bin/cmd/c.mjs - load it with () => import('./cmd/<x>.mjs')"]);
  assert.deepEqual(run({ 'bin/registry.mjs': "const h = await import('./cmd/h.mjs');\nconst c = () => import('./cmd/c.mjs');\n", 'bin/cmd/h.mjs': '', 'bin/cmd/c.mjs': '' }), []);
  // (b) hot -> feature -> second feature is flagged
  const b = run({
    'bin/cmd/h.mjs': "import '../feature/f.mjs';\n",
    'bin/feature/f.mjs': "import './g.mjs';\n",
    'bin/feature/g.mjs': '',
  });
  assert.deepEqual(b, ['bin/feature/f.mjs:1: hot h reaches feature module bin/feature/g.mjs (via bin/cmd/h.mjs -> bin/feature/f.mjs -> bin/feature/g.mjs)']);
  // (c) hot -> feature -> entity -> infra is allowed
  assert.deepEqual(run({
    'bin/cmd/h.mjs': "import '../feature/f.mjs';\n",
    'bin/feature/f.mjs': "import '../entity/e.mjs';\n",
    'bin/entity/e.mjs': "import '../infra/i.mjs';\n",
    'bin/infra/i.mjs': '',
  }), []);
  // (d) a dynamic import inside the closure is not followed
  assert.deepEqual(run({ 'bin/cmd/h.mjs': "import '../feature/f.mjs';\n", 'bin/feature/f.mjs': "await import('./g.mjs');\n", 'bin/feature/g.mjs': '' }), []);
  // (e) unplaced modules are collected, not violations
  const w = walkHot(graphFrom(new Map(Object.entries({ 'bin/cmd/h.mjs': "import '../feature/f.mjs';\n", 'bin/feature/f.mjs': "import '../paths.mjs';\n", 'bin/paths.mjs': '' }))), ['h'], commands);
  assert.deepEqual(w, { violations: [], registry: [], unplaced: ['bin/paths.mjs'] });
  // (f) hot feature may import source (Q2)
  assert.deepEqual(run({ 'bin/cmd/h.mjs': "import '../feature/f.mjs';\n", 'bin/feature/f.mjs': "import '../source/s.mjs';\n", 'bin/source/s.mjs': '' }), []);
});

// Rule 4: no hand-written layer-name array outside LAYERS (proposal 4B). Array literals only; `join(...)` path arguments are covered by structure[owners].
// Single-line array literals only: nested pairs and `serve.html` tabs are not seen, so they stay a review item.
const checkLayerArrays = (files, exempt = 'bin/entity/layers.mjs') => { // Map<path, text> -> 'file:line: layer-name array (<names>) - review: ...' per single-line array holding >=2 distinct layer names
  const bad = [];
  for (const [f, text] of files) {
    if (f === exempt) continue;
    for (const [i, line] of text.split('\n').entries())
      for (const [arr] of line.matchAll(/\[[^\[\]]*\]/g)) {
        const names = new Set([...arr.matchAll(/(['"])(rules|knowledge|skills)(?:\/[^'"]*)?\1|`\$\{SKILLS_DIR\}[^`]*`|\bSKILLS_DIR\b/g)].map(m => m[2] ?? 'skills'));
        if (names.size >= 2) bad.push(`${f}:${i + 1}: layer-name array (${[...names].join(', ')}) - review: use LAYERS from entity/layers.mjs`);
      }
  }
  return bad;
};

test('structure[layers]: no hand-written layer-name array outside LAYERS', t => {
  report(t, 'layers', checkLayerArrays(new Map(designFiles().map(f => [f, src(f)]))));
});

test('checkLayerArrays: layer-name arrays on synthetic input', () => {
  const run = (text, path = 'bin/x.mjs') => checkLayerArrays(new Map([[path, text]]));
  // (a) two names: exact file:line and names
  assert.deepEqual(run("const a = 1;\nconst L = ['rules', 'knowledge'];\n"), ['bin/x.mjs:2: layer-name array (rules, knowledge) - review: use LAYERS from entity/layers.mjs']);
  // (b) SKILLS_DIR counts as skills
  assert.deepEqual(run("const L = ['rules', SKILLS_DIR];\n"), ['bin/x.mjs:1: layer-name array (rules, skills) - review: use LAYERS from entity/layers.mjs']);
  // (c) one name, or one repeated name, is not flagged
  assert.deepEqual(run("const L = ['rules'];\nconst M = ['rules', 'rules'];\n"), []);
  // (d) join arguments are not arrays
  assert.deepEqual(run("const p = join(BANK, 'rules', 'x');\nconst q = join(BANK, 'rules', 'knowledge');\n"), []);
  // (e) the exempt owner is skipped
  assert.deepEqual(run("export const L = ['rules', 'knowledge', 'skills'];\n", 'bin/entity/layers.mjs'), []);
  // (f) double quotes
  assert.equal(run('const L = ["skills", "knowledge"];\n').length, 1);
  // (g) bin/setup.mjs shape: quoted name with /suffix and a `${SKILLS_DIR}...` template count as layer names
  assert.deepEqual(run("for (const d of ['rules/global', 'knowledge/global', `${SKILLS_DIR}/global`, 'work']) mkdir(d);\n"),
    ['bin/x.mjs:1: layer-name array (rules, knowledge, skills) - review: use LAYERS from entity/layers.mjs']);
  // (h) a single suffixed name is not flagged
  assert.deepEqual(run("const L = ['rules/global'];\n"), []);
});

// Rule 6: no numeric timeout literal outside cfg() / process.env (CODING_STANDARDS.md: an environment assumption is a key in config/defaults.json, read through cfg).
// Line-based: a non-comment line with `timeout...: N` or `timeout... = N` is a violation unless it calls cfg( or reads process.env.
const checkTimeoutLiterals = files => { // Map<path, text> -> 'file:line: timeout literal - use cfg (bin/infra/config.mjs)' per violating line
  const bad = [];
  for (const [f, text] of files)
    for (const [i, line] of text.split('\n').entries()) {
      if (/^\s*\/\//.test(line)) continue;
      const literal = /\btimeout\w*\s*[:=]\s*[0-9_]+/i.test(line) || /setTimeout\(\w+,\s*[0-9_]+\)|Atomics\.wait\(.*,\s*[0-9_]+\)|sleep\(Math\.min\((?:\w+,\s*[0-9_]+|[0-9_]+,\s*\w+)\)/.test(line);
      if (literal && !/cfg\(|process\.env/.test(line)) bad.push(`${f}:${i + 1}: timeout literal - use cfg (bin/infra/config.mjs)`);
    }
  return bad;
};

test('structure[timeouts]: no numeric timeout literal in bin/ and adapters/ sources', t => {
  const adapterFiles = walkFiles('adapters', (_rel, name) => /\.(js|mjs|ts)$/.test(name) && !/\.test\.(js|mjs|ts)$/.test(name));
  report(t, 'timeouts', checkTimeoutLiterals(new Map([...designFiles(), ...adapterFiles].map(f => [f, src(f)]))));
});

test('structure[timeouts]: the rule fails by default (FAIL_MODE)', () => {
  assert.ok(FAIL_MODE.has('timeouts'), 'timeouts must be in FAIL_MODE');
});

test('checkTimeoutLiterals: timeout literals on synthetic input', () => {
  const run = text => checkTimeoutLiterals(new Map([['bin/x.mjs', text]]));
  // (a) object property literal: exact file:line
  assert.deepEqual(run('const a = 1;\nconst o = { timeout: 5000 };\n'), ['bin/x.mjs:2: timeout literal - use cfg (bin/infra/config.mjs)']);
  // (b) cfg( call and process.env fallback are not flagged
  assert.deepEqual(run("const o = { timeout: cfg('timeouts.git_ms') };\nconst p = { timeout: Number(process.env.X) || 5000 };\n"), []);
  // (c) SQL PRAGMA, a variable wait and a comment line are not flagged
  assert.deepEqual(run("db.exec('PRAGMA busy_timeout=5000');\nawait new Promise(r => setTimeout(r, ms));\n// timeout: 5000\n"), []);
  // (c2) literal waits: setTimeout, sleep(Math.min(..)) and Atomics.wait; a cfg() wait is not flagged
  const lit = 'bin/x.mjs:1: timeout literal - use cfg (bin/infra/config.mjs)';
  assert.deepEqual(run('await new Promise(r => setTimeout(r, 50));\n'), [lit]);
  assert.deepEqual(run('await sleep(Math.min(pollMs, 25));\n'), [lit]);
  assert.deepEqual(run('Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);\n'), [lit]);
  assert.deepEqual(run("await new Promise(r => setTimeout(r, cfg('timeouts.bg_settle_ms')));\nawait sleep(Math.min(pollMs, Math.max(0, end - Date.now())));\n"), []);
  // (d) default parameter
  assert.deepEqual(run('function f(timeout = 2000) {}\n'), ['bin/x.mjs:1: timeout literal - use cfg (bin/infra/config.mjs)']);
  // (e) SCREAMING constant
  assert.deepEqual(run('const TIMEOUT_MS = 5000;\n'), ['bin/x.mjs:1: timeout literal - use cfg (bin/infra/config.mjs)']);
  // (f) camelCase variable
  assert.deepEqual(run('let timeoutMs = 60000;\n'), ['bin/x.mjs:1: timeout literal - use cfg (bin/infra/config.mjs)']);
});

// Rule 5: process boundary (CODING_STANDARDS.md): adapters and hooks spawn bin/bank.mjs as a CLI, they never import bin/.
// Only import statements count; strings that name bin/bank.mjs (spawn path, new URL(...), join(ROOT, 'bin', ...)) are not imports.
const checkBoundary = files => { // Map<path, text> -> 'file:line: imports <spec> - ...' per import whose relative specifier resolves under bin/
  const bad = [];
  for (const [f, text] of files)
    for (const [i, line] of text.split('\n').entries())
      for (const { spec } of importSpecs(line))
        if (resolveSpec(f, spec).startsWith('bin/'))
          bad.push(`${f}:${i + 1}: imports ${spec} - adapters and hooks spawn bin/bank.mjs, they never import bin/`);
  return bad;
};

// Test files are skipped: adapter tests legitimately import ../../bin/testkit.mjs.
// hooks/ holds only hooks.json today (no imports), so the scan covers adapters/ in practice.
const boundaryFiles = () => new Map(['adapters', 'hooks'].filter(dir => existsSync(resolve(root, dir)))
  .flatMap(dir => walkFiles(dir, (_rel, name) => /\.(js|mjs|ts)$/.test(name) && !/\.test\.(js|mjs|ts)$/.test(name)))
  .map(rel => [rel, src(rel)]));

test('structure[boundary]: adapters and hooks never import bin/', t => {
  report(t, 'boundary', checkBoundary(boundaryFiles()));
});

test('checkBoundary: bin/ imports on synthetic input', () => {
  const run = (text, path = 'adapters/a/b.js') => checkBoundary(new Map([[path, text]]));
  const tail = '- adapters and hooks spawn bin/bank.mjs, they never import bin/';
  // (a) static import with file:line
  assert.deepEqual(run("import fs from 'node:fs';\nimport { x } from '../../bin/paths.mjs';\n"), [`adapters/a/b.js:2: imports ../../bin/paths.mjs ${tail}`]);
  // (b) import type in a .ts file
  assert.deepEqual(run("import type { T } from '../../bin/x.mjs';\n", 'adapters/p/c.ts'), [`adapters/p/c.ts:1: imports ../../bin/x.mjs ${tail}`]);
  // (c) dynamic import
  assert.deepEqual(run("const m = await import('../../bin/y.mjs');\n"), [`adapters/a/b.js:1: imports ../../bin/y.mjs ${tail}`]);
  // (d) names of bin/bank.mjs that are not imports
  assert.deepEqual(run("const SCRIPT = new URL('../../bin/bank.mjs', import.meta.url);\nconst P = join(ROOT, 'bin', 'bank.mjs');\n"), []);
  // (e) node: and package specifiers, relative import staying in adapters
  assert.deepEqual(run("import { execFile } from 'node:child_process';\nimport type { Plugin } from '@opencode-ai/plugin';\nimport './sibling.js';\n"), []);
  // bare import and require are checked too
  assert.equal(run("import '../../bin/z.mjs';\nconst r = require('../../bin/w.cjs');\n").length, 2);
  // (f) strict mode throws on a violation: permanent proof the rule can fail
  const fakeT = { diagnostic() {} };
  assert.throws(() => report(fakeT, 'boundary', run("import { x } from '../../bin/paths.mjs';\n"), true), /structure\[boundary\]: 1 violation\(s\)/);
});

// Rule 5b (Q1, decided): tools/ may import bin/infra only. Test files are skipped (tools tests use bin/testkit.mjs).
const checkTools = files => { // Map<path, text> -> 'file:line: imports <spec> - ...' per import resolving under bin/ but outside bin/infra/
  const bad = [];
  for (const [f, text] of files)
    for (const [i, line] of text.split('\n').entries())
      for (const { spec } of importSpecs(line)) {
        const to = resolveSpec(f, spec);
        if (to.startsWith('bin/') && !to.startsWith('bin/infra/'))
          bad.push(`${f}:${i + 1}: imports ${spec} - tools/ may import bin/infra only`);
      }
  return bad;
};

const toolFiles = () => new Map(walkFiles('tools', (_rel, name) => /\.(js|mjs|ts)$/.test(name) && !/\.test\.(js|mjs|ts)$/.test(name)).map(rel => [rel, src(rel)]));

test('structure[tools]: tools/ imports bin/infra only', t => {
  report(t, 'tools', checkTools(toolFiles()));
});

test('checkTools: bin/ imports outside infra on synthetic input', () => {
  const run = text => checkTools(new Map([['tools/a.mjs', text]]));
  assert.deepEqual(run("import { today } from '../bin/infra/time.mjs';\nimport fs from 'node:fs';\n"), []);
  assert.deepEqual(run("import { x } from '../bin/entity/log.mjs';\n"), ['tools/a.mjs:1: imports ../bin/entity/log.mjs - tools/ may import bin/infra only']);
  assert.equal(run("import '../bin/feature/f.mjs';\nawait import('../bin/bank.mjs');\n").length, 2);
  assert.throws(() => report({ diagnostic() {} }, 'tools', run("import '../bin/entity/e.mjs';\n"), true), /structure\[tools\]: 1 violation\(s\)/);
});

test('guard engine v1 modules are deleted', () => {
  const gone = ['bin/feature/guard-inject-queue.mjs', 'bin/entity/guard-effects.mjs'];
  for (const f of gone) assert.ok(!existsSync(resolve(root, f)), `${f} must not exist: CELLS in bin/entity/guard.mjs replaced it`);
});

const checkEnvReaders = (files, names) => {
  const bad = [];
  const res = names.map(name => [name, new RegExp(String.raw`\b(?:process\.)?env(?:\.${name}\b|\[\s*['"]${name}['"]\s*\])`)]);
  for (const [f, text] of files) {
    if (f === 'bin/infra/config.mjs' || f === 'bin/testkit.mjs') continue;
    for (const [i, line] of text.split('\n').entries()) {
      if (/^\s*\/\//.test(line)) continue;
      for (const [name, re] of res)
        if (re.test(line)) bad.push(`${f}:${i + 1}: env ${name} read outside bin/infra/config.mjs - use cfg(key)`);
    }
  }
  return bad;
};

const checkAdapterDefaults = (files, values) => {
  const bad = [];
  const res = values.map(v => [v, new RegExp(String.raw`\b${v.toString().replace(/000$/, '(?:000|_000)')}\b`)]);
  for (const [f, text] of files)
    for (const [i, line] of text.split('\n').entries()) {
      if (/^\s*\/\//.test(line)) continue;
      for (const [v, re] of res)
        if (re.test(line)) bad.push(`${f}:${i + 1}: literal ${v} copies a config default - read config/defaults.json`);
    }
  return bad;
};

test('structure[envnames]: no config env name is read outside bin/infra/config.mjs in bin/', t => {
  const cfg = readJson(resolve(root, 'config/defaults.json'));
  const names = Object.values(cfg).flatMap(g => Object.values(g).map(v => v.env)).filter(Boolean);
  report(t, 'envnames', checkEnvReaders(new Map(designFiles().map(f => [f, src(f)])), names));
});

test('structure[envnames]: the rule fails by default (FAIL_MODE)', () => {
  assert.ok(FAIL_MODE.has('envnames'), 'envnames must be in FAIL_MODE');
});

test('checkEnvReaders: env reads on synthetic input', () => {
  const names = ['BANK_GIT_TIMEOUT_MS', 'CLAUDE_CONFIG_DIR', 'MEMORY_BANK'];
  const run = (text, path = 'bin/x.mjs') => checkEnvReaders(new Map([[path, text]]), names);
  // (a) process.env.NAME flagged with exact <file>:<line> and message
  assert.deepEqual(run('const a = 1;\nconst x = process.env.BANK_GIT_TIMEOUT_MS;\n'), [
    'bin/x.mjs:2: env BANK_GIT_TIMEOUT_MS read outside bin/infra/config.mjs - use cfg(key)',
  ]);
  // (b) env.NAME and env['NAME'] and env["NAME"] flagged
  assert.deepEqual(run("const a = env.CLAUDE_CONFIG_DIR ? 1 : 0;\nconst b = env['CLAUDE_CONFIG_DIR'];\nconst c = process.env[ \"CLAUDE_CONFIG_DIR\" ];\n"), [
    'bin/x.mjs:1: env CLAUDE_CONFIG_DIR read outside bin/infra/config.mjs - use cfg(key)',
    'bin/x.mjs:2: env CLAUDE_CONFIG_DIR read outside bin/infra/config.mjs - use cfg(key)',
    'bin/x.mjs:3: env CLAUDE_CONFIG_DIR read outside bin/infra/config.mjs - use cfg(key)',
  ]);
  // (c) bin/infra/config.mjs and bin/testkit.mjs are not flagged
  assert.deepEqual(run('const x = process.env.BANK_GIT_TIMEOUT_MS;\n', 'bin/infra/config.mjs'), []);
  assert.deepEqual(run('const x = process.env.BANK_GIT_TIMEOUT_MS;\n', 'bin/testkit.mjs'), []);
  // (d) non-config env vars and comments are not flagged
  assert.deepEqual(run('const a = process.env.BANK_GUARD_STATE_DIR;\nconst b = process.env.PATH;\nconst c = process.env.HOME;\n// process.env.MEMORY_BANK\n'), []);
  // (e) word boundary check
  assert.deepEqual(run('const x = process.env.BANK_GIT_TIMEOUT_MS_EXTRA;\n'), []);
});

test('structure[adapter-defaults]: adapters hold no literal copy of adapter_ms or warn_tokens', t => {
  const adapterFiles = walkFiles('adapters', (_rel, name) => /\.(js|mjs|ts)$/.test(name) && !/\.test\./.test(name));
  report(t, 'adapter-defaults', checkAdapterDefaults(new Map(adapterFiles.map(f => [f, src(f)])), [5000, 185000]));
});

test('structure[adapter-defaults]: the rule fails by default (FAIL_MODE)', () => {
  assert.ok(FAIL_MODE.has('adapter-defaults'), 'adapter-defaults must be in FAIL_MODE');
});

test('checkAdapterDefaults: adapter defaults on synthetic input', () => {
  const run = (text, path = 'adapters/x/bank.js') => checkAdapterDefaults(new Map([[path, text]]), [5000, 185000]);
  // (a) 5000, 185000, and 185_000 are flagged
  assert.deepEqual(run('const t = 5000;\nconst w = 185000;\nconst w2 = 185_000;\n'), [
    'adapters/x/bank.js:1: literal 5000 copies a config default - read config/defaults.json',
    'adapters/x/bank.js:2: literal 185000 copies a config default - read config/defaults.json',
    'adapters/x/bank.js:3: literal 185000 copies a config default - read config/defaults.json',
  ]);
  // (b) non-default numbers and comments are not flagged
  assert.deepEqual(run('JSON.stringify(v, null, 2);\n// 5000 ms\n'), []);
  // (c) word boundary check
  assert.deepEqual(run('const a = 50000;\nconst b = 15000;\n'), []);
});


// One owner per path: every file name in a curate run dir lives in runFiles (bin/entity/run.mjs).
export const RUN_DIR_JOIN = /\bjoin\(\s*(?:R\??\.dir|runDir|rdir|S\.runDir|dir|d)\s*,\s*['`](?!\.\.')/;
test('curate modules take run-dir file names from runFiles, never join(<run dir>, <literal>)', () => {
  const files = tracked.filter(f => /^bin\/feature\/curate\/[^/]+\.mjs$/.test(f) && !f.endsWith('.test.mjs'));
  assert.ok(files.length > 5);
  const bad = files.flatMap(f => readFileSync(resolve(root, f), 'utf8').split('\n').map((l, i) => RUN_DIR_JOIN.test(l) ? `${f}:${i + 1}: ${l.trim()}` : null).filter(Boolean));
  assert.deepEqual(bad, []);
});
