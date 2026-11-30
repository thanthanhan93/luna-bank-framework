import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, mkbank, mkrepo, g, runT, putIn } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';

const SHARED_BANK = tmp('rg-bank-');
process.env.MEMORY_BANK = SHARED_BANK;
const { extractKeywords, resolveRepoPath, repoGrep } = await import('./repo-grep.mjs');

const RUN_ID = '20260101-120000-p';
let runSeq = 0;

/**
 * @typedef {{ file: string, line: number, text: string }} GrepHit
 * @typedef {{ id?: string, line?: number, section?: string, claim?: string, scope?: string, log?: string, ungrepped?: boolean, gap?: string, grep?: { hits: GrepHit[], count: number, generic: boolean } }} GreppedClaim
 */

/** @param {string} b @param {string} [runId] @param {string} [project] */
function makeRun(b, runId = RUN_ID, project = 'p') {
  const rDir = join(b, '.cache', 'curate', runId);
  mkdirSync(rDir, { recursive: true });
  writeFileSync(join(rDir, 'units.json'), JSON.stringify({ project, run: runId }));
  return rDir;
}

const nextRun = (project = 'p') => makeRun(SHARED_BANK, `20260101-1200${String(++runSeq).padStart(2, '0')}-${project}`, project);

/** @param {string} scope @param {string | null} body @param {string} [b] */
function setOverview(scope, body, b = SHARED_BANK) {
  const dir = join(b, 'knowledge', scope);
  if (body === null) { rmSync(dir, { recursive: true, force: true }); return; }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'overview.md'), body);
}

/** @param {Record<string, string>} [files] @param {string} [message] */
function makeRepo(files = {}, message) {
  const repo = mkrepo('r');
  for (const [name, text] of Object.entries(files)) writeFileSync(join(repo, name), text);
  if (message !== undefined) g(repo, 'commit', '-q', '--allow-empty', '-m', message);
  return repo;
}

/**
 * @template T
 * @param {Record<string, string | undefined>} extra
 * @param {() => Promise<T> | T} fn
 */
async function withEnv(extra, fn) {
  /** @type {Record<string, string | undefined>} */
  const saved = {};
  for (const [k, v] of Object.entries(extra)) {
    saved[k] = Object.hasOwn(process.env, k) ? process.env[k] : undefined;
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try { return await fn(); }
  finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/**
 * @param {string} rDir
 * @param {Record<string, string | undefined>} [env]
 * @returns {Promise<GreppedClaim[]>}
 */
async function runGrepInProc(rDir, env = {}) {
  const status = await withEnv(env, () => repoGrep({ dir: rDir }));
  assert.equal(status, 0);
  return JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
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

test('curate-repo-grep: ungrepped when no repo path found', async () => {
  setOverview('p', null);
  const rDir = nextRun();
  const claims = [{ id: 'f1', line: 10, section: 'Facts', claim: 'User login with authService', scope: 'p', log: '2026-01-01-log.md' }];
  putIn(runFiles(rDir).claimsFact, JSON.stringify(claims));

  const out = await runGrepInProc(rDir);
  assert.equal(out.length, 1);
  assert.equal(out[0].ungrepped, true);
  assert.equal(out[0].grep, undefined);
});

test('curate-repo-grep: greps claims with and without a file:line citation', () => {
  const b = mkbank();
  const repo = makeRepo({ 'auth.js': 'export const authService = 1;\n' });
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${repo}\n`, b);

  const rDir = makeRun(b);

  const claims = [
    { id: 'f1', line: 10, section: 'Facts', claim: 'Found bug in src/auth.js:42 authService logic', scope: 'p', log: '2026-01-01-log.md' },
    { id: 'f2', line: 11, section: 'Facts', claim: 'Uses authService component', scope: 'p', log: '2026-01-01-log.md' },
  ];
  putIn(runFiles(rDir).claimsFact, JSON.stringify(claims));

  const res = runT(b, 'curate', 'grep', '--run', RUN_ID);
  assert.equal(res.status, 0);
  /** @type {GreppedClaim[]} */
  const out = JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'));
  assert.equal(out.length, 2);
  assert.ok(out[0].grep);
  assert.ok(out[0].grep.hits.some(h => h.file === 'auth.js'));
  assert.ok(out[1].grep);
  assert.equal(out[1].grep.count >= 1, true);
  assert.equal(out[1].grep.generic, false);
  assert.ok(out[1].grep.hits.some(h => h.file === 'auth.js' && h.text.includes('authService')));
});

test('curate-repo-grep: BANK_GREP_TIMEOUT_MS bounds the rg calls', async () => {
  const repo = makeRepo({ 'auth.js': 'export const authService = 1;\n' });
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${repo}\n`);
  const rDir = nextRun();
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'Uses authService component', scope: 'p', log: '2026-01-01-log.md' },
  ]));
  const fakeBin = tmp();
  writeFileSync(join(fakeBin, 'rg'), [
    '#!/bin/sh',
    '[ "$1" = "--version" ] && echo rg-fake && exit 0',
    'trap \'kill $pid 2>/dev/null; exit 143\' TERM INT',
    'sleep 0.25 & pid=$!',
    'wait $pid',
    'echo "x.js:1:authService"',
    '',
  ].join('\n'), { mode: 0o755 });
  /** @type {() => GreppedClaim} */
  const claim = () => JSON.parse(readFileSync(runFiles(rDir).claimsGrepped, 'utf8'))[0];
  const hits = () => /** @type {NonNullable<GreppedClaim['grep']>} */ (claim().grep).hits;

  await runGrepInProc(rDir, { PATH: `${fakeBin}:${process.env.PATH}`, BANK_GREP_TIMEOUT_MS: '100' });
  assert.equal(claim().ungrepped, true);
  await runGrepInProc(rDir, { PATH: `${fakeBin}:${process.env.PATH}`, BANK_GREP_TIMEOUT_MS: undefined });
  assert.equal(hits().some(h => h.file === 'x.js'), true);
});

