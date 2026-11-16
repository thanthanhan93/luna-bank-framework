import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmp } from '../bin/testkit.mjs';
import { baseTexts, checkOverrides, OVERRIDE_DIR } from '../agent-skills/orchestration/orchestrate/scripts/check-overrides.mjs';

const SKILL = join(dirname(fileURLToPath(import.meta.url)), '..', 'agent-skills', 'orchestration', 'orchestrate');
const bases = new Map([['loop', 'Ask user before push/PR.\nRun the tests.'], ['bug-fix', 'Reproduce the failure yourself before any split.']]);
const repoWith = files => {
  const root = tmp('orch-ovr-');
  mkdirSync(join(root, OVERRIDE_DIR), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, OVERRIDE_DIR, name), text);
  return root;
};

test('an override whose anchors are in the texts it extends passes', () => {
  const root = repoWith({ 'bank.md': '---\nextends: loop, bug-fix\nwhen: any change\n---\n- **After** "Ask user before push/PR." merge origin/main.\n- **Replace** "Reproduce the failure   yourself" rerun the stub.\n' });
  assert.deepEqual(checkOverrides(root, { bases }), []);
});

test('a stale anchor, an unknown stem, a missing when and an unquoted change are each reported', () => {
  const root = repoWith({ 'x.md': '---\nextends: [loop, deploy]\n---\n1. **Before** "Ship it now." ask.\n2. **In** step 6 use merge.\n' });
  const p = checkOverrides(root, { bases });
  assert.equal(p.length, 4, p.join('\n'));
  assert.match(p[0], /x\.md: its frontmatter needs a "when:" line/);
  assert.match(p[1], /extends `deploy`, which orchestrate has no playbook for/);
  assert.match(p[2], /"Ship it now\." is not in any text it extends/);
  assert.match(p[3], /a change has no straight-quoted text/);
});

test('an anchor found only in a playbook the override does not extend is stale', () => {
  const root = repoWith({ 'y.md': '---\nextends: loop\nwhen: x\n---\n- **After** "Reproduce the failure" ok\n' });
  assert.equal(checkOverrides(root, { bases }).length, 1);
});

test('a BOM and CRLF line ends read like plain LF', () => {
  const root = repoWith({ 'w.md': '﻿---\r\nextends: loop\r\nwhen: x\r\n---\r\n- **After** "Run the tests." more\r\n' });
  assert.deepEqual(checkOverrides(root, { bases }), []);
});

test('a missing extends, a blank anchor and fenced examples', () => {
  const root = repoWith({ 'v.md': '---\nwhen: x\n---\n- **After** " " x\n```\n- **After** "Not anywhere." example\n```\n' });
  const p = checkOverrides(root, { bases });
  assert.equal(p.length, 2, p.join('\n'));
  assert.match(p[0], /needs an "extends:" line/);
  assert.match(p[1], /no straight-quoted text/);
});

test('a directory named like an override is skipped', () => {
  const root = repoWith({});
  mkdirSync(join(root, OVERRIDE_DIR, 'dir.md'));
  assert.deepEqual(checkOverrides(root, { bases }), []);
});

test('the CLI exits 1 on a missing root and on a stale anchor, 0 when clean', () => {
  const cli = join(SKILL, 'scripts', 'check-overrides.mjs');
  const env = { ...process.env, HOME: tmp('orch-home-') };
  const runCli = root => spawnSync('node', [cli, root], { env, encoding: 'utf8' });
  assert.equal(runCli('/nonexistent-orch-root').status, 1);
  const stale = repoWith({ 's.md': '---\nextends: loop\nwhen: x\n---\n- **After** "This line is nowhere in the loop." x\n' });
  const r = runCli(stale);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is not in any text it extends/);
  const ok = repoWith({ 'o.md': '---\nextends: loop\nwhen: x\n---\n- **After** "Ask user before push/PR." x\n' });
  assert.deepEqual([runCli(ok).status, runCli(ok).stdout.trim()], [0, 'overrides ok']);
});

test('no override folder means no problems', () => {
  assert.deepEqual(checkOverrides(tmp('orch-ovr-'), { bases }), []);
});

test('the real loop and playbooks load as bases, and every playbook the router names exists', () => {
  const real = baseTexts();
  assert.ok(real.get('loop').includes('## Loop per request'));
  const named = [...readFileSync(join(SKILL, 'SKILL.md'), 'utf8').matchAll(/`references\/playbooks\/([a-z-]+)\.md`/g)].map(m => m[1]);
  const files = readdirSync(join(SKILL, 'references', 'playbooks')).map(f => f.replace(/\.md$/, ''));
  assert.ok(named.length >= 5, `router names ${named.length} playbooks`);
  assert.deepEqual([...new Set(named)].sort(), files.sort());
  for (const f of files) assert.match(real.get(f), /^---\nwhen: \S/, `${f}.md needs a when: line`);
});
