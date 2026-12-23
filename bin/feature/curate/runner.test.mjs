import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, existsSync, utimesSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROLES, BARE_NOTE, agentsJson, claudeArgv, agyArgv, roleModel, runnerEnv, parseResult, parseAgyResult, agyStuckWatch, resultText, findOutOfRunWrites, spawnRole } from './runner.mjs';
import { parse, bodyOf } from '../../infra/frontmatter.mjs';
import { ROOT } from '../../infra/roots.mjs';
import { SYSTEM_SKILLS_DIR, FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR, skillsHome } from '../../entity/skill.mjs';
import { realOrSelf } from '../../infra/fs.mjs';
import { SANDBOX_EXEC } from '../../infra/agy-sandbox.mjs';
import { runFiles } from '../../entity/run.mjs';
import { putIn } from '../../testkit.mjs';
import { cfg } from '../../infra/config.mjs';

process.env.BANK_CURATE_BACKEND = 'claude';

/** @typedef {import('./runner.mjs').CurateRole} CurateRole */

const agentFile = (/** @type {string} */ a) => join(ROOT, 'prompts', 'commands', 'curate', 'agents', `${a}.md`);
const tmp = () => mkdtempSync(join(tmpdir(), 'runner-'));

/** @param {(c: import('node:child_process').ChildProcessWithoutNullStreams) => void} [emit] @returns {typeof import('node:child_process').spawn} */
const fakeSpawn = emit => /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (() => {
  const base = new EventEmitter();
  const c = /** @type {import('node:child_process').ChildProcessWithoutNullStreams} */ (/** @type {unknown} */ (Object.assign(base, {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    kill: () => base.emit('close', null),
  })));
  setImmediate(() => emit?.(c));
  return c;
}));
/** @param {Partial<Parameters<typeof spawnRole>[0]> & { role: string, runDir: string, prompt: string }} o */
const callSpawnRole = o => spawnRole(/** @type {Parameters<typeof spawnRole>[0]} */ (/** @type {unknown} */ ({ canSandbox: true, ...o })));
const RESULT = [{ type: 'assistant' }, { type: 'result', is_error: false, subtype: 'success', total_cost_usd: 0.02 }];

test('runner: curate agent files pin no model; config owns every role model', () => {
  for (const [role, r] of Object.entries(ROLES)) {
    assert.equal(/** @type {{ model?: string }} */ (parse(readFileSync(agentFile(r.agent), 'utf8')).fm).model, undefined, role);
    assert.ok(r.model, role);
  }
});

test('claudeArgv: prompt position, inline agents, scoped permissions', () => {
  const runDir = tmp(), bank = tmp();
  const a = claudeArgv({ role: 'extractor', runDir, bank, prompt: 'do it' });
  assert.equal(a[0], '-p'); assert.equal(a[1], 'do it'); assert.equal(a[2], '--bare');
  const after = (/** @type {string} */ f) => a[a.indexOf(f) + 1];
  assert.equal(after('--setting-sources'), '');
  assert.equal(after('--agent'), 'curate-extractor');
  assert.equal(after('--model'), 'haiku');
  assert.equal(after('--max-budget-usd'), '5');
  assert.equal(after('--disallowedTools'), 'Bash');
  const ag = JSON.parse(after('--agents'))['curate-extractor'];
  assert.equal(ag.prompt, `${bodyOf(readFileSync(agentFile('curate-extractor'), 'utf8')).trim()}\n\n${BARE_NOTE}`);
  assert.ok(ag.description && ag.model === 'haiku' && ag.disallowedTools.includes('Bash'));
  assert.ok(!ag.disallowedTools.includes('Edit'), 'Edit replaces Write under --bare');
  const allowed = a.slice(a.indexOf('--allowedTools') + 1);
  assert.ok(!allowed.some(x => x.startsWith('Bash')));
  const rd = realpathSync(runDir);
  assert.ok(allowed.includes(`Edit(//${rd}/**)`) && allowed.includes(`Write(//${rd}/**)`));
  assert.ok(allowed.includes(`Read(//${realpathSync(bank)}/**)`));
  assert.equal(allowed.filter(x => x.startsWith('Read(')).length, 1, 'the extractor reads only the bank');
  assert.ok(!allowed.some(x => x.startsWith('Write(') && x.includes(realpathSync(bank))));
});

test('claudeArgv: extractor runs at effort low, drafter carries no --effort, prompt and --bare keep their slots', () => {
  const e = claudeArgv({ role: 'extractor', runDir: tmp(), bank: tmp(), prompt: 'p' });
  assert.equal(e[e.indexOf('--effort') + 1], 'low');
  assert.equal(e[1], 'p'); assert.equal(e[2], '--bare');
  assert.ok(!claudeArgv({ role: 'drafter', runDir: tmp(), bank: tmp(), prompt: 'p' }).includes('--effort'));
});

