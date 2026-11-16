import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkbank, g, runT } from '../../testkit.mjs';
import { extractKeywords } from './repo-grep.mjs';
import { runFiles } from '../../entity/run.mjs';
import { putIn } from '../../testkit.mjs';

const RUN_ID = '20260101-120000-p';

function makeRun(b, runId = RUN_ID, project = 'p') {
  const rDir = join(b, '.cache', 'curate', runId);
  mkdirSync(rDir, { recursive: true });
  writeFileSync(join(rDir, 'units.json'), JSON.stringify({ project, run: runId }));
  return rDir;
}

test('curate-repo-grep: extractKeywords parses identifiers, camelCase, snake_case, backticked, file names', () => {
  const text = 'Use `handleRequest` in auth/jwt_service.mjs or UserModel and processData';
  const kw = extractKeywords(text);
  assert.ok(kw.includes('handleRequest'));
  assert.ok(kw.includes('auth/jwt_service.mjs') || (kw.includes('jwt_service.mjs') && kw.includes('jwt_service')));
  assert.ok(kw.includes('UserModel'));
  assert.ok(kw.includes('processData'));
});

test('curate-repo-grep: missing claims-fact.json exits 1', () => {
  const b = mkbank();
  makeRun(b);

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 1);
});

test('curate-repo-grep: ungrepped when no repo path found', () => {
  const b = mkbank();
  const rDir = makeRun(b);
  const claims = [{ id: 'f1', line: 10, section: 'Facts', claim: 'User login with authService', scope: 'p', log: '2026-01-01-log.md' }];
  putIn(runFiles(rDir).claimsFact, JSON.stringify(claims));

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 0);
  const out = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
  assert.equal(out.length, 1);
  assert.equal(out[0].ungrepped, true);
  assert.equal(out[0].grep, undefined);
});

test('curate-repo-grep: greps claims with and without a file:line citation', () => {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  writeFileSync(join(repo, 'auth.js'), 'export const authService = 1;\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');

  const pOverview = join(b, 'knowledge', 'p');
  mkdirSync(pOverview, { recursive: true });
  writeFileSync(join(pOverview, 'overview.md'), `---\nsummary: test\n---\n## Repo path\n${repo}\n`);

  const rDir = makeRun(b);

  const claims = [
    { id: 'f1', line: 10, section: 'Facts', claim: 'Found bug in src/auth.js:42 authService logic', scope: 'p', log: '2026-01-01-log.md' },
    { id: 'f2', line: 11, section: 'Facts', claim: 'Uses authService component', scope: 'p', log: '2026-01-01-log.md' },
  ];
  putIn(runFiles(rDir).claimsFact, JSON.stringify(claims));

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 0);
  const out = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
  assert.equal(out.length, 2);
  // f1 cites file:line and is still grepped
  assert.ok(out[0].grep.hits.some(h => h.file === 'auth.js'));
  // f2 matched authService
  assert.equal(out[1].grep.count >= 1, true);
  assert.equal(out[1].grep.generic, false);
  assert.ok(out[1].grep.hits.some(h => h.file === 'auth.js' && h.text.includes('authService')));
});

test('curate-repo-grep: BANK_GREP_TIMEOUT_MS bounds the rg calls', () => {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  writeFileSync(join(repo, 'auth.js'), 'export const authService = 1;\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');
  const pOverview = join(b, 'knowledge', 'p');
  mkdirSync(pOverview, { recursive: true });
  writeFileSync(join(pOverview, 'overview.md'), `---\nsummary: test\n---\n## Repo path\n${repo}\n`);
  const rDir = makeRun(b);
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'Uses authService component', scope: 'p', log: '2026-01-01-log.md' },
  ]));
  const fakeBin = tmp();
  writeFileSync(join(fakeBin, 'rg'), '#!/bin/sh\nsleep 0.4\necho "x.js:1:authService"\n', { mode: 0o755 });
  const runGrep = env => spawnSync('node', [SCRIPT, 'curate', 'grep', '--run', RUN_ID], { env, cwd: tmp(), encoding: 'utf8' });
  const claim = () => JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'))[0];
  const hits = () => claim().grep.hits;
  const env = { ...process.env, MEMORY_BANK: b, PATH: `${fakeBin}:${process.env.PATH}`, BANK_GREP_TIMEOUT_MS: '100' };

  assert.equal(runGrep(env).status, 0);
  assert.equal(claim().ungrepped, true); // rg killed at 100 ms: a failed grep, not zero hits
  delete env.BANK_GREP_TIMEOUT_MS;
  assert.equal(runGrep(env).status, 0);
  assert.equal(hits().some(h => h.file === 'x.js'), true); // default lets the 0.4 s rg finish
});