test('curate-repo-grep: 50+ matches marks generic: true', async () => {
  const manyLines = Array.from({ length: 60 }, (_, i) => `const fooBarItem${i} = 1;`).join('\n');
  const repo = makeRepo({ 'many.js': manyLines });
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${repo}\n`);

  const rDir = nextRun();
  const claims = [
    { id: 'f1', line: 10, section: 'Facts', claim: 'Check fooBarItem in file', scope: 'p', log: '2026-01-01-log.md' },
  ];
  putIn(runFiles(rDir).claimsFact, JSON.stringify(claims));

  const out = await runGrepInProc(rDir);
  assert.ok(out[0].grep);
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

test('curate-repo-grep: generic decided per term, count from most distinctive term', async () => {
  const manyLines = Array.from({ length: 60 }, (_, i) => `const fooBarItem${i} = 1;`).join('\n');
  const repo = makeRepo({ 'many.js': manyLines, 'util.js': 'export function helperFunc() {}\n' });
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${repo}\n`);

  const rDir = nextRun();
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'fooBarItem with helperFunc', scope: 'p', log: '2026-01-01-log.md' },
  ]));

  const out = await runGrepInProc(rDir);
  assert.ok(out[0].grep);
  assert.equal(out[0].grep.generic, false, 'rarest term has 1 hit, not generic');
  assert.equal(out[0].grep.count, 1, 'count is the rarest term hit count, not summed');
});

test('curate-repo-grep: repo path tolerates backticks and trailing punctuation', async () => {
  const repo = makeRepo({ 'util.js': 'export function tickHelper() {}\n' });
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n\`${repo}\`.\n`);

  const rDir = nextRun();
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'tickHelper runs quickly', scope: 'p', log: '2026-01-01-log.md' },
  ]));

  const out = await runGrepInProc(rDir);
  assert.ok(out[0].grep && out[0].grep.count >= 1, 'expected grep hits from backticked repo path with trailing period');
});