let importSeq = 0;
/** @param {Record<string, string | undefined>} vars */
async function loadRunnerWithEnv(vars) {
  const prev = /** @type {Record<string, string | undefined>} */ ({});
  for (const k of Object.keys(vars)) {
    prev[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  try {
    return await import(`./runner.mjs?t=${++importSeq}`);
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('claudeArgv: BANK_CURATE_EXTRACTOR_* and BANK_CURATE_DRAFTER_* env overrides change model and effort; empty effort omits --effort', async () => {
  const runDir = tmp(), bank = tmp();
  const after = (/** @type {string[]} */ a, /** @type {string} */ f) => a[a.indexOf(f) + 1];
  const m = await loadRunnerWithEnv({
    BANK_CURATE_EXTRACTOR_MODEL: 'sonnet',
    BANK_CURATE_EXTRACTOR_EFFORT: 'high',
    BANK_CURATE_DRAFTER_MODEL: 'haiku',
    BANK_CURATE_DRAFTER_EFFORT: 'medium',
  });
  const x = m.claudeArgv({ role: 'extractor', runDir, bank, prompt: 'p' });
  assert.equal(after(x, '--model'), 'sonnet');
  assert.equal(after(x, '--effort'), 'high');
  assert.equal(JSON.parse(after(x, '--agents'))['curate-extractor'].model, 'sonnet');
  const d = m.claudeArgv({ role: 'drafter', runDir, bank, prompt: 'p' });
  assert.equal(after(d, '--model'), 'haiku');
  assert.equal(after(d, '--effort'), 'medium');
  assert.equal(JSON.parse(after(d, '--agents'))['curate-drafter'].model, 'haiku');

  const mEmpty = await loadRunnerWithEnv({ BANK_CURATE_DRAFTER_EFFORT: '' });
  const dEmpty = mEmpty.claudeArgv({ role: 'drafter', runDir, bank, prompt: 'p' });
  assert.ok(!dEmpty.includes('--effort'));
});

test('claudeArgv: only the drafter may Read framework skills; writes stay in the run dir', () => {
  const allowed = (/** @type {CurateRole} */ role) => { const a = claudeArgv({ role, runDir: tmp(), bank: tmp(), prompt: 'p' }); return a.slice(a.indexOf('--allowedTools') + 1); };
  const fwScope = `Read(//${realOrSelf(FRAMEWORK_SKILLS_DIR)}/**)`;
  const cmdScope = `Read(//${realOrSelf(FRAMEWORK_COMMANDS_DIR)}/**)`;
  const droppedScopes = [SYSTEM_SKILLS_DIR, skillsHome()].map(p => `Read(//${realOrSelf(p)}/**)`);
  assert.ok(allowed('drafter').includes(fwScope));
  assert.ok(allowed('drafter').includes(cmdScope));
  for (const s of droppedScopes) assert.ok(!allowed('drafter').includes(s));
  for (const r of /** @type {CurateRole[]} */ (['extractor'])) {
    assert.ok(!allowed(r).includes(fwScope), r);
    assert.ok(!allowed(r).includes(cmdScope), r);
    for (const s of droppedScopes) assert.ok(!allowed(r).includes(s), r);
  }
  for (const r of /** @type {CurateRole[]} */ (Object.keys(ROLES))) assert.ok(!allowed(r).some(x => /^(Edit|Write)\(/.test(x) && /skills/.test(x)), r);
});

test('agentsJson: the drafter definition allows Edit and disallows Bash, as its agent file says', () => {
  for (const role of /** @type {CurateRole[]} */ (['extractor', 'drafter'])) {
    const def = JSON.parse(agentsJson(role))[ROLES[role].agent];
    assert.ok(!def.disallowedTools.includes('Edit'), role);
    assert.ok(def.disallowedTools.includes('Bash'), role);
  }
  const f = join(tmp(), 'x.md');
  writeFileSync(f, '---\ndescription: d\ndisallowedTools: Edit, Agent\n---\nbody\n');
  assert.deepEqual(JSON.parse(agentsJson('drafter', f))['curate-drafter'].disallowedTools, ['Edit', 'Agent', 'Bash']);
});

test('agentsJson: body with quotes, backticks, newlines, unicode round-trips', () => {
  const dir = tmp(), f = join(dir, 'x.md');
  const body = 'Say "hi" and `code`\nline two \\ back\tslash é \u{1F600} 中';
  writeFileSync(f, `---\nname: x\ndescription: d\nmodel: haiku\n---\n${body}\n`);
  const o = JSON.parse(agentsJson('extractor', f))['curate-extractor'];
  assert.equal(o.prompt, `${body}\n\n${BARE_NOTE}`);
});

test('runnerEnv: 9router vars and BANK_BG', () => {
  const e = /** @type {NodeJS.ProcessEnv} */ (runnerEnv({ NINEROUTER_URL: 'http://r', NINEROUTER_KEY: 'k', PATH: 'p' }));
  assert.equal(e.ANTHROPIC_BASE_URL, 'http://r'); assert.equal(e.ANTHROPIC_API_KEY, 'k');
  assert.equal(e.BANK_BG, '1'); assert.equal(e.PATH, 'p');
});

test('runnerEnv: API_TIMEOUT_MS derives from agent_timeout_ms / 6; BANK_CURATE_AGENT_TIMEOUT_MS scales it, ambient API_TIMEOUT_MS does not leak', () => {
  const def = cfg('curate.agent_timeout_ms', {});
  assert.equal(runnerEnv({ PATH: 'p' }).API_TIMEOUT_MS, String(def / 6));
  assert.equal(runnerEnv({ PATH: 'p', API_TIMEOUT_MS: '999' }).API_TIMEOUT_MS, String(def / 6));
  assert.equal(runnerEnv({ PATH: 'p', BANK_CURATE_AGENT_TIMEOUT_MS: '600000' }).API_TIMEOUT_MS, String(600000 / 6));
});

test('runnerEnv: CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS derives from agent_timeout_ms / 10; BANK_CURATE_AGENT_TIMEOUT_MS scales it, ambient var does not leak', () => {
  const def = cfg('curate.agent_timeout_ms', {});
  assert.equal(runnerEnv({ PATH: 'p' }).CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS, String(def / 10));
  assert.equal(runnerEnv({ PATH: 'p', CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS: '5' }).CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS, String(def / 10));
  assert.equal(runnerEnv({ PATH: 'p', BANK_CURATE_AGENT_TIMEOUT_MS: '600000' }).CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS, String(600000 / 10));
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
    const e = /** @type {NodeJS.ProcessEnv} */ (runnerEnv({ ...nine, ANTHROPIC_API_KEY: 'other', PATH: 'p' }));
    assert.ok(!('ANTHROPIC_BASE_URL' in e)); assert.ok(!('ANTHROPIC_API_KEY' in e));
    assert.ok(!Object.values(e).includes('undefined')); assert.equal(e.PATH, 'p');
  }
});

test('parseResult: result entry, errors, garbage', () => {
  assert.deepEqual(parseResult(JSON.stringify(RESULT)), { ok: true, costUsd: 0.02 });
  assert.equal(parseResult(JSON.stringify([{ type: 'result', is_error: true, total_cost_usd: 0.1 }])).ok, false);
  const b = parseResult(JSON.stringify([{ type: 'result', subtype: 'error_max_budget_usd' }]));
  assert.equal(b.ok, false); assert.match(/** @type {string} */ (b.error), /error_max_budget_usd/);
  assert.deepEqual(parseResult('{"type":"result","total_cost_usd":0.01}'), { ok: true, costUsd: 0.01 });
  for (const bad of ['', 'garbage', '{"foo":1}', '[{"type":"assistant"}]']) {
    assert.deepEqual(parseResult(bad), { ok: false, error: 'no result entry' }, bad);
  }
});

test('parseResult: is_error with a non-error subtype reports the result text, not the subtype', () => {
  const r = parseResult(JSON.stringify([{ type: 'result', subtype: 'success', is_error: true, result: 'API Error 404 model not found' }]));
  assert.equal(r.ok, false); assert.match(/** @type {string} */ (r.error), /API Error 404 model not found/); assert.notEqual(r.error, 'success');
  assert.equal(parseResult(JSON.stringify([{ type: 'result', is_error: true }])).error, 'is_error');
  assert.equal(parseResult(JSON.stringify([{ type: 'result', is_error: true, result: '  ' }])).error, 'is_error');
  assert.equal(/** @type {string} */ (parseResult(JSON.stringify([{ type: 'result', is_error: true, result: 'x'.repeat(500) }])).error).length, 'is_error: '.length + 200);
});

test('spawnRole: is_error stdout with subtype success reports the result text over the stderr warning', async () => {
  const stdout = JSON.stringify([{ type: 'result', subtype: 'success', is_error: true, result: 'API Error 404 model not found' }]);
  const r = await callSpawnRole({ role: 'drafter', runDir: tmp(), bank: tmp(), prompt: 'p', spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stdout); c.stderr.emit('data', '[claude-code:unrecognized_model] {}'); c.emit('close', 1); }) });
  assert.equal(r.ok, false); assert.match(/** @type {string} */ (r.error), /API Error 404/);
});

test('spawnRole: returns model from the first system init event, undefined when missing', async () => {
  const base = { role: /** @type {CurateRole} */ ('drafter'), runDir: tmp(), bank: tmp(), prompt: 'p' };
  const stream = [
    { type: 'system', subtype: 'init', model: 'role-strong[1m]' },
    { type: 'system', subtype: 'init', model: 'other-model' },
    { type: 'result', is_error: false, subtype: 'success', total_cost_usd: 0.02 },
  ].map(e => JSON.stringify(e)).join('\n') + '\n';
  const withInit = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stream); c.emit('close', 0); }) });
  assert.equal(withInit.model, 'role-strong[1m]');

  const noInit = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', JSON.stringify(RESULT)); c.emit('close', 0); }) });
  assert.equal(noInit.model, undefined);

  const jsonArray = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', JSON.stringify([{ type: 'system', subtype: 'init', model: 'array-model' }, ...RESULT])); c.emit('close', 0); }) });
  assert.equal(jsonArray.model, 'array-model');

  const nonString = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', JSON.stringify([{ type: 'system', subtype: 'init', model: 123 }, ...RESULT])); c.emit('close', 0); }) });
  assert.equal(nonString.model, undefined);

  const emptyModel = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', JSON.stringify([{ type: 'system', subtype: 'init', model: '' }, ...RESULT])); c.emit('close', 0); }) });
  assert.equal(emptyModel.model, undefined);
});

