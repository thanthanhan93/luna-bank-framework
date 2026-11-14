import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROLES, BARE_NOTE, agentsJson, runnerArgv, runnerEnv, parseResult, resultText, runRole, batchTranscripts } from './runner.mjs';
import { parse, bodyOf } from '../../infra/frontmatter.mjs';
import { ROOT } from '../../infra/roots.mjs';
import { SYSTEM_SKILLS_DIR, FRAMEWORK_SKILLS_DIR, skillsHome } from '../../entity/skill.mjs';
import { realOrSelf } from '../../infra/fs.mjs';

const agentFile = a => join(ROOT, 'agent-skills', 'user-invoked', 'curate', 'agents', `${a}.md`);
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
  const runDir = tmp(), bank = tmp(), read = join(tmp(), 't.jsonl');
  writeFileSync(read, '');
  const a = runnerArgv({ role: 'extractor', runDir, bank, prompt: 'do it', reads: [read] });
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
  assert.ok(allowed.includes(`Read(//${realpathSync(read)})`));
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
  const droppedScopes = [SYSTEM_SKILLS_DIR, skillsHome()].map(p => `Read(//${realOrSelf(p)}/**)`);
  assert.ok(allowed('drafter').includes(fwScope));
  for (const s of droppedScopes) assert.ok(!allowed('drafter').includes(s));
  for (const r of ['extractor', 'writer']) {
    assert.ok(!allowed(r).includes(fwScope), r);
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
  assert.equal(to.ok, false); assert.equal(to.error, 'timeout');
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

test('resultText: extracts result text from stdout; garbage gives empty string', () => {
  assert.equal(resultText('garbage'), '');
  assert.equal(resultText(JSON.stringify([{ type: 'result', result: 'hello world' }])), 'hello world');
});

test('runRole: out missing, stale or not JSON fails with path, reason and result text; a fenced value is repaired in place; cost kept; valid passes', async () => {
  const stdout = JSON.stringify([{ type: 'result', subtype: 'success', is_error: false, result: 'wrote it', total_cost_usd: 0.02 }]);
  const go = (out, write) => runRole({ role: 'writer', runDir: tmp(), bank: tmp(), prompt: 'p', out, spawnImpl: fakeSpawn(c => { write?.(); c.stdout.emit('data', stdout); c.emit('close', 0); }) });
  const d = tmp(), f = join(d, 'manifest.json');
  const miss = await go(f);
  assert.equal(miss.ok, false); assert.equal(miss.output, true); assert.equal(miss.costUsd, 0.02);
  assert.match(miss.error, new RegExp(`output ${f}: missing; result: wrote it`));
  const bad = await go(f, () => writeFileSync(f, '[] [{"a":1}]'));
  assert.equal(bad.ok, false); assert.match(bad.error, /output .*manifest\.json: .*JSON/);
  const fenced = await go(f, () => writeFileSync(f, 'Here it is:\n```json\n[{"a":"]"}]\n```\nDone.'));
  assert.equal(fenced.ok, true, fenced.error); assert.equal(readFileSync(f, 'utf8'), '[{"a":"]"}]\n');
  writeFileSync(f, '[]'); utimesSync(f, new Date(0), new Date(0));
  const stale = await go(f);
  assert.equal(stale.ok, false); assert.match(stale.error, /: stale;/);
  assert.deepEqual(await go(f, () => writeFileSync(f, '[]')), { ok: true, code: 0, costUsd: 0.02 });
});

test('batchTranscripts: transcript paths of batch units', () => {
  const bank = tmp(), runDir = tmp();
  mkdirSync(join(bank, 'work', 'p', 'log'), { recursive: true });
  writeFileSync(join(bank, 'work', 'p', 'log', 'a.md'), 'transcript: /abs/a.jsonl\n');
  writeFileSync(join(bank, 'work', 'p', 'log', 'b.md'), 'transcript: ?\n');
  writeFileSync(join(runDir, 'units.json'), JSON.stringify({ batch: 2, batches: [[0, 1], [2]], units: [{ stub: 'a.md' }, { stub: 'b.md' }, { stub: 'zz.md' }] }));
  assert.deepEqual(batchTranscripts({ runDir, bank, project: 'p', k: 1 }), ['/abs/a.jsonl']);
});

test('batchTranscripts: a missing stub skips only its own unit', () => {
  const bank = tmp(), runDir = tmp();
  mkdirSync(join(bank, 'work', 'p', 'log'), { recursive: true });
  writeFileSync(join(bank, 'work', 'p', 'log', 'b.md'), 'transcript: /abs/b.jsonl\n');
  writeFileSync(join(runDir, 'units.json'), JSON.stringify({ batches: [[0, 1]], units: [{ stub: 'gone.md' }, { stub: 'b.md' }] }));
  assert.deepEqual(batchTranscripts({ runDir, bank, project: 'p', k: 1 }), ['/abs/b.jsonl']);
});

test('batchTranscripts: budget-split batches use their recorded unit indexes', () => {
  const bank = tmp(), runDir = tmp(), logs = join(bank, 'work', 'p', 'log');
  mkdirSync(logs, { recursive: true });
  const units = ['a', 'b', 'c'].map(name => {
    writeFileSync(join(logs, `${name}.md`), `transcript: /abs/${name}.jsonl\n`);
    return { stub: `${name}.md` };
  });
  writeFileSync(join(runDir, 'units.json'), JSON.stringify({ batch: null, batches: [[0, 1], [2]], units }));
  assert.deepEqual(batchTranscripts({ runDir, bank, project: 'p', k: 1 }), ['/abs/a.jsonl', '/abs/b.jsonl']);
  assert.deepEqual(batchTranscripts({ runDir, bank, project: 'p', k: 2 }), ['/abs/c.jsonl']);
});

test('runRole: a timeout interrupts first so the CLI prints its result; the call keeps costUsd (W1)', async () => {
  const sigs = [];
  const spawnImpl = () => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.kill = sig => {
      sigs.push(sig);
      if (sig === 'SIGINT') { c.stdout.emit('data', JSON.stringify(RESULT)); c.emit('close', 0); }
    };
    return c;
  };
  const r = await runRole({ role: 'extractor', runDir: tmp(), bank: tmp(), prompt: 'p', timeoutMs: 20, spawnImpl });
  assert.deepEqual(r, { ok: false, code: 0, error: 'timeout', costUsd: 0.02 });
  assert.deepEqual(sigs, ['SIGINT', 'SIGKILL']);
});

