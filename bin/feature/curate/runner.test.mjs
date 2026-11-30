import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync, readFileSync, realpathSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROLES, BARE_NOTE, agentsJson, claudeArgv, runnerEnv, parseResult, resultText, spawnRole } from './runner.mjs';
import { parse, bodyOf } from '../../infra/frontmatter.mjs';
import { ROOT } from '../../infra/roots.mjs';
import { SYSTEM_SKILLS_DIR, FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR, skillsHome } from '../../entity/skill.mjs';
import { realOrSelf } from '../../infra/fs.mjs';
import { runFiles } from '../../entity/run.mjs';
import { putIn } from '../../testkit.mjs';
import { cfg } from '../../infra/config.mjs';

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
const callSpawnRole = o => spawnRole(/** @type {Parameters<typeof spawnRole>[0]} */ (/** @type {unknown} */ (o)));
const RESULT = [{ type: 'assistant' }, { type: 'result', is_error: false, subtype: 'success', total_cost_usd: 0.02 }];

test('runner: ROLES models equal the agent files frontmatter model', () => {
  for (const [role, r] of Object.entries(ROLES)) {
    assert.equal(/** @type {{ model?: string }} */ (parse(readFileSync(agentFile(r.agent), 'utf8')).fm).model, r.model, role);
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

test('claudeArgv: writer and extractor run at effort low, drafter carries no --effort, prompt and --bare keep their slots', () => {
  const w = claudeArgv({ role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'do it' });
  assert.equal(w[w.indexOf('--effort') + 1], 'low');
  assert.ok(w.includes('--effort'));
  assert.equal(w[1], 'do it'); assert.equal(w[2], '--bare');
  const e = claudeArgv({ role: 'extractor', runDir: tmp(), bank: tmp(), prompt: 'p' });
  assert.equal(e[e.indexOf('--effort') + 1], 'low');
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

test('claudeArgv: BANK_CURATE_WRITER_* and BANK_CURATE_DRAFTER_* env overrides change model and effort; empty effort omits --effort', async () => {
  const runDir = tmp(), bank = tmp();
  const after = (/** @type {string[]} */ a, /** @type {string} */ f) => a[a.indexOf(f) + 1];
  const m = await loadRunnerWithEnv({
    BANK_CURATE_WRITER_MODEL: 'opus',
    BANK_CURATE_WRITER_EFFORT: 'high',
    BANK_CURATE_DRAFTER_MODEL: 'haiku',
    BANK_CURATE_DRAFTER_EFFORT: 'medium',
  });
  const w = m.claudeArgv({ role: 'writer', runDir, bank, prompt: 'p' });
  assert.equal(after(w, '--model'), 'opus');
  assert.equal(after(w, '--effort'), 'high');
  assert.equal(JSON.parse(after(w, '--agents'))['curate-writer'].model, 'opus');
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
  for (const r of /** @type {CurateRole[]} */ (['extractor', 'writer'])) {
    assert.ok(!allowed(r).includes(fwScope), r);
    assert.ok(!allowed(r).includes(cmdScope), r);
    for (const s of droppedScopes) assert.ok(!allowed(r).includes(s), r);
  }
  for (const r of /** @type {CurateRole[]} */ (Object.keys(ROLES))) assert.ok(!allowed(r).some(x => /^(Edit|Write)\(/.test(x) && /skills/.test(x)), r);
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
  const r = await callSpawnRole({ role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'p', spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stdout); c.stderr.emit('data', '[claude-code:unrecognized_model] {}'); c.emit('close', 1); }) });
  assert.equal(r.ok, false); assert.match(/** @type {string} */ (r.error), /API Error 404/);
});

test('spawnRole: returns model from the first system init event, undefined when missing', async () => {
  const base = { role: /** @type {CurateRole} */ ('writer'), runDir: tmp(), bank: tmp(), prompt: 'p' };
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
  const base = { role: /** @type {CurateRole} */ ('writer'), runDir: tmp(), bank: tmp(), prompt: 'p' };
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
  const base = { role: /** @type {CurateRole} */ ('writer'), runDir: tmp(), bank: tmp(), prompt: 'p', spawnImpl: fakeSpawn(c => { c.stdout.emit('data', stdout); c.emit('close', 0); }) };
  const saveTo = join(tmp(), 'role-writer-1.json');
  assert.deepEqual(await callSpawnRole({ ...base, saveTo }), { ok: true, code: 0, costUsd: 0.02 });
  assert.equal(readFileSync(saveTo, 'utf8'), stdout);
  assert.deepEqual(await callSpawnRole({ ...base, saveTo: join(tmp(), 'missing-dir', 'x.json') }), { ok: true, code: 0, costUsd: 0.02 });
});

test('spawnRole: saveTo holds the stdout collected so far on timeout, and is not written on spawn error', async () => {
  const base = { role: /** @type {CurateRole} */ ('writer'), runDir: tmp(), bank: tmp(), prompt: 'p' };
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
  const base = { role: /** @type {CurateRole} */ ('writer'), runDir: tmp(), bank: tmp(), prompt: 'p' };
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
  const go = (out, write, extra = {}) => callSpawnRole({ role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'p', out, ...extra, spawnImpl: fakeSpawn(c => { write?.(); c.stdout.emit('data', stdout); c.emit('close', 0); }) });
  const d = tmp(), f = join(d, 'manifest.json');
  const miss = await go(f);
  assert.equal(miss.ok, false); assert.equal(miss.output, true); assert.equal(miss.costUsd, 0.02);
  assert.match(/** @type {string} */ (miss.error), new RegExp(`output ${f}: missing; result: wrote it`));
  const bad = await go(f, () => writeFileSync(f, '[] [{"a":1}]'));
  assert.equal(bad.ok, false); assert.match(/** @type {string} */ (bad.error), /output .*manifest\.json: .*JSON/);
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
