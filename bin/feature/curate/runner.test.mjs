import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROLES, BARE_NOTE, agentsJson, runnerArgv, runnerEnv, parseResult, resultText, runRole } from './runner.mjs';
import { parse, bodyOf } from '../../infra/frontmatter.mjs';
import { ROOT } from '../../infra/roots.mjs';
import { SYSTEM_SKILLS_DIR, FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR, skillsHome } from '../../entity/skill.mjs';
import { realOrSelf } from '../../infra/fs.mjs';
import { runFiles } from '../../entity/run.mjs';
import { putIn } from '../../testkit.mjs';

const agentFile = a => join(ROOT, 'commands', 'curate', 'agents', `${a}.md`);
const tmp = () => mkdtempSync(join(tmpdir(), 'runner-'));

// Fake child: stdout/stderr emitters; `emit` runs after listeners attach.
const fakeSpawn = emit => () => {
  const c = new EventEmitter();
  c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => c.emit("close", null);
  setImmediate(() => emit?.(c));
  return c;
};
const RESULT = [{ type: 'assistant' }, { type: 'result', is_error: false, subtype: 'success', total_cost_usd: 0.02 }];

test('runner: ROLES models equal the agent files frontmatter model', () => {
  for (const [role, r] of Object.entries(ROLES)) {
    assert.equal(parse(readFileSync(agentFile(r.agent), 'utf8')).fm.model, r.model, role);
  }
});

test('runner: every role has a $5 budget cap', () => {
  for (const r of Object.values(ROLES)) assert.equal(r.budgetUsd, 5, r.agent);
});

test('runnerArgv: prompt position, inline agents, scoped permissions', () => {
  const runDir = tmp(), bank = tmp();
  const a = runnerArgv({ role: 'extractor', runDir, bank, prompt: 'do it' });
  assert.equal(a[0], '-p'); assert.equal(a[1], 'do it'); assert.equal(a[2], '--bare');
  const after = f => a[a.indexOf(f) + 1];
  assert.equal(after('--setting-sources'), '');
  assert.equal(after('--agent'), 'curate-extractor');
  assert.equal(after('--model'), 'haiku');
  assert.equal(after('--max-budget-usd'), '5');
  assert.equal(after('--disallowedTools'), 'Bash');
  const ag = JSON.parse(after('--agents'))['curate-extractor'];
  assert.equal(ag.prompt, `${bodyOf(readFileSync(agentFile('curate-extractor'), 'utf8')).trim()}\n\n${BARE_NOTE}`);
  assert.ok(ag.description && ag.model === 'haiku' && ag.disallowedTools.includes('Bash'));
  assert.ok(!ag.disallowedTools.includes('Edit'), 'Edit replaces Write under --bare'); // the extractor file disallows Edit
  const allowed = a.slice(a.indexOf('--allowedTools') + 1);
  assert.ok(!allowed.some(x => x.startsWith('Bash')));
  const rd = realpathSync(runDir);
  assert.ok(allowed.includes(`Edit(//${rd}/**)`) && allowed.includes(`Write(//${rd}/**)`));
  assert.ok(allowed.includes(`Read(//${realpathSync(bank)}/**)`));
  assert.equal(allowed.filter(x => x.startsWith('Read(')).length, 1, 'the extractor reads only the bank');
  assert.ok(!allowed.some(x => x.startsWith('Write(') && x.includes(realpathSync(bank))));
});

test('runnerArgv: writer and extractor run at effort low, drafter carries no --effort, prompt and --bare keep their slots', () => {
  const w = runnerArgv({ role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'do it' });
  assert.equal(w[w.indexOf('--effort') + 1], 'low');
  assert.ok(w.includes('--effort'));
  assert.equal(w[1], 'do it'); assert.equal(w[2], '--bare');
  const e = runnerArgv({ role: 'extractor', runDir: tmp(), bank: tmp(), prompt: 'p' });
  assert.equal(e[e.indexOf('--effort') + 1], 'low');
  assert.ok(!runnerArgv({ role: 'drafter', runDir: tmp(), bank: tmp(), prompt: 'p' }).includes('--effort'));
});