test('curate-repo-grep: git log --grep commits become hits with shape {file: sha, line: 0, text: subject}', async () => {
  const repo = makeRepo({ 'util.js': 'export function gitHelper() {}\n' }, 'add gitHelper util');
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${repo}\n`);

  const rDir = nextRun();
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'gitHelper added recently', scope: 'p', log: '2026-01-01-log.md' },
  ]));

  const out = await runGrepInProc(rDir);
  assert.ok(out[0].grep);
  assert.ok(
    out[0].grep.hits.some(h => h.line === 0 && /^[0-9a-f]{7,40}$/.test(h.file) && h.text.includes('gitHelper')),
    'expected a git log hit {file: sha, line: 0, text: subject}'
  );
});

test('curate-repo-grep: resolves the real overview pointer line with parenthesised default path', async () => {
  const h = tmp('rg-home-');
  const expected = join(h, 'workspace/luna-bank-framework');
  mkdirSync(expected, { recursive: true });
  g(expected, 'init', '-q');
  setOverview('luna-bank-framework',
    '---\nsummary: test\n---\nRepo: `$BANK_FRAMEWORK` (default ~/workspace/luna-bank-framework). Docs in repo: `docs/adr/0032-memory-bank.md`, `docs/spec/memory/`.\n');

  await withEnv({ HOME: h }, () => {
    assert.equal(resolveRepoPath('luna-bank-framework'), expected);
  });
});

test('curate-repo-grep: each claim uses its scope repo, unknown scope has no evidence', async () => {
  const alpha = makeRepo({ 'alpha.txt': 'QuasarWidget alpha\n' });
  const beta = makeRepo({ 'beta.txt': 'QuasarWidget beta\n' });
  setOverview('p', `## Repo path\n${alpha}\n`);
  setOverview('beta', `## Repo path\n${beta}\n`);
  setOverview('unknown', null);
  const dir = nextRun();
  putIn(runFiles(dir).claimsFact, JSON.stringify(['p', 'beta', 'unknown'].map(scope => ({ scope, log: 'x.md', claim: 'QuasarWidget' }))));
  const claims = await runGrepInProc(dir);
  assert.ok(claims[0].grep && claims[1].grep);
  assert.deepEqual(claims[0].grep.hits.map(h => h.file), ['alpha.txt']);
  assert.deepEqual(claims[1].grep.hits.map(h => h.file), ['beta.txt']);
  assert.equal(claims[2].ungrepped, true);
  assert.equal(claims[2].grep, undefined);
});

/** @param {string} file @param {string} text */
function repoBank(file, text) {
  const repo = makeRepo({ [file]: text });
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${repo}\n`);
  const rDir = nextRun();
  return { repo, rDir };
}
/** @param {string} rDir @param {string} claim */
const grepOut = async (rDir, claim) => {
  putIn(runFiles(rDir).claimsFact, JSON.stringify([{ id: 'f1', line: 10, section: 'Facts', claim, scope: 'p', log: '2026-01-01-log.md' }]));
  return (await runGrepInProc(rDir))[0];
};

test('curate-repo-grep: a keyword starting with - is searched as a literal string', async () => {
  const { rDir } = repoBank('cli.sh', 'rm -rf build\n');
  const c = await grepOut(rDir, 'The cleanup runs `-rf`');
  assert.ok(c.grep?.hits.some(h => h.file === 'cli.sh' && h.text.includes('-rf')), JSON.stringify(c));
});

test('curate-repo-grep: an rg error reads as ungrepped, not zero hits', async () => {
  const { rDir } = repoBank('auth.js', 'export const authService = 1;\n');
  const fakeBin = tmp();
  writeFileSync(join(fakeBin, 'rg'), '#!/bin/sh\n[ "$1" = "--version" ] && echo rg-fake && exit 0\nexit 2\n', { mode: 0o755 });
  putIn(runFiles(rDir).claimsFact, JSON.stringify([{ id: 'f1', line: 10, section: 'Facts', claim: 'Uses authService component', scope: 'p', log: '2026-01-01-log.md' }]));
  const [c] = await runGrepInProc(rDir, { PATH: `${fakeBin}:${process.env.PATH}` });
  assert.equal(c.ungrepped, true, JSON.stringify(c));
  assert.equal(c.grep, undefined);
});

test('curate-repo-grep: a project overview without ## Repo path is a gap; stub cwd is never used', async () => {
  setOverview('p', null);
  const repo = makeRepo({ 'util.js': 'export function helperFunc() {}\n' });
  const stubName = '2026-01-01-0100-stub-cls1234.md';
  mkdirSync(join(SHARED_BANK, 'work', 'p', 'log'), { recursive: true });
  writeFileSync(join(SHARED_BANK, 'work', 'p', 'log', stubName), `# Log stub\ncwd: ${repo}\nsession: cls1234\n`);
  const rDir = nextRun();
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'helperFunc runs quickly', scope: 'p', log: stubName },
  ]));
  const [c] = await runGrepInProc(rDir);
  assert.equal(c.ungrepped, true, JSON.stringify(c));
  assert.equal(c.gap, 'no-repo-path');
  assert.equal(c.grep, undefined);
});