test('spawnRole: timeout path preserves init model when system init event was emitted', async () => {
  const base = { role: /** @type {CurateRole} */ ('drafter'), runDir: tmp(), bank: tmp(), prompt: 'p' };
  const initLine = JSON.stringify({ type: 'system', subtype: 'init', model: 'role-strong[1m]' }) + '\n';
  const r = await callSpawnRole({ ...base, timeoutMs: 20, spawnImpl: fakeSpawn(c => c.stdout.emit('data', initLine)) });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'timeout');
  assert.equal(r.model, 'role-strong[1m]');
});

test('spawnRole: success, nonzero exit, timeout', async () => {
  const base = { role: /** @type {CurateRole} */ ('extractor'), runDir: tmp(), bank: tmp(), prompt: 'p' };
  const ok = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', JSON.stringify(RESULT)); c.emit('close', 0); }) });
  assert.deepEqual(ok, { ok: true, code: 0, costUsd: 0.02 });
  const bad = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stderr.emit('data', 'boom'); c.emit('close', 1); }) });
  assert.equal(bad.ok, false); assert.equal(bad.error, 'boom');
  const to = await callSpawnRole({ ...base, timeoutMs: 20, spawnImpl: fakeSpawn() });
  assert.equal(to.ok, false); assert.equal(to.error, 'timeout'); assert.equal(to.costUnknown, true); assert.equal(to.costUsd, undefined);
});

test('spawnRole: saveTo receives the raw stdout, result shape unchanged; an unwritable saveTo changes nothing', async () => {
  const stdout = '{"type":"result","total_cost_usd":0.02}';
  const base = { role: /** @type {CurateRole} */ ('drafter'), runDir: tmp(), bank: tmp(), prompt: 'p', spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stdout); c.emit('close', 0); }) };
  const saveTo = join(tmp(), 'role-drafter-1.json');
  assert.deepEqual(await callSpawnRole({ ...base, saveTo }), { ok: true, code: 0, costUsd: 0.02 });
  assert.equal(readFileSync(saveTo, 'utf8'), stdout);
  assert.deepEqual(await callSpawnRole({ ...base, saveTo: join(tmp(), 'missing-dir', 'x.json') }), { ok: true, code: 0, costUsd: 0.02 });
});

