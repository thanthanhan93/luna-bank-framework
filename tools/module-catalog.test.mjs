import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalog, drift, SPEC_PATH } from './module-catalog.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const spec = () => JSON.parse(readFileSync(join(REPO, SPEC_PATH), 'utf8'));

test('committed spec lists exactly the modules on disk', () => {
  assert.deepEqual(drift(spec(), catalog()), { missing: [], extra: [] });
});

const cmdNode = (sp) => sp.components?.find((c) => c.id === 'cmd');
const cmdCount = (sp) => Number(cmdNode(sp)?.label.match(/^(\d+) /)?.[1]);
const cmdOnDisk = (root) => catalog(root).filter((m) => m.layer === 'cmd').length;

test('the cmd node counts the cmd modules on disk', () => {
  assert.ok(cmdNode(spec()), 'spec has a cmd node');
  assert.equal(cmdCount(spec()), cmdOnDisk());
});

test('every module has a role', () => {
  const bare = catalog().filter((m) => !m.role).map((m) => m.path);
  assert.deepEqual(bare, []);
});

test('a module added on disk shows as missing from the spec', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    cpSync(join(REPO, 'bin'), join(root, 'bin'), { recursive: true });
    mkdirSync(join(root, 'bin/feature'), { recursive: true });
    writeFileSync(join(root, 'bin/feature/fake.mjs'), '// fake module\n');
    assert.deepEqual(drift(spec(), catalog(root)).missing, ['bin/feature/fake.mjs']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a cmd module added on disk makes the cmd count stale', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    cpSync(join(REPO, 'bin'), join(root, 'bin'), { recursive: true });
    writeFileSync(join(root, 'bin/cmd/fake.mjs'), '// fake descriptor\n');
    assert.ok(cmdNode(spec()), 'spec has a cmd node');
    assert.notEqual(cmdCount(spec()), cmdOnDisk(root));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