test('curate-repo-grep: 50+ matches marks generic: true', () => {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  const manyLines = Array.from({ length: 60 }, (_, i) => `const fooBarItem${i} = 1;`).join('\n');
  writeFileSync(join(repo, 'many.js'), manyLines);
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');

  const pOverview = join(b, 'knowledge', 'p');
  mkdirSync(pOverview, { recursive: true });
  writeFileSync(join(pOverview, 'overview.md'), `---\nsummary: test\n---\n## Repo path\n${repo}\n`);

  const rDir = makeRun(b);

  const claims = [
    { id: 'f1', line: 10, section: 'Facts', claim: 'Check fooBarItem in file', scope: 'p', log: '2026-01-01-log.md' },
  ];
  putIn(runFiles(rDir).claimsFact, JSON.stringify(claims));

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 0);
  const out = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
  assert.equal(out[0].grep.generic, true);
  assert.equal(out[0].grep.count >= 50, true);
  assert.equal(out[0].grep.hits.length <= 5, true);
});

test('curate-repo-grep: extractKeywords drops common stopwords', () => {
  const kw = extractKeywords('this note claim with that file helperFunc');
  for (const w of ['this', 'note', 'claim', 'with', 'that', 'file']) {
    assert.equal(kw.includes(w), false, `stopword "${w}" should be dropped`);
  }
  assert.ok(kw.includes('helperFunc'), 'distinctive identifier should remain');
});

test('curate-repo-grep: generic decided per term, count from most distinctive term', () => {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  const manyLines = Array.from({ length: 60 }, (_, i) => `const fooBarItem${i} = 1;`).join('\n');
  writeFileSync(join(repo, 'many.js'), manyLines);
  writeFileSync(join(repo, 'util.js'), 'export function helperFunc() {}\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');

  const pOverview = join(b, 'knowledge', 'p');
  mkdirSync(pOverview, { recursive: true });
  writeFileSync(join(pOverview, 'overview.md'), `---\nsummary: test\n---\n## Repo path\n${repo}\n`);

  const rDir = makeRun(b);
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'fooBarItem with helperFunc', scope: 'p', log: '2026-01-01-log.md' },
  ]));

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 0);
  const out = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
  assert.equal(out[0].grep.generic, false, 'rarest term has 1 hit, not generic');
  assert.equal(out[0].grep.count, 1, 'count is the rarest term hit count, not summed');
});

test('curate-repo-grep: repo path tolerates backticks and trailing punctuation', () => {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  writeFileSync(join(repo, 'util.js'), 'export function tickHelper() {}\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');

  const pOverview = join(b, 'knowledge', 'p');
  mkdirSync(pOverview, { recursive: true });
  writeFileSync(join(pOverview, 'overview.md'), `---\nsummary: test\n---\n## Repo path\n\`${repo}\`.\n`);

  const rDir = makeRun(b);
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'tickHelper runs quickly', scope: 'p', log: '2026-01-01-log.md' },
  ]));

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 0);
  const out = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
  assert.ok(out[0].grep && out[0].grep.count >= 1, 'expected grep hits from backticked repo path with trailing period');
});

test('curate-repo-grep: git log --grep commits become hits with shape {file: sha, line: 0, text: subject}', () => {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  writeFileSync(join(repo, 'util.js'), 'export function gitHelper() {}\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'add gitHelper util');

  const pOverview = join(b, 'knowledge', 'p');
  mkdirSync(pOverview, { recursive: true });
  writeFileSync(join(pOverview, 'overview.md'), `---\nsummary: test\n---\n## Repo path\n${repo}\n`);

  const rDir = makeRun(b);
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'gitHelper added recently', scope: 'p', log: '2026-01-01-log.md' },
  ]));

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 0);
  const out = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
  assert.ok(
    out[0].grep.hits.some(h => h.line === 0 && /^[0-9a-f]{7,40}$/.test(h.file) && h.text.includes('gitHelper')),
    'expected a git log hit {file: sha, line: 0, text: subject}'
  );
});