test('spawnRole: saveTo holds the stdout collected so far on timeout, and is not written on spawn error', async () => {
  const base = { role: /** @type {CurateRole} */ ('drafter'), runDir: tmp(), bank: tmp(), prompt: 'p' };
  const to = join(tmp(), 'to.json');
  const r = await callSpawnRole({ ...base, saveTo: to, timeoutMs: 20, spawnImpl: fakeSpawn(c => c.stdout.emit('data', 'partial')) });
  assert.equal(r.error, 'timeout');
  assert.equal(readFileSync(to, 'utf8'), 'partial');
  const se = join(tmp(), 'se.json');
  const e = await callSpawnRole({ ...base, saveTo: se, spawnImpl: /** @type {typeof import('node:child_process').spawn} */ (() => { throw new Error('ENOENT'); }) });
  assert.equal(e.ok, false);
  assert.ok(!existsSync(se));
});

test('spawnRole: non-zero exit reports the stdout result subtype, not the stderr warning; cost kept', async () => {
  const base = { role: /** @type {CurateRole} */ ('drafter'), runDir: tmp(), bank: tmp(), prompt: 'p' };
  const stdout = JSON.stringify([{ type: 'result', subtype: 'error_max_budget_usd', total_cost_usd: 0.4 }]);
  const r = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stdout); c.stderr.emit('data', '[claude-code:unrecognized_model] {"model":"role-strong[1m]"}'); c.emit('close', 1); }) });
  assert.equal(r.ok, false); assert.match(/** @type {string} */ (r.error), /error_max_budget_usd/); assert.equal(r.costUsd, 0.4); assert.equal(r.code, 1);
  const e = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.stderr.emit('data', 'boom'); c.emit('close', 1); }) });
  assert.equal(e.error, 'boom');
  const n = await callSpawnRole({ ...base, spawnImpl: fakeSpawn(c => { c.emit('close', 3); }) });
  assert.equal(n.error, 'exit 3');
});