test('runRole: a child that ignores the interrupt is SIGKILLed after the grace, with no costUsd', async () => {
  const sigs = [];
  const spawnImpl = () => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.kill = sig => { sigs.push(sig); if (sig === 'SIGKILL') c.emit('close', null); };
    return c;
  };
  const r = await runRole({ role: 'extractor', runDir: tmp(), bank: tmp(), prompt: 'p', timeoutMs: 20, graceMs: 20, spawnImpl });
  assert.deepEqual(r, { ok: false, code: null, error: 'timeout' });
  assert.deepEqual(sigs, ['SIGINT', 'SIGKILL']);
});

test('runRole: after a timeout the whole process group is SIGKILLed even when the CLI exits on the interrupt (a child that ignores SIGINT dies)', async () => {
  const dir = tmp();
  const pidFile = join(dir, 'child.pid');
  const script = join(dir, 'fake-cli.mjs');
  writeFileSync(script, `
    import { spawn } from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    const kid = spawn(process.execPath, ['-e', "process.on('SIGINT', () => {}); setInterval(() => {}, 1000)"], { stdio: 'ignore' });
    writeFileSync(${JSON.stringify(pidFile)}, String(kid.pid));
    process.on('SIGINT', () => { process.stdout.write(${JSON.stringify(JSON.stringify(RESULT))}, () => process.exit(0)); });
    setInterval(() => {}, 1000);
  `);
  const spawnImpl = (_cmd, _argv, opts) => spawn(process.execPath, [script], opts);
  let pid;
  try {
    const r = await runRole({ role: 'extractor', runDir: dir, bank: tmp(), prompt: 'p', timeoutMs: 700, graceMs: 5000, spawnImpl });
    assert.deepEqual(r, { ok: false, code: 0, error: 'timeout', costUsd: 0.02 });
    pid = Number(readFileSync(pidFile, 'utf8'));
    const alive = () => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
    for (let i = 0; i < 40 && alive(); i++) await new Promise(r => setTimeout(r, 25));
    assert.equal(alive(), false, 'child that ignores SIGINT is still running');
  } finally {
    if (pid) try { process.kill(pid, 'SIGKILL'); } catch {}
  }
});
