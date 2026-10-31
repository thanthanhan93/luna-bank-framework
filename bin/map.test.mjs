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

test('map.md: every backticked name() exists in bin/*.mjs, bin/infra/*.mjs, bin/entity/*.mjs, bin/cmd/*.mjs or adapters/opencode/*.js', () => {
  const files = [...readdirSync(resolve(root, 'bin')).filter(f => f.endsWith('.mjs')).map(f => resolve(root, 'bin', f)),
    ...readdirSync(resolve(root, 'bin/infra')).filter(f => f.endsWith('.mjs')).map(f => resolve(root, 'bin/infra', f)),
    ...readdirSync(resolve(root, 'bin/entity')).filter(f => f.endsWith('.mjs')).map(f => resolve(root, 'bin/entity', f)),
    ...readdirSync(resolve(root, 'bin/cmd')).filter(f => f.endsWith('.mjs')).map(f => resolve(root, 'bin/cmd', f)),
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

// CODING_STANDARDS.md "Rules for new code", enforced below: layered one-way imports (entry -> domain -> leaf owners, no cycles)
// and one owner per invariant (a shared format/constant lives in exactly one module; everyone else imports it).
const LEAVES = ['bin/infra/roots.mjs', 'bin/infra/git.mjs', 'bin/infra/fs.mjs', 'bin/infra/frontmatter.mjs', 'bin/infra/secrets.mjs', 'bin/infra/time.mjs', 'bin/infra/util.mjs', 'bin/curate-lib.mjs', 'bin/entity/backlog.mjs', 'bin/entity/ledger.mjs']; // curate-lib re-exports the ledger enums and imports the item-id format, so both owners count as leaves
const ENTRY = ['bin/bank.mjs', 'bin/registry.mjs']; // [CLI entry, command registry]
const [ENTRY_MAIN, ENTRY_REGISTRY] = ENTRY;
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

test('design rules: one-way imports (acyclic, nothing imports the entry, leaves import leaves only)', () => {
  const g = graphOf(), bad = [];
  const cycle = findCycle(g);
  if (cycle) bad.push(`cycle ${cycle.join(' -> ')} - break it by moving the shared piece down a layer`);
  for (const [f, es] of g) for (const { t, at } of es) {
    if (ENTRY.includes(t) && !(f === ENTRY_MAIN && t === ENTRY_REGISTRY))
      bad.push(`${at}: ${f} imports ${t} - entry modules take no importers; move the shared piece down a layer`);
    if (LEAVES.includes(f) && !LEAVES.includes(t))
      bad.push(`${at}: leaf ${f} imports non-leaf ${t} - leaves import only leaf owners; route through a domain module or push the code into a leaf`);
  }
  assert.ok(!bad.length, `violates CODING_STANDARDS.md "Rules for new code" (one-way imports):\n${bad.join('\n')}`);
});

// One table of invariants (re: matches the invariant's defining source text, so a private copy is caught even renamed).
// owner = today's single owner file (entries without one have no single owner yet); target = the file that owns it after migration.
// structure[owners] (below) supersedes the strict test `design rules: one owner per invariant` as entities land: flip an entry by dropping `owner` and moving the strict check to `target`.
const INVARIANTS = [
  { owner: 'bin/entity/log.mjs', target: 'bin/entity/log.mjs', invariant: 'log filename format <yyyy-mm-dd>-<hhmm>-<slug>', re: '\\\\d\\{4\\}-\\\\d\\{2\\}-\\\\d\\{2\\}' },
  { target: 'bin/entity/log.mjs', invariant: 'log filename format (\\d\\d form)', re: String.raw`\\d\{4\}-\\d\\d-\\d\\d-\\d\{4\}-` },
  { owner: 'bin/entity/stub.mjs', target: 'bin/entity/stub.mjs', invariant: 'stub filename format (-stub-<id>)', re: String.raw`LOG_NAME_HEAD \+ 'stub-'` },
  { owner: 'bin/infra/frontmatter.mjs', target: 'bin/infra/frontmatter.mjs', invariant: 'frontmatter parse (FM_RE)', re: '\\^---\\\\r\\?\\\\n' },
  { owner: 'bin/entity/log.mjs', target: 'bin/entity/log.mjs', invariant: 'curated: stamp parsing', re: 'String\\(fm\\?\\.curated' },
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
  { owner: 'bin/entity/handoff.mjs', target: 'bin/entity/handoff.mjs', invariant: 'handoff doc path regex (work/<p>/handoff/<name>.md)', re: String.raw`work\\/\(\[\^/\]\+\)\\/handoff` },
  { owner: 'bin/entity/handoff.mjs', target: 'bin/entity/handoff.mjs', invariant: 'handoff doc path join (work/<p>/handoff/<name>)', re: String.raw`join\(BANK, 'work', proj, 'handoff'` },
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

// Structure tests (migration step 1, WARN mode): docs/proposals/2026-10-31-code-architecture.md 5B
// Read the migration checklist: `node --test --test-reporter=spec bin/map.test.mjs` (the dot reporter hides `t.diagnostic`).
// `BANK_STRUCTURE_STRICT=1` (or a comma list of rule names) makes every structure rule fail with its violations
// in the assert message, visible under dot. `FAIL_MODE` lists the rules that fail by default.
const LAYER_DIRS = ['cmd', 'feature', 'entity', 'infra', 'source'];
const layerOf = path => {
  const m = path.match(/^bin\/([^/]+)(\/|$)/);
  if (!m) return null;
  if (m[2] === '/') return LAYER_DIRS.includes(m[1]) ? m[1] : null;
  if (ENTRY.includes(path)) return 'entry';
  return isDesignSource(path) ? 'unplaced' : null;
};
const STRICT = new Set((process.env.BANK_STRUCTURE_STRICT || '').split(',').filter(Boolean));
const FAIL_MODE = new Set([]); // rules failing now; later calls add to it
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
// - `entry` (bank.mjs, registry.mjs) may import cmd, entry, infra (registry loads cmd; bank.mjs imports registry).
// - `entity` may import entity and infra: the table's "down the entity list" order is guarded only by no-cycles.
// - `feature` may import feature when both files sit under the same `bin/feature/<dir>/` folder (feature/curate/*).
// Files in layer 'unplaced' or null are skipped on both ends; they are listed once by the test below.
const ALLOWED = { entry: ['cmd', 'entry', 'infra'], cmd: ['feature'], feature: ['entity', 'infra', 'source'], entity: ['entity', 'infra'], infra: ['infra'], source: ['infra'] };
const featureDir = p => p.match(/^bin\/feature\/([^/]+)\//)?.[1] ?? null;
const checkImports = g => { // graphFrom result -> violation strings
  const bad = [];
  const cycle = findCycle(g);
  if (cycle) bad.push(`cycle ${cycle.join(' -> ')} - break it by moving the shared piece down a layer`);
  for (const [f, es] of g) {
    const from = layerOf(f);
    if (!from || from === 'unplaced') continue;
    for (const { t, at } of es) {
      const to = layerOf(t);
      if (!to || to === 'unplaced') continue;
      if (ALLOWED[from].includes(to)) continue;
      if (from === 'feature' && to === 'feature' && featureDir(f) && featureDir(f) === featureDir(t)) continue;
      bad.push(`${at}: ${from} imports ${to} (${t}) - ${from} may import ${[...ALLOWED[from], ...(from === 'feature' ? ['feature (same bin/feature/<dir>/ only)'] : [])].join(', ')}; move the shared piece down a layer`);
    }
  }
  return bad;
};

test('structure[imports]: folder import direction', t => {
  const g = graphOf();
  report(t, 'imports', checkImports(g));
  const unplaced = [...g.keys()].filter(f => layerOf(f) === 'unplaced');
  const OPEN = new Set(['bin/skills.mjs']);
  t.diagnostic(`structure[imports]: unplaced (not yet in a layer folder): ${unplaced.length} file(s)\n` +
    unplaced.map(f => f + (OPEN.has(f) ? ' (open placement: no target in the proposal tree)' : '')).join('\n'));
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
  // (c) feature -> feature only inside one bin/feature/<dir>/ folder
  assert.deepEqual(run({ 'bin/feature/curate/a.mjs': "import './b.mjs';\n", 'bin/feature/curate/b.mjs': '' }), []);
  const c = run({
    'bin/feature/c.mjs': "import './curate/a.mjs';\n",
    'bin/feature/curate/a.mjs': "import '../other/d.mjs';\n",
    'bin/feature/other/d.mjs': '',
  });
  assert.equal(c.length, 2);
  assert.match(c[0], /^bin\/feature\/c\.mjs:1: feature imports feature \(bin\/feature\/curate\/a\.mjs\) - /);
  assert.match(c[1], /^bin\/feature\/curate\/a\.mjs:1: feature imports feature \(bin\/feature\/other\/d\.mjs\) - /);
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
  // (g) entry -> cmd is allowed
  assert.deepEqual(run({ 'bin/registry.mjs': "import './cmd/a.mjs';\n", 'bin/cmd/a.mjs': '' }), []);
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

// OWNER_FAIL: entity files whose owner violations fail by default (the rest of `owners` stays warn); later entity PRs add their file.
const OWNER_FAIL = new Set(['bin/entity/project.mjs', 'bin/entity/cache.mjs', 'bin/entity/run.mjs', 'bin/entity/log.mjs', 'bin/entity/stub.mjs', 'bin/entity/handoff.mjs', 'bin/entity/backlog.mjs', 'bin/entity/ledger.mjs', 'bin/entity/rule.mjs', 'bin/entity/note.mjs', 'bin/entity/skill.mjs']);
const splitOwners = (violations, failTargets = OWNER_FAIL) => ({
  fail: violations.filter(v => [...failTargets].some(t => v.endsWith(` outside ${t}`))),
  warn: violations.filter(v => ![...failTargets].some(t => v.endsWith(` outside ${t}`))),
}); // violations -> {fail: those ending 'outside <target in failTargets>', warn: the rest}

test('structure[owners]: invariants live in their target owner', t => {
  const files = new Map(designFiles().map(f => [f, src(f)]));
  for (const { invariant, re } of INVARIANTS)
    if (![...files.values()].some(text => text.split('\n').some(line => new RegExp(re).test(line))))
      assert.fail(`stale pattern: '${invariant}' (${re}) matches no real line; the checklist would silently shrink`);
  const { fail, warn } = splitOwners(checkOwners(INVARIANTS, files));
  report(t, 'owners', fail, true);
  report(t, 'owners', warn);
});

test('splitOwners: only violations outside an OWNER_FAIL target fail', () => {
  const v = ['bin/a.mjs:1: project-name regex outside bin/entity/project.mjs', 'bin/b.mjs:2: run id regex outside bin/entity/run.mjs'];
  assert.deepEqual(splitOwners(v, new Set(['bin/entity/project.mjs'])), { fail: [v[0]], warn: [v[1]] });
  assert.deepEqual(splitOwners(v, new Set()), { fail: [], warn: v });
  // a target that is only a prefix of the real one does not match
  assert.deepEqual(splitOwners(v, new Set(['bin/entity/project'])), { fail: [], warn: v });
  // strict handling throws for the fail set on synthetic input (a rule that can only pass is vacuous)
  const { fail } = splitOwners(v, new Set(['bin/entity/project.mjs']));
  assert.throws(() => report({ diagnostic() {} }, 'owners', fail, true), /structure\[owners\]: 1 violation\(s\)/);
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
const commandMap = files => { // Map<path, text> of bin/cmd/*.mjs -> Map<command name, descriptor path>
  const out = new Map();
  for (const [f, text] of files) {
    const m = f.startsWith('bin/cmd/') && text.match(/\bname:\s*['"]([\w-]+)['"]/);
    if (m) out.set(m[1], f);
  }
  return out;
};
const HOT_LAYERS = ['entity', 'infra', 'source', 'unplaced'];
const walkHot = (g, hot, commands) => { // -> { violations, unplaced }
  const violations = [], unplaced = new Set();
  const nameOf = new Map([...commands].map(([n, p]) => [p, n]));
  for (const { t, at, dynamic } of g.get(ENTRY_REGISTRY) ?? []) {
    const n = nameOf.get(t);
    if (!dynamic && n && !hot.includes(n)) violations.push(`${at}: registry statically imports cold cmd ${n} (${t})`);
  }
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
  return { violations, unplaced: [...unplaced].sort() };
};
const checkHot = (g, hot, commands) => walkHot(g, hot, commands).violations;

const hooksPath = resolve(root, 'hooks/hooks.json');
const ADAPTERS = ['adapters/opencode/bank.js', 'adapters/pi/bank.ts'];

test('structure[hotpath]: hot set derived, cold commands not statically imported by registry', t => {
  const names = COMMANDS.map(c => c.name);
  const hooks = readJson(hooksPath);
  const hot = hotSet(hooks, ADAPTERS.map(src), names);
  assert.ok(hot.length, 'hot set is empty: hooks.json/adapters name no known command');
  for (const tok of hookTokens(hooks)) assert.ok(names.includes(tok), `hooks.json names '${tok}', which is not in COMMANDS (renamed or dropped?)`);
  t.diagnostic(`structure[hotpath]: hot set = ${hot.join(', ')}`);
  const files = new Map(designFiles().map(f => [f, src(f)]));
  const g = graphFrom(files), commands = commandMap(files);
  const { violations, unplaced } = walkHot(g, hot, commands);
  if (unplaced.length) t.diagnostic(`structure[hotpath]: unplaced modules in hot closure: ${unplaced.join(', ')}`);
  report(t, 'hotpath', violations);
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

test('commandMap: name -> descriptor path from bin/cmd texts', () => {
  const m = commandMap(new Map([['bin/cmd/a.mjs', "export default {\n  name: 'a-b',\n}"], ['bin/x.mjs', "name: 'zz'"]]));
  assert.deepEqual([...m], [['a-b', 'bin/cmd/a.mjs']]);
});

test('checkHot: registry static imports and hot closure on synthetic graphs', () => {
  const commands = new Map([['h', 'bin/cmd/h.mjs'], ['c', 'bin/cmd/c.mjs']]);
  const run = files => checkHot(graphFrom(new Map(Object.entries(files))), ['h'], commands);
  // (a) registry: static import of a cold cmd is flagged, dynamic and hot ones are not
  const a = run({ 'bin/registry.mjs': "import h from './cmd/h.mjs';\nimport c from './cmd/c.mjs';\n", 'bin/cmd/h.mjs': '', 'bin/cmd/c.mjs': '' });
  assert.deepEqual(a, ['bin/registry.mjs:2: registry statically imports cold cmd c (bin/cmd/c.mjs)']);
  assert.deepEqual(run({ 'bin/registry.mjs': "import h from './cmd/h.mjs';\nconst c = await import('./cmd/c.mjs');\n", 'bin/cmd/h.mjs': '', 'bin/cmd/c.mjs': '' }), []);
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
  assert.deepEqual(w, { violations: [], unplaced: ['bin/paths.mjs'] });
});

// Rule 4: no hand-written layer-name array outside LAYERS (proposal 4B). Array literals only; `join(...)` path arguments are covered by structure[owners].
// Hits are review candidates, not all real copies: `bin/cmd/context.mjs` (sub-command names) and `bin/check.mjs` (name/value pairs) are known false positives,
// NOT exempted here; a human reviews them when the layers entity is built. `bin/serve.mjs` KINDS includes 'work', which is not a layer per 4B, so it is a review item too.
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