const failingRead = (/** @type {number} */ i, /** @type {string} */ path) => [
  { type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${i}`, name: 'Read', input: { file_path: path } }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `t${i}`, is_error: true, content: 'File does not exist.' }] } },
].map(e => JSON.stringify(e) + '\n').join('');

test('spawnRole: a model repeating one failing tool call is killed as stuck, long before the timeout', async () => {
  const garbled = '/bank/.cache/curate/r/claims-lesson.json  garbled  -  nope';
  let killed = false;
  const spawnImpl = /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (() => {
    const base = new EventEmitter();
    const c = /** @type {import('node:child_process').ChildProcessWithoutNullStreams} */ (/** @type {unknown} */ (Object.assign(base, {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => { killed = true; setImmediate(() => base.emit('close', null)); },
    })));
    let i = 0;
    const tick = setInterval(() => { if (killed) return clearInterval(tick); c.stdout.emit('data', failingRead(i++, garbled)); }, 1);
    return c;
  }));
  const t0 = Date.now();
  const r = await callSpawnRole({ role: 'drafter', runDir: tmp(), bank: tmp(), prompt: 'p', timeoutMs: 5000, spawnImpl });
  assert.ok(killed, 'child killed');
  assert.ok(Date.now() - t0 < 2000, 'stopped before the timeout');
  assert.equal(r.ok, false); assert.equal(r.stuck, true); assert.equal(r.costUnknown, true);
  assert.match(/** @type {string} */ (r.error), /^stuck: 5 failed calls in a row: Read .*garbled/);
});

test('spawnRole: failing calls with different inputs, or a success between repeats, are not stuck', async () => {
  const lines = [0, 1, 2, 3, 4, 5].map(i => failingRead(i, `/b/f${i}.json`)).join('')
    + [6, 7, 8, 9].map(i => failingRead(i, '/b/same.json')).join('')
    + JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't9', is_error: false }] } }) + '\n'
    + [10, 11, 12].map(i => failingRead(i, '/b/same.json')).join('')
    + JSON.stringify(RESULT[1]) + '\n';
  const r = await callSpawnRole({ role: 'drafter', runDir: tmp(), bank: tmp(), prompt: 'p', spawnImpl: fakeSpawn(c => { c.stdout.emit('data', lines); c.emit('close', 0); }) });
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

test('spawnRole: out missing, stale or not JSON fails with path, reason and result text; a fenced value is repaired in place; cost kept; valid passes', async () => {
  const stdout = JSON.stringify([{ type: 'result', subtype: 'success', is_error: false, result: 'wrote it', total_cost_usd: 0.02 }]);
  /** @param {string} out @param {() => void} [write] @param {Record<string, unknown>} [extra] */
  const go = (out, write, extra = {}) => callSpawnRole({ role: 'drafter', runDir: tmp(), bank: tmp(), prompt: 'p', out, ...extra, spawnImpl: fakeSpawn(c => { write?.(); c.stdout.emit('data', stdout); c.emit('close', 0); }) });
  const d = tmp(), f = join(d, 'drafts.json');
  const miss = await go(f);
  assert.equal(miss.ok, false); assert.equal(miss.output, true); assert.equal(miss.costUsd, 0.02);
  assert.match(/** @type {string} */ (miss.error), new RegExp(`output ${f}: missing; result: wrote it`));
  const bad = await go(f, () => writeFileSync(f, '[] [{"a":1}]'));
  assert.equal(bad.ok, false); assert.match(/** @type {string} */ (bad.error), /output .*drafts\.json: .*JSON/);
  const fenced = await go(f, () => writeFileSync(f, 'Here it is:\n```json\n[{"a":"]"}]\n```\nDone.'));
  assert.equal(fenced.ok, true, fenced.error); assert.equal(readFileSync(f, 'utf8'), '[{"a":"]"}]\n');
  writeFileSync(f, '[]'); utimesSync(f, new Date(0), new Date(0));
  assert.deepEqual(await go(f, undefined, { fresh: false }), { ok: true, code: 0, costUsd: 0.02 }, 'a retry may keep a valid output from an earlier attempt');
  const prev = await go(f);
  assert.equal(prev.ok, false); assert.match(/** @type {string} */ (prev.error), /: missing;/, 'a fresh call removes the earlier output, so an untouched file cannot pass');
  const stale = await go(f, () => { writeFileSync(f, '[]'); utimesSync(f, new Date(0), new Date(0)); });
  assert.equal(stale.ok, false); assert.match(/** @type {string} */ (stale.error), /: stale;/);
  assert.deepEqual(await go(f, () => writeFileSync(f, '[]')), { ok: true, code: 0, costUsd: 0.02 });
});

test('spawnRole: a fresh call over an earlier output can create the file again (Edit with empty old_string refuses an existing file)', async () => {
  const stdout = JSON.stringify([{ type: 'result', subtype: 'success', is_error: false, result: 'wrote it', total_cost_usd: 0.02 }]);
  const d = tmp(), f = runFiles(d).extractOut(1);
  putIn(f, '{"old":1}'); utimesSync(f, new Date(0), new Date(0));
  const editCreate = () => { try { writeFileSync(f, '{"new":1}', { flag: 'wx' }); } catch {} };
  const r = await callSpawnRole({ role: 'extractor', runDir: d, bank: tmp(), prompt: 'p', out: f, spawnImpl: fakeSpawn(c => { editCreate(); c.stdout.emit('data', stdout); c.emit('close', 0); }) });
  assert.deepEqual(r, { ok: true, code: 0, costUsd: 0.02 });
  assert.equal(readFileSync(f, 'utf8'), '{"new":1}');
});

test('agyArgv: embeds agent body without BARE_NOTE, reads model per role from cfg, realpath settings without globs', () => {
  const runDir = tmp(), bank = tmp();
  const prev = process.env.BANK_CURATE_AGY_EXTRACTOR_MODEL;
  try {
    delete process.env.BANK_CURATE_AGY_EXTRACTOR_MODEL;
    const a = agyArgv({ role: 'extractor', runDir, bank, prompt: 'do it' });
    const after = (/** @type {string} */ f) => a[a.indexOf(f) + 1];
    assert.equal(a[0], '-p');
    const body = bodyOf(readFileSync(agentFile('curate-extractor'), 'utf8')).trim();
    assert.ok(a[1].startsWith(body), 'prompt starts with agent body');
    assert.ok(a[1].endsWith('do it'), 'prompt ends with caller prompt');
    assert.ok(!a[1].includes(BARE_NOTE), 'no BARE_NOTE in agy prompt');
    assert.equal(after('--model'), cfg('curate.agy_extractor_model'));
    assert.equal(after('--output-format'), 'stream-json');
    assert.ok(a.includes('--disable-slash-commands'));
    assert.ok(a.includes('--sandbox'));

    const settings = JSON.parse(after('--settings'));
    const rd = realpathSync(runDir);
    assert.deepEqual(settings, {
      permissions: {
        allow: [`write_file(${rd})`, `edit_file(${rd})`, `read_file(${realpathSync(bank)})`],
      },
    });
    assert.equal('deny' in settings.permissions, false, 'no deny array in agy settings');
    for (const p of settings.permissions.allow) {
      assert.ok(!p.includes('/**'), `no glob in settings path: ${p}`);
    }

    const allow = (/** @type {CurateRole} */ role) => JSON.parse(agyArgv({ role, runDir, bank, prompt: 'p' }).at(-1) ?? '').permissions.allow;
    const skillsRead = [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR].map(d => `read_file(${realOrSelf(d)})`);
    assert.deepEqual(allow('drafter'), [`write_file(${rd})`, `edit_file(${rd})`, `read_file(${realpathSync(bank)})`, ...skillsRead]);
    for (const r of /** @type {CurateRole[]} */ (['extractor'])) for (const e of skillsRead) assert.ok(!allow(r).includes(e), r);

    process.env.BANK_CURATE_AGY_EXTRACTOR_MODEL = 'custom-agy-model';
    assert.equal(agyArgv({ role: 'extractor', runDir, bank, prompt: 'p' }).at(a.indexOf('--model') + 1), 'custom-agy-model');
    assert.equal(agyArgv({ role: 'drafter', runDir, bank, prompt: 'p' })[a.indexOf('--model') + 1], cfg('curate.agy_drafter_model'));
  } finally {
    if (prev === undefined) delete process.env.BANK_CURATE_AGY_EXTRACTOR_MODEL;
    else process.env.BANK_CURATE_AGY_EXTRACTOR_MODEL = prev;
  }
});

test('spawnRole: backend=agy spawns agy binary with agyArgv; backend=claude spawns claude with claudeArgv', async () => {
  const runDir = tmp(), bank = tmp();
  const prevBackend = process.env.BANK_CURATE_BACKEND;
  const prevBin = process.env.BANK_AGY_BIN;
  /** @type {Array<{ cmd: string, args: string[] }>} */
  const calls = [];
  const captureSpawn = /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ ((/** @type {string} */ cmd, /** @type {string[]} */ args) => {
    calls.push({ cmd, args });
    return fakeSpawn(c => { c.stdout.emit('data', JSON.stringify(RESULT)); c.emit('close', 0); })(cmd, args);
  }));
  try {
    process.env.BANK_CURATE_BACKEND = 'claude';
    delete process.env.BANK_AGY_BIN;
    await callSpawnRole({ role: 'extractor', runDir, bank, prompt: 'p', spawnImpl: captureSpawn });
    assert.equal(calls[0].cmd, 'claude');
    assert.deepEqual(calls[0].args, claudeArgv({ role: 'extractor', runDir, bank, prompt: 'p' }));

    process.env.BANK_CURATE_BACKEND = 'agy';
    await callSpawnRole({ role: 'drafter', runDir, bank, prompt: 'p', spawnImpl: captureSpawn });
    assert.equal(calls[1].cmd, SANDBOX_EXEC);
    assert.deepEqual(calls[1].args.slice(2), ['agy', ...agyArgv({ role: 'drafter', runDir, bank, prompt: 'p' })]);
    const drafterProfile = calls[1].args[1];
    assert.equal(calls[1].args[0], '-p');
    assert.ok(drafterProfile.includes(`(subpath "${realOrSelf(bank)}")`), 'bank readable');
    assert.ok(drafterProfile.includes(`(subpath "${realOrSelf(runDir)}")`), 'run dir readable and writable');
    assert.ok(drafterProfile.includes(realOrSelf(FRAMEWORK_SKILLS_DIR)), 'drafter reads framework skills');

    process.env.BANK_AGY_BIN = '/custom/bin/agy';
    await callSpawnRole({ role: 'extractor', runDir, bank, prompt: 'p', spawnImpl: captureSpawn });
    assert.equal(calls[2].cmd, SANDBOX_EXEC);
    assert.deepEqual(calls[2].args.slice(2), ['/custom/bin/agy', ...agyArgv({ role: 'extractor', runDir, bank, prompt: 'p' })]);
    for (const d of [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR]) assert.ok(!calls[2].args[1].includes(`(subpath "${realOrSelf(d)}")`), d);

    const n = calls.length;
    const closed = await callSpawnRole({ role: 'drafter', runDir, bank, prompt: 'p', spawnImpl: captureSpawn, canSandbox: false });
    assert.equal(closed.ok, false);
    assert.match(/** @type {string} */ (closed.error), /sandbox-exec/);
    assert.equal(calls.length, n, 'agy never spawned unsandboxed');
  } finally {
    if (prevBackend === undefined) delete process.env.BANK_CURATE_BACKEND;
    else process.env.BANK_CURATE_BACKEND = prevBackend;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN;
    else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('parseAgyResult: committed fixture returns ok, response, usage, no costUsd; denied_actions and garbage fail', () => {
  const fixture = readFileSync(join(ROOT, 'bin', 'feature', 'curate', 'fixtures', 'agy-fixture.ndjson'), 'utf8');
  const ok = parseAgyResult(fixture);
  assert.equal(ok.ok, true);
  assert.equal(typeof ok.response, 'string');
  assert.ok(/** @type {string} */ (ok.response).length > 0);
  assert.ok(ok.usage && typeof ok.usage === 'object');
  assert.equal('costUsd' in ok, false);

  const denied = JSON.stringify({
    event: 'result',
    result: { status: 'SUCCESS', denied_actions: [{ action: 'write_file', display_name: 'Edit' }] },
  });
  const dRes = parseAgyResult(denied);
  assert.equal(dRes.ok, false);
  assert.match(/** @type {string} */ (dRes.error), /write_file/);

  for (const bad of ['', 'garbage', '{"event":"init"}', '{"type":"result"}']) {
    assert.deepEqual(parseAgyResult(bad), { ok: false, error: 'no result entry' }, bad);
  }
});

test('agyStuckWatch and spawnRole(agy): propagates costUnknown, detects repeated failing step_update at cfg limit', async () => {
  const fixture = readFileSync(join(ROOT, 'bin', 'feature', 'curate', 'fixtures', 'agy-fixture.ndjson'), 'utf8');
  const limit = cfg('context.curate_stuck_turns');
  const failStep = (/** @type {number} */ i, /** @type {string} */ p = '/tmp/out.json') => JSON.stringify({
    event: 'step_update',
    step_update: {
      conversation_id: 'c1',
      step_index: i,
      state: 'ERROR',
      step_type: 'tool',
      tool_name: 'write_file',
      tool_info: { name: 'write_file', parameters: { Path: p } },
    },
  }) + '\n';

  const w = agyStuckWatch();
  for (let i = 0; i < limit - 1; i++) assert.equal(w(failStep(i)), null);
  const hit = w(failStep(limit - 1));
  assert.match(/** @type {string} */ (hit), new RegExp(`^stuck: ${limit} failed calls in a row: write_file`));

  const prev = process.env.BANK_CURATE_BACKEND;
  try {
    process.env.BANK_CURATE_BACKEND = 'agy';
    const runDir = tmp();
    const okFixture = fixture.replaceAll('/private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tmp.HKongrUHjL', realpathSync(runDir));
    const ok = await callSpawnRole({
      role: 'extractor',
      runDir,
      bank: tmp(),
      prompt: 'p',
      spawnImpl: fakeSpawn(c => { c.stdout.emit('data', okFixture); c.emit('close', 0); }),
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.costUnknown, true);
    assert.equal('costUsd' in ok, false);

    let killed = false;
    const stuckRunDir = tmp();
    const stuckRes = await callSpawnRole({
      role: 'extractor',
      runDir: stuckRunDir,
      bank: tmp(),
      prompt: 'p',
      timeoutMs: 5000,
      spawnImpl: fakeSpawn(c => {
        c.kill = () => { killed = true; setImmediate(() => c.emit('close', null)); return true; };
        for (let i = 0; i < limit; i++) c.stdout.emit('data', failStep(i, join(stuckRunDir, 'out.json')));
      }),
    });
    assert.ok(killed);
    assert.equal(stuckRes.ok, false);
    assert.equal(stuckRes.stuck, true);
    assert.equal(stuckRes.costUnknown, true);
    assert.match(/** @type {string} */ (stuckRes.error), new RegExp(`^stuck: ${limit} failed calls in a row: write_file`));
  } finally {
    if (prev === undefined) delete process.env.BANK_CURATE_BACKEND;
    else process.env.BANK_CURATE_BACKEND = prev;
  }
});

test('findOutOfRunWrites: flags only non-symlink files created/modified in bank outside runDir and .cache', () => {
  const bank = tmp();
  const runDir = join(bank, 'runs', 'r1');
  const cacheDir = join(bank, '.cache', 'curate');
  mkdirSync(runDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

  const oldFile = join(bank, 'old.md');
  writeFileSync(oldFile, 'old');
  const past = new Date(Date.now() - cfg('curate.out_stale_slack_ms') - 5000);
  utimesSync(oldFile, past, past);

  const t0 = Date.now();
  const newOutside = join(bank, 'notes', 'leak.md');
  mkdirSync(join(bank, 'notes'), { recursive: true });
  writeFileSync(newOutside, 'leak');
  writeFileSync(join(runDir, 'out.json'), '{}');
  writeFileSync(join(cacheDir, 'churn.log'), 'ok');
  symlinkSync(oldFile, join(bank, 'link.md'));

  const hits = findOutOfRunWrites(bank, runDir, t0);
  assert.deepEqual(hits, [realpathSync(newOutside)]);
});

test('spawnRole(agy): a bank write by another process during the role call does not fail the call', async () => {
  const fixture = readFileSync(join(ROOT, 'bin', 'feature', 'curate', 'fixtures', 'agy-fixture.ndjson'), 'utf8');
  const prev = process.env.BANK_CURATE_BACKEND;
  try {
    process.env.BANK_CURATE_BACKEND = 'agy';
    const bank = tmp();
    const notes = join(bank, 'notes');
    mkdirSync(notes, { recursive: true });
    const runDir = join(bank, '.cache', 'curate', 'r1');
    mkdirSync(runDir, { recursive: true });
    const res = await callSpawnRole({
      role: 'extractor',
      runDir,
      bank,
      prompt: 'p',
      spawnImpl: fakeSpawn(c => {
        writeFileSync(join(notes, 'other-session.md'), 'concurrent write');
        c.stdout.emit('data', fixture.replaceAll('/private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tmp.HKongrUHjL', realpathSync(runDir)));
        c.emit('close', 0);
      }),
    });
    assert.equal(res.ok, true, res.error);
  } finally {
    if (prev === undefined) delete process.env.BANK_CURATE_BACKEND;
    else process.env.BANK_CURATE_BACKEND = prev;
  }
});

test('spawnRole(agy): fails when agy writes outside runDir; control run writing inside runDir stays ok', async () => {
  const fixture = readFileSync(join(ROOT, 'bin', 'feature', 'curate', 'fixtures', 'agy-fixture.ndjson'), 'utf8');
  const prev = process.env.BANK_CURATE_BACKEND;
  try {
    process.env.BANK_CURATE_BACKEND = 'agy';
    const bank = tmp();
    const runDir = join(bank, '.cache', 'curate', 'r1');
    mkdirSync(runDir, { recursive: true });
    const leak = join(bank, 'escaped.md');
    const fixtureFor = (/** @type {string} */ rd) => fixture.replaceAll('/private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tmp.HKongrUHjL', realpathSync(rd));

    const bad = await callSpawnRole({
      role: 'extractor',
      runDir,
      bank,
      prompt: 'p',
      spawnImpl: fakeSpawn(c => {
        writeFileSync(leak, 'oops');
        c.stdout.emit('data', fixtureFor(runDir));
        c.emit('close', 0);
      }),
    });
    assert.equal(bad.ok, false);
    assert.match(/** @type {string} */ (bad.error), new RegExp(`out-of-run-dir writes: .*${realpathSync(leak).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

    const bankOk = tmp();
    const runDirOk = join(bankOk, '.cache', 'curate', 'r2');
    mkdirSync(runDirOk, { recursive: true });
    const ok = await callSpawnRole({
      role: 'extractor',
      runDir: runDirOk,
      bank: bankOk,
      prompt: 'p',
      spawnImpl: fakeSpawn(c => {
        writeFileSync(join(runDirOk, 'extract.json'), '[]');
        c.stdout.emit('data', fixtureFor(runDirOk));
        c.emit('close', 0);
      }),
    });
    assert.equal(ok.ok, true);
  } finally {
    if (prev === undefined) delete process.env.BANK_CURATE_BACKEND;
    else process.env.BANK_CURATE_BACKEND = prev;
  }
});