test('curate-repo-grep: resolves the real overview pointer line with parenthesised default path', () => {
  const b = mkbank();
  const pOverview = join(b, 'knowledge', 'luna-bank-framework');
  mkdirSync(pOverview, { recursive: true });
  // verbatim from the real knowledge/luna-bank-framework/overview.md pointer
  writeFileSync(join(pOverview, 'overview.md'),
    '---\nsummary: test\n---\nRepo: `$BANK_FRAMEWORK` (default ~/workspace/luna-bank-framework). Docs in repo: `docs/adr/0032-memory-bank.md`, `docs/spec/memory/`.\n');

  const r = spawnSync('node', ['-e',
    `import(${JSON.stringify(new URL('./repo-grep.mjs', import.meta.url).pathname)}).then(m => console.log(m.resolveRepoPath('luna-bank-framework')));`,
  ], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), join(homedir(), 'workspace/luna-bank-framework'));
});

test('curate-repo-grep: each claim uses its scope repo, unknown scope has no evidence', () => {
  const b = mkbank(), alpha = tmp(), beta = tmp();
  writeFileSync(join(alpha, 'alpha.txt'), 'QuasarWidget alpha\n');
  writeFileSync(join(beta, 'beta.txt'), 'QuasarWidget beta\n');
  for (const r of [alpha, beta]) { g(r, 'init', '-q'); g(r, 'add', '.'); g(r, 'commit', '-q', '-m', 'init'); }
  for (const [scope, repo] of [['p', alpha], ['beta', beta]]) {
    mkdirSync(join(b, 'knowledge', scope), { recursive: true });
    writeFileSync(join(b, 'knowledge', scope, 'overview.md'), `## Repo path\n${repo}\n`);
  }
  const dir = makeRun(b);
  putIn(runFiles(dir).claimsFact, JSON.stringify(['p', 'beta', 'unknown'].map(scope => ({ scope, log: 'x.md', claim: 'QuasarWidget' }))));
  assert.equal(runT(b, 'curate', 'grep', '--run', RUN_ID).status, 0);
  const claims = JSON.parse(readFileSync(runFiles(dir).claimsGrepped, 'utf8'));
  assert.deepEqual(claims[0].grep.hits.map(h => h.file), ['alpha.txt']);
  assert.deepEqual(claims[1].grep.hits.map(h => h.file), ['beta.txt']);
  assert.equal(claims[2].ungrepped, true);
  assert.equal(claims[2].grep, undefined);
});

function repoBank(file, text) {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  writeFileSync(join(repo, file), text);
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');
  mkdirSync(join(b, 'knowledge', 'p'), { recursive: true });
  writeFileSync(join(b, 'knowledge', 'p', 'overview.md'), `---\nsummary: test\n---\n## Repo path\n${repo}\n`);
  const rDir = makeRun(b);
  return { b, repo, rDir };
}
const grepOut = (b, rDir, claim) => {
  putIn(runFiles(rDir).claimsFact, JSON.stringify([{ id: 'f1', line: 10, section: 'Facts', claim, scope: 'p', log: '2026-01-01-log.md' }]));
  assert.equal(runT(b, 'curate', 'grep', '--run', RUN_ID).status, 0);
  return JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'))[0];
};

test('curate-repo-grep: a keyword starting with - is searched as a literal string', () => {
  const { b, rDir } = repoBank('cli.sh', 'rm -rf build\n');
  const c = grepOut(b, rDir, 'The cleanup runs `-rf`');
  assert.ok(c.grep?.hits.some(h => h.file === 'cli.sh' && h.text.includes('-rf')), JSON.stringify(c));
});

