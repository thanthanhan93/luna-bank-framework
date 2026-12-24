import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalog, drift, LAYERS } from './module-catalog.mjs';

const makeFixtureRoot = () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-'));
  for (const layer of LAYERS) mkdirSync(join(root, `bin/${layer}`), { recursive: true });
  return root;
};

test('every module has a role', () => {
  const bare = catalog().filter((m) => !m.role).map((m) => m.path);
  assert.deepEqual(bare, []);
});

test('a module added on disk shows as missing from the spec', () => {
  const root = makeFixtureRoot();
  try {
    writeFileSync(join(root, 'bin/feature/existing.mjs'), '// existing module\n');
    writeFileSync(join(root, 'bin/feature/fake.mjs'), '// fake module\n');
    const baseSpec = { components: [{ id: 'existing', sources: [{ path: 'bin/feature/existing.mjs' }] }] };
    assert.deepEqual(drift(baseSpec, catalog(root)), { missing: ['bin/feature/fake.mjs'], extra: [] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a cmd module is counted from disk and ignored by drift', () => {
  const root = makeFixtureRoot();
  try {
    writeFileSync(join(root, 'bin/cmd/one.mjs'), '// first descriptor\n');
    writeFileSync(join(root, 'bin/cmd/two.mjs'), '// second descriptor\n');
    const mods = catalog(root);
    assert.equal(mods.filter((m) => m.layer === 'cmd').length, 2);
    assert.deepEqual(drift({ components: [] }, mods), { missing: [], extra: [] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a tool added on disk shows as missing from the spec and parses Run/Used by', () => {
  const root = makeFixtureRoot();
  try {
    mkdirSync(join(root, 'tools/fake-tool'), { recursive: true });
    writeFileSync(join(root, 'tools/fake-tool/fake-tool.mjs'), '// Tool: does X. Run: node tools/fake-tool/fake-tool.mjs. Used by: owner.\n');
    const mods = catalog(root);
    assert.deepEqual(drift({ components: [] }, mods), { missing: ['tools/fake-tool/fake-tool.mjs'], extra: [] });
    const tool = mods.find((m) => m.path === 'tools/fake-tool/fake-tool.mjs');
    assert.equal(tool?.run, 'node tools/fake-tool/fake-tool.mjs');
    assert.equal(tool?.usedBy, 'owner');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