test('runnerArgv: only the drafter may Read framework skills; writes stay in the run dir', () => {
  const allowed = role => { const a = runnerArgv({ role, runDir: tmp(), bank: tmp(), prompt: 'p' }); return a.slice(a.indexOf('--allowedTools') + 1); };
  const fwScope = `Read(//${realOrSelf(FRAMEWORK_SKILLS_DIR)}/**)`;
  const cmdScope = `Read(//${realOrSelf(FRAMEWORK_COMMANDS_DIR)}/**)`;
  const droppedScopes = [SYSTEM_SKILLS_DIR, skillsHome()].map(p => `Read(//${realOrSelf(p)}/**)`);
  assert.ok(allowed('drafter').includes(fwScope));
  assert.ok(allowed('drafter').includes(cmdScope));
  for (const s of droppedScopes) assert.ok(!allowed('drafter').includes(s));
  for (const r of ['extractor', 'writer']) {
    assert.ok(!allowed(r).includes(fwScope), r);
    assert.ok(!allowed(r).includes(cmdScope), r);
    for (const s of droppedScopes) assert.ok(!allowed(r).includes(s), r);
  }
  for (const r of Object.keys(ROLES)) assert.ok(!allowed(r).some(x => /^(Edit|Write)\(/.test(x) && /skills/.test(x)), r);
});

test('agentsJson: body with quotes, backticks, newlines, unicode round-trips', () => {
  const dir = tmp(), f = join(dir, 'x.md');
  const body = 'Say "hi" and `code`\nline two \\ back\tslash é \u{1F600} 中';
  writeFileSync(f, `---\nname: x\ndescription: d\nmodel: haiku\n---\n${body}\n`);
  const o = JSON.parse(agentsJson('extractor', f))['curate-extractor'];
  assert.equal(o.prompt, `${body}\n\n${BARE_NOTE}`);
});

test('runnerEnv: 9router vars and BANK_BG', () => {
  const e = runnerEnv({ NINEROUTER_URL: 'http://r', NINEROUTER_KEY: 'k', PATH: 'p' });
  assert.equal(e.ANTHROPIC_BASE_URL, 'http://r'); assert.equal(e.ANTHROPIC_API_KEY, 'k');
  assert.equal(e.BANK_BG, '1'); assert.equal(e.PATH, 'p');
});

test('runnerEnv: API_TIMEOUT_MS bounds one unanswered request; BANK_CURATE_API_TIMEOUT_MS overrides, ambient API_TIMEOUT_MS does not', () => {
  assert.equal(runnerEnv({ PATH: 'p' }).API_TIMEOUT_MS, '180000');
  assert.equal(runnerEnv({ PATH: 'p', API_TIMEOUT_MS: '999' }).API_TIMEOUT_MS, '180000');
  assert.equal(runnerEnv({ PATH: 'p', BANK_CURATE_API_TIMEOUT_MS: '60000' }).API_TIMEOUT_MS, '60000');
});

test('runnerEnv: CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS bounds a silent stream; BANK_CURATE_STREAM_IDLE_MS overrides', () => {
  assert.equal(runnerEnv({ PATH: 'p' }).CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS, '120000');
  assert.equal(runnerEnv({ PATH: 'p', CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS: '5' }).CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS, '120000');
  assert.equal(runnerEnv({ PATH: 'p', BANK_CURATE_STREAM_IDLE_MS: '30000' }).CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS, '30000');
});

test('runnerEnv: 9router sets the claude-9r model mapping, inherited values win, empty falls back', () => {
  const e = runnerEnv({ NINEROUTER_URL: 'http://r', PATH: 'p' });
  assert.equal(e.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'role-fast');
  assert.equal(e.ANTHROPIC_DEFAULT_SONNET_MODEL, 'role-strong[1m]');
  assert.equal(e.ANTHROPIC_DEFAULT_OPUS_MODEL, 'role-specialist[1m]');
  const i = runnerEnv({ NINEROUTER_URL: 'http://r', ANTHROPIC_DEFAULT_HAIKU_MODEL: 'mine', ANTHROPIC_DEFAULT_SONNET_MODEL: '' });
  assert.equal(i.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'mine');
  assert.equal(i.ANTHROPIC_DEFAULT_SONNET_MODEL, 'role-strong[1m]');
});

test('runnerEnv: without 9router the model vars are inherited untouched, never added', () => {
  assert.ok(!('ANTHROPIC_DEFAULT_HAIKU_MODEL' in runnerEnv({ PATH: 'p' })));
  assert.equal(runnerEnv({ ANTHROPIC_DEFAULT_HAIKU_MODEL: 'claude-x' }).ANTHROPIC_DEFAULT_HAIKU_MODEL, 'claude-x');
  assert.ok(!('ANTHROPIC_DEFAULT_OPUS_MODEL' in runnerEnv({ NINEROUTER_URL: '' })));
});

test('runnerEnv: unset or empty 9router vars omit the Anthropic keys, drop an inherited key, never yield "undefined"', () => {
  for (const nine of [{}, { NINEROUTER_URL: '', NINEROUTER_KEY: '' }]) {
    const e = runnerEnv({ ...nine, ANTHROPIC_API_KEY: 'other', PATH: 'p' });
    assert.ok(!('ANTHROPIC_BASE_URL' in e)); assert.ok(!('ANTHROPIC_API_KEY' in e));
    assert.ok(!Object.values(e).includes('undefined')); assert.equal(e.PATH, 'p');
  }
});

test('parseResult: result entry, errors, garbage', () => {
  assert.deepEqual(parseResult(JSON.stringify(RESULT)), { ok: true, costUsd: 0.02 });
  assert.equal(parseResult(JSON.stringify([{ type: 'result', is_error: true, total_cost_usd: 0.1 }])).ok, false);
  const b = parseResult(JSON.stringify([{ type: 'result', subtype: 'error_max_budget_usd' }]));
  assert.equal(b.ok, false); assert.match(b.error, /error_max_budget_usd/);
  assert.deepEqual(parseResult('{"type":"result","total_cost_usd":0.01}'), { ok: true, costUsd: 0.01 });
  for (const bad of ['', 'garbage', '{"foo":1}', '[{"type":"assistant"}]']) {
    assert.deepEqual(parseResult(bad), { ok: false, error: 'no result entry' }, bad);
  }
});

test('parseResult: is_error with a non-error subtype reports the result text, not the subtype', () => {
  const r = parseResult(JSON.stringify([{ type: 'result', subtype: 'success', is_error: true, result: 'API Error 404 model not found' }]));
  assert.equal(r.ok, false); assert.match(r.error, /API Error 404 model not found/); assert.notEqual(r.error, 'success');
  assert.equal(parseResult(JSON.stringify([{ type: 'result', is_error: true }])).error, 'is_error');
  assert.equal(parseResult(JSON.stringify([{ type: 'result', is_error: true, result: '  ' }])).error, 'is_error');
  assert.equal(parseResult(JSON.stringify([{ type: 'result', is_error: true, result: 'x'.repeat(500) }])).error.length, 'is_error: '.length + 200);
});

test('runRole: is_error stdout with subtype success reports the result text over the stderr warning', async () => {
  const stdout = JSON.stringify([{ type: 'result', subtype: 'success', is_error: true, result: 'API Error 404 model not found' }]);
  const r = await runRole({ role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'p', spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stdout); c.stderr.emit('data', '[claude-code:unrecognized_model] {}'); c.emit('close', 1); }) });
  assert.equal(r.ok, false); assert.match(r.error, /API Error 404/);
});