test('curate-repo-grep: global claims are never grepped, even when knowledge/global/overview.md names a repo', async () => {
  const { repo, rDir } = repoBank('util.js', 'export function helperFunc() {}\n');
  setOverview('global', `## Repo path\n${repo}\n`);
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 10, section: 'Facts', claim: 'helperFunc runs quickly', scope: 'global', log: 'x.md' },
  ]));
  const [c] = await runGrepInProc(rDir);
  assert.equal(c.ungrepped, true);
  assert.equal(c.gap, undefined);
  assert.equal(c.grep, undefined);
});

test('curate-repo-grep: a non-git repo path is not scanned (overview and stub cwd)', async () => {
  const dir = tmp();
  writeFileSync(join(dir, 'util.js'), 'export function plainHelper() {}\n');
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${dir}\n`);
  setOverview('q', null);
  mkdirSync(join(SHARED_BANK, 'knowledge', 'q'), { recursive: true });
  const stubName = '2026-01-01-0300-stub-plain123.md';
  mkdirSync(join(SHARED_BANK, 'work', 'q', 'log'), { recursive: true });
  writeFileSync(join(SHARED_BANK, 'work', 'q', 'log', stubName), `# Log stub\nsession: plain123\ncwd: ${dir}\n`);

  const rDir = nextRun('q');
  putIn(runFiles(rDir).claimsFact, JSON.stringify([
    { id: 'f1', line: 1, section: 'Facts', claim: 'plainHelper runs quickly', scope: 'p', log: '2026-01-01-log.md' },
    { id: 'f2', line: 2, section: 'Facts', claim: 'plainHelper runs quickly', scope: 'q', log: stubName },
  ]));

  const out = await runGrepInProc(rDir);
  assert.deepEqual(out.map(c => [c.id, c.ungrepped, c.grep]), [['f1', true, undefined], ['f2', true, undefined]]);
});

/**
 * @param {Record<string, string>} files
 * @param {string[]} claims
 * @param {Record<string, string | undefined>} [env]
 * @param {{ message?: string }} [opts]
 */
async function grepRepo(files, claims, env = {}, opts = {}) {
  const repo = makeRepo(files, opts.message);
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${repo}\n`);
  const rDir = nextRun();
  putIn(runFiles(rDir).claimsFact, JSON.stringify(claims.map((claim, i) => ({ id: `f${i}`, line: i, section: 'Facts', claim, scope: 'p', log: 'l.md' }))));
  return runGrepInProc(rDir, env);
}

/** @param {number} n @param {(i: number) => string} f */
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n') + '\n';
/** @param {GreppedClaim} c */
const hitLines = c => /** @type {NonNullable<GreppedClaim['grep']>} */ (c.grep).hits.map(h => h.line);
const toolPaths = new Map();
/** @param {string} name */
const realTool = name => {
  if (!toolPaths.has(name)) toolPaths.set(name, spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim());
  return toolPaths.get(name);
};
/** @param {string} name @param {string} guard */
function shimPath(name, guard) {
  const dir = tmp();
  writeFileSync(join(dir, name), `#!/bin/sh\n${guard}\nexec "${realTool(name)}" "$@"\n`, { mode: 0o755 });
  return `${dir}:${process.env.PATH}`;
}

