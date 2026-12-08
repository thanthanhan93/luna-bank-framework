import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmp, put } from '../../testkit.mjs';
import { existsSync, readFileSync, symlinkSync, lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { installDependencySkills } from './dependency-install.mjs';

/** @param {(url?: string) => Promise<{ ok: boolean, status: number, text: () => Promise<string> } | void>} fn @returns {typeof fetch} */
const asFetch = fn => /** @type {typeof fetch} */ (/** @type {unknown} */ (fn));

test('installs skills into destDir on fresh directory and reports source and status', async () => {
  const destDir = tmp();
  const mockFetch = asFetch(async (url) => {
    assert.ok(url);
    const name = url.includes('search') ? '9router-web-search' : '9router-web-fetch';
    return { ok: true, status: 200, text: async () => `---\nname: ${name}\ndescription: ${name}\n---\n# Valid body` };
  });
  const res = await installDependencySkills({ destDir, dryRun: false, fetchFn: mockFetch });
  assert.equal(res.ok, true);
  assert.ok(existsSync(join(destDir, '9router-web-search', 'SKILL.md')));
  assert.ok(existsSync(join(destDir, '9router-web-fetch', 'SKILL.md')));
  const r0 = res.results.find(r => r.name === '9router-web-search');
  assert.ok(r0);
  assert.equal(r0.status, 'installed');
  assert.equal(r0.overwritten, false);
  assert.ok(r0.source.includes('raw.githubusercontent.com'));
});

test('overwrites existing valid skill without backup and reports overwritten: true', async () => {
  const destDir = tmp();
  put(destDir, '9router-web-search/SKILL.md', '---\nname: 9router-web-search\ndescription: old\n---\n# Old body');
  const mockFetch = asFetch(async () => ({
    ok: true, status: 200,
    text: async () => '---\nname: 9router-web-search\ndescription: new\n---\n# New body'
  }));
  const res = await installDependencySkills({ destDir, dryRun: false, fetchFn: mockFetch, dependencies: [{ name: '9router-web-search', url: 'http://test' }] });
  assert.equal(res.ok, true);
  assert.equal(readFileSync(join(destDir, '9router-web-search', 'SKILL.md'), 'utf8').includes('New body'), true);
  assert.equal(existsSync(join(destDir, '9router-web-search', 'SKILL.md.bak')), false);
  assert.equal(res.results[0].overwritten, true);
});

test('safely replaces destination symlink itself without touching symlink target', async () => {
  const destDir = tmp(), foreignDir = tmp();
  const foreignFile = join(foreignDir, 'TARGET.txt');
  writeFileSync(foreignFile, 'untouched target');
  const skillDir = join(destDir, '9router-web-search');
  symlinkSync(foreignDir, skillDir);

  const mockFetch = asFetch(async () => ({
    ok: true, status: 200,
    text: async () => '---\nname: 9router-web-search\ndescription: fresh\n---\n# Body'
  }));
  const res = await installDependencySkills({ destDir, dryRun: false, fetchFn: mockFetch, dependencies: [{ name: '9router-web-search', url: 'http://test' }] });
  assert.equal(res.ok, true);
  assert.equal(lstatSync(skillDir).isSymbolicLink(), false, 'symlink replaced with real directory');
  assert.equal(readFileSync(foreignFile, 'utf8'), 'untouched target', 'symlink target untouched');
});

test('preserves valid old version with warning when download fails', async () => {
  const destDir = tmp();
  put(destDir, '9router-web-search/SKILL.md', '---\nname: 9router-web-search\ndescription: old\n---\n# Old valid body');
  const mockFetch = asFetch(async () => ({ ok: false, status: 500, text: async () => 'err' }));
  const res = await installDependencySkills({ destDir, dryRun: false, fetchFn: mockFetch, dependencies: [{ name: '9router-web-search', url: 'http://test' }] });
  assert.equal(res.ok, true);
  assert.ok(res.warnings.length > 0);
  assert.equal(res.results[0].status, 'preserved');
  assert.equal(readFileSync(join(destDir, '9router-web-search', 'SKILL.md'), 'utf8').includes('Old valid body'), true);
});

test('fails when download fails and existing old version is invalid', async () => {
  const destDir = tmp();
  put(destDir, '9router-web-search/SKILL.md', 'invalid corrupted file');
  const mockFetch = asFetch(async () => ({ ok: false, status: 500, text: async () => 'err' }));
  const res = await installDependencySkills({ destDir, dryRun: false, fetchFn: mockFetch, dependencies: [{ name: '9router-web-search', url: 'http://test' }] });
  assert.equal(res.ok, false);
  assert.ok(res.errors.length > 0);
  assert.equal(res.results[0].status, 'failed');
});

test('returns error when download fails and no old version exists', async () => {
  const destDir = tmp();
  const mockFetch = async () => { throw new Error('network down'); };
  const res = await installDependencySkills({ destDir, dryRun: false, fetchFn: mockFetch, dependencies: [{ name: '9router-web-search', url: 'http://test' }] });
  assert.equal(res.ok, false);
  assert.ok(res.errors.length > 0);
  assert.equal(res.results[0].status, 'failed');
});

test('regular file at skill path reports conflict and remains untouched', async () => {
  const destDir = tmp(), skillPath = join(destDir, '9router-web-search');
  writeFileSync(skillPath, 'user file');
  const mockFetch = asFetch(async () => ({ ok: true, status: 200, text: async () => '---\nname: 9router-web-search\ndescription: Search\n---\n# Body' }));
  /** @type {Awaited<ReturnType<typeof installDependencySkills>> | undefined} */
  let res;
  await assert.doesNotReject(async () => { res = await installDependencySkills({ destDir, fetchFn: mockFetch, dependencies: [{ name: '9router-web-search', url: 'http://test' }] }); });
  assert.ok(res);
  assert.equal(res.ok, false);
  assert.equal(res.results[0].status, 'conflict');
  assert.equal(readFileSync(skillPath, 'utf8'), 'user file');
});

test('dry run does not fetch or write to filesystem', async () => {
  const destDir = tmp();
  let called = false;
  const mockFetch = asFetch(async () => { called = true; });
  const res = await installDependencySkills({ destDir, dryRun: true, fetchFn: mockFetch });
  assert.equal(called, false);
  assert.equal(existsSync(join(destDir, '9router-web-search')), false);
  assert.equal(res.results[0].status, 'dry');
});
