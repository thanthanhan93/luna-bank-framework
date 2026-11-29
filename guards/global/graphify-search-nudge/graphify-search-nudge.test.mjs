import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import rawCheck from './check.mjs';
const check = /** @type {(ev: unknown, ctx?: { state: { dir: string } }) => { fire: boolean, detail?: string }} */ (rawCheck);

const HERE = fileURLToPath(new URL('.', import.meta.url));
const repoFW = resolve(HERE, '../../..');
const FW = process.env.BANK_FRAMEWORK || (existsSync(join(repoFW, 'bin/bank.mjs')) ? repoFW : join(homedir(), '.config/luna-bank/framework'));
const load = rel => import(pathToFileURL(join(FW, rel)).href);

const { tmp, mkrepo } = await load('bin/testkit.mjs');
const { parse } = await load('bin/infra/frontmatter.mjs');
const { guardProblems } = await load('bin/entity/guard-lint.mjs');
const { runFixtures } = await load('bin/feature/guard-check.mjs');

const mkGraphRepo = (name, nodes) => {
  const dir = mkrepo(name);
  mkdirSync(join(dir, 'graphify-out'), { recursive: true });
  writeFileSync(join(dir, 'graphify-out', 'graph.json'), JSON.stringify({ nodes, links: [] }));
  return dir;
};

const bashEv = (command, cwd) => ({
  hook_event_name: 'PostToolUse', session_id: 's1', cwd, tool_name: 'Bash', tool_input: { command },
});

const grepEv = (input, cwd) => ({
  hook_event_name: 'PostToolUse', session_id: 's1', cwd, tool_name: 'Grep', tool_input: input,
});

test('GUARD.md passes guardProblems lint with zero errors and warnings, never blocks, and points to graphify.md', () => {
  const raw = readFileSync(join(HERE, 'GUARD.md'), 'utf8');
  const { fm, body } = parse(raw);
  assert.deepEqual(guardProblems('guards/global/graphify-search-nudge', fm, body, true), { bad: [], warn: [] });
  assert.equal(fm.event, 'after-tool');
  assert.equal(fm.effect, 'inject');
  assert.match(body, /docs\/policies\/graphify\.md/);
  assert.match(body, /graphify affected/);
});

test('fixtures pass via runFixtures', async () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const r = await runFixtures({ id: 'graphify-search-nudge', scope: 'global', dir: HERE, fm });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('probe table: identifier heuristic and command parsing across rg, grep and Grep', () => {
  const repo = mkGraphRepo('app', [
    { id: '1', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
    { id: '2', file_type: 'code', _origin: 'ast', source_file: 'services/api/handler.py' },
    { id: '3', file_type: 'code', _origin: 'semantic', source_file: 'docs/overview.md' },
    { id: '4', file_type: 'document', _origin: 'semantic', source_file: 'prompts/rules.md' },
  ]);
  const state = tmp();

  const cases = [
    [bashEv('rg matchCommand pkg/', repo), true, 'matchCommand'],
    [bashEv('rg setDraftFm pkg/core.mjs', repo), true, 'setDraftFm'],
    [bashEv('rg PreToolUse pkg/', repo), true, 'PreToolUse'],
    [bashEv('grep -rn parse_tokens services/api', repo), true, 'parse_tokens'],
    [bashEv('rg BANK_FRAMEWORK pkg/', repo), true, 'BANK_FRAMEWORK'],
    [bashEv("rg 'dispatch\\(' pkg/", repo), true, 'dispatch'],
    [bashEv('grep -rn -e "handle_req(" services/', repo), true, 'handle_req'],
    [bashEv('rg -r replacement matchCommand pkg/', repo), true, 'matchCommand'],
    [bashEv('rg "\\bmatchCommand\\b" pkg/', repo), true, 'matchCommand'],
    [bashEv('rg matchCommand', repo), true, 'matchCommand'],
    [bashEv('cd services && rg parse_tokens', repo), true, 'parse_tokens'],
    [bashEv('rg matchCommand docs/ pkg/', repo), true, 'matchCommand'],
    [grepEv({ pattern: 'matchCommand', path: 'pkg' }, repo), true, 'matchCommand'],
    [grepEv({ pattern: 'parse_tokens' }, repo), true, 'parse_tokens'],

    // No-fire: non-code paths, outside repo, non-identifiers, piped stdin
    [bashEv('rg matchCommand docs/', repo), false, ''],
    [bashEv('rg matchCommand prompts/', repo), false, ''],
    [bashEv('rg matchCommand /Users/than.an/bank/skills/', repo), false, ''],
    [bashEv('cd docs && rg matchCommand', repo), false, ''],
    [grepEv({ pattern: 'matchCommand', path: 'docs' }, repo), false, ''],
    [bashEv('rg todo pkg/', repo), false, ''],
    [bashEv('rg error pkg/', repo), false, ''],
    [bashEv('rg Guard pkg/', repo), false, ''],
    [bashEv('rg match-command pkg/', repo), false, ''],
    [bashEv('rg "user order" pkg/', repo), false, ''],
    [bashEv('rg "foo|bar" pkg/', repo), false, ''],
    [bashEv('git log | grep matchCommand', repo), false, ''],
    [bashEv('grep matchCommand', repo), false, ''],
    [bashEv('git status', repo), false, ''],
  ];

  for (const [ev, expectFire, expectName] of /** @type {Array<[{ tool_input: Record<string, unknown> }, boolean, string]>} */ (cases)) {
    const r = check(ev, { state: { dir: state } });
    assert.equal(r.fire, expectFire, JSON.stringify(ev.tool_input));
    if (expectFire) assert.match(r.detail, new RegExp(`graphify affected "${expectName}"`));
  }
  assert.deepEqual(readdirSync(state), [], 'stateless guard writes nothing to state dir');
});

test('repo without graphify-out/graph.json never fires, even inside nested dirs', () => {
  const repo = mkrepo('plain-repo');
  mkdirSync(join(repo, 'src'), { recursive: true });
  assert.equal(check(bashEv('rg matchCommand src/', repo), { state: { dir: '' } }).fire, false);
  assert.equal(check(bashEv('rg matchCommand', join(repo, 'src')), { state: { dir: '' } }).fire, false);
});

test('works for any repo layout with no hard-coded directory names', () => {
  const repo = mkGraphRepo('custom-layout', [
    { id: '1', file_type: 'code', _origin: 'ast', source_file: 'crates/router/src/lib.rs' },
  ]);
  const hit = check(bashEv('rg route_request crates/router', repo), { state: { dir: '' } });
  assert.equal(hit.fire, true);
  assert.match(hit.detail, /graphify affected "route_request"/);
  assert.equal(check(bashEv('rg route_request bin/', repo), { state: { dir: '' } }).fire, false);
});
