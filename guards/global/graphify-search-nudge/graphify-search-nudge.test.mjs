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
  hook_event_name: 'PreToolUse', session_id: 's1', cwd, tool_name: 'Bash', tool_input: { command },
});

const grepEv = (input, cwd) => ({
  hook_event_name: 'PreToolUse', session_id: 's1', cwd, tool_name: 'Grep', tool_input: input,
});

test('GUARD.md passes guardProblems lint with zero errors and warnings, blocks before the tool, and points to graphify.md', () => {
  const raw = readFileSync(join(HERE, 'GUARD.md'), 'utf8');
  const { fm, body } = parse(raw);
  assert.deepEqual(guardProblems('guards/global/graphify-search-nudge', fm, body, true), { bad: [], warn: [] });
  assert.equal(fm.event, 'before-tool');
  assert.equal(fm.effect, 'block');
  assert.match(body, /docs\/policies\/graphify\.md/);
  assert.match(body, /graphify affected/);
  assert.match(body, /next search for it passes/);
});

test('fixtures pass via runFixtures', async () => {
  const { fm } = parse(readFileSync(join(HERE, 'GUARD.md'), 'utf8'));
  const r = await runFixtures({ id: 'graphify-search-nudge', scope: 'global', dir: HERE, fm });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('probe table: identifier heuristic and command parsing across rg, grep and Grep', () => {
  const repo = mkGraphRepo('app', [
    { id: '1', label: 'matchCommand()', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
    { id: '1b', label: 'setDraftFm()', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
    { id: '1c', label: 'PreToolUse', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
    { id: '1d', label: 'BANK_FRAMEWORK', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
    { id: '1e', label: 'dispatch()', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
    { id: '2', label: 'parse_tokens()', file_type: 'code', _origin: 'ast', source_file: 'services/api/handler.py' },
    { id: '2b', label: 'handle_req()', file_type: 'code', _origin: 'ast', source_file: 'services/api/handler.py' },
    { id: '3', file_type: 'code', _origin: 'semantic', source_file: 'docs/overview.md' },
    { id: '4', file_type: 'document', _origin: 'semantic', source_file: 'prompts/rules.md' },
  ]);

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
    const r = check(ev, { state: { dir: tmp() } });
    assert.equal(r.fire, expectFire, JSON.stringify(ev.tool_input));
    if (expectFire) assert.match(r.detail, new RegExp(`graphify affected "${expectName}"`));
  }
});

test('blocks once per name per session; graphify affected, explain or path lifts it for that name only', () => {
  const repo = mkGraphRepo('once', [
    { id: '1', label: 'matchCommand()', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
    { id: '2', label: 'parse_tokens()', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
    { id: '3', label: 'route_request()', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
  ]);
  const ctx = { state: { dir: tmp() } };
  const ev = (command, sid = 's1') => ({ ...bashEv(command, repo), session_id: sid });
  assert.equal(check(ev('rg matchCommand pkg/'), ctx).fire, true);
  assert.equal(check(ev('rg matchCommand pkg/'), ctx).fire, false, 'second search passes');
  assert.equal(check(ev('rg parse_tokens pkg/', 's2'), ctx).fire, true, 'other session blocks again');
  assert.equal(check(ev('graphify affected "parse_tokens"'), ctx).fire, false);
  assert.equal(check(ev('rg parse_tokens pkg/'), ctx).fire, false, 'affected lifts the block');
  assert.equal(check(ev('graphify explain pkg/core.mjs::route_request'), ctx).fire, false);
  assert.equal(check(ev('rg route_request pkg/'), ctx).fire, false, 'explain lifts the block');
  assert.equal(check(ev('graphify path "route_request" "matchCommand"'), ctx).fire, false);
  assert.equal(check(ev('rg matchCommand pkg/'), ctx).fire, false);
  assert.equal(check(ev('rg handleOther pkg/'), ctx).fire, false);
});

test('identifier that is not a graph node, or without a state dir, never blocks', () => {
  const repo = mkGraphRepo('nonnode', [
    { id: '1', label: 'matchCommand()', file_type: 'code', _origin: 'ast', source_file: 'pkg/core.mjs' },
  ]);
  assert.equal(check(bashEv('rg someOtherName pkg/', repo), { state: { dir: tmp() } }).fire, false);
  assert.equal(check(bashEv('rg matchCommand pkg/', repo), { state: { dir: '' } }).fire, false);
});

test('repo without graphify-out/graph.json never fires, even inside nested dirs', () => {
  const repo = mkrepo('plain-repo');
  mkdirSync(join(repo, 'src'), { recursive: true });
  assert.equal(check(bashEv('rg matchCommand src/', repo), { state: { dir: '' } }).fire, false);
  assert.equal(check(bashEv('rg matchCommand', join(repo, 'src')), { state: { dir: '' } }).fire, false);
});

test('works for any repo layout with no hard-coded directory names', () => {
  const repo = mkGraphRepo('custom-layout', [
    { id: '1', label: 'route_request()', file_type: 'code', _origin: 'ast', source_file: 'crates/router/src/lib.rs' },
  ]);
  const hit = check(bashEv('rg route_request crates/router', repo), { state: { dir: tmp() } });
  assert.equal(hit.fire, true);
  assert.match(hit.detail, /graphify affected "route_request"/);
  assert.equal(check(bashEv('rg route_request bin/', repo), { state: { dir: tmp() } }).fire, false);
});
