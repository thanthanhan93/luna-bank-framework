import { test } from 'node:test';
import { readJson } from './infra/util.mjs';
import { parse as parseFrontmatter } from './infra/frontmatter.mjs';
import { ROLE_MODES } from './entity/role-map.mjs';
import { COMMANDS } from './registry.mjs';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mapPath = resolve(root, 'docs/map.md');
const mapText = () => readFileSync(mapPath, 'utf8');
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
const trackedSet = new Set(tracked);
const topLevel = new Set(tracked.map(f => f.split('/')[0]));
const mapAreaFiles = () => tracked.filter(f => /^docs\/map\/[^/]+\.md$/.test(f));

test('map.md: required headings in fixed order', () => {
  const required = ['## Start here by task', '## Mental model and main flows', '## Annotated directory tree', '## Entry points', '## Boundaries and conventions', '## Invariants and gotchas'];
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
  const files = ['docs/map.md', ...mapAreaFiles()];
  let totalPaths = 0;
  for (const rel of files) {
    const text = readFileSync(resolve(root, rel), 'utf8');
    const tokens = [...text.matchAll(/`([^`]+)`/g)].map(m => m[1]);
    const paths = tokens.filter(t => {
      if (/\s/.test(t) || t.startsWith('bank:') || /[<$~*{}|]/.test(t) || t.startsWith('/')) return false;
      return topLevel.has(t.split('/')[0]);
    });
    totalPaths += paths.length;
    for (const p of paths) assert.ok(existsSync(resolve(root, p)), `path in ${rel} does not exist: ${p}`);
  }
  assert.ok(totalPaths > 10, 'expected repo paths in map.md');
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

test('map.md: area links resolve and every docs/map/*.md is linked', () => {
  const links = [...mapText().matchAll(/\]\((map\/[^)]+\.md)\)/g)].map(m => `docs/${m[1]}`);
  assert.ok(links.length > 0, 'expected area links ](map/<x>.md) in docs/map.md');
  for (const rel of links) {
    assert.ok(trackedSet.has(rel) && existsSync(resolve(root, rel)), `linked area file missing or untracked: ${rel}`);
  }
  const linked = new Set(links);
  for (const rel of mapAreaFiles()) {
    assert.ok(linked.has(rel), `docs/map/*.md file is not linked from docs/map.md: ${rel}`);
  }
});

test('map.md: router byte length < 21700', () => {
  const bytes = Buffer.byteLength(mapText(), 'utf8');
  assert.ok(bytes < 21700, `docs/map.md is ${bytes} bytes (must be < 21700)`);
});

const ENTRY = ['bin/bank.mjs', 'bin/registry.mjs'];
const [, ENTRY_REGISTRY] = ENTRY;
const walkAllFiles = (dir, accept) => {
  const out = [];
  for (const e of readdirSync(resolve(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...walkAllFiles(rel, accept));
    else if (accept(rel, e.name)) out.push(rel);
  }
  return out;
};
const walkFiles = (dir, accept) => {
  const out = [];
  for (const e of readdirSync(resolve(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory() && e.name !== 'fixtures') out.push(...walkFiles(rel, accept));
    else if (accept(rel, e.name)) out.push(rel);
  }
  return out;
};
const isDesignSource = path => path.endsWith('.mjs') && !path.endsWith('.test.mjs') && path.split('/').pop() !== 'testkit.mjs';
const designFiles = () => walkFiles('bin', isDesignSource);
const isScopeSource = (_rel, name) => /\.(js|mjs|ts)$/.test(name) && !/\.test\.(js|mjs|ts)$/.test(name) && name !== 'testkit.mjs';
const scopeFiles = dirs => dirs.filter(d => existsSync(resolve(root, d))).flatMap(d => walkFiles(d, isScopeSource));
const src = f => readFileSync(resolve(root, f), 'utf8');
const resolveSpec = (from, spec) => {
  const parts = from.split('/').slice(0, -1);
  for (const s of spec.split('/')) { if (s === '.') continue; if (s === '..') parts.pop(); else parts.push(s); }
  return parts.join('/');
};
const importSpecs = line => [...line.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"](\.[^'"]*)['"]/g)]
  .map(m => ({ spec: m[1], dynamic: /^import\s*\(/.test(m[0]), require: /^require\b/.test(m[0]) }));
const graphFrom = files => {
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

const findCycle = g => {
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

const INVARIANTS = [
  { owner: 'bin/entity/log.mjs', target: 'bin/entity/log.mjs', invariant: 'log filename format <yyyy-mm-dd>-<hhmm>-<slug>', re: '\\\\d\\{4\\}-\\\\d\\{2\\}-\\\\d\\{2\\}' },
  { target: 'bin/entity/log.mjs', invariant: 'log filename format (\\d\\d form)', re: String.raw`\\d\{4\}-\\d\\d-\\d\\d-\\d\{4\}-` },
  { owner: 'bin/entity/stub.mjs', target: 'bin/entity/stub.mjs', invariant: 'stub filename format (-stub-<id>)', re: String.raw`LOG_NAME_HEAD \+ 'stub-'` },
  { owner: 'bin/infra/frontmatter.mjs', target: 'bin/infra/frontmatter.mjs', invariant: 'frontmatter parse (FM_RE)', re: '\\^---\\\\r\\?\\\\n' },
  { owner: 'bin/infra/secrets.mjs', target: 'bin/infra/secrets.mjs', invariant: 'secret scan regexes (SECRET_PATTERNS)', re: 'AKIA\\[0-9A-Z\\]\\{16\\}' },
  { target: 'bin/entity/run.mjs', invariant: 'run id regex (RUN_RE)', re: String.raw`\^\\d\{8\}-\\d\{6\}-` },
  { target: 'bin/entity/run.mjs', invariant: 'units.json path in a run dir', re: String.raw`'units\.json'` },
  { target: 'bin/entity/cache.mjs', invariant: '.cache root builder (join(BANK, .cache))', re: String.raw`join\((BANK|bank), *'\.cache'` },
  { target: 'bin/entity/project.mjs', invariant: 'project-name regex', re: String.raw`\^\\w\[\\w\.-\]\*\$` },
  { target: 'bin/entity/stub.mjs', invariant: "stub marker literal '-stub-'", re: String.raw`'-stub-'` },
  { target: 'bin/entity/log.mjs', invariant: 'session: field parse', re: String.raw`\^session:` },
  { target: 'bin/entity/log.mjs', invariant: 'cwd: field parse', re: String.raw`\^cwd:` },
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
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: 'framework skills dir (<ROOT>/prompts/skills)', re: String.raw`join\(ROOT, 'prompts', 'skills'\)` },
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: 'framework commands dir (<ROOT>/prompts/commands)', re: String.raw`join\(ROOT, 'prompts', 'commands'\)` },
  { owner: 'bin/entity/skill.mjs', target: 'bin/entity/skill.mjs', invariant: 'harness skills dir (skillsHome: .claude/skills)', re: String.raw`'\.claude', 'skills'` },
  { owner: 'bin/entity/period.mjs', target: 'bin/entity/period.mjs', invariant: 'ISO week regex', re: String.raw`\\d\{4\}-W\(\?:0\[1-9\]\|\[1-4\]\\d\|5\[0-3\]\)` },
  { owner: 'bin/entity/period.mjs', target: 'bin/entity/period.mjs', invariant: 'day period regex', re: String.raw`\[12\]\\d\|3\[01\]` },
  { owner: 'bin/entity/period.mjs', target: 'bin/entity/period.mjs', invariant: 'month period regex', re: String.raw`\^\\d\{4\}-\(\?:0\[1-9\]\|1\[0-2\]\)\$` },
  { owner: 'bin/entity/period.mjs', target: 'bin/entity/period.mjs', invariant: 'ISO week math (Sunday as day 7)', re: String.raw`getUTCDay\(\) \|\| 7` },
  { owner: 'bin/entity/audit-combine.mjs', target: 'bin/entity/audit-combine.mjs', invariant: 'n-weighted mean combine (value times n weight)', re: String.raw`wSum \+= it\.value \* w` },
  { owner: 'bin/entity/audit-combine.mjs', target: 'bin/entity/audit-combine.mjs', invariant: 'ratio combine (sum of num over sum of den)', re: String.raw`value: den > 0 \? num / den : null` },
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
  assert.ok(!bad.length, `violates docs/policies/coding-standards.md "Ownership & invariants" (one owner per invariant):\n${bad.join('\n')}`);
});

const LAYER_DIRS = ['cmd', 'feature', 'entity', 'infra', 'source'];
const layerOf = path => {
  const m = path.match(/^bin\/([^/]+)(\/|$)/);
  if (!m) return null;
  if (m[2] === '/') return LAYER_DIRS.includes(m[1]) ? m[1] : null;
  if (ENTRY.includes(path)) return 'entry';
  return isDesignSource(path) ? 'unplaced' : null;
};
const STRICT = new Set((process.env.BANK_STRUCTURE_STRICT || '').split(',').filter(Boolean));
const FAIL_MODE = new Set(['owners', 'imports', 'hotpath', 'hotpath-registry', 'cmd-thin', 'boundary', 'root', 'tools', 'tools-leaf', 'tools-layout', 'tool-header', 'layers', 'timeouts', 'envnames', 'adapter-defaults', 'swallow', 'git-timeout', 'guard-parity', 'agent-caps', 'feature-acyclic', 'detach']);
const NON_STRICT = {};
const isStrict = rule => STRICT.has('1') || STRICT.has(rule) || FAIL_MODE.has(rule);
const report = (t, rule, violations, strict = isStrict(rule)) => {
  if (!violations.length) return;
  const msg = `structure[${rule}]: ${violations.length} violation(s) - migration checklist\n${violations.join('\n')}`;
  if (strict) assert.fail(msg);
  t.diagnostic(msg);
};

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
    ['docs/map.md', null],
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

const ALLOWED = { entry: ['cmd', 'entry', 'infra'], cmd: ['feature'], feature: ['feature', 'entity', 'infra', 'source'], entity: ['entity', 'infra'], infra: ['infra'], source: ['infra'] };
const importViolations = g => {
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
const checkImports = g => {
  const cycle = findCycle(g);
  return [...(cycle ? [`cycle ${cycle.join(' -> ')} - break it by moving the shared piece down a layer`] : []), ...importViolations(g).filter(v => !isCmdInfra(v)).map(v => v.msg)];
};
const checkCmdThin = g => importViolations(g).filter(isCmdInfra).map(v => v.msg.replace(/ - cmd may import .*$/, ' - cmd descriptors call one feature; move the infra use into it'));

test('structure[imports]: folder import direction', t => {
  report(t, 'imports', checkImports(graphOf()));
});

test('structure[cmd-thin]: cmd imports only feature', t => {
  report(t, 'cmd-thin', checkCmdThin(graphOf()));
});

test('checkImports: layer edges on synthetic graphs', () => {
  const run = files => checkImports(graphFrom(new Map(Object.entries(files))));
  const a = run({ 'bin/entity/a.mjs': "import { b } from '../feature/b.mjs';\n", 'bin/feature/b.mjs': '' });
  assert.equal(a.length, 1);
  assert.match(a[0], /^bin\/entity\/a\.mjs:1: entity imports feature \(bin\/feature\/b\.mjs\) - /);
  assert.deepEqual(run({
    'bin/cmd/x.mjs': "import '../feature/y.mjs';\n",
    'bin/feature/y.mjs': "import '../entity/z.mjs';\n",
    'bin/entity/z.mjs': "import '../infra/w.mjs';\n",
    'bin/infra/w.mjs': '',
  }), []);
  assert.deepEqual(run({
    'bin/feature/c.mjs': "import './curate/a.mjs';\n",
    'bin/feature/curate/a.mjs': "import '../other/d.mjs';\n",
    'bin/feature/other/d.mjs': '',
  }), []);
  const c2 = run({ 'bin/feature/f.mjs': "import '../cmd/x.mjs';\n", 'bin/cmd/x.mjs': "import '../entity/e.mjs';\n", 'bin/entity/e.mjs': '' });
  assert.equal(c2.length, 2);
  assert.match(c2[0], /^bin\/feature\/f\.mjs:1: feature imports cmd \(bin\/cmd\/x\.mjs\) - /);
  assert.match(c2[1], /^bin\/cmd\/x\.mjs:1: cmd imports entity \(bin\/entity\/e\.mjs\) - /);
  const d = run({ 'bin/entity/a.mjs': "import '../source/s.mjs';\n", 'bin/source/s.mjs': '' });
  assert.equal(d.length, 1);
  assert.match(d[0], /^bin\/entity\/a\.mjs:1: entity imports source \(bin\/source\/s\.mjs\) - /);
  assert.deepEqual(run({ 'bin/entity/a.mjs': "import '../paths.mjs';\n", 'bin/paths.mjs': "import './feature/f.mjs';\n", 'bin/feature/f.mjs': '' }), []);
  const f = run({ 'bin/infra/a.mjs': "import './b.mjs';\n", 'bin/infra/b.mjs': "import './a.mjs';\n" });
  assert.equal(f.length, 1);
  assert.match(f[0], /^cycle bin\/infra\/a\.mjs -> bin\/infra\/b\.mjs -> bin\/infra\/a\.mjs - /);
  assert.deepEqual(run({ 'bin/registry.mjs': "import './cmd/a.mjs';\n", 'bin/cmd/a.mjs': '' }), []);
  const g = run({ 'bin/cmd/a.mjs': "import '../registry.mjs';\n", 'bin/registry.mjs': "import './feature/f.mjs';\n", 'bin/feature/f.mjs': '' });
  assert.equal(g.length, 2);
  assert.match(g[0], /cmd imports entry/);
  assert.match(g[1], /entry imports feature/);
  const h = graphFrom(new Map(Object.entries({ 'bin/cmd/a.mjs': "import '../infra/i.mjs';\n", 'bin/infra/i.mjs': '' })));
  assert.deepEqual(checkImports(h), []);
  assert.equal(checkCmdThin(h).length, 1);
  assert.match(checkCmdThin(h)[0], /^bin\/cmd\/a\.mjs:1: cmd imports infra \(bin\/infra\/i\.mjs\) - cmd descriptors call one feature/);
  assert.ok(FAIL_MODE.has('cmd-thin') && !('cmd-thin' in NON_STRICT), 'cmd-thin fails by default');
  assert.throws(() => report({ diagnostic() {} }, 'cmd-thin', checkCmdThin(h)), /structure\[cmd-thin\]: 1 violation\(s\)/);
  assert.throws(() => report({ diagnostic() {} }, 'imports', run({ 'bin/entity/a.mjs': "import '../feature/b.mjs';\n", 'bin/feature/b.mjs': '' }), true), /structure\[imports\]: 1 violation\(s\)/);
});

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

const checkOwners = (table, files) => {
  const bad = [];
  for (const { invariant, re, target } of table) {
    const rx = new RegExp(re);
    for (const [f, text] of files) {
      if (f === target) continue;
      if (f.startsWith('guards/')) continue; // standalone guard subprocess; imports node: builtins only
      if (f.startsWith('tools/') && target.startsWith('bin/entity/')) continue; // structure[tools] forbids tools/ importing bin/entity/
      for (const [i, line] of text.split('\n').entries())
        if (rx.test(line)) bad.push(`${f}:${i + 1}: ${invariant} outside ${target}`);
    }
  }
  return bad;
};

test('structure[owners]: invariants live in their target owner', t => {
  const files = new Map([...designFiles(), ...scopeFiles(['tools', 'guards'])].map(f => [f, src(f)]));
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
  const a = checkOwners(table, new Map([
    ['bin/x.mjs', 'const a = 1;\nconst R = /^\\d{8}-/;\n'],
    ['bin/entity/run.mjs', 'export const RUN_RE = /^\\d{8}-/;\n'],
  ]));
  assert.equal(a.length, 1);
  assert.match(a[0], /^bin\/x\.mjs:2: /);
  assert.deepEqual(checkOwners(table, new Map([['bin/entity/run.mjs', 'export const RUN_RE = /^\\d{8}-/;\n'], ['bin/y.mjs', 'nothing\n']])), []);
  assert.deepEqual(checkOwners(table, new Map([['bin/z.mjs', 'a\nb\n/^\\d{8}-/\n']])), ['bin/z.mjs:3: run id outside bin/entity/run.mjs']);
  assert.deepEqual(checkOwners(table, new Map([['guards/global/x/check.mjs', '/^\\d{8}-/\n'], ['tools/x.mjs', '/^\\d{8}-/\n']])), []);
});

const hookTokens = hooksJson => {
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
const hotSet = (hooksJson, adapterTexts, commandNames) => {
  const tokens = new Set(hookTokens(hooksJson));
  for (const text of adapterTexts) for (const m of text.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)) tokens.add(m[1] ?? m[2]);
  return commandNames.filter(n => tokens.has(n)).sort();
};
const commandMap = files => {
  const out = new Map();
  for (const m of (files.get(ENTRY_REGISTRY) ?? '').matchAll(/\bname:\s*['"]([\w-]+)['"][\s\S]*?import\(\s*['"]\.\/(cmd\/[\w-]+\.mjs)['"]\s*\)/g)) out.set(m[1], `bin/${m[2]}`);
  return out;
};
const HOT_LAYERS = ['entity', 'infra', 'source', 'unplaced'];
const walkHot = (g, hot, commands) => {
  const violations = [], registry = [], unplaced = new Set();
  for (const { t, at, dynamic } of g.get(ENTRY_REGISTRY) ?? [])
    if (!dynamic && layerOf(t) === 'cmd') registry.push(`${at}: registry statically imports cmd ${t} - load it with () => import('./cmd/<x>.mjs')`);
  for (const name of hot) {
    const d = commands.get(name);
    if (!d || !g.has(d)) continue;
    const seen = new Set([d]), queue = [];
    for (const { t } of g.get(d)) if (!seen.has(t)) { seen.add(t); queue.push([t, [d, t]]); }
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
const ADAPTERS = ['adapters/opencode/bank.js', 'adapters/agy/bank.mjs'];

const ADAPTER_CLIS = ['opencode', 'agy'];
const parseParityTable = md => {
  const sec = md.match(/^## Parity\s*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m)?.[1] ?? '';
  const out = new Map();
  for (const line of sec.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map(s => s.trim());
    if (cells.length < 3 || cells[0] === 'Command' || /^-+$/.test(cells[0])) continue;
    const cmd = cells[0].replace(/^`|`$/g, '').trim();
    if (!cmd) continue;
    out.set(cmd, { claude: cells[1], ...Object.fromEntries(ADAPTER_CLIS.map((c, i) => [c, cells[2 + i]])) });
  }
  return out;
};

const hookCommands = hooksJson => {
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
    for (const cli of ['claude', ...Object.keys(adapterMap)]) {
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
    agy: src('adapters/agy/bank.mjs'),
  };
  report(t, 'parity', checkParity(md, hooks, adapterMap), true);
});

test('structure[parity]: parser and matcher handle negative cases and edge inputs', () => {
  const baseMd = '## Parity\n| Command | Claude Code | opencode |\n|---|---|---|\n| `sync` | done: SessionEnd | gap: no sync |\n';
  const baseHooks = { hooks: { SessionEnd: [{ hooks: [{ command: 'node bank.mjs sync --bg' }] }] } };
  assert.deepEqual(checkParity(baseMd, baseHooks, { opencode: '' }), []);
  const emptyReasonMd = baseMd.replace('gap: no sync', 'gap:   ');
  assert.ok(checkParity(emptyReasonMd, baseHooks, { opencode: '' }).some(e => e.includes('empty reason')));
  assert.ok(checkParity(baseMd, { hooks: {} }, { opencode: '' }).some(e => e.includes('does not call command')));
  assert.ok(
    checkParity(baseMd, baseHooks, { opencode: "spawn('node', [S, 'log-stub', 'prompt'])" }).some(e => e.includes('log-stub')),
  );
  assert.deepEqual(
    checkParity(baseMd, baseHooks, { opencode: 'const s = "log-stub";' }),
    [],
  );
  assert.equal(adapterCallsCommand("spawn('node', [S, 'backlog', 'sync', '--bg'])", 'sync'), false);
  assert.equal(adapterCallsCommand("spawn('node', [S, 'backlog', 'sync', '--bg'])", 'backlog sync'), true);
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
  const a = run({ 'bin/registry.mjs': "import h from './cmd/h.mjs';\nimport c from './cmd/c.mjs';\n", 'bin/cmd/h.mjs': '', 'bin/cmd/c.mjs': '' });
  assert.deepEqual(a, ["bin/registry.mjs:1: registry statically imports cmd bin/cmd/h.mjs - load it with () => import('./cmd/<x>.mjs')", "bin/registry.mjs:2: registry statically imports cmd bin/cmd/c.mjs - load it with () => import('./cmd/<x>.mjs')"]);
  assert.deepEqual(run({ 'bin/registry.mjs': "const h = await import('./cmd/h.mjs');\nconst c = () => import('./cmd/c.mjs');\n", 'bin/cmd/h.mjs': '', 'bin/cmd/c.mjs': '' }), []);
  const b = run({
    'bin/cmd/h.mjs': "import '../feature/f.mjs';\n",
    'bin/feature/f.mjs': "import './g.mjs';\n",
    'bin/feature/g.mjs': '',
  });
  assert.deepEqual(b, ['bin/feature/f.mjs:1: hot h reaches feature module bin/feature/g.mjs (via bin/cmd/h.mjs -> bin/feature/f.mjs -> bin/feature/g.mjs)']);
  assert.deepEqual(run({
    'bin/cmd/h.mjs': "import '../feature/f.mjs';\n",
    'bin/feature/f.mjs': "import '../entity/e.mjs';\n",
    'bin/entity/e.mjs': "import '../infra/i.mjs';\n",
    'bin/infra/i.mjs': '',
  }), []);
  assert.deepEqual(run({ 'bin/cmd/h.mjs': "import '../feature/f.mjs';\n", 'bin/feature/f.mjs': "await import('./g.mjs');\n", 'bin/feature/g.mjs': '' }), []);
  const w = walkHot(graphFrom(new Map(Object.entries({ 'bin/cmd/h.mjs': "import '../feature/f.mjs';\n", 'bin/feature/f.mjs': "import '../paths.mjs';\n", 'bin/paths.mjs': '' }))), ['h'], commands);
  assert.deepEqual(w, { violations: [], registry: [], unplaced: ['bin/paths.mjs'] });
  assert.deepEqual(run({ 'bin/cmd/h.mjs': "import '../feature/f.mjs';\n", 'bin/feature/f.mjs': "import '../source/s.mjs';\n", 'bin/source/s.mjs': '' }), []);
});

const checkLayerArrays = (files, exempt = 'bin/entity/layers.mjs') => {
  const bad = [];
  for (const [f, text] of files) {
    if (f === exempt || f.startsWith('guards/') || f.startsWith('tools/')) continue; // bin/entity/layers.mjs cannot be imported by guards/ or tools/
    for (const [i, line] of text.split('\n').entries())
      for (const [arr] of line.matchAll(/\[[^[\]]*\]/g)) {
        const names = new Set([...arr.matchAll(/(['"])(rules|knowledge|skills)(?:\/[^'"]*)?\1|`\$\{SKILLS_DIR\}[^`]*`|\bSKILLS_DIR\b/g)].map(m => m[2] ?? 'skills'));
        if (names.size >= 2) bad.push(`${f}:${i + 1}: layer-name array (${[...names].join(', ')}) - review: use LAYERS from entity/layers.mjs`);
      }
  }
  return bad;
};

test('structure[layers]: no hand-written layer-name array outside LAYERS', t => {
  report(t, 'layers', checkLayerArrays(new Map([...designFiles(), ...scopeFiles(['tools', 'guards'])].map(f => [f, src(f)]))));
});

test('checkLayerArrays: layer-name arrays on synthetic input', () => {
  const run = (text, path = 'bin/x.mjs') => checkLayerArrays(new Map([[path, text]]));
  assert.deepEqual(run("const a = 1;\nconst L = ['rules', 'knowledge'];\n"), ['bin/x.mjs:2: layer-name array (rules, knowledge) - review: use LAYERS from entity/layers.mjs']);
  assert.deepEqual(run("const L = ['rules', SKILLS_DIR];\n"), ['bin/x.mjs:1: layer-name array (rules, skills) - review: use LAYERS from entity/layers.mjs']);
  assert.deepEqual(run("const L = ['rules'];\nconst M = ['rules', 'rules'];\n"), []);
  assert.deepEqual(run("const p = join(BANK, 'rules', 'x');\nconst q = join(BANK, 'rules', 'knowledge');\n"), []);
  assert.deepEqual(run("export const L = ['rules', 'knowledge', 'skills'];\n", 'bin/entity/layers.mjs'), []);
  assert.equal(run('const L = ["skills", "knowledge"];\n').length, 1);
  assert.deepEqual(run("for (const d of ['rules/global', 'knowledge/global', `${SKILLS_DIR}/global`, 'work']) mkdir(d);\n"),
    ['bin/x.mjs:1: layer-name array (rules, knowledge, skills) - review: use LAYERS from entity/layers.mjs']);
  assert.deepEqual(run("const L = ['rules/global'];\n"), []);
  assert.deepEqual(run("const L = ['rules', 'knowledge'];\n", 'tools/x.mjs'), []);
});

const checkTimeoutLiterals = files => {
  const bad = [];
  for (const [f, text] of files)
    for (const [i, line] of text.split('\n').entries()) {
      if (/^\s*\/\//.test(line)) continue;
      const literal = /\btimeout\w*\s*[:=]\s*[0-9_]+/i.test(line) || /setTimeout\(\w+,\s*[0-9_]+\)|Atomics\.wait\([^,]+,[^,]+,[^,]+,\s*[0-9_]+\)|sleep\(Math\.min\((?:\w+,\s*[0-9_]+|[0-9_]+,\s*\w+)\)/.test(line);
      if (literal && !/cfg\(|process\.env/.test(line)) bad.push(`${f}:${i + 1}: timeout literal - use cfg (bin/infra/config.mjs)`);
    }
  return bad;
};

test('structure[timeouts]: no numeric timeout literal in bin/, adapters/, tools/ and guards/ sources', t => {
  report(t, 'timeouts', checkTimeoutLiterals(new Map([...designFiles(), ...scopeFiles(['adapters', 'tools', 'guards'])].map(f => [f, src(f)]))));
});

test('structure[timeouts]: the rule fails by default (FAIL_MODE)', () => {
  assert.ok(FAIL_MODE.has('timeouts'), 'timeouts must be in FAIL_MODE');
});

test('checkTimeoutLiterals: timeout literals on synthetic input', () => {
  const run = text => checkTimeoutLiterals(new Map([['bin/x.mjs', text]]));
  assert.deepEqual(run('const a = 1;\nconst o = { timeout: 5000 };\n'), ['bin/x.mjs:2: timeout literal - use cfg (bin/infra/config.mjs)']);
  assert.deepEqual(run("const o = { timeout: cfg('timeouts.git_ms') };\nconst p = { timeout: Number(process.env.X) || 5000 };\n"), []);
  assert.deepEqual(run("db.exec('PRAGMA busy_timeout=5000');\nawait new Promise(r => setTimeout(r, ms));\n// timeout: 5000\n"), []);
  assert.deepEqual(run('Atomics.wait(flag, 0, 0);\n'), []);
  const lit = 'bin/x.mjs:1: timeout literal - use cfg (bin/infra/config.mjs)';
  assert.deepEqual(run('await new Promise(r => setTimeout(r, 50));\n'), [lit]);
  assert.deepEqual(run('await sleep(Math.min(pollMs, 25));\n'), [lit]);
  assert.deepEqual(run('Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);\n'), [lit]);
  assert.deepEqual(run("await new Promise(r => setTimeout(r, cfg('timeouts.bg_settle_ms')));\nawait sleep(Math.min(pollMs, Math.max(0, end - Date.now())));\n"), []);
  assert.deepEqual(run('function f(timeout = 2000) {}\n'), ['bin/x.mjs:1: timeout literal - use cfg (bin/infra/config.mjs)']);
  assert.deepEqual(run('const TIMEOUT_MS = 5000;\n'), ['bin/x.mjs:1: timeout literal - use cfg (bin/infra/config.mjs)']);
  assert.deepEqual(run('let timeoutMs = 60000;\n'), ['bin/x.mjs:1: timeout literal - use cfg (bin/infra/config.mjs)']);
});

const BOUNDARY_SHARED = 'bin/infra/detach.mjs';

const checkBoundary = files => {
  const bad = [];
  for (const [f, text] of files)
    for (const [i, line] of text.split('\n').entries())
      for (const { spec } of importSpecs(line))
        if (resolveSpec(f, spec).startsWith('bin/') && resolveSpec(f, spec) !== BOUNDARY_SHARED)
          bad.push(`${f}:${i + 1}: imports ${spec} - adapters and hooks spawn bin/bank.mjs and import only ${BOUNDARY_SHARED}`);
  return bad;
};

const boundaryFiles = () => new Map(['adapters', 'hooks'].filter(dir => existsSync(resolve(root, dir)))
  .flatMap(dir => walkFiles(dir, (_rel, name) => /\.(js|mjs|ts)$/.test(name) && !/\.test\.(js|mjs|ts)$/.test(name)))
  .map(rel => [rel, src(rel)]));

test('structure[boundary]: adapters and hooks import only bin/infra/detach.mjs from bin/', t => {
  report(t, 'boundary', checkBoundary(boundaryFiles()));
});

test('checkBoundary: bin/ imports on synthetic input', () => {
  const run = (text, path = 'adapters/a/b.js') => checkBoundary(new Map([[path, text]]));
  const tail = '- adapters and hooks spawn bin/bank.mjs and import only bin/infra/detach.mjs';
  assert.deepEqual(run("import fs from 'node:fs';\nimport { x } from '../../bin/paths.mjs';\n"), [`adapters/a/b.js:2: imports ../../bin/paths.mjs ${tail}`]);
  assert.deepEqual(run("import type { T } from '../../bin/x.mjs';\n", 'adapters/p/c.ts'), [`adapters/p/c.ts:1: imports ../../bin/x.mjs ${tail}`]);
  assert.deepEqual(run("const m = await import('../../bin/y.mjs');\n"), [`adapters/a/b.js:1: imports ../../bin/y.mjs ${tail}`]);
  assert.deepEqual(run("const SCRIPT = new URL('../../bin/bank.mjs', import.meta.url);\nconst P = join(ROOT, 'bin', 'bank.mjs');\n"), []);
  assert.deepEqual(run("import { execFile } from 'node:child_process';\nimport type { Plugin } from '@opencode-ai/plugin';\nimport './sibling.js';\n"), []);
  assert.deepEqual(run("import { detachBg } from '../../bin/infra/detach.mjs';\n"), []);
  assert.equal(run("import '../../bin/z.mjs';\nconst r = require('../../bin/w.cjs');\n").length, 2);
  const fakeT = { diagnostic() {} };
  assert.throws(() => report(fakeT, 'boundary', run("import { x } from '../../bin/paths.mjs';\n"), true), /structure\[boundary\]: 1 violation\(s\)/);
});

const DETACH_OWNER = 'bin/infra/detach.mjs';

const checkDetach = files => {
  const bad = [];
  for (const [f, text] of files)
    if (f !== DETACH_OWNER)
      for (const [i, line] of text.split('\n').entries())
        if (/\bdetached['"]?\s*:/.test(line)) bad.push(`${f}:${i + 1}: \`detached\` property outside ${DETACH_OWNER} - spawn through spawnDetached or detachBg`);
  return bad;
};

const detachFiles = () => new Map(['bin', 'adapters', 'hooks', 'guards'].filter(dir => existsSync(resolve(root, dir)))
  .flatMap(dir => walkFiles(dir, (_rel, name) => /\.(js|mjs)$/.test(name) && !/\.test\.(js|mjs)$/.test(name)))
  .map(rel => [rel, src(rel)]));

test('structure[detach]: only bin/infra/detach.mjs sets a detached spawn option', t => {
  report(t, 'detach', checkDetach(detachFiles()));
});

test('checkDetach: detached property on synthetic input', () => {
  const run = (text, path = 'bin/feature/x.mjs') => checkDetach(new Map([[path, text]]));
  assert.deepEqual(run("const a = 1;\nspawn('x', [], { detached: true, stdio: 'ignore' });\n"), ['bin/feature/x.mjs:2: `detached` property outside bin/infra/detach.mjs - spawn through spawnDetached or detachBg']);
  assert.deepEqual(run("spawn('x', [], { detached: true });\n", DETACH_OWNER), []);
  assert.deepEqual(run("// detached HEAD\nconst detachedHead = 1;\n"), []);
  assert.equal(run("spawn('x', [], { 'detached': true });\n").length, 1);
  assert.ok(FAIL_MODE.has('detach'), 'detach must be in FAIL_MODE');
  const fakeT = { diagnostic() {} };
  assert.throws(() => report(fakeT, 'detach', run("spawn('x', [], { detached: true });\n"), true), /structure\[detach\]: 1 violation\(s\)/);
});

const TOOL_FIXTURE_EXEMPTIONS = new Set([
  'tools/property-broken-demo/fixtures/broken-parsers/backlog-slug-idem.mjs',
  'tools/property-broken-demo/fixtures/broken-parsers/backlog-slug-len.mjs',
  'tools/property-broken-demo/fixtures/broken-parsers/run-date.mjs',
  'tools/property-broken-demo/fixtures/broken-parsers/run-project.mjs',
  'tools/property-broken-demo/fixtures/broken-parsers/run-re.mjs',
]);

const isAllowedToolImport = to =>
  to.startsWith('tools/') ||
  to.startsWith('bin/infra/') ||
  to.startsWith('bin/source/') ||
  /^guards\/.+\/check\.mjs$/.test(to);

const checkTools = files => {
  const bad = [];
  for (const [f, text] of files) {
    if (TOOL_FIXTURE_EXEMPTIONS.has(f)) continue;
    for (const [i, line] of text.split('\n').entries())
      for (const { spec } of importSpecs(line)) {
        const to = resolveSpec(f, spec);
        if (!isAllowedToolImport(to))
          bad.push(`${f}:${i + 1}: imports ${spec} - tools/ may import bin/infra/, bin/source/, guards/*/check.mjs, node: or npm packages only`);
      }
  }
  return bad;
};

const toolFiles = () => new Map(walkAllFiles('tools', (_rel, name) => /\.(js|mjs|ts)$/.test(name) && !/\.test\.(js|mjs|ts)$/.test(name)).map(rel => [rel, src(rel)]));

test('structure[tools]: tools/ imports only bin/infra, bin/source, guards/*/check.mjs, node: and npm packages', t => {
  report(t, 'tools', checkTools(toolFiles()));
});

test('checkTools: T2 allowed and forbidden imports on synthetic input', () => {
  assert.ok(FAIL_MODE.has('tools'), 'tools must be in FAIL_MODE');
  const run = (text, path = 'tools/a/a.mjs') => checkTools(new Map([[path, text]]));
  const tail = '- tools/ may import bin/infra/, bin/source/, guards/*/check.mjs, node: or npm packages only';
  assert.deepEqual(run("import { today } from '../../bin/infra/time.mjs';\nimport { calls } from '../../bin/source/signals.mjs';\nimport { g } from '../../guards/global/x/check.mjs';\nimport fs from 'node:fs';\nimport yaml from 'js-yaml';\n"), []);
  assert.deepEqual(run("import { x } from '../../bin/entity/log.mjs';\n"), [`tools/a/a.mjs:1: imports ../../bin/entity/log.mjs ${tail}`]);
  assert.deepEqual(run("import { x } from '../../eval/kit/run.mjs';\n"), [`tools/a/a.mjs:1: imports ../../eval/kit/run.mjs ${tail}`]);
  assert.deepEqual(run("import { x } from '../../guards/global/x/helper.mjs';\n"), [`tools/a/a.mjs:1: imports ../../guards/global/x/helper.mjs ${tail}`]);
  assert.equal(run("import '../../bin/feature/f.mjs';\nimport '../../bin/cmd/c.mjs';\nawait import('../../bin/bank.mjs');\n").length, 3);
  assert.deepEqual(run("import { ITEM_ID } from '../../../../bin/entity/backlog.mjs';\n", 'tools/property-broken-demo/fixtures/broken-parsers/backlog-slug-idem.mjs'), []);
  assert.deepEqual(run("import { ITEM_ID } from '../../../../bin/entity/backlog.mjs';\n", 'tools/a/fixtures/other.mjs'), [`tools/a/fixtures/other.mjs:1: imports ../../../../bin/entity/backlog.mjs ${tail}`]);
  assert.throws(() => report({ diagnostic() {} }, 'tools', run("import '../../bin/entity/e.mjs';\n"), true), /structure\[tools\]: 1 violation\(s\)/);
});

const checkToolsLeaf = files => {
  const bad = [];
  for (const [f, text] of files)
    for (const [i, line] of text.split('\n').entries())
      for (const { spec } of importSpecs(line))
        if (resolveSpec(f, spec).startsWith('tools/'))
          bad.push(`${f}:${i + 1}: imports ${spec} - tools/ is a leaf; nothing in bin/, adapters/, hooks/, eval/, guards/ may import it`);
  return bad;
};

const toolsLeafFiles = () => new Map(['bin', 'adapters', 'hooks', 'eval', 'guards']
  .filter(dir => existsSync(resolve(root, dir)))
  .flatMap(dir => walkFiles(dir, (rel, name) => /\.(js|mjs|ts)$/.test(name) && rel !== 'bin/map.test.mjs'))
  .map(rel => [rel, src(rel)]));

test('structure[tools-leaf]: nothing under bin/, adapters/, hooks/, eval/, guards/ imports tools/', t => {
  report(t, 'tools-leaf', checkToolsLeaf(toolsLeafFiles()));
});

test('checkToolsLeaf: tools/ imports across prod and test files on synthetic input', () => {
  assert.ok(FAIL_MODE.has('tools-leaf'), 'tools-leaf must be in FAIL_MODE');
  const tail = '- tools/ is a leaf; nothing in bin/, adapters/, hooks/, eval/, guards/ may import it';
  const run = (text, path = 'bin/feature/x.mjs') => checkToolsLeaf(new Map([[path, text]]));
  assert.deepEqual(run("import { x } from '../infra/util.mjs';\nimport fs from 'node:fs';\n"), []);
  assert.deepEqual(run("import { x } from '../../tools/a/a.mjs';\n"), [`bin/feature/x.mjs:1: imports ../../tools/a/a.mjs ${tail}`]);
  assert.deepEqual(run("const m = await import('../../tools/a/a.mjs');\n", 'bin/feature/x.test.mjs'), [`bin/feature/x.test.mjs:1: imports ../../tools/a/a.mjs ${tail}`]);
  assert.deepEqual(run("import '../../../tools/a/a.mjs';\n", 'eval/suites/s/run.mjs'), [`eval/suites/s/run.mjs:1: imports ../../../tools/a/a.mjs ${tail}`]);
  assert.deepEqual(run("import '../../../tools/a/a.mjs';\n", 'guards/global/g/check.test.mjs'), [`guards/global/g/check.test.mjs:1: imports ../../../tools/a/a.mjs ${tail}`]);
  assert.throws(() => report({ diagnostic() {} }, 'tools-leaf', run("import '../../tools/a/a.mjs';\n")), /structure\[tools-leaf\]: 1 violation\(s\)/);
});

const checkToolsLayout = files => {
  const bad = [];
  for (const [f, text] of files) {
    if (/^tools\/[^/]+\.(?:js|mjs|ts)$/.test(f)) {
      bad.push(`${f}: loose file in tools/ root - move it into tools/<name>/`);
      continue;
    }
    const fromTool = f.split('/')[1];
    for (const [i, line] of text.split('\n').entries())
      for (const { spec } of importSpecs(line)) {
        const to = resolveSpec(f, spec);
        if (to.startsWith('tools/')) {
          const toTool = to.split('/')[1];
          if (toTool !== fromTool)
            bad.push(`${f}:${i + 1}: imports ${spec} - tools/${fromTool}/ may not import tools/${toTool}/`);
        }
      }
  }
  return bad;
};

const toolLayoutFiles = () => {
  const files = toolFiles();
  for (const e of readdirSync(resolve(root, 'tools'), { withFileTypes: true }))
    if (e.isFile() && /\.(js|mjs|ts)$/.test(e.name)) files.set(`tools/${e.name}`, src(`tools/${e.name}`));
  return files;
};

test('structure[tools-layout]: no .mjs file in tools/ root and no cross-tool imports', t => {
  report(t, 'tools-layout', checkToolsLayout(toolLayoutFiles()));
});

test('checkToolsLayout: loose tools/ root files and cross-tool imports on synthetic input', () => {
  assert.ok(FAIL_MODE.has('tools-layout'), 'tools-layout must be in FAIL_MODE');
  const v = checkToolsLayout(new Map([
    ['tools/stray.mjs', 'export const x = 1;\n'],
    ['tools/a/a.mjs', "import { s } from './helper.mjs';\nimport { b } from '../b/b.mjs';\n"],
  ]));
  assert.deepEqual(v, [
    'tools/stray.mjs: loose file in tools/ root - move it into tools/<name>/',
    'tools/a/a.mjs:2: imports ../b/b.mjs - tools/a/ may not import tools/b/',
  ]);
  assert.throws(() => report({ diagnostic() {} }, 'tools-layout', [v[0]]), /structure\[tools-layout\]: 1 violation\(s\)/);
});

const TOOL_HEADER_RE = /^\/\/ Tool:\s*(.+?)\.\s+Run:\s*(.+?)\.\s+Used by:\s*(.+?)\.$/;

const checkToolHeaders = files => {
  const bad = [];
  for (const [f, text] of files) {
    const mEntry = f.match(/^tools\/([^/]+)\/\1\.mjs$/);
    if (!mEntry) continue;
    const name = mEntry[1];
    const lines = text.split('\n');
    const idx = lines[0]?.startsWith('#!') ? 1 : 0;
    const line = (lines[idx] ?? '').trimEnd();
    const m = line.match(TOOL_HEADER_RE);
    const expectedRun = `node tools/${name}/${name}.mjs`;
    const runOk = m && m[2].startsWith(expectedRun) && (m[2].length === expectedRun.length || m[2][expectedRun.length] === ' ');
    if (!m || !m[1].trim() || !runOk || !m[3].trim())
      bad.push(`${f}:${idx + 1}: missing or invalid header - expected "// Tool: <what>. Run: ${expectedRun} [args]. Used by: <who>."`);
  }
  return bad;
};

test('structure[tool-header]: every tools/<name>/<name>.mjs starts with a valid Tool/Run/Used by header', t => {
  report(t, 'tool-header', checkToolHeaders(toolFiles()));
});

test('checkToolHeaders: valid, shebang, missing and malformed headers on synthetic input', () => {
  assert.ok(FAIL_MODE.has('tool-header'), 'tool-header must be in FAIL_MODE');
  const tail = '- expected "// Tool: <what>. Run: node tools/a/a.mjs [args]. Used by: <who>."';
  const run = (text, path = 'tools/a/a.mjs') => checkToolHeaders(new Map([[path, text]]));
  assert.deepEqual(run('// Tool: does X. Run: node tools/a/a.mjs [--flag]. Used by: CI.\n'), []);
  assert.deepEqual(run('#!/usr/bin/env node\n// Tool: does X. Run: node tools/a/a.mjs. Used by: owner.\n'), []);
  assert.deepEqual(run('// helper\n', 'tools/a/helper.mjs'), []);
  assert.deepEqual(run('import fs from "node:fs";\n'), [`tools/a/a.mjs:1: missing or invalid header ${tail}`]);
  assert.deepEqual(run('#!/usr/bin/env node\nimport fs from "node:fs";\n'), [`tools/a/a.mjs:2: missing or invalid header ${tail}`]);
  assert.deepEqual(run('// Tool: does X. Run: node tools/other/other.mjs. Used by: CI.\n'), [`tools/a/a.mjs:1: missing or invalid header ${tail}`]);
  assert.deepEqual(run('// Tool: does X. Run: node tools/a/a.mjs.bak. Used by: CI.\n'), [`tools/a/a.mjs:1: missing or invalid header ${tail}`]);
  assert.deepEqual(run('// Tool: . Run: node tools/a/a.mjs. Used by: CI.\n'), [`tools/a/a.mjs:1: missing or invalid header ${tail}`]);
  assert.deepEqual(run('// Tool: does X. Run: node tools/a/a.mjs. Used by: .\n'), [`tools/a/a.mjs:1: missing or invalid header ${tail}`]);
  assert.throws(() => report({ diagnostic() {} }, 'tool-header', run('export const x = 1;\n')), /structure\[tool-header\]: 1 violation\(s\)/);
});

const checkEnvReaders = (files, names) => {
  const bad = [];
  const res = names.map(name => [name, new RegExp(String.raw`\b(?:process\.)?env(?:\.${name}\b|\[\s*['"]${name}['"]\s*\])`)]);
  for (const [f, text] of files) {
    if (f === 'bin/infra/config.mjs' || f === 'bin/testkit.mjs') continue;
    if (/^guards\/[^/]+\/[^/]+\/check\.mjs$/.test(f)) continue; // standalone guard subprocess; cannot import bin/infra/config.mjs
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

test('structure[envnames]: no config env name is read outside bin/infra/config.mjs in bin/, tools/ and guards/', t => {
  const cfg = readJson(resolve(root, 'config/defaults.json'));
  const names = Object.values(cfg).flatMap(g => Object.values(g).map(v => v.env)).filter(Boolean);
  report(t, 'envnames', checkEnvReaders(new Map([...designFiles(), ...scopeFiles(['tools', 'guards'])].map(f => [f, src(f)])), names));
});

test('structure[envnames]: the rule fails by default (FAIL_MODE)', () => {
  assert.ok(FAIL_MODE.has('envnames'), 'envnames must be in FAIL_MODE');
});

test('checkEnvReaders: env reads on synthetic input', () => {
  const names = ['BANK_GIT_TIMEOUT_MS', 'CLAUDE_CONFIG_DIR', 'MEMORY_BANK'];
  const run = (text, path = 'bin/x.mjs') => checkEnvReaders(new Map([[path, text]]), names);
  assert.deepEqual(run('const a = 1;\nconst x = process.env.BANK_GIT_TIMEOUT_MS;\n'), [
    'bin/x.mjs:2: env BANK_GIT_TIMEOUT_MS read outside bin/infra/config.mjs - use cfg(key)',
  ]);
  assert.deepEqual(run("const a = env.CLAUDE_CONFIG_DIR ? 1 : 0;\nconst b = env['CLAUDE_CONFIG_DIR'];\nconst c = process.env[ \"CLAUDE_CONFIG_DIR\" ];\n"), [
    'bin/x.mjs:1: env CLAUDE_CONFIG_DIR read outside bin/infra/config.mjs - use cfg(key)',
    'bin/x.mjs:2: env CLAUDE_CONFIG_DIR read outside bin/infra/config.mjs - use cfg(key)',
    'bin/x.mjs:3: env CLAUDE_CONFIG_DIR read outside bin/infra/config.mjs - use cfg(key)',
  ]);
  assert.deepEqual(run('const x = process.env.BANK_GIT_TIMEOUT_MS;\n', 'bin/infra/config.mjs'), []);
  assert.deepEqual(run('const x = process.env.BANK_GIT_TIMEOUT_MS;\n', 'bin/testkit.mjs'), []);
  assert.deepEqual(run('const x = process.env.MEMORY_BANK;\n', 'guards/global/skill-nudge/check.mjs'), []);
  assert.deepEqual(run('const a = process.env.BANK_GUARD_STATE_DIR;\nconst b = process.env.PATH;\nconst c = process.env.HOME;\n// process.env.MEMORY_BANK\n'), []);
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
  assert.deepEqual(run('const t = 5000;\nconst w = 185000;\nconst w2 = 185_000;\n'), [
    'adapters/x/bank.js:1: literal 5000 copies a config default - read config/defaults.json',
    'adapters/x/bank.js:2: literal 185000 copies a config default - read config/defaults.json',
    'adapters/x/bank.js:3: literal 185000 copies a config default - read config/defaults.json',
  ]);
  assert.deepEqual(run('JSON.stringify(v, null, 2);\n// 5000 ms\n'), []);
  assert.deepEqual(run('const a = 50000;\nconst b = 15000;\n'), []);
});


export const RUN_DIR_JOIN = /\bjoin\(\s*(?:R\??\.dir|runDir|rdir|S\.runDir|dir|d)\s*,\s*['`](?!\.\.')/;
test('curate modules take run-dir file names from runFiles, never join(<run dir>, <literal>)', () => {
  const files = tracked.filter(f => /^bin\/feature\/curate\/[^/]+\.mjs$/.test(f) && !f.endsWith('.test.mjs'));
  assert.ok(files.length > 5);
  const bad = files.flatMap(f => readFileSync(resolve(root, f), 'utf8').split('\n').map((l, i) => RUN_DIR_JOIN.test(l) ? `${f}:${i + 1}: ${l.trim()}` : null).filter(Boolean));
  assert.deepEqual(bad, []);
});

const SWALLOW_EMPTY_RE = /\bcatch\s*(?:\([a-zA-Z_]*\))?\s*\{\s*\}/;
const SWALLOW_RET_DEF_RE = /\bcatch\s*(?:\([a-zA-Z_]*\))?\s*\{\s*return(?:\s+(?:null|undefined|false|true|0|-1|''|""|\[\]|\{\}))?\s*;?\s*\}/;
const SWALLOW_PARSE_WRITE_RE = /\b(?:JSON\.parse|readJson|writeFileSync|appendFileSync|writeJson|renameSync|appendRunEnd|writeRoleEntry)\b/;
const SWALLOW_CLEANUP_RE = /\b(?:unlinkSync|rmSync|closeSync|kill)\b/;
const SWALLOW_SKIP_FILE = f => f.startsWith('bin/source/') || f.startsWith('guards/') || f === 'bin/cmd/guard.mjs' || /^bin\/feature\/(?:guard\/(?:agent-isolation|git-guard|guard-[^/]+)|session\/(?:context-check|log-stub)|work\/ledger-hook)\.mjs$/.test(f);

const SWALLOW_ALLOWLIST = new Map([
  ['bin/entity/cache.mjs', [{ pattern: /ignoreGitignoreError/, why: 'opt-in fail-open for hook/read-only cache probe' }]],
  ['bin/entity/guard-signal.mjs', [{ pattern: /appendFileSync\(file/, why: 'hook fail-open signal append' }]],
  ['bin/entity/role-map.mjs', [{ pattern: /appendFileSync\(roleMissLogPath/, why: 'hook fail-open miss log append (already logged to stderr)' }]],
  ['bin/entity/run-state.mjs', [{ pattern: /readJson\(f\); return !v/, why: 'statusUnreadable predicate probe returning true on corrupt status.json' }]],
  ['bin/feature/audit/audit-session-cost.mjs', [{ pattern: /\.meta\.json/, why: 'optional .meta.json sidecar probe for session cost' }]],
  ['bin/feature/audit/audit-snapshot.mjs', [{ pattern: /removeMeasureRows|JSON\.parse\(l\)/, why: 'falls through to keep.push(l), preserving unparsed lines' }]],
  ['bin/feature/audit/forever.mjs', [{ pattern: /Array\.isArray\(c\.prs\)/, why: 'corrupt/missing PR cache falls back to live gh fetch' }]],
  ['bin/feature/bank/check.mjs', [{ pattern: /installed_plugins\.json/, why: 'optional Claude plugin registry probe' }]],
  ['bin/feature/session/context.mjs', [{ pattern: /BG_SKIP_FILE/, why: 'hook fail-open (context always exits 0)' }]],
  ['bin/feature/curate/driver.mjs', [
    { pattern: /parsePrep/, why: 'ephemeral child CLI stdout JSON parse' },
    { pattern: /verifyResult/, why: 'ephemeral child CLI stdout JSON parse' },
  ]],
  ['bin/feature/curate/repair.mjs', [{ pattern: /JSON\.parse\(t\)/, why: 'manifestProblem predicate probe returning null on corrupt manifest' }]],
  ['bin/feature/curate/runner.mjs', [
    { pattern: /Array\.isArray\(j\)/, why: 'ephemeral Claude CLI stdout JSON parse; falls through to NDJSON line scan' },
    { pattern: /e\?\.type === 'result'/, why: 'ephemeral Claude CLI stdout NDJSON line parse' },
  ]],
  ['bin/feature/setup/setup-pstack.mjs', [
    { pattern: /readFileSync\(p, 'utf8'\)/, why: 'optional settings/plugin JSON probe during setup' },
    { pattern: /list\.stdout/, why: 'ephemeral agy plugin list CLI stdout JSON parse (error printed on null)' },
  ]],
  ['bin/infra/gh.mjs', [{ pattern: /execFileSync\('gh'/, why: 'ephemeral gh CLI stdout probe' }]],
  ['bin/infra/lock.mjs', [{ pattern: /renameSync\(lock, moved\)/, why: 'stale-lock steal race where another process won the rename' }]],
  ['tools/reconcile-session-cost/reconcile-session-cost.mjs', [
    { pattern: /readFileSync\(file, 'utf8'\)/, why: 'missing/unreadable transcript file or partial JSONL line skip' },
    { pattern: /urisJson/, why: 'SQLite workspace URI JSON parse with empty fallback' },
    { pattern: /agy_price_table/, why: 'config JSON parse falling back to empty table' },
  ]],
  ['bin/source/router.mjs', [{ pattern: /cached_tokens/, why: 'SQLite tokens JSON parse with 0 fallback' }]],
  ['bin/source/session-analysis.mjs', [
    { pattern: /out\.push\(JSON\.parse\(l\)\)/, why: 'partial/corrupt JSONL line skip' },
    { pattern: /readFileSync\(m, 'utf8'\)/, why: 'optional .meta.json sidecar probe' },
  ]],
  ['tools/session-audit/session-audit.mjs', [
    { pattern: /out\.push\(JSON\.parse\(l\)\)/, why: 'partial/corrupt JSONL line skip' },
    { pattern: /\.meta\.json/, why: 'optional .meta.json sidecar probe' },
  ]],
  ['tools/test-run/test-run.mjs', [{ pattern: /lockPath\(lockDir, 'cwd'\)/, why: 'best-effort diagnostic cwd breadcrumb in test lock dir' }]],
  ['adapters/agy/bank.mjs', [
    { pattern: /USER_INPUT/, why: 'hook fail-open transcript line JSON parse' },
    { pattern: /const parse = s =>/, why: 'hook fail-open CLI stdout JSON parse' },
  ]],
  ['adapters/opencode/bank.js', [
    { pattern: /'context', 'role'/, why: 'hook fail-open CLI stdout JSON parse' },
    { pattern: /JSON\.parse\(gitOut\)/, why: 'hook fail-open git-guard stdout JSON parse' },
    { pattern: /'context-check'/, why: 'hook fail-open context-check stdout JSON parse' },
  ]],
  ['adapters/opencode/harness.mjs', [{ pattern: /session_id\.split/, why: 'test harness stub mode input parse' }]],
]);

const swallowWindows = text => {
  const lines = text.split('\n'), hits = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\/\//.test(line)) continue;
    if (!SWALLOW_EMPTY_RE.test(line) && !SWALLOW_RET_DEF_RE.test(line)) continue;
    if (SWALLOW_CLEANUP_RE.test(line)) continue;
    const win = lines.slice(Math.max(0, i - 4), i + 1).filter(l => !/^\s*\/\//.test(l)).join('\n');
    if (SWALLOW_PARSE_WRITE_RE.test(win)) hits.push({ lineIndex: i, win });
  }
  return hits;
};

const checkSwallow = (files, allowlist = SWALLOW_ALLOWLIST) => {
  const bad = [];
  for (const [f, text] of files) {
    if (SWALLOW_SKIP_FILE(f)) continue;
    const allowed = allowlist.get(f) || [];
    for (const { lineIndex, win } of swallowWindows(text)) {
      if (allowed.some(a => a.pattern.test(win))) continue;
      bad.push(`${f}:${lineIndex + 1}: swallowed parse/write without reporting`);
    }
  }
  return bad;
};

test('structure[swallow]: stored-data parse/write errors in bin/, tools/, adapters/, eval/, guards/ are reported or allowlisted', t => {
  const files = new Map([...designFiles(), ...scopeFiles(['tools', 'adapters', 'eval', 'guards'])].map(f => [f, src(f)]));
  for (const [f, entries] of SWALLOW_ALLOWLIST) {
    const wins = files.has(f) ? swallowWindows(files.get(f)) : [];
    for (const { pattern, why } of entries) {
      if (!wins.some(w => pattern.test(w.win)))
        assert.fail(`stale swallow allowlist: ${f} (${pattern} - ${why}) matches no real swallow; drop it`);
    }
  }
  report(t, 'swallow', checkSwallow(files));
});

test('structure[swallow]: the rule fails by default (FAIL_MODE)', () => {
  assert.ok(FAIL_MODE.has('swallow'), 'swallow must be in FAIL_MODE');
});

test('checkSwallow: positives and false-positive exclusions on synthetic input', () => {
  const run = (text, path = 'bin/entity/x.mjs', allow = new Map()) => checkSwallow(new Map([[path, text]]), allow);
  assert.deepEqual(run('try { JSON.parse(raw); } catch {}\n'), ['bin/entity/x.mjs:1: swallowed parse/write without reporting']);
  assert.deepEqual(run('try {\n  writeFileSync(f, s);\n} catch { return false; }\n'), ['bin/entity/x.mjs:3: swallowed parse/write without reporting']);
  assert.deepEqual(run('try { JSON.parse(raw); } catch {}\n', 'bin/source/claude.mjs'), []);
  assert.deepEqual(run('try { JSON.parse(raw); } catch {}\n', 'bin/feature/guard/git-guard.mjs'), []);
  assert.deepEqual(run('try { JSON.parse(raw); } catch {}\n', 'guards/global/x/check.mjs'), []);
  assert.deepEqual(run('try { writeFileSync(f, s); } catch { unlinkSync(f); }\n'), []);
  assert.deepEqual(run('try { JSON.parse(raw); } catch (e) { console.error(e.message); }\n'), []);
  assert.deepEqual(run('try { JSON.parse(probe); } catch {}\n', 'bin/entity/x.mjs', new Map([['bin/entity/x.mjs', [{ pattern: /probe/, why: 'ok' }]]])), []);
});

const GIT_CALL_START_RE = /\b(?:execFileSync|spawnSync|execFile(?:Cb)?)\s*(?:\)\s*)?\(/;
const GIT_CALL_HEAD_RE = /\b(?:execFileSync|spawnSync|execFile(?:Cb)?)\s*(?:\)\s*)?\(\s*['"]git['"]/;
const GIT_TIMEOUT_OPT_RE = /\btimeout\b\s*(?::|[,}])/;

const checkGitTimeout = files => {
  const bad = [];
  for (const [f, text] of files) {
    if (f === 'bin/infra/git.mjs') continue;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*\/\//.test(line) || !GIT_CALL_START_RE.test(line)) continue;
      const head = lines.slice(i, i + 2).filter(l => !/^\s*\/\//.test(l)).join('\n');
      if (!GIT_CALL_HEAD_RE.test(head)) continue;
      const winLines = lines.slice(i, Math.min(lines.length, i + 7)).filter(l => !/^\s*\/\//.test(l));
      const end = winLines.findIndex((l, idx) => idx > 0 && /^\s*\);/.test(l));
      const win = (end >= 0 ? winLines.slice(0, end + 1) : winLines).join('\n');
      if (!GIT_TIMEOUT_OPT_RE.test(win)) bad.push(`${f}:${i + 1}: raw git probe without timeout - use gitMs()/gitLongMs() in bin/ or explicit timeout elsewhere`);
    }
  }
  return bad;
};

test('structure[git-timeout]: raw git probes have a timeout option', t => {
  const files = new Map([...designFiles(), ...scopeFiles(['tools', 'adapters', 'eval', 'guards'])].map(f => [f, src(f)]));
  report(t, 'git-timeout', checkGitTimeout(files));
});

test('structure[git-timeout]: the rule fails by default (FAIL_MODE) and checkGitTimeout flags missing timeout', () => {
  assert.ok(FAIL_MODE.has('git-timeout'), 'git-timeout must be in FAIL_MODE');
  const run = (text, path = 'bin/feature/x.mjs') => checkGitTimeout(new Map([[path, text]]));
  assert.deepEqual(run("execFileSync('git', ['status'], { cwd });\n"), ['bin/feature/x.mjs:1: raw git probe without timeout - use gitMs()/gitLongMs() in bin/ or explicit timeout elsewhere']);
  assert.deepEqual(run("const out = execFileSync(\n  'git',\n  ['diff'],\n  { cwd },\n);\n"), ['bin/feature/x.mjs:1: raw git probe without timeout - use gitMs()/gitLongMs() in bin/ or explicit timeout elsewhere']);
  assert.deepEqual(run("execFileSync('git', ['status'], { cwd, timeout: gitMs() });\n"), []);
  assert.deepEqual(run("promisify(execFileCb)('git', args, { cwd, timeout });\n"), []);
  assert.deepEqual(run("execFileSync('git', ['status'], { cwd });\n", 'bin/infra/git.mjs'), []);
  assert.throws(() => report({ diagnostic() {} }, 'git-timeout', run("spawnSync('git', ['init']);\n")), /structure\[git-timeout\]: 1 violation\(s\)/);
});

const guardDirs = () => {
  const out = [];
  const gRoot = resolve(root, 'guards');
  if (!existsSync(gRoot)) return out;
  for (const scope of readdirSync(gRoot, { withFileTypes: true })) {
    if (!scope.isDirectory()) continue;
    for (const id of readdirSync(resolve(gRoot, scope.name), { withFileTypes: true })) {
      if (!id.isDirectory()) continue;
      const dir = `guards/${scope.name}/${id.name}`;
      out.push({ dir, files: readdirSync(resolve(root, dir)) });
    }
  }
  return out;
};

const checkGuardParity = entries => {
  const bad = [];
  for (const { dir, files } of entries) {
    if (!files.includes('GUARD.md')) bad.push(`${dir}: missing GUARD.md`);
    if (!files.some(f => f.endsWith('.test.mjs'))) bad.push(`${dir}: missing *.test.mjs`);
  }
  return bad;
};

test('structure[guard-parity]: every guards/<scope>/<id>/ has GUARD.md and *.test.mjs', t => {
  report(t, 'guard-parity', checkGuardParity(guardDirs()));
});

test('structure[guard-parity]: the rule fails by default (FAIL_MODE) and checkGuardParity flags missing files', () => {
  assert.ok(FAIL_MODE.has('guard-parity'), 'guard-parity must be in FAIL_MODE');
  assert.deepEqual(checkGuardParity([{ dir: 'guards/global/x', files: ['GUARD.md', 'x.test.mjs'] }]), []);
  assert.deepEqual(checkGuardParity([{ dir: 'guards/global/x', files: ['GUARD.md'] }]), ['guards/global/x: missing *.test.mjs']);
  assert.deepEqual(checkGuardParity([{ dir: 'guards/global/x', files: ['x.test.mjs'] }]), ['guards/global/x: missing GUARD.md']);
  assert.throws(() => report({ diagnostic() {} }, 'guard-parity', ['guards/global/x: missing *.test.mjs']), /structure\[guard-parity\]: 1 violation\(s\)/);
});

const TOOL_CAP_OWNER = 'guards/global/tool-cap-block/caps.mjs';
const TOOL_CAP_READERS = [
  'guards/global/tool-cap-block/check.mjs',
  'guards/global/tool-cap-warn/check.mjs',
  'guards/global/tool-call-inject/check.mjs',
];

const promptAgentDefs = () => {
  const out = [];
  const walk = rel => {
    const abs = resolve(root, rel);
    if (!existsSync(abs)) return;
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (child === 'prompts/archive') continue;
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith('.md') && rel.endsWith('/agents')) {
        const { fm } = parseFrontmatter(readFileSync(resolve(root, child), 'utf8'));
        const name = typeof fm?.name === 'string' ? fm.name.trim() : '';
        out.push({ file: child, name });
      }
    }
  };
  walk('prompts');
  return out.sort((a, b) => a.file.localeCompare(b.file));
};

const parseCapGuard = text => {
  const capsMatch = text.match(/const\s+CAPS\s*=\s*\{([\s\S]*?)\};/);
  const defMatch = text.match(/const\s+DEFAULT_CAP\s*=\s*(\d+)\s*;/);
  if (!capsMatch || !defMatch) return null;
  const caps = {};
  for (const m of capsMatch[1].matchAll(/(?:'([^']+)'|"([^"]+)"|([A-Za-z0-9_-]+))\s*:\s*(-?\d+)/g)) {
    const key = m[1] ?? m[2] ?? m[3];
    caps[key] = Number(m[4]);
  }
  return { caps, defaultCap: Number(defMatch[1]) };
};

const importsOf = (path, text) => [...text.matchAll(/^import\s[^;]*?from\s+'(\.[^']+)'/gm)].map(m => posix.join(posix.dirname(path), m[1]));

const checkAgentCaps = ({ promptAgents, workerRoles, owner: [ownerPath, ownerText], readers }) => {
  const bad = [];
  const required = new Set(workerRoles);
  for (const { file, name } of promptAgents) {
    if (!name) bad.push(`${file}: missing frontmatter name`);
    else required.add(name);
  }
  const spec = parseCapGuard(ownerText);
  if (!spec || !Number.isInteger(spec.defaultCap) || spec.defaultCap <= 0) bad.push(`${ownerPath}: unreadable CAPS or DEFAULT_CAP`);
  else for (const name of [...required].sort()) {
    const cap = spec.caps[name];
    if (!Object.hasOwn(spec.caps, name) || !Number.isInteger(cap) || cap <= 0) bad.push(`${ownerPath}: missing explicit cap for agent "${name}"`);
  }
  for (const [path, text] of readers) {
    if (/const\s+(?:CAPS|DEFAULT_CAP)\s*=/.test(text)) bad.push(`${path}: declares its own cap table; import it from ${ownerPath}`);
    if (!importsOf(path, text).includes(ownerPath)) bad.push(`${path}: does not import ${ownerPath}`);
  }
  return bad;
};

test('structure[agent-caps]: every prompt-defined agent and worker role has an explicit cap in the one tool-cap table every tool-cap guard imports', t => {
  const workerRoles = Object.entries(ROLE_MODES).filter(([, m]) => m === 'worker').map(([r]) => r);
  const src = (/** @type {string} */ p) => /** @type {[string, string]} */ ([p, readFileSync(resolve(root, p), 'utf8')]);
  report(t, 'agent-caps', checkAgentCaps({ promptAgents: promptAgentDefs(), workerRoles, owner: src(TOOL_CAP_OWNER), readers: TOOL_CAP_READERS.map(src) }));
});

test('structure[agent-caps]: the rule fails by default (FAIL_MODE) and checkAgentCaps flags omissions, private tables and missing imports', () => {
  assert.ok(FAIL_MODE.has('agent-caps'), 'agent-caps must be in FAIL_MODE');
  const owner = /** @type {[string, string]} */ (['guards/global/o/caps.mjs', "export const CAPS = { a: 50, b: 60 };\nexport const DEFAULT_CAP = 60;\n"]);
  const goodReader = /** @type {[string, string]} */ (['guards/global/r/check.mjs', "import { capFor } from '../o/caps.mjs';\n"]);
  const privateReader = /** @type {[string, string]} */ (['guards/global/p/check.mjs', "const CAPS = { a: 50 };\nconst DEFAULT_CAP = 60;\n"]);
  const agents = [{ file: 'prompts/agents/a.md', name: 'a' }];
  assert.deepEqual(checkAgentCaps({ promptAgents: agents, workerRoles: ['b'], owner, readers: [goodReader] }), []);
  assert.deepEqual(
    checkAgentCaps({ promptAgents: [{ file: 'prompts/agents/new-agent.md', name: 'new-agent' }], workerRoles: [], owner, readers: [] }),
    ['guards/global/o/caps.mjs: missing explicit cap for agent "new-agent"'],
  );
  assert.deepEqual(
    checkAgentCaps({ promptAgents: agents, workerRoles: [], owner, readers: [privateReader] }),
    [
      'guards/global/p/check.mjs: declares its own cap table; import it from guards/global/o/caps.mjs',
      'guards/global/p/check.mjs: does not import guards/global/o/caps.mjs',
    ],
  );
  assert.throws(() => report({ diagnostic() {} }, 'agent-caps', ['g1: missing explicit cap for agent "new-agent"']), /structure\[agent-caps\]: 1 violation\(s\)/);
});

const FEATURE_DOMAIN_DAG = {
  live: ['audit', 'bank', 'guard', 'session', 'ui', 'work'],
  setup: ['bank'],
  work: ['audit'],
  audit: ['bank', 'curate'],
  curate: ['bank'],
  bank: ['guard', 'session'],
  guard: [],
  session: [],
  ui: [],
};
const featureDomainOf = p => p.match(/^bin\/feature\/([^/]+)\/.*\.mjs$/)?.[1] ?? null;
const checkFeatureAcyclic = g => {
  const bad = [];
  const domGraph = new Map(Object.keys(FEATURE_DOMAIN_DAG).map(d => [d, []]));
  for (const [f, es] of g) {
    if (!f.startsWith('bin/feature/')) continue;
    const fromDom = featureDomainOf(f);
    if (!fromDom) {
      bad.push(`${f}: production file in bin/feature/ root - move into a domain folder`);
      continue;
    }
    if (!domGraph.has(fromDom)) domGraph.set(fromDom, []);
    for (const { t, at } of es) {
      if (!t.startsWith('bin/feature/')) continue;
      const toDom = featureDomainOf(t);
      if (!toDom) {
        bad.push(`${at}: imports bin/feature/ root (${t})`);
        continue;
      }
      if (fromDom === toDom) continue;
      domGraph.get(fromDom).push({ t: toDom, at });
      const allowed = Object.hasOwn(FEATURE_DOMAIN_DAG, fromDom) ? FEATURE_DOMAIN_DAG[fromDom] : [];
      if (!allowed.includes(toDom)) {
        bad.push(`${at}: feature domain ${fromDom} imports ${toDom} (${t}) - not in FEATURE_DOMAIN_DAG (${allowed.join(', ') || 'none'})`);
      }
    }
  }
  const cycle = findCycle(domGraph);
  if (cycle) bad.push(`feature domain cycle ${cycle.join(' -> ')} - break it by moving shared code down to bin/entity/`);
  return bad;
};

test('structure[feature-acyclic]: bin/feature has no root prod files and domain imports follow the acyclic DAG', t => {
  report(t, 'feature-acyclic', checkFeatureAcyclic(graphOf()));
});

test('checkFeatureAcyclic: root files, undeclared edges and cycles on synthetic graphs', () => {
  assert.ok(FAIL_MODE.has('feature-acyclic'), 'feature-acyclic must be in FAIL_MODE');
  const run = obj => checkFeatureAcyclic(graphFrom(new Map(Object.entries(obj))));
  assert.deepEqual(run({
    'bin/feature/live/a.mjs': "import '../bank/b.mjs';\n",
    'bin/feature/bank/b.mjs': "import '../guard/c.mjs';\n",
    'bin/feature/guard/c.mjs': '',
  }), []);
  assert.deepEqual(run({ 'bin/feature/stray.mjs': '' }), [
    'bin/feature/stray.mjs: production file in bin/feature/ root - move into a domain folder',
  ]);
  assert.deepEqual(run({
    'bin/feature/guard/a.mjs': "import '../bank/b.mjs';\n",
    'bin/feature/bank/b.mjs': '',
  }), [
    'bin/feature/guard/a.mjs:1: feature domain guard imports bank (bin/feature/bank/b.mjs) - not in FEATURE_DOMAIN_DAG (none)',
  ]);
  const c2 = run({
    'bin/feature/bank/a.mjs': "import '../guard/b.mjs';\n",
    'bin/feature/guard/b.mjs': "import '../bank/a.mjs';\n",
  });
  assert.ok(c2.some(m => /^feature domain cycle /.test(m)), c2.join('\n'));
  const c3 = run({
    'bin/feature/bank/a.mjs': "import '../guard/b.mjs';\n",
    'bin/feature/guard/b.mjs': "import '../setup/c.mjs';\n",
    'bin/feature/setup/c.mjs': "import '../bank/a.mjs';\n",
  });
  assert.ok(c3.some(m => /^feature domain cycle /.test(m)), c3.join('\n'));
  assert.throws(() => report({ diagnostic() {} }, 'feature-acyclic', ['bin/feature/stray.mjs: bad']), /structure\[feature-acyclic\]: 1 violation\(s\)/);
});