test('runRole: success, nonzero exit, timeout', async () => {
  const base = { role: 'extractor', runDir: tmp(), bank: tmp(), prompt: 'p' };
  const ok = await runRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', JSON.stringify(RESULT)); c.emit('close', 0); }) });
  assert.deepEqual(ok, { ok: true, code: 0, costUsd: 0.02 });
  const bad = await runRole({ ...base, spawnImpl: fakeSpawn(c => { c.stderr.emit('data', 'boom'); c.emit('close', 1); }) });
  assert.equal(bad.ok, false); assert.equal(bad.error, 'boom');
  const to = await runRole({ ...base, timeoutMs: 20, spawnImpl: fakeSpawn() });
  assert.equal(to.ok, false); assert.equal(to.error, 'timeout'); assert.equal(to.costUnknown, true); assert.equal(to.costUsd, undefined);
});

test('runRole: saveTo receives the raw stdout, result shape unchanged; an unwritable saveTo changes nothing', async () => {
  const stdout = '{"type":"result","total_cost_usd":0.02}';
  const base = { role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'p', spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stdout); c.emit('close', 0); }) };
  const saveTo = join(tmp(), 'role-writer-1.json');
  assert.deepEqual(await runRole({ ...base, saveTo }), { ok: true, code: 0, costUsd: 0.02 });
  assert.equal(readFileSync(saveTo, 'utf8'), stdout);
  assert.deepEqual(await runRole({ ...base, saveTo: join(tmp(), 'missing-dir', 'x.json') }), { ok: true, code: 0, costUsd: 0.02 });
});