test('agyStuckWatch: PENDING/WAITING does not reset streak, duplicate step_index counts once, DONE resets', () => {
  const fixture = readFileSync(join(ROOT, 'bin', 'feature', 'curate', 'fixtures', 'agy-fixture.ndjson'), 'utf8');
  const lines = fixture.trim().split('\n').map(l => JSON.parse(l));
  const template = lines.find(e => e.event === 'step_update');
  assert.ok(template, 'fixture must contain a step_update entry');
  const mk = (/** @type {number} */ step_index, /** @type {string} */ state) => JSON.stringify({
    ...template,
    step_update: { ...template.step_update, step_index, state },
  }) + '\n';

  const wDup = agyStuckWatch(3);
  assert.equal(wDup(mk(1, 'ERROR')), null);
  assert.equal(wDup(mk(1, 'ERROR')), null);
  assert.equal(wDup(mk(1, 'ERROR')), null, 'duplicate step_index must count once');

  const w = agyStuckWatch(3);
  assert.equal(w(mk(1, 'ERROR')), null);
  assert.equal(w(mk(2, 'PENDING')), null);
  assert.equal(w(mk(2, 'WAITING')), null);
  assert.equal(w(mk(2, 'ERROR')), null);
  const hit = w(mk(3, 'ERROR'));
  assert.match(/** @type {string} */ (hit), /^stuck: 3 failed calls in a row: write_file/);

  const w2 = agyStuckWatch(3);
  assert.equal(w2(mk(1, 'ERROR')), null);
  assert.equal(w2(mk(2, 'ERROR')), null);
  assert.equal(w2(mk(3, 'DONE')), null);
  assert.equal(w2(mk(4, 'ERROR')), null);
  assert.equal(w2(mk(5, 'ERROR')), null);
});

