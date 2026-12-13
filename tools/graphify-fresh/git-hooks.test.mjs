import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, g, BASE, bin } from '../../bin/testkit.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const POST_CHECKOUT = join(ROOT, 'hooks/git/post-checkout');
const POST_MERGE = join(ROOT, 'hooks/git/post-merge');
const GRAPHIFY_FRESH = join(ROOT, 'tools/graphify-fresh/graphify-fresh.mjs');
const ZEROS = '0'.repeat(40);

const sha256 = text => createHash('sha256').update(text).digest('hex');

function makeStub(dir, body) {
  const stubDir = join(dir, 'stubs');
  mkdirSync(stubDir, { recursive: true });
  writeFileSync(join(stubDir, 'graphify'), `#!/bin/sh\n${body}\n`);
  chmodSync(join(stubDir, 'graphify'), 0o755);
  return stubDir;
}

function initGitRepo(root, name = 'main') {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  g(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'app.js'), 'export const x = 1;\n');
  g(dir, 'add', 'app.js');
  g(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

test('post-checkout: writes ok:true meta.json stamp on direct extract in main checkout', () => {
  const root = tmp('hook-pc-main-');
  const main = initGitRepo(root);
  const head = g(main, 'rev-parse', 'HEAD').trim();
  const log = join(root, 'calls.log');
  const graphBody = '{"nodes":[{"id":"a"}],"links":[]}\n';
  const stubDir = makeStub(root, `
echo "$@" >> "${log}"
mkdir -p graphify-out
printf '%s\n' '${graphBody.trim()}' > graphify-out/graph.json
`);

  const r = spawnSync('sh', [POST_CHECKOUT, ZEROS, head, '1'], {
    cwd: main,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir}:${BASE}` },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(log, 'utf8'), /extract \. --code-only --no-viz/);

  const meta = JSON.parse(readFileSync(join(main, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.equal(meta.head_sha, head);
  assert.equal(meta.graph_sha256, sha256(graphBody));
  assert.ok(!Number.isNaN(Date.parse(meta.checked_at)), `invalid checked_at: ${meta.checked_at}`);
});

test('post-checkout: writes ok:false meta.json stamp on extract failure and timeout, stays fail-open', () => {
  const root = tmp('hook-pc-fail-');
  const mainFail = initGitRepo(root, 'fail');
  const headFail = g(mainFail, 'rev-parse', 'HEAD').trim();
  const stubFail = makeStub(join(root, 's1'), 'exit 2');
  const rFail = spawnSync('sh', [POST_CHECKOUT, ZEROS, headFail, '1'], {
    cwd: mainFail,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubFail}:${BASE}` },
  });
  assert.equal(rFail.status, 0, rFail.stderr);
  const metaFail = JSON.parse(readFileSync(join(mainFail, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(metaFail.ok, false);
  assert.equal(metaFail.head_sha, headFail);
  assert.ok(metaFail.error && metaFail.error.length > 0);
  assert.ok(!Number.isNaN(Date.parse(metaFail.checked_at)));

  const mainTo = initGitRepo(root, 'timeout');
  const headTo = g(mainTo, 'rev-parse', 'HEAD').trim();
  const stubTo = makeStub(join(root, 's2'), 'sleep 5');
  const rTo = spawnSync('sh', [POST_CHECKOUT, ZEROS, headTo, '1'], {
    cwd: mainTo,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubTo}:${BASE}`, GRAPHIFY_HOOK_TIMEOUT: '1' },
  });
  assert.equal(rTo.status, 0, rTo.stderr);
  const metaTo = JSON.parse(readFileSync(join(mainTo, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(metaTo.ok, false);
  assert.equal(metaTo.head_sha, headTo);
  assert.match(metaTo.error, /timeout/i);
});

test('post-checkout: new worktree copies full main graphify-out without re-extracting when main stamp is fresh', () => {
  const root = tmp('hook-wt-fresh-');
  const main = initGitRepo(root);
  const head = g(main, 'rev-parse', 'HEAD').trim();
  const log = join(root, 'calls.log');
  const stubDir = makeStub(root, `echo "$@" >> "${log}"\nexit 1`);

  const graphBody = '{"nodes":[{"id":"main"}],"links":[]}\n';
  mkdirSync(join(main, 'graphify-out/cache'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), graphBody);
  writeFileSync(join(main, 'graphify-out/cache/parse.bin'), 'CACHED_PARSE');
  writeFileSync(join(main, 'graphify-out/.graphify_root'), `${main}\n`);
  const mainMetaRaw = JSON.stringify({
    ok: true,
    head_sha: head,
    graph_sha256: sha256(graphBody),
    checked_at: '2026-11-23T00:00:00Z',
  });
  writeFileSync(join(main, 'graphify-out/meta.json'), mainMetaRaw);

  mkdirSync(join(main, '.git/hooks'), { recursive: true });
  symlinkSync(POST_CHECKOUT, join(main, '.git/hooks/post-checkout'));

  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'feat'], {
    cwd: main,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir}:${BASE}` },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(log), false, 'graphify CLI must not run when main graphify-out is fresh');
  assert.equal(readFileSync(join(wt, 'graphify-out/cache/parse.bin'), 'utf8'), 'CACHED_PARSE');
  assert.equal(existsSync(join(wt, 'graphify-out/.graphify_root')), false);
  assert.equal(readFileSync(join(main, 'graphify-out/meta.json'), 'utf8'), mainMetaRaw);

  const wtMeta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(wtMeta.ok, true);
  assert.equal(wtMeta.head_sha, head);
  assert.equal(wtMeta.graph_sha256, sha256(graphBody));
});

test('post-checkout: new worktree copies main graphify-out and runs incremental update when main stamp mismatches', () => {
  const root = tmp('hook-wt-stale-');
  const main = initGitRepo(root);
  const firstHead = g(main, 'rev-parse', 'HEAD').trim();
  writeFileSync(join(main, 'app.js'), 'export const x = 2;\n');
  g(main, 'add', 'app.js');
  g(main, 'commit', '-q', '-m', 'second');

  const log = join(root, 'calls.log');
  const updatedGraph = '{"nodes":[{"id":"updated"}],"links":[]}\n';
  const stubDir = makeStub(root, `
if [ "$1" = "--help" ]; then
  echo "Commands:"
  echo "  update <path>           re-extract code files and update the graph (no LLM needed)"
  echo "  extract <path>          headless full extraction"
  exit 0
fi
if [ -e graphify-out/.graphify_root ]; then
  echo "LEAKED_GRAPHIFY_ROOT" >> "${log}"
fi
echo "$@" >> "${log}"
printf '%s\n' '${updatedGraph.trim()}' > graphify-out/graph.json
`);

  mkdirSync(join(main, 'graphify-out/cache'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{"nodes":[]}\n');
  writeFileSync(join(main, 'graphify-out/cache/parse.bin'), 'CACHED_PARSE');
  writeFileSync(join(main, 'graphify-out/.graphify_root'), `${main}\n`);
  const mainMetaRaw = JSON.stringify({ ok: false, error: 'stale', head_sha: firstHead, checked_at: '2026-11-23T00:00:00Z' });
  writeFileSync(join(main, 'graphify-out/meta.json'), mainMetaRaw);

  mkdirSync(join(main, '.git/hooks'), { recursive: true });
  symlinkSync(POST_CHECKOUT, join(main, '.git/hooks/post-checkout'));

  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'feat', firstHead], {
    cwd: main,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir}:${BASE}` },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(wt, 'graphify-out/cache/parse.bin'), 'utf8'), 'CACHED_PARSE');
  assert.equal(existsSync(join(wt, 'graphify-out/.graphify_root')), false);
  assert.equal(readFileSync(log, 'utf8').trim(), 'update .');
  assert.equal(readFileSync(join(main, 'graphify-out/meta.json'), 'utf8'), mainMetaRaw);

  const wtMeta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(wtMeta.ok, true);
  assert.equal(wtMeta.head_sha, firstHead);
  assert.equal(wtMeta.graph_sha256, sha256(updatedGraph));
});

test('post-checkout: new worktree reuses the main graph without update when commits since the main stamp touch no code dir, and updates when they touch one', () => {
  const root = tmp('hook-wt-docs-');
  const main = initGitRepo(root);
  const stampHead = g(main, 'rev-parse', 'HEAD').trim();
  const log = join(root, 'calls.log');
  const stubDir = makeStub(root, `
if [ "$1" = "--help" ]; then
  echo "  update <path>           re-extract code files and update the graph (no LLM needed)"
  exit 0
fi
echo "$@" >> "${log}"
printf '%s\\n' '{"nodes":[{"id":"updated"}]}' > graphify-out/graph.json
`);
  const graphBody = '{"nodes":[{"id":"main"}],"links":[]}\n';
  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), graphBody);
  writeFileSync(join(main, 'graphify-out/meta.json'), JSON.stringify({ ok: true, head_sha: stampHead, graph_sha256: sha256(graphBody), checked_at: '2026-11-23T00:00:00Z' }));
  writeFileSync(join(main, 'README.md'), 'docs\n');
  g(main, 'add', 'README.md');
  g(main, 'commit', '-q', '-m', 'docs only');
  const docsHead = g(main, 'rev-parse', 'HEAD').trim();
  mkdirSync(join(main, '.git/hooks'), { recursive: true });
  symlinkSync(POST_CHECKOUT, join(main, '.git/hooks/post-checkout'));
  const env = { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir}:${BASE}` };

  const wtDocs = join(root, 'wt-docs');
  const rDocs = spawnSync('git', ['worktree', 'add', '-q', wtDocs, '-b', 'feat-docs'], { cwd: main, encoding: 'utf8', env });
  assert.equal(rDocs.status, 0, rDocs.stderr);
  assert.equal(existsSync(log), false, 'graphify must not run when only docs changed since the main stamp');
  assert.equal(readFileSync(join(wtDocs, 'graphify-out/graph.json'), 'utf8'), graphBody);
  const metaDocs = JSON.parse(readFileSync(join(wtDocs, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(metaDocs.ok, true);
  assert.equal(metaDocs.head_sha, docsHead);

  mkdirSync(join(main, 'bin'), { recursive: true });
  writeFileSync(join(main, 'bin/x.mjs'), 'export {};\n');
  g(main, 'add', 'bin/x.mjs');
  g(main, 'commit', '-q', '-m', 'code');
  const wtCode = join(root, 'wt-code');
  const rCode = spawnSync('git', ['worktree', 'add', '-q', wtCode, '-b', 'feat-code'], { cwd: main, encoding: 'utf8', env });
  assert.equal(rCode.status, 0, rCode.stderr);
  assert.equal(readFileSync(log, 'utf8').trim(), 'update .');
});

test('post-checkout: falls back to extract --code-only --no-viz when graphify --help lacks update', () => {
  const root = tmp('hook-wt-noupdate-');
  const main = initGitRepo(root);
  const head = g(main, 'rev-parse', 'HEAD').trim();
  const log = join(root, 'calls.log');
  const stubDir = makeStub(root, `
if [ "$1" = "--help" ]; then
  echo "Commands:"
  echo "  extract <path>          headless full extraction"
  exit 0
fi
echo "$@" >> "${log}"
printf '%s' '{"nodes":[]}' > graphify-out/graph.json
`);
  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{}');

  mkdirSync(join(main, '.git/hooks'), { recursive: true });
  symlinkSync(POST_CHECKOUT, join(main, '.git/hooks/post-checkout'));

  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'feat'], {
    cwd: main,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir}:${BASE}` },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(log, 'utf8').trim(), 'extract . --code-only --no-viz');
  const wtMeta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(wtMeta.ok, true);
  assert.equal(wtMeta.head_sha, head);
});

test('post-merge: stamps ok:true on extract success and ok:false on extract failure', () => {
  const root = tmp('hook-pm-');
  const repoOk = initGitRepo(root, 'ok');
  const headOk = g(repoOk, 'rev-parse', 'HEAD').trim();
  const log = join(root, 'calls.log');
  const graphBody = '{"nodes":[{"id":"m"}],"links":[]}\n';
  const stubOk = makeStub(join(root, 's1'), `
echo "$@" >> "${log}"
mkdir -p graphify-out
printf '%s\n' '${graphBody.trim()}' > graphify-out/graph.json
`);
  const rOk = spawnSync('sh', [POST_MERGE, '0'], {
    cwd: repoOk,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, MEMORY_BANK: join(root, 'no-bank'), PATH: `${stubOk}:${BASE}` },
  });
  assert.equal(rOk.status, 0, rOk.stderr);
  const calls = readFileSync(log, 'utf8').trim().split('\n');
  assert.deepEqual(calls, ['extract . --code-only --no-viz', 'cluster-only . --no-label']);
  const metaOk = JSON.parse(readFileSync(join(repoOk, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(metaOk.ok, true);
  assert.equal(metaOk.head_sha, headOk);
  assert.equal(metaOk.graph_sha256, sha256(graphBody));

  const repoFail = initGitRepo(root, 'fail');
  const headFail = g(repoFail, 'rev-parse', 'HEAD').trim();
  const stubFail = makeStub(join(root, 's2'), 'exit 3');
  const rFail = spawnSync('sh', [POST_MERGE, '0'], {
    cwd: repoFail,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, MEMORY_BANK: join(root, 'no-bank'), PATH: `${stubFail}:${BASE}` },
  });
  assert.equal(rFail.status, 0, rFail.stderr);
  const metaFail = JSON.parse(readFileSync(join(repoFail, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(metaFail.ok, false);
  assert.equal(metaFail.head_sha, headFail);
  assert.ok(metaFail.error);
});

test('post-checkout and post-merge: exit 0 without creating graphify-out outside a git repo', () => {
  const root = tmp('hook-nogit-');
  const nonGit = join(root, 'plain');
  mkdirSync(nonGit, { recursive: true });
  const log = join(root, 'calls.log');
  const stubDir = makeStub(root, `echo "$@" >> "${log}"\nmkdir -p graphify-out\necho '{}' > graphify-out/graph.json`);

  const rPc = spawnSync('sh', [POST_CHECKOUT, ZEROS, 'a'.repeat(40), '1'], {
    cwd: nonGit,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir}:${BASE}` },
  });
  assert.equal(rPc.status, 0, rPc.stderr);
  assert.equal(existsSync(join(nonGit, 'graphify-out')), false);
  assert.equal(existsSync(log), false);

  const rPm = spawnSync('sh', [POST_MERGE, '0'], {
    cwd: nonGit,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir}:${BASE}` },
  });
  assert.equal(rPm.status, 0, rPm.stderr);
  assert.equal(existsSync(join(nonGit, 'graphify-out')), false);
  assert.equal(existsSync(log), false);
});

test('post-checkout: skips copy branch and runs plain extract when git-common-dir is not .git or is empty', () => {
  const root = tmp('hook-bad-commondir-');
  const repo = join(root, 'repo');
  const sepGit = join(root, 'custom-gitdir');
  mkdirSync(repo, { recursive: true });
  g(repo, 'init', '-q', '-b', 'main', `--separate-git-dir=${sepGit}`);
  writeFileSync(join(repo, 'app.js'), 'export const x = 1;\n');
  g(repo, 'add', 'app.js');
  g(repo, 'commit', '-q', '-m', 'init');
  const head = g(repo, 'rev-parse', 'HEAD').trim();

  // Parent directory has a stale/unrelated graphify-out with matching meta.json:
  // without the basename == .git guard, _common_abs/.. resolves to root and copies it.
  mkdirSync(join(root, 'graphify-out'), { recursive: true });
  writeFileSync(join(root, 'graphify-out/sentinel'), 'PARENT');
  writeFileSync(join(root, 'graphify-out/graph.json'), '{}');
  writeFileSync(join(root, 'graphify-out/meta.json'), JSON.stringify({ ok: true, head_sha: head }));

  const log = join(root, 'calls.log');
  const stubDir = makeStub(root, `
echo "$@" >> "${log}"
mkdir -p graphify-out
printf '%s\n' '{"nodes":[]}' > graphify-out/graph.json
`);

  const rSep = spawnSync('sh', [POST_CHECKOUT, ZEROS, head, '1'], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir}:${BASE}` },
  });
  assert.equal(rSep.status, 0, rSep.stderr);
  assert.equal(existsSync(join(repo, 'graphify-out/sentinel')), false);
  assert.match(readFileSync(log, 'utf8'), /extract \. --code-only --no-viz/);

  const repo2 = initGitRepo(root, 'repo2');
  const head2 = g(repo2, 'rev-parse', 'HEAD').trim();
  writeFileSync(join(root, 'graphify-out/meta.json'), JSON.stringify({ ok: true, head_sha: head2 }));
  const log2 = join(root, 'calls2.log');
  const stubDir2 = makeStub(join(root, 's2'), `
echo "$@" >> "${log2}"
mkdir -p graphify-out
printf '%s\n' '{"nodes":[]}' > graphify-out/graph.json
`);
  const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  writeFileSync(join(stubDir2, 'git'), `#!/bin/sh\nif [ "$1" = "rev-parse" ] && [ "$2" = "--git-common-dir" ]; then exit 0; fi\nexec "${realGit}" "$@"\n`);
  chmodSync(join(stubDir2, 'git'), 0o755);

  const rEmpty = spawnSync('sh', [POST_CHECKOUT, ZEROS, head2, '1'], {
    cwd: repo2,
    encoding: 'utf8',
    env: { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${stubDir2}:${BASE}` },
  });
  assert.equal(rEmpty.status, 0, rEmpty.stderr);
  assert.equal(existsSync(join(repo2, 'graphify-out/sentinel')), false);
  assert.match(readFileSync(log2, 'utf8'), /extract \. --code-only --no-viz/);
});

test('post-checkout: unavailable graphify lets new worktree checkout succeed and stamps ok:false (STALE)', () => {
  const root = tmp('hook-wt-nographify-');
  const main = initGitRepo(root);
  const head = g(main, 'rev-parse', 'HEAD').trim();
  mkdirSync(join(main, '.git/hooks'), { recursive: true });
  symlinkSync(POST_CHECKOUT, join(main, '.git/hooks/post-checkout'));

  const noG = join(root, 'nographify');
  mkdirSync(noG, { recursive: true });
  for (const name of ['git', 'node']) symlinkSync(join(bin(name), name), join(noG, name));
  const envNoG = { ...process.env, BANK_FRAMEWORK: ROOT, PATH: `${noG}:/usr/bin:/bin` };

  const wt1 = join(root, 'wt1');
  const r1 = spawnSync('git', ['worktree', 'add', '-q', wt1, '-b', 'feat1'], {
    cwd: main,
    encoding: 'utf8',
    env: envNoG,
  });
  assert.equal(r1.status, 0, r1.stderr);
  const meta1 = JSON.parse(readFileSync(join(wt1, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta1.ok, false);
  assert.equal(meta1.head_sha, head);
  assert.equal(meta1.error, 'graphify not found');
  const f1 = spawnSync(process.execPath, [GRAPHIFY_FRESH], { cwd: wt1, encoding: 'utf8' });
  assert.equal(f1.status, 1);
  assert.equal(f1.stdout, 'STALE\n');

  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{"nodes":[]}\n');
  writeFileSync(join(main, 'graphify-out/meta.json'), JSON.stringify({ ok: true, head_sha: '0'.repeat(40) }));
  const wt2 = join(root, 'wt2');
  const r2 = spawnSync('git', ['worktree', 'add', '-q', wt2, '-b', 'feat2'], {
    cwd: main,
    encoding: 'utf8',
    env: envNoG,
  });
  assert.equal(r2.status, 0, r2.stderr);
  const meta2 = JSON.parse(readFileSync(join(wt2, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta2.ok, false);
  assert.equal(meta2.head_sha, head);
  assert.equal(meta2.error, 'graphify not found');
  const f2 = spawnSync(process.execPath, [GRAPHIFY_FRESH], { cwd: wt2, encoding: 'utf8' });
  assert.equal(f2.status, 1);
  assert.equal(f2.stdout, 'STALE\n');
});

test('git hook sources end at their final top-level exit and carry no graphify-installed block or merge driver', () => {
  for (const h of ['post-checkout', 'post-commit', 'post-merge']) {
    const lines = readFileSync(join(ROOT, 'hooks/git', h), 'utf8').trimEnd().split('\n');
    const lastExit = lines.lastIndexOf('exit 0');
    assert.equal(lastExit, lines.length - 1, `${h}: lines after top-level exit 0 at ${lastExit + 1}`);
    assert.doesNotMatch(lines.join('\n'), /graphify-(checkout|merge)-hook|_PINNED|\/Users\//, h);
  }
  const attrs = existsSync(join(ROOT, '.gitattributes')) ? readFileSync(join(ROOT, '.gitattributes'), 'utf8') : '';
  assert.doesNotMatch(attrs, /merge=graphify/);
});