test('curate-repo-grep: an rg error reads as ungrepped, not zero hits', () => {
  const { b, rDir } = repoBank('auth.js', 'export const authService = 1;\n');
  const fakeBin = tmp();
  writeFileSync(join(fakeBin, 'rg'), '#!/bin/sh\n[ "$1" = "--version" ] && echo rg-fake && exit 0\nexit 2\n', { mode: 0o755 });
  putIn(runFiles(rDir).claimsFact, JSON.stringify([{ id: 'f1', line: 10, section: 'Facts', claim: 'Uses authService component', scope: 'p', log: '2026-01-01-log.md' }]));
  const env = { ...process.env, MEMORY_BANK: b, PATH: `${fakeBin}:${process.env.PATH}` };
  assert.equal(spawnSync('node', [SCRIPT, 'curate', 'grep', '--run', RUN_ID], { env, cwd: tmp(), encoding: 'utf8' }).status, 0);
  const c = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'))[0];
  assert.equal(c.ungrepped, true, JSON.stringify(c));
  assert.equal(c.grep, undefined);
});

test('curate-repo-grep: a project overview without ## Repo path is a gap; stub cwd is never used', () => {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  writeFileSync(join(repo, 'util.js'), 'export function helperFunc() {}\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');
  const stubName = '2026-01-01-0100-stub-cls1234.md';
  mkdirSync(join(b, 'work', 'p', 'log'), { recursive: true });
  writeFileSync(join(b, 'work', 'p', 'log', stubName), `# Log stub\ncwd: ${repo}\nsession: cls1234\n`);
  const rDir = makeRun(b);
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'helperFunc runs quickly', scope: 'p', log: stubName },
  ]));
  assert.equal(runT(b, 'curate', 'grep', '--run', RUN_ID).status, 0);
  const c = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'))[0];
  assert.equal(c.ungrepped, true, JSON.stringify(c));
  assert.equal(c.gap, 'no-repo-path');
  assert.equal(c.grep, undefined);
});

test('curate-repo-grep: global claims are never grepped, even when knowledge/global/overview.md names a repo', () => {
  const { b, repo, rDir } = repoBank('util.js', 'export function helperFunc() {}\n');
  mkdirSync(join(b, 'knowledge', 'global'), { recursive: true });
  writeFileSync(join(b, 'knowledge', 'global', 'overview.md'), `## Repo path\n${repo}\n`);
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'helperFunc runs quickly', scope: 'global', log: 'x.md' },
  ]));
  assert.equal(runT(b, 'curate', 'grep', '--run', RUN_ID).status, 0);
  const c = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'))[0];
  assert.equal(c.ungrepped, true);
  assert.equal(c.gap, undefined);
  assert.equal(c.grep, undefined);
});

test('curate-repo-grep: a non-git repo path is not scanned (overview and stub cwd)', () => {
  const b = mkbank();
  const dir = tmp();
  writeFileSync(join(dir, 'util.js'), 'export function plainHelper() {}\n');
  mkdirSync(join(b, 'knowledge', 'p'), { recursive: true });
  writeFileSync(join(b, 'knowledge', 'p', 'overview.md'), `---\nsummary: test\n---\n## Repo path\n${dir}\n`);
  mkdirSync(join(b, 'knowledge', 'q'), { recursive: true });
  const stubName = '2026-01-01-0300-stub-plain123.md';
  mkdirSync(join(b, 'work', 'q', 'log'), { recursive: true });
  writeFileSync(join(b, 'work', 'q', 'log', stubName), `# Log stub\nsession: plain123\ncwd: ${dir}\n`);

  const rDir = makeRun(b, RUN_ID, 'q');
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 1, section: 'Facts', claim: 'plainHelper runs quickly', scope: 'p', log: '2026-01-01-log.md' },
    { id: 'f2', line: 2, section: 'Facts', claim: 'plainHelper runs quickly', scope: 'q', log: stubName },
  ]));

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 0);
  const out = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
  assert.deepEqual(out.map(c => [c.id, c.ungrepped, c.grep]), [['f1', true, undefined], ['f2', true, undefined]]);
});