test('spawnRole: unknown BANK_CURATE_BACKEND resolves ok:false naming the bad value', async () => {
  const prev = process.env.BANK_CURATE_BACKEND;
  try {
    process.env.BANK_CURATE_BACKEND = 'bogus-backend';
    const res = await callSpawnRole({
      role: 'extractor',
      runDir: tmp(),
      bank: tmp(),
      prompt: 'p',
      spawnImpl: () => { throw new Error('must not spawn'); },
    });
    assert.equal(res.ok, false);
    assert.match(/** @type {string} */ (res.error), /bogus-backend/);
  } finally {
    if (prev === undefined) delete process.env.BANK_CURATE_BACKEND;
    else process.env.BANK_CURATE_BACKEND = prev;
  }
});

test('roleModel: returns agy cfg models with null effort for agy, and ROLES models/efforts for claude', () => {
  const claudeEnv = { BANK_CURATE_BACKEND: 'claude' };
  assert.deepEqual(roleModel('extractor', claudeEnv), { model: 'haiku', effort: 'low' });
  assert.deepEqual(roleModel('drafter', claudeEnv), { model: 'sonnet', effort: null });

  const agyEnv = { BANK_CURATE_BACKEND: 'agy' };
  assert.deepEqual(roleModel('extractor', agyEnv), { model: cfg('curate.agy_extractor_model', agyEnv), effort: null });
  assert.deepEqual(roleModel('drafter', agyEnv), { model: cfg('curate.agy_drafter_model', agyEnv), effort: null });
});

