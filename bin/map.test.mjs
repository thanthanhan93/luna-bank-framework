import { test } from 'node:test';
import { readJson } from './util.mjs';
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

test('map.md: every backticked name() exists in bin/*.mjs, bin/cmd/*.mjs or adapters/opencode/*.js', () => {
  const files = [...readdirSync(resolve(root, 'bin')).filter(f => f.endsWith('.mjs')).map(f => resolve(root, 'bin', f)),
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

// CLAUDE.md ## Design rules, enforced below: layered one-way imports (entry -> domain -> leaf owners, no cycles)
// and one owner per invariant (a shared format/constant lives in exactly one module; everyone else imports it).
const LEAVES = ['bin/paths.mjs', 'bin/frontmatter.mjs', 'bin/logs.mjs', 'bin/secrets.mjs', 'bin/time.mjs', 'bin/util.mjs', 'bin/curate-lib.mjs', 'bin/tokens.mjs'];
const designFiles = () => [
  ...readdirSync(resolve(root, 'bin')).filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs') && f !== 'testkit.mjs').map(f => `bin/${f}`),
  ...readdirSync(resolve(root, 'bin/cmd')).filter(f => f.endsWith('.mjs')).map(f => `bin/cmd/${f}`),
];
const src = f => readFileSync(resolve(root, f), 'utf8');
const resolveSpec = (from, spec) => { // 'bin/cmd/x.mjs' + '../paths.mjs' -> 'bin/paths.mjs'
  const parts = from.split('/').slice(0, -1);
  for (const s of spec.split('/')) { if (s === '.') continue; if (s === '..') parts.pop(); else parts.push(s); }
  return parts.join('/');
};
const graphOf = () => { // edges from relative imports (static `from` and dynamic `import()`), file:line per edge
  const g = new Map(designFiles().map(f => [f, []]));
  for (const f of g.keys()) for (const [i, line] of src(f).split('\n').entries())
    for (const m of line.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g)) {
      const t = resolveSpec(f, m[1]);
      if (g.has(t) && t !== f) g.get(f).push({ t, at: `${f}:${i + 1}` });
    }
  return g;
};

test('design rules: one-way imports (acyclic, nothing imports the entry, leaves import leaves only)', () => {
  const g = graphOf(), bad = [];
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
  if (cycle) bad.push(`cycle ${cycle.join(' -> ')} - break it by moving the shared piece down a layer`);
  for (const [f, es] of g) for (const { t, at } of es) {
    if ((t === 'bin/bank.mjs' || t === 'bin/registry.mjs') && !(f === 'bin/bank.mjs' && t === 'bin/registry.mjs'))
      bad.push(`${at}: ${f} imports ${t} - entry modules take no importers; move the shared piece down a layer`);
    if (LEAVES.includes(f) && !LEAVES.includes(t))
      bad.push(`${at}: leaf ${f} imports non-leaf ${t} - leaves import only leaf owners; route through a domain module or push the code into a leaf`);
  }
  assert.ok(!bad.length, `violates CLAUDE.md ## Design rules (one-way imports):\n${bad.join('\n')}`);
});

test('design rules: one owner per invariant', () => {
  const OWNERS = [ // re: matches the invariant's defining source text, so a private copy is caught even renamed
    { owner: 'bin/logs.mjs', invariant: 'log filename format <yyyy-mm-dd>-<hhmm>-<slug>', re: '\\\\d\\{4\\}-\\\\d\\{2\\}-\\\\d\\{2\\}' },
    { owner: 'bin/logs.mjs', invariant: 'stub filename format (-stub-<id>)', re: '\\\\d\\{4\\}-stub-' },
    { owner: 'bin/util.mjs', invariant: 'BANK_BG guard name', re: "'BANK_BG'" },
    { owner: 'bin/frontmatter.mjs', invariant: 'frontmatter parse (FM_RE)', re: '\\^---\\\\r\\?\\\\n' },
    { owner: 'bin/frontmatter.mjs', invariant: 'curated: stamp parsing', re: 'String\\(fm\\?\\.curated' },
    { owner: 'bin/secrets.mjs', invariant: 'secret scan regexes (SECRETS)', re: 'AKIA\\[0-9A-Z\\]\\{16\\}' },
    { owner: 'bin/paths.mjs', invariant: 'output budget constant (OUT_MAX)', re: 'OUT_MAX\\s*=' },
    { owner: 'bin/paths.mjs', invariant: 'curate cache dir (CURATE_CACHE)', re: "'\\.cache',\\s*'curate'" },
  ];
  const bad = [];
  for (const { owner, invariant, re } of OWNERS) {
    const found = [];
    for (const f of designFiles()) for (const [i, line] of src(f).split('\n').entries())
      if (new RegExp(re).test(line)) found.push(`${f}:${i + 1}`);
    if (!(found.length === 1 && found[0].startsWith(`${owner}:`)))
      bad.push(`invariant '${invariant}' must live only in ${owner}, found in: ${found.join(', ') || 'nowhere (owner lost it)'}`);
  }
  assert.ok(!bad.length, `violates CLAUDE.md ## Design rules (one owner per invariant):\n${bad.join('\n')}`);
});
