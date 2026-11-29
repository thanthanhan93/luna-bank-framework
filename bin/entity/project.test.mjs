import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { isProjectName, projectList } from './project.mjs';

test('isProjectName validates project slug format', () => {
  assert.equal(isProjectName('my-proj_1.0'), true);
  assert.equal(isProjectName('.hidden'), false);
  assert.equal(isProjectName('-bad'), false);
  assert.equal(isProjectName(''), false);
});

test('projectList unions knowledge and work dirs, excludes global and invalid names, and sorts', () => {
  const bank = tmp();
  try {
    mkdirSync(join(bank, 'knowledge/zeta'), { recursive: true });
    mkdirSync(join(bank, 'knowledge/global'), { recursive: true });
    mkdirSync(join(bank, 'knowledge/.hidden'), { recursive: true });
    mkdirSync(join(bank, 'work/alpha'), { recursive: true });
    mkdirSync(join(bank, 'work/zeta'), { recursive: true });
    writeFileSync(join(bank, 'work/not-a-dir'), 'x');
    assert.deepEqual(projectList(bank), ['alpha', 'zeta']);
  } finally {
    rmSync(bank, { recursive: true });
  }
});
