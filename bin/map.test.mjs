import { test } from 'node:test';
import { readJson } from './curate-lib.mjs';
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