// opts.message: the commit subject
function grepRepo(files, claims, env = {}, opts = {}) {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  for (const [name, text] of Object.entries(files)) writeFileSync(join(repo, name), text);
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', opts.message ?? 'init');
  mkdirSync(join(b, 'knowledge', 'p'), { recursive: true });
  writeFileSync(join(b, 'knowledge', 'p', 'overview.md'), `---\nsummary: test\n---\n## Repo path\n${repo}\n`);
  const rDir = makeRun(b);
  putIn(runFiles(rDir).claimsFact, JSON.stringify(claims.map((claim, i) => ({ id: `f${i}`, line: i, section: 'Facts', claim, scope: 'p', log: 'l.md' }))));
  const res = spawnSync('node', [SCRIPT, 'curate', 'grep', '--run', RUN_ID], { env: { ...process.env, MEMORY_BANK: b, ...env }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
}

const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n') + '\n';
const hitLines = c => c.grep.hits.map(h => h.line);
const realTool = name => spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();
// a shim dir whose tool runs the real one except when `guard` (a sh script using $*) exits first
function shimPath(name, guard) {
  const dir = tmp();
  writeFileSync(join(dir, name), `#!/bin/sh\n${guard}\nexec "${realTool(name)}" "$@"\n`, { mode: 0o755 });
  return `${dir}:${process.env.PATH}`;
}

test('curate-repo-grep: a keyword with over 1 MB of rg output is still grepped', () => {
  const huge = `${'widget '.repeat(200000)}\n`;
  const [c] = grepRepo({ 'bundle.html': huge, 'spec.md': 'the widget cache expires hourly\n' }, ['widget cache expires hourly']);
  assert.equal(c.ungrepped, undefined, 'rg output over the spawn buffer read as a failed grep');
  assert.ok(c.grep.hits.some(h => h.file === 'spec.md'));
});

test('curate-repo-grep: hits rank by keywords matched, so the line stating the fact leads', () => {
  const files = {};
  for (let i = 0; i < 10; i++) files[`a${i}.md`] = Array.from({ length: 5 }, (_, j) => `widget note ${j}`).join('\n');
  files['z.md'] = 'filler\nthe widget cache expires hourly\n';
  const [c] = grepRepo(files, ['widget cache expires hourly']);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['z.md', 2]);
});

test('curate-repo-grep: the fact line is a hit when a common keyword fills the file above it', () => {
  const cache = `${'cache.get(key);\n'.repeat(80)}// widget cache expires hourly\n`;
  const [c] = grepRepo({ 'cache.js': cache }, ['widget cache expires hourly']);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['cache.js', 81]);
});

test('curate-repo-grep: a claim whose rg output is larger than any buffer is grepped and finds the fact past the 50th match', () => {
  const files = { 'cache.js': `${'cache.get(key);\n'.repeat(80)}// widget cache expires hourly\n` };
  for (let i = 0; i < 10; i++) files[`c${i}.js`] = 'cache.set(key);\n'.repeat(40);
  // the removed BANK_GREP_MAX_BUFFER_BYTES cap failed this claim at 1000 bytes: a reintroduced output buffer fails here
  const [c] = grepRepo(files, ['widget cache expires hourly'], { BANK_GREP_MAX_BUFFER_BYTES: '1000' });
  assert.equal(c.ungrepped, undefined, 'large rg output read as a failed grep');
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['cache.js', 81]);
});

test('curate-repo-grep: rg output stays bounded when many files match on every line', () => {
  const realRg = spawnSync('sh', ['-c', 'command -v rg'], { encoding: 'utf8' }).stdout.trim();
  const shimDir = tmp();
  const sizes = join(shimDir, 'sizes');
  writeFileSync(join(shimDir, 'rg'), `#!/bin/sh\nout=$(mktemp)\n"${realRg}" "$@" > "$out"; s=$?\nwc -c < "$out" >> "${sizes}"\ncat "$out"; rm -f "$out"\nexit $s\n`, { mode: 0o755 });
  const files = {};
  for (let i = 0; i < 30; i++) files[`f${i}.md`] = 'widget value\n'.repeat(2000);
  files['z.md'] = 'filler\nthe widget value cache expires hourly\n';
  const claim = ['widget value cache expires hourly'];
  const env = { PATH: `${shimDir}:${process.env.PATH}` };

  const [c] = grepRepo(files, claim, env);
  assert.equal(c.ungrepped, undefined);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['z.md', 2]);
  const largest = Math.max(...readFileSync(sizes, 'utf8').trim().split('\n').map(Number));
  assert.ok(largest < 512 * 1024, `one rg call wrote ${largest} bytes`);
});