test('runRole: saveTo holds the stdout collected so far on timeout, and is not written on spawn error', async () => {
  const base = { role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'p' };
  const to = join(tmp(), 'to.json');
  const r = await runRole({ ...base, saveTo: to, timeoutMs: 20, spawnImpl: fakeSpawn(c => c.stdout.emit('data', 'partial')) });
  assert.equal(r.error, 'timeout');
  assert.equal(readFileSync(to, 'utf8'), 'partial');
  const se = join(tmp(), 'se.json');
  const e = await runRole({ ...base, saveTo: se, spawnImpl: () => { throw new Error('ENOENT'); } });
  assert.equal(e.ok, false);
  assert.ok(!existsSync(se));
});

test('runRole: non-zero exit reports the stdout result subtype, not the stderr warning; cost kept', async () => {
  const base = { role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'p' };
  const stdout = JSON.stringify([{ type: 'result', subtype: 'error_max_budget_usd', total_cost_usd: 0.4 }]);
  const r = await runRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stdout); c.stderr.emit('data', '[claude-code:unrecognized_model] {"model":"role-strong[1m]"}'); c.emit('close', 1); }) });
  assert.equal(r.ok, false); assert.match(r.error, /error_max_budget_usd/); assert.equal(r.costUsd, 0.4); assert.equal(r.code, 1);
  const e = await runRole({ ...base, spawnImpl: fakeSpawn(c => { c.stderr.emit('data', 'boom'); c.emit('close', 1); }) });
  assert.equal(e.error, 'boom');
  const n = await runRole({ ...base, spawnImpl: fakeSpawn(c => { c.emit('close', 3); }) });
  assert.equal(n.error, 'exit 3');
});