test('spawnRole(agy): stream escape detection fails immediately on write_file/edit_file outside runDir; inside and non-write steps pass', async () => {
  const prev = process.env.BANK_CURATE_BACKEND;
  const resultLine = JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'ok' } }) + '\n';
  const stepLine = (/** @type {Record<string, unknown>} */ step_update) => JSON.stringify({ event: 'step_update', step_update }) + '\n';
  try {
    process.env.BANK_CURATE_BACKEND = 'agy';
    const bank = tmp();
    const runDir = join(bank, '.cache', 'curate', 'r1');
    mkdirSync(runDir, { recursive: true });
    const insidePath = join(runDir, 'out.json');
    const outsidePath = join(bank, 'escaped.md');

    const okRes = await callSpawnRole({
      role: 'extractor',
      runDir,
      bank,
      prompt: 'p',
      spawnImpl: fakeSpawn(c => {
        c.stdout.emit('data', stepLine({ step_type: 'agent_response', state: 'DONE' }));
        c.stdout.emit('data', stepLine({ step_type: 'tool', state: 'DONE', tool_name: 'view_file', tool_info: { name: 'view_file', parameters: { Path: outsidePath } } }));
        c.stdout.emit('data', stepLine({ step_type: 'tool', state: 'DONE', tool_name: 'write_file', tool_info: { name: 'write_file', parameters: { Path: insidePath } } }));
        c.stdout.emit('data', resultLine);
        c.emit('close', 0);
      }),
    });
    assert.equal(okRes.ok, true);

    for (const [tool, key] of [['write_file', 'Path'], ['edit_file', 'path']]) {
      let killed = false;
      const escRes = await callSpawnRole({
        role: 'extractor',
        runDir,
        bank,
        prompt: 'p',
        timeoutMs: 5000,
        spawnImpl: fakeSpawn(c => {
          c.kill = () => { killed = true; setImmediate(() => c.emit('close', null)); return true; };
          c.stdout.emit('data', stepLine({
            step_type: 'tool',
            state: 'PENDING',
            tool_name: tool,
            tool_info: { name: tool, parameters: { [key]: outsidePath } },
          }));
        }),
      });
      assert.ok(killed, `${tool} outside runDir must kill process`);
      assert.equal(escRes.ok, false);
      assert.ok(escRes.error?.includes(tool), `error must name ${tool}: ${escRes.error}`);
      assert.ok(escRes.error?.includes(outsidePath), `error must name path: ${escRes.error}`);
    }

    const unterminatedRes = await callSpawnRole({
      role: 'extractor',
      runDir,
      bank,
      prompt: 'p',
      timeoutMs: 5000,
      spawnImpl: fakeSpawn(c => {
        const unterminatedStep = JSON.stringify({
          event: 'step_update',
          step_update: {
            step_type: 'tool',
            state: 'PENDING',
            tool_name: 'write_file',
            tool_info: { name: 'write_file', parameters: { Path: outsidePath } },
          },
        });
        c.stdout.emit('data', resultLine + unterminatedStep);
        c.emit('close', 0);
      }),
    });
    assert.equal(unterminatedRes.ok, false);
    assert.ok(unterminatedRes.error?.includes('write_file'), `error must name write_file: ${unterminatedRes.error}`);
    assert.ok(unterminatedRes.error?.includes(outsidePath), `error must name path: ${unterminatedRes.error}`);
  } finally {
    if (prev === undefined) delete process.env.BANK_CURATE_BACKEND;
    else process.env.BANK_CURATE_BACKEND = prev;
  }
});

test('findOutOfRunWrites: skips files under <bank>/.git while flagging files outside runDir, .cache, and .git', () => {
  const bank = tmp();
  const runDir = join(bank, '.cache', 'curate', 'r1');
  const gitDir = join(bank, '.git');
  const notesDir = join(bank, 'notes');
  mkdirSync(runDir, { recursive: true });
  mkdirSync(gitDir, { recursive: true });
  mkdirSync(notesDir, { recursive: true });

  const t0 = Date.now();
  writeFileSync(join(gitDir, 'foo'), 'git-internal');
  const leak = join(notesDir, 'leak.md');
  writeFileSync(leak, 'leak');

  assert.deepEqual(findOutOfRunWrites(bank, runDir, t0), [realpathSync(leak)]);
});