test('curate-repo-grep: a keyword with over 1 MB of rg output is still grepped', async () => {
  const huge = `${'widget '.repeat(200000)}\n`;
  const [c] = await grepRepo({ 'bundle.html': huge, 'spec.md': 'the widget cache expires hourly\n' }, ['widget cache expires hourly']);
  assert.equal(c.ungrepped, undefined, 'rg output over the spawn buffer read as a failed grep');
  assert.ok(c.grep);
  assert.ok(c.grep.hits.some(h => h.file === 'spec.md'));
});

test('curate-repo-grep: hits rank by keywords matched, so the line stating the fact leads', async () => {
  /** @type {Record<string, string>} */
  const files = {};
  for (let i = 0; i < 10; i++) files[`a${i}.md`] = Array.from({ length: 5 }, (_, j) => `widget note ${j}`).join('\n');
  files['z.md'] = 'filler\nthe widget cache expires hourly\n';
  const [c] = await grepRepo(files, ['widget cache expires hourly']);
  assert.ok(c.grep);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['z.md', 2]);
});

test('curate-repo-grep: the fact line is a hit when a common keyword fills the file above it', async () => {
  const cache = `${'cache.get(key);\n'.repeat(80)}// widget cache expires hourly\n`;
  const [c] = await grepRepo({ 'cache.js': cache }, ['widget cache expires hourly']);
  assert.ok(c.grep);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['cache.js', 81]);
});

test('curate-repo-grep: a claim whose rg output is larger than any buffer is grepped and finds the fact past the 50th match', async () => {
  /** @type {Record<string, string>} */
  const files = { 'cache.js': `${'cache.get(key);\n'.repeat(80)}// widget cache expires hourly\n` };
  for (let i = 0; i < 10; i++) files[`c${i}.js`] = 'cache.set(key);\n'.repeat(40);
  const [c] = await grepRepo(files, ['widget cache expires hourly'], { BANK_GREP_MAX_BUFFER_BYTES: '1000' });
  assert.equal(c.ungrepped, undefined, 'large rg output read as a failed grep');
  assert.ok(c.grep);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['cache.js', 81]);
});

test('curate-repo-grep: rg output stays bounded when many files match on every line', async () => {
  const realRg = realTool('rg');
  const shimDir = tmp();
  const sizes = join(shimDir, 'sizes');
  writeFileSync(join(shimDir, 'rg'), `#!/bin/sh\nout=$(mktemp)\n"${realRg}" "$@" > "$out"; s=$?\nwc -c < "$out" >> "${sizes}"\ncat "$out"; rm -f "$out"\nexit $s\n`, { mode: 0o755 });
  /** @type {Record<string, string>} */
  const files = {};
  for (let i = 0; i < 30; i++) files[`f${i}.md`] = 'widget value\n'.repeat(2000);
  files['z.md'] = 'filler\nthe widget value cache expires hourly\n';
  const claim = ['widget value cache expires hourly'];
  const env = { PATH: `${shimDir}:${process.env.PATH}` };

  const [c] = await grepRepo(files, claim, env);
  assert.equal(c.ungrepped, undefined);
  assert.ok(c.grep);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['z.md', 2]);
  const largest = Math.max(...readFileSync(sizes, 'utf8').trim().split('\n').map(Number));
  assert.ok(largest < 512 * 1024, `one rg call wrote ${largest} bytes`);
});

test('curate-repo-grep: equal-score lines keep arrival order and the latest of the weakest leaves first', async () => {
  const text = ['alpha', 'alpha beta', 'alpha', 'alpha beta', 'alpha', 'alpha beta'].join('\n') + '\n';
  const [c] = await grepRepo({ 'f.txt': text }, ['alpha beta']);
  assert.deepEqual(hitLines(c), [2, 4, 6, 1, 3]);
  const [d] = await grepRepo({ 'f.txt': lines(8, () => 'alpha') }, ['alpha']);
  assert.deepEqual(hitLines(d), [1, 2, 3, 4, 5]);
});