test('curate-repo-grep: equal-score lines keep arrival order and the latest of the weakest leaves first', () => {
  const text = ['alpha', 'alpha beta', 'alpha', 'alpha beta', 'alpha', 'alpha beta'].join('\n') + '\n';
  const [c] = grepRepo({ 'f.txt': text }, ['alpha beta']);
  assert.deepEqual(hitLines(c), [2, 4, 6, 1, 3]);
  const [d] = grepRepo({ 'f.txt': lines(8, () => 'alpha') }, ['alpha']);
  assert.deepEqual(hitLines(d), [1, 2, 3, 4, 5]);
});

test('curate-repo-grep: a matching line whose text holds file:line:-like colons keeps its real file and line', () => {
  const [c] = grepRepo({ 'f.txt': '  see widget:7:more\n' }, ['widget']);
  assert.deepEqual(c.grep.hits.map(h => [h.file, h.line, h.text]), [['f.txt', 1, 'see widget:7:more']]);
});

test('curate-repo-grep: keywords are literal strings in the rg passes and in git log', () => {
  const [c] = grepRepo({ 'f.txt': 'call getX( once\n' }, ['`getX(`']);
  assert.equal(c.ungrepped, undefined, 'a regex-special keyword failed rg');
  assert.deepEqual(c.grep.hits.map(h => h.file), ['f.txt']);
  const [d] = grepRepo({ 'f.txt': 'nothing here\n' }, ['`v1.2`'], {}, { message: 'v1x2 release' });
  assert.deepEqual(d.grep.hits, [], 'git log read the keyword as a regex');
});

test('curate-repo-grep: a commit subject is trimmed and a git line without the separator is not a hit', () => {
  const shim = shimPath('git', 'case "$*" in *" log "*) echo "noise-without-separator widget";; esac');
  const [c] = grepRepo({ 'f.txt': 'x\n' }, ['widget'], { PATH: shim }, { message: '  indented widget subject' });
  assert.deepEqual(c.grep.hits.map(h => [h.line, h.text]), [[0, 'indented widget subject']]);
});

test('curate-repo-grep: each failed tool call makes the claim ungrepped', () => {
  const files = { 'f.txt': 'alpha one\n' };
  const failing = {
    'rg --version': ['rg', 'case "$*" in *--version*) exit 3;; esac'],
    'capped rg pass': ['rg', 'case "$*" in *--max-count*) exit 2;; esac'],
    'count pass': ['rg', 'case "$*" in *--count-matches*) exit 2;; esac'],
    'uncapped rg pass': ['rg', 'case "$*" in *--max-count*|*--count-matches*|*--version*) ;; *) exit 2;; esac'],
    'git log in a git repo': ['git', 'case "$*" in *" log "*) exit 2;; esac'],
  };
  for (const [what, [tool, guard]] of Object.entries(failing)) {
    const [c] = grepRepo(files, ['alpha'], { PATH: shimPath(tool, guard) });
    assert.equal(c.ungrepped, true, `${what}: ${JSON.stringify(c)}`);
    assert.equal(c.grep, undefined, what);
  }
});

test('curate-repo-grep: a non-numeric count line is ignored', () => {
  const [c] = grepRepo({ 'f.txt': 'alpha one\n' }, ['alpha'], { PATH: shimPath('rg', 'case "$*" in *--count-matches*) echo junk;; esac') });
  assert.equal(c.grep.count, 1);
});

test('curate-repo-grep: generic keywords are read through the first 50 matching lines per file only', () => {
  const x = Array.from({ length: 60 }, (_, i) => (i === 19 || i === 59 ? 'alpha beta' : 'alpha')).join('\n') + '\n';
  const [c] = grepRepo({ 'x.txt': x, 'y.txt': lines(60, () => 'beta') }, ['alpha beta']);
  assert.equal(c.grep.count, 60);
  assert.deepEqual(c.grep.hits.filter(h => h.text === 'alpha beta').map(h => [h.file, h.line]), [['x.txt', 20]]);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['x.txt', 20]);
});
