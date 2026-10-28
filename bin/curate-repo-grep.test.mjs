import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, g } from './testkit.mjs';
import { repoGrep, extractKeywords } from './curate-repo-grep.mjs';
import { curateCmd } from './curate.mjs';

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

test('curate-repo-grep: missing claims-fact.json exits 1', async () => {
  const b = mkbank();
  makeRun(b);

  const prevEnv = process.env.MEMORY_BANK;
  process.env.MEMORY_BANK = b;
  try {
    const status = await curateCmd('grep', ['--run', RUN_ID]);
    assert.equal(status, 1);
  } finally {
    process.env.MEMORY_BANK = prevEnv;
  }
});

test('curate-repo-grep: ungrepped when no repo path found', async () => {
  const b = mkbank();
  const rDir = makeRun(b);
  const claims = [{ id: 'f1', line: 10, section: 'Facts', claim: 'User login with authService', scope: 'p', log: '2026-01-01-log.md' }];
  writeFileSync(join(rDir, 'claims-fact.json'), JSON.stringify(claims));

  const prevEnv = process.env.MEMORY_BANK;
  process.env.MEMORY_BANK = b;
  try {
    const status = await curateCmd('grep', ['--run', RUN_ID]);
    assert.equal(status, 0);
    const out = JSON.parse(readFileSync(join(rDir, 'claims-fact-grepped.json'), 'utf8'));
    assert.equal(out.length, 1);
    assert.equal(out[0].ungrepped, true);
    assert.equal(out[0].grep, undefined);
  } finally {
    process.env.MEMORY_BANK = prevEnv;
  }
});

test('curate-repo-grep: skips claims with file:line citation', async () => {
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
  writeFileSync(join(rDir, 'claims-fact.json'), JSON.stringify(claims));

  const prevEnv = process.env.MEMORY_BANK;
  process.env.MEMORY_BANK = b;
  try {
    const status = await curateCmd('grep', ['--run', RUN_ID]);
    assert.equal(status, 0);
    const out = JSON.parse(readFileSync(join(rDir, 'claims-fact-grepped.json'), 'utf8'));
    assert.equal(out.length, 2);
    // f1 cited file:line -> skipped
    assert.deepEqual(out[0].grep, { hits: [], count: 0, generic: false });
    // f2 matched authService
    assert.equal(out[1].grep.count >= 1, true);
    assert.equal(out[1].grep.generic, false);
    assert.ok(out[1].grep.hits.some(h => h.file === 'auth.js' && h.text.includes('authService')));
  } finally {
    process.env.MEMORY_BANK = prevEnv;
  }
});

test('curate-repo-grep: 50+ matches marks generic: true', async () => {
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
  writeFileSync(join(rDir, 'claims-fact.json'), JSON.stringify(claims));

  const prevEnv = process.env.MEMORY_BANK;
  process.env.MEMORY_BANK = b;
  try {
    const status = await curateCmd('grep', ['--run', RUN_ID]);
    assert.equal(status, 0);
    const out = JSON.parse(readFileSync(join(rDir, 'claims-fact-grepped.json'), 'utf8'));
    assert.equal(out[0].grep.generic, true);
    assert.equal(out[0].grep.count >= 50, true);
    assert.equal(out[0].grep.hits.length <= 5, true);
  } finally {
    process.env.MEMORY_BANK = prevEnv;
  }
});

test('curate-repo-grep: resolves repo from stub cwd line if overview has none', async () => {
  const b = mkbank();
  const repo = tmp();
  g(repo, 'init', '-q');
  writeFileSync(join(repo, 'util.js'), 'export function helperFunc() {}\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');

  const stubName = '2026-01-01-0100-stub-cls1234.md';
  const stubPath = join(b, 'work', 'p', 'log', stubName);
  mkdirSync(join(b, 'work', 'p', 'log'), { recursive: true });
  mkdirSync(join(repo, 'subdir'), { recursive: true });
  writeFileSync(stubPath, `# Log stub\ncwd: ${repo}/subdir\nsession: cls1234\n`);

  const rDir = makeRun(b);

  const claims = [
    { id: 'f1', line: 10, section: 'Facts', claim: 'helperFunc runs quickly', scope: 'p', log: stubName },
  ];
  writeFileSync(join(rDir, 'claims-fact.json'), JSON.stringify(claims));

  const prevEnv = process.env.MEMORY_BANK;
  process.env.MEMORY_BANK = b;
  try {
    const status = await curateCmd('grep', ['--run', RUN_ID]);
    assert.equal(status, 0);
    const out = JSON.parse(readFileSync(join(rDir, 'claims-fact-grepped.json'), 'utf8'));
    assert.equal(out[0].ungrepped, undefined);
    assert.equal(out[0].grep.count >= 1, true);
    assert.ok(out[0].grep.hits.some(h => h.file === 'util.js' && h.text.includes('helperFunc')));
  } finally {
    process.env.MEMORY_BANK = prevEnv;
  }
});