test('curate-repo-grep: a matching line whose text holds file:line:-like colons keeps its real file and line', async () => {
  const [c] = await grepRepo({ 'f.txt': '  see widget:7:more\n' }, ['widget']);
  assert.ok(c.grep);
  assert.deepEqual(c.grep.hits.map(h => [h.file, h.line, h.text]), [['f.txt', 1, 'see widget:7:more']]);
});

test('curate-repo-grep: keywords are literal strings in the rg passes and in git log', async () => {
  const [c] = await grepRepo({ 'f.txt': 'call getX( once\n' }, ['`getX(`']);
  assert.equal(c.ungrepped, undefined, 'a regex-special keyword failed rg');
  assert.ok(c.grep);
  assert.deepEqual(c.grep.hits.map(h => h.file), ['f.txt']);
  const [d] = await grepRepo({ 'f.txt': 'nothing here\n' }, ['`v1.2`'], {}, { message: 'v1x2 release' });
  assert.ok(d.grep);
  assert.deepEqual(d.grep.hits, [], 'git log read the keyword as a regex');
});

test('curate-repo-grep: a commit subject is trimmed and a git line without the separator is not a hit', async () => {
  const shim = shimPath('git', 'case "$*" in *" log "*) echo "noise-without-separator widget";; esac');
  const [c] = await grepRepo({ 'f.txt': 'x\n' }, ['widget'], { PATH: shim }, { message: '  indented widget subject' });
  assert.ok(c.grep);
  assert.deepEqual(c.grep.hits.map(h => [h.line, h.text]), [[0, 'indented widget subject']]);
});

test('curate-repo-grep: each failed tool call makes the claim ungrepped', async () => {
  const repo = makeRepo({ 'f.txt': 'alpha one\n' });
  setOverview('p', `---\nsummary: test\n---\n## Repo path\n${repo}\n`);
  const rDir = nextRun();
  putIn(runFiles(rDir).claimsFact, JSON.stringify([{ id: 'f0', line: 0, section: 'Facts', claim: 'alpha', scope: 'p', log: 'l.md' }]));
  const failing = {
    'rg --version': ['rg', 'case "$*" in *--version*) exit 3;; esac'],
    'capped rg pass': ['rg', 'case "$*" in *--max-count*) exit 2;; esac'],
    'count pass': ['rg', 'case "$*" in *--count-matches*) exit 2;; esac'],
    'uncapped rg pass': ['rg', 'case "$*" in *--max-count*|*--count-matches*|*--version*) ;; *) exit 2;; esac'],
    'git log in a git repo': ['git', 'case "$*" in *" log "*) exit 2;; esac'],
  };
  for (const [what, [tool, guard]] of Object.entries(failing)) {
    const [c] = await runGrepInProc(rDir, { PATH: shimPath(tool, guard) });
    assert.equal(c.ungrepped, true, `${what}: ${JSON.stringify(c)}`);
    assert.equal(c.grep, undefined, what);
  }
});

test('curate-repo-grep: a non-numeric count line is ignored', async () => {
  const [c] = await grepRepo({ 'f.txt': 'alpha one\n' }, ['alpha'], { PATH: shimPath('rg', 'case "$*" in *--count-matches*) echo junk;; esac') });
  assert.ok(c.grep);
  assert.equal(c.grep.count, 1);
});

test('curate-repo-grep: generic keywords are read through the first 50 matching lines per file only', async () => {
  const x = Array.from({ length: 60 }, (_, i) => (i === 19 || i === 59 ? 'alpha beta' : 'alpha')).join('\n') + '\n';
  const [c] = await grepRepo({ 'x.txt': x, 'y.txt': lines(60, () => 'beta') }, ['alpha beta']);
  assert.ok(c.grep);
  assert.equal(c.grep.count, 60);
  assert.deepEqual(c.grep.hits.filter(h => h.text === 'alpha beta').map(h => [h.file, h.line]), [['x.txt', 20]]);
  assert.deepEqual([c.grep.hits[0].file, c.grep.hits[0].line], ['x.txt', 20]);
});