// stream-json lines: an assistant tool_use event and its failing tool_result, as `claude -p --output-format stream-json --verbose` prints them
const failingRead = (i, path) => [
  { type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${i}`, name: 'Read', input: { file_path: path } }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `t${i}`, is_error: true, content: 'File does not exist.' }] } },
].map(e => JSON.stringify(e) + '\n').join('');

test('runRole: a model repeating one failing tool call is killed as stuck, long before the timeout', async () => {
  const garbled = '/bank/.cache/curate/r/claims-lesson.json  garbled  -  nope';
  let killed = false;
  const spawnImpl = () => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.kill = () => { killed = true; setImmediate(() => c.emit('close', null)); };
    let i = 0;
    const tick = setInterval(() => { if (killed) return clearInterval(tick); c.stdout.emit('data', failingRead(i++, garbled)); }, 1);
    return c;
  };
  const t0 = Date.now();
  const r = await runRole({ role: 'drafter', runDir: tmp(), bank: tmp(), prompt: 'p', timeoutMs: 5000, spawnImpl });
  assert.ok(killed, 'child killed');
  assert.ok(Date.now() - t0 < 2000, 'stopped before the timeout');
  assert.equal(r.ok, false); assert.equal(r.stuck, true); assert.equal(r.costUnknown, true);
  assert.match(r.error, /^stuck: 5 failed calls in a row: Read .*garbled/);
});

test('runRole: failing calls with different inputs, or a success between repeats, are not stuck', async () => {
  const lines = [0, 1, 2, 3, 4, 5].map(i => failingRead(i, `/b/f${i}.json`)).join('')
    + [6, 7, 8, 9].map(i => failingRead(i, '/b/same.json')).join('')
    + JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't9', is_error: false }] } }) + '\n'
    + [10, 11, 12].map(i => failingRead(i, '/b/same.json')).join('')
    + JSON.stringify(RESULT[1]) + '\n';
  const r = await runRole({ role: 'drafter', runDir: tmp(), bank: tmp(), prompt: 'p', spawnImpl: fakeSpawn(c => { c.stdout.emit('data', lines); c.emit('close', 0); }) });
  assert.deepEqual(r, { ok: true, code: 0, costUsd: 0.02 });
});

test('parseResult: reads the result event from stream-json lines', () => {
  const stream = [{ type: 'system' }, { type: 'assistant' }, RESULT[1]].map(e => JSON.stringify(e)).join('\n') + '\n';
  assert.deepEqual(parseResult(stream), { ok: true, costUsd: 0.02 });
  assert.equal(resultText([{ type: 'system' }, { type: 'result', result: 'hi' }].map(e => JSON.stringify(e)).join('\n')), 'hi');
});

test('resultText: extracts result text from stdout; garbage gives empty string', () => {
  assert.equal(resultText('garbage'), '');
  assert.equal(resultText(JSON.stringify([{ type: 'result', result: 'hello world' }])), 'hello world');
});

test('runRole: out missing, stale or not JSON fails with path, reason and result text; a fenced value is repaired in place; cost kept; valid passes', async () => {
  const stdout = JSON.stringify([{ type: 'result', subtype: 'success', is_error: false, result: 'wrote it', total_cost_usd: 0.02 }]);
  const go = (out, write, extra = {}) => runRole({ role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'p', out, ...extra, spawnImpl: fakeSpawn(c => { write?.(); c.stdout.emit('data', stdout); c.emit('close', 0); }) });
  const d = tmp(), f = join(d, 'manifest.json');
  const miss = await go(f);
  assert.equal(miss.ok, false); assert.equal(miss.output, true); assert.equal(miss.costUsd, 0.02);
  assert.match(miss.error, new RegExp(`output ${f}: missing; result: wrote it`));
  const bad = await go(f, () => writeFileSync(f, '[] [{"a":1}]'));
  assert.equal(bad.ok, false); assert.match(bad.error, /output .*manifest\.json: .*JSON/);
  const fenced = await go(f, () => writeFileSync(f, 'Here it is:\n```json\n[{"a":"]"}]\n```\nDone.'));
  assert.equal(fenced.ok, true, fenced.error); assert.equal(readFileSync(f, 'utf8'), '[{"a":"]"}]\n');
  writeFileSync(f, '[]'); utimesSync(f, new Date(0), new Date(0));
  assert.deepEqual(await go(f, undefined, { fresh: false }), { ok: true, code: 0, costUsd: 0.02 }, 'a retry may keep a valid output from an earlier attempt');
  const prev = await go(f);
  assert.equal(prev.ok, false); assert.match(prev.error, /: missing;/, 'a fresh call removes the earlier output, so an untouched file cannot pass');
  const stale = await go(f, () => { writeFileSync(f, '[]'); utimesSync(f, new Date(0), new Date(0)); });
  assert.equal(stale.ok, false); assert.match(stale.error, /: stale;/);
  assert.deepEqual(await go(f, () => writeFileSync(f, '[]')), { ok: true, code: 0, costUsd: 0.02 });
});

test('runRole: a fresh call over an earlier output can create the file again (Edit with empty old_string refuses an existing file)', async () => {
  const stdout = JSON.stringify([{ type: 'result', subtype: 'success', is_error: false, result: 'wrote it', total_cost_usd: 0.02 }]);
  const d = tmp(), f = runFiles(d).extractOut(1);
  putIn(f, '{"old":1}'); utimesSync(f, new Date(0), new Date(0));
  const editCreate = () => { try { writeFileSync(f, '{"new":1}', { flag: 'wx' }); } catch {} };
  const r = await runRole({ role: 'extractor', runDir: d, bank: tmp(), prompt: 'p', out: f, spawnImpl: fakeSpawn(c => { editCreate(); c.stdout.emit('data', stdout); c.emit('close', 0); }) });
  assert.deepEqual(r, { ok: true, code: 0, costUsd: 0.02 });
  assert.equal(readFileSync(f, 'utf8'), '{"new":1}');
});
