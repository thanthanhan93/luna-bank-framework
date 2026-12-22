import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank } from '../testkit.mjs';
import { DISPATCH_REL, PSTACK_MODELS_REL, parseModels } from './pstack-models.mjs';
import { ROOT } from '../infra/roots.mjs';
import {
  ROLES, roleMode, isWorkerRole, isValidHandle, isOrcaLaunch, orcaTerminalHandle,
  roleMapDir, roleEntryPath, roleMissLogPath, spawningMarkerPath, workerSessionsPath,
  writeRoleEntry, readRoleEntry, recordRoleMiss, resolveHandleRole,
  writeSpawningMarker, spawningMarkerFresh,
  botRoleFromCwd, resolveSessionRole,
  markWorkerSession, isWorkerSession, readSessionRoles,
  sessionHandleDir, sessionHandlePath, writeSessionHandle, readSessionHandle,
} from './role-map.mjs';

test('ROLES covers every role in protocol/dispatch.md Roles table', () => {
  const parsed = parseModels(readFileSync(join(ROOT, PSTACK_MODELS_REL), 'utf8'), readFileSync(join(ROOT, DISPATCH_REL), 'utf8'));
  for (const r of parsed.roles.map(x => x.role)) {
    assert.ok(ROLES.includes(r), `ROLES missing ${r}`);
  }
  assert.equal(roleMode('lead'), 'main');
  for (const w of ['reviewer', 'implementer', 'researcher', 'thinker', 'dumbee', 'comment-sicko', 'thermo-nuclear-reviewer', 'poteto-agent']) {
    assert.equal(roleMode(w), 'worker', w);
    assert.equal(isWorkerRole(w), true, w);
  }
  assert.equal(isWorkerRole('lead'), false);
  assert.equal(roleMode('bot'), 'main');
  assert.equal(isWorkerRole('bot'), false);
  assert.equal(roleMode('dispatcher'), 'main');
  assert.equal(roleMode('brainstormer'), 'main');
  assert.equal(isWorkerRole('dispatcher'), false);
  assert.equal(isWorkerRole('brainstormer'), false);
  assert.equal(roleMode('bogus'), null);
});

test('writeRoleEntry and readRoleEntry: atomic write, cache gitignore, validation', () => {
  const bank = mkbank();
  const handle = 'term_abc-123';
  const entry = writeRoleEntry(handle, 'reviewer', { bank, now: 1700000000000 });
  assert.equal(entry.handle, handle);
  assert.equal(entry.role, 'reviewer');
  assert.equal(entry.mode, 'worker');
  assert.equal(entry.registeredAt, '2023-11-14T22:13:20.000Z');
  assert.equal(readFileSync(join(bank, '.cache/.gitignore'), 'utf8'), '*\n');
  assert.deepEqual(readdirSync(roleMapDir(bank)).filter(f => f.includes('.tmp')), []);
  assert.deepEqual(readRoleEntry(handle, bank), entry);

  writeRoleEntry(handle, 'lead', { bank });
  const leadEntry = readRoleEntry(handle, bank);
  assert.ok(leadEntry);
  assert.equal(leadEntry.mode, 'main');

  assert.equal(readRoleEntry('term_missing', bank), null);
  assert.equal(readRoleEntry('../escape', bank), null);
  assert.equal(isValidHandle('../escape'), false);
  mkdirSync(roleMapDir(bank), { recursive: true });
  writeFileSync(roleEntryPath('term_corrupt', bank), '{bad json');
  assert.equal(readRoleEntry('term_corrupt', bank), null);
  writeFileSync(roleEntryPath('term_badrole', bank), JSON.stringify({ role: 'nope' }));
  assert.equal(readRoleEntry('term_badrole', bank), null);
  writeFileSync(roleEntryPath('term_null', bank), 'null');
  assert.equal(readRoleEntry('term_null', bank), null);
  writeFileSync(roleEntryPath('term_arr', bank), '[]');
  assert.equal(readRoleEntry('term_arr', bank), null);

  assert.throws(() => writeRoleEntry('', 'lead', { bank }), /invalid terminal handle: $/);
  assert.throws(() => writeRoleEntry(/** @type {string} */ (/** @type {unknown} */ (null)), 'lead', { bank }), /invalid terminal handle: $/);
  assert.throws(() => writeRoleEntry('term_ok', '', { bank }), e => e instanceof Error && e.message === `unknown role: ; use ${ROLES.join(' | ')}`);
  assert.throws(() => writeRoleEntry('term_ok', /** @type {string} */ (/** @type {unknown} */ (null)), { bank }), /unknown role: ; use /);

  assert.equal(orcaTerminalHandle({ ORCA_TERMINAL_HANDLE: ' term_1 ' }), 'term_1');
  assert.equal(orcaTerminalHandle({}), '');
  assert.equal(roleMapDir('/b').endsWith('/.cache/role-map'), true);
  assert.equal(roleEntryPath('../bad', '/b'), '');
  assert.equal(roleMissLogPath('/b').endsWith('/.cache/role-map-misses.jsonl'), true);
  assert.equal(workerSessionsPath('/b').endsWith('/.cache/role-map-worker-sessions'), true);
});

test('resolveHandleRole: immediate hit, no-handle fast path, interactive non-poll fast path, delayed poll hit, and miss fail-open', async () => {
  const bank = mkbank();

  const noHandle = await resolveHandleRole('', { bank, waitMs: 5000, pollMs: 50, poll: true });
  assert.deepEqual(noHandle, { hit: false, role: null, mode: 'main', waitedMs: 0 });
  assert.equal(existsSync(roleMissLogPath(bank)), false);

  assert.equal(isOrcaLaunch({}), false);
  assert.equal(isOrcaLaunch({ ORCA_AGENT_LAUNCH: 'launch-1' }), true);
  const interactive = await resolveHandleRole('term_interactive', { bank, waitMs: 5000, pollMs: 50, poll: false, source: 'interactive' });
  assert.deepEqual(interactive, { hit: false, role: null, mode: 'main', waitedMs: 0 });
  assert.equal(existsSync(roleMissLogPath(bank)), false);

  writeRoleEntry('term_lead1', 'lead', { bank });
  const leadHit = await resolveHandleRole('term_lead1', { bank, waitMs: 5000, pollMs: 50, poll: true });
  assert.equal(leadHit.hit, true);
  assert.equal(leadHit.role, 'lead');
  assert.equal(leadHit.mode, 'main');
  assert.equal(leadHit.waitedMs, 0);

  const markerPath = join(bank, '.cache', 'role-map-spawning');
  mkdirSync(join(bank, '.cache'), { recursive: true });

  /** @type {string[]} */
  const errs = [];
  const prevErr = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    const noMarker = await resolveHandleRole('term_nomarker', { bank, waitMs: 60, pollMs: 15, poll: true, source: 'no-marker' });
    assert.deepEqual(noMarker, { hit: false, role: null, mode: 'main', waitedMs: 0 });
    assert.equal(existsSync(roleMissLogPath(bank)), false);
    assert.equal(errs.length, 0);

    writeFileSync(markerPath, new Date(Date.now() - 60_000).toISOString());
    const stale = await resolveHandleRole('term_stale', { bank, waitMs: 60, pollMs: 15, poll: true, source: 'stale-marker' });
    assert.deepEqual(stale, { hit: false, role: null, mode: 'main', waitedMs: 0 });
    assert.equal(existsSync(roleMissLogPath(bank)), false);
    assert.equal(errs.length, 0);

    writeFileSync(markerPath, new Date().toISOString());
    const delayedHandle = 'term_delayed1';
    setTimeout(() => writeRoleEntry(delayedHandle, 'implementer', { bank }), 60);
    const delayed = await resolveHandleRole(delayedHandle, { bank, waitMs: 2000, pollMs: 15, poll: true });
    assert.equal(delayed.hit, true);
    assert.equal(delayed.role, 'implementer');
    assert.equal(delayed.mode, 'worker');
    assert.ok(delayed.waitedMs > 0);

    writeFileSync(markerPath, new Date().toISOString());
    const miss = await resolveHandleRole('term_absent', { bank, waitMs: 60, pollMs: 15, poll: true, source: 'test-hook' });
    assert.equal(miss.hit, false);
    assert.equal(miss.role, null);
    assert.equal(miss.mode, 'main');
    assert.ok(miss.waitedMs >= 45, `waited ${miss.waitedMs}ms`);
  } finally { console.error = prevErr; }

  assert.ok(errs.some(l => l.includes('term_absent') && l.includes('test-hook')));
  const logged = readFileSync(roleMissLogPath(bank), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(logged.length, 1);
  assert.equal(logged[0].handle, 'term_absent');
  assert.equal(logged[0].source, 'test-hook');
});

test('markWorkerSession and isWorkerSession record unique valid session IDs and roles', () => {
  const bank = mkbank();
  assert.equal(isWorkerSession('sess-1234', bank), false);
  markWorkerSession('sess-1234', bank);
  markWorkerSession('sess-1234', bank);
  markWorkerSession('../bad', bank);
  assert.equal(isWorkerSession('sess-1234', bank), true);
  assert.equal(isWorkerSession('sess-other', bank), false);
  assert.equal(isWorkerSession('../bad', bank), false);
  assert.equal(readSessionRoles(bank).get('sess-1234'), 'worker');

  markWorkerSession('sess-1234', bank, 'reviewer');
  markWorkerSession('sess-1234', bank, 'reviewer');
  markWorkerSession('sess-impl', bank, 'implementer');
  assert.equal(isWorkerSession('sess-impl', bank), true);
  assert.equal(readSessionRoles(bank).get('sess-1234'), 'reviewer');
  assert.equal(readSessionRoles(bank).get('sess-impl'), 'implementer');
  markWorkerSession('sess-lead', bank, 'lead');
  assert.equal(readSessionRoles(bank).get('sess-lead'), 'lead');
  assert.equal(isWorkerSession('sess-lead', bank), false);
  const lines = readFileSync(workerSessionsPath(bank), 'utf8').trim().split('\n');
  assert.deepEqual(lines, ['sess-1234', 'sess-1234\treviewer', 'sess-impl\timplementer', 'sess-lead\tlead']);
});

test('readRoleEntry, recordRoleMiss, resolveHandleRole, readSessionRoles edge cases', async t => {
  const bank = mkbank();
  mkdirSync(roleMapDir(bank), { recursive: true });
  writeFileSync(roleEntryPath('h-min', bank), JSON.stringify({ role: 'implementer' }));
  assert.deepEqual(readRoleEntry('h-min', bank), { handle: 'h-min', role: 'implementer', mode: 'worker', registeredAt: '' });
  writeFileSync(roleEntryPath('h-empty-h', bank), JSON.stringify({ handle: '', role: 'implementer', registeredAt: 123 }));
  assert.deepEqual(readRoleEntry('h-empty-h', bank), { handle: 'h-empty-h', role: 'implementer', mode: 'worker', registeredAt: '' });
  writeFileSync(roleEntryPath('h-num-h', bank), JSON.stringify({ handle: 123, role: 'implementer' }));
  assert.deepEqual(readRoleEntry('h-num-h', bank), { handle: 'h-num-h', role: 'implementer', mode: 'worker', registeredAt: '' });
  writeFileSync(roleEntryPath('h-diff', bank), JSON.stringify({ handle: 'other-h', role: 'implementer' }));
  assert.equal(/** @type {NonNullable<ReturnType<typeof readRoleEntry>>} */ (readRoleEntry('h-diff', bank)).handle, 'other-h');

  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', (/** @type {string} */ m) => errs.push(m));
  recordRoleMiss({ bank });
  assert.match(errs[0], /miss for \(empty\) after 0ms; failing open/);
  recordRoleMiss({ handle: 'h1', waitedMs: 5, source: 'hook', bank });
  assert.match(errs[1], /miss for h1 after 5ms \(hook\);/);

  const bank2 = mkbank();
  const invSilent = await resolveHandleRole('bad handle', { bank: bank2, poll: true, logMiss: false });
  assert.deepEqual(invSilent, { hit: false, role: null, mode: 'main', waitedMs: 0 });
  assert.equal(existsSync(roleMissLogPath(bank2)), false);
  const invNoSrc = await resolveHandleRole('bad handle', { bank, poll: true, logMiss: true });
  assert.deepEqual(invNoSrc, { hit: false, role: null, mode: 'main', waitedMs: 0 });
  const invSrc = await resolveHandleRole('bad handle', { bank, poll: true, logMiss: true, source: 'hook' });
  assert.deepEqual(invSrc, { hit: false, role: null, mode: 'main', waitedMs: 0 });
  const misses = readFileSync(roleMissLogPath(bank), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(misses.at(-2).source, 'invalid');
  assert.equal(misses.at(-2).waitedMs, 0);
  assert.equal(misses.at(-1).source, 'hook:invalid');
  assert.equal(misses.at(-1).waitedMs, 0);

  writeFileSync(join(bank, '.cache', 'role-map-spawning'), new Date().toISOString());
  setTimeout(() => writeRoleEntry('h-late', 'reviewer', { bank }), 15);
  const late = await resolveHandleRole('h-late', { bank, poll: true, waitMs: Number(process.env.BANK_ADAPTER_TIMEOUT_MS), pollMs: 5, logMiss: false });
  assert.equal(late.hit, true);
  assert.equal(late.role, 'reviewer');
  const zero = await resolveHandleRole('h-zero', { bank, poll: true, waitMs: 0, pollMs: 0, logMiss: false });
  assert.equal(zero.hit, false);

  setTimeout(() => writeRoleEntry('h-coarse', 'reviewer', { bank }), 10);
  const coarse = await resolveHandleRole('h-coarse', { bank, poll: true, waitMs: 120, pollMs: 100, logMiss: false });
  assert.equal(coarse.hit, true);
  assert.ok(coarse.waitedMs >= 80, `expected >= 80ms for pollMs=100, got ${coarse.waitedMs}`);

  assert.equal(isWorkerSession(12345, bank), false);
  markWorkerSession('sess-bogus-arg', bank, 'bogus');
  assert.equal(readSessionRoles(bank).get('sess-bogus-arg'), 'worker');
  assert.equal(readFileSync(workerSessionsPath(bank), 'utf8').includes('sess-bogus-arg\tbogus'), false);
  writeFileSync(workerSessionsPath(bank), 'sess-bogus-file\tbogus\n');
  assert.equal(readSessionRoles(bank).get('sess-bogus-file'), 'worker');
});

test('resolveHandleRole: deterministic waitMs/pollMs clamping and zero-wait boundary', async t => {
  const bank = mkbank();
  /** @type {number[]} */
  const steps = [];
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  writeSpawningMarker({ bank, now: 1000 });
  t.mock.method(globalThis, 'setTimeout', (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
    steps.push(ms);
    now += ms;
    fn();
    return 0;
  });

  const zero = await resolveHandleRole('h-zero-det', { bank, poll: true, waitMs: 0, pollMs: 0, logMiss: false });
  assert.deepEqual(zero, { hit: false, role: null, mode: 'main', waitedMs: 0 });
  assert.deepEqual(steps, []);

  steps.length = 0;
  await resolveHandleRole('h-poll1', { bank, poll: true, waitMs: 10, pollMs: 1, logMiss: false });
  assert.equal(steps[0], 1);

  steps.length = 0;
  await resolveHandleRole('h-poll0', { bank, poll: true, waitMs: 10, pollMs: 0, logMiss: false });
  assert.equal(steps[0], 1);

  steps.length = 0;
  await resolveHandleRole('h-wait1', { bank, poll: true, waitMs: 1, pollMs: 50, logMiss: false });
  assert.deepEqual(steps, [1]);
});

test('readSessionRoles keeps worker role when a later lead line arrives for the same session', () => {
  const bank = mkbank();
  mkdirSync(roleMapDir(bank), { recursive: true });
  writeFileSync(workerSessionsPath(bank), [
    'sess-impl-lead\timplementer',
    'sess-impl-lead\tlead',
    'sess-bare-lead',
    'sess-bare-lead\tlead',
    'sess-lead-impl\tlead',
    'sess-lead-impl\timplementer',
  ].join('\n') + '\n');

  const roles = readSessionRoles(bank);
  assert.equal(roles.get('sess-impl-lead'), 'implementer');
  assert.equal(isWorkerSession('sess-impl-lead', bank), true);
  assert.equal(roles.get('sess-bare-lead'), 'worker');
  assert.equal(isWorkerSession('sess-bare-lead', bank), true);
  assert.equal(roles.get('sess-lead-impl'), 'implementer');
  assert.equal(isWorkerSession('sess-lead-impl', bank), true);

  markWorkerSession('sess-mark-keep', bank, 'implementer');
  markWorkerSession('sess-mark-keep', bank, 'lead');
  assert.equal(readSessionRoles(bank).get('sess-mark-keep'), 'implementer');
  assert.equal(isWorkerSession('sess-mark-keep', bank), true);
});

test('botRoleFromCwd: maps static Reviewer and bank-bot.json homes, returns null elsewhere', () => {
  const home = mkbank();
  const projectBot = join(home, '.orca', 'bots', 'Orcafy');
  mkdirSync(projectBot, { recursive: true });
  writeFileSync(join(projectBot, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: ['/repos/a'], preset: 'cheap' }));
  const unmanagedBot = join(home, '.orca', 'bots', 'OtherBot');
  mkdirSync(unmanagedBot, { recursive: true });

  assert.equal(botRoleFromCwd(join(home, '.orca', 'bots', 'Reviewer'), home), 'reviewer');
  assert.equal(botRoleFromCwd(join(home, '.orca', 'bots', 'reviewer', 'subdir', 'nested'), home), 'reviewer');
  assert.equal(botRoleFromCwd(projectBot, home), 'bot');
  assert.equal(botRoleFromCwd(join(projectBot, 'subdir', 'nested'), home), 'bot');
  assert.equal(botRoleFromCwd(join(home, '.orca', 'bots'), home), null);
  assert.equal(botRoleFromCwd(unmanagedBot, home), null);
  assert.equal(botRoleFromCwd(join(home, '.orca', 'bots', 'Dispatcher'), home), null);
  assert.equal(botRoleFromCwd(join(home, '.orca', 'bots-other', 'Reviewer'), home), null);
  assert.equal(botRoleFromCwd('/tmp/some-repo', home), null);
  assert.equal(botRoleFromCwd('', home), null);
});

test('resolveSessionRole: handle entry beats cwd, empty handle falls back to bot home without polling, non-bot returns miss', async () => {
  const bank = mkbank();
  const home = mkbank();
  const revCwd = join(home, '.orca', 'bots', 'Reviewer');
  const projCwd = join(home, '.orca', 'bots', 'Orcafy');
  mkdirSync(projCwd, { recursive: true });
  writeFileSync(join(projCwd, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: ['/repos/a'], preset: 'cheap' }));

  const botHit = await resolveSessionRole({ handle: '', cwd: revCwd, home, bank, poll: true, waitMs: 5000 });
  assert.deepEqual(botHit, { hit: true, role: 'reviewer', mode: 'worker', waitedMs: 0 });
  assert.equal(existsSync(roleMissLogPath(bank)), false);

  const projHit = await resolveSessionRole({ handle: '', cwd: projCwd, home, bank, poll: true });
  assert.deepEqual(projHit, { hit: true, role: 'bot', mode: 'main', waitedMs: 0 });

  const nonBot = await resolveSessionRole({ handle: '', cwd: '/tmp/repo', home, bank, poll: true });
  assert.deepEqual(nonBot, { hit: false, role: null, mode: 'main', waitedMs: 0 });

  writeRoleEntry('term_override', 'lead', { bank });
  const handleWins = await resolveSessionRole({ handle: 'term_override', cwd: revCwd, home, bank, poll: true });
  assert.equal(handleWins.hit, true);
  assert.equal(handleWins.role, 'lead');
  assert.equal(handleWins.mode, 'main');
});

test('sessionHandleDir, sessionHandlePath, writeSessionHandle, readSessionHandle: atomic write, cache gitignore, and validation', () => {
  const bank = mkbank();
  assert.equal(sessionHandleDir('/b').endsWith('/.cache/opencode-session-handles'), true);
  assert.equal(sessionHandlePath('ses_abc123', '/b').endsWith('/.cache/opencode-session-handles/ses_abc123.json'), true);
  assert.equal(sessionHandlePath('../escape', '/b'), '');
  assert.equal(sessionHandlePath('bad', '/b'), '');

  const rec = writeSessionHandle('ses_abc123', 'term_handle-1', { bank, now: 1700000000000 });
  assert.equal(rec.handle, 'term_handle-1');
  assert.equal(readFileSync(join(bank, '.cache/.gitignore'), 'utf8'), '*\n');
  assert.deepEqual(readdirSync(sessionHandleDir(bank)).filter(f => f.includes('.tmp')), []);
  assert.equal(readSessionHandle('ses_abc123', bank), 'term_handle-1');

  writeSessionHandle('ses_abc123', 'term_handle-2', { bank });
  assert.equal(readSessionHandle('ses_abc123', bank), 'term_handle-2');

  assert.equal(readSessionHandle('ses_missing', bank), '');
  assert.equal(readSessionHandle('../escape', bank), '');
  assert.equal(readSessionHandle('', bank), '');

  writeFileSync(sessionHandlePath('ses_corrupt', bank), '{bad json');
  assert.equal(readSessionHandle('ses_corrupt', bank), '');
  writeFileSync(sessionHandlePath('ses_badh', bank), JSON.stringify({ handle: '../bad' }));
  assert.equal(readSessionHandle('ses_badh', bank), '');
  writeFileSync(sessionHandlePath('ses_emptyh', bank), JSON.stringify({ handle: '' }));
  assert.equal(readSessionHandle('ses_emptyh', bank), '');
  writeFileSync(sessionHandlePath('ses_arr', bank), '[]');
  assert.equal(readSessionHandle('ses_arr', bank), '');

  assert.throws(() => writeSessionHandle('../bad', 'term_1', { bank }), /invalid session id/);
  assert.throws(() => writeSessionHandle('abc', 'term_1', { bank }), /invalid session id/);
  assert.throws(() => writeSessionHandle('ses_ok1', '', { bank }), /invalid terminal handle/);
  assert.throws(() => writeSessionHandle('ses_ok1', '../bad', { bank }), /invalid terminal handle/);
});

test('spawningMarkerPath, writeSpawningMarker, and spawningMarkerFresh', () => {
  const bank = mkbank();
  assert.equal(spawningMarkerPath('/b').endsWith('/.cache/role-map-spawning'), true);
  assert.equal(spawningMarkerFresh({ bank, now: 10_000, windowMs: 15_000 }), false);

  mkdirSync(join(bank, '.cache'), { recursive: true });
  writeFileSync(spawningMarkerPath(bank), 'not-an-iso-date\n');
  assert.equal(spawningMarkerFresh({ bank, now: 10_000, windowMs: 15_000 }), false);

  writeSpawningMarker({ bank, now: 1000 });
  assert.deepEqual(readdirSync(join(bank, '.cache')).filter(f => f.includes('.tmp')), []);
  assert.equal(readFileSync(spawningMarkerPath(bank), 'utf8').trim(), new Date(1000).toISOString());
  assert.equal(spawningMarkerFresh({ bank, now: 15_999, windowMs: 15_000 }), true);
  assert.equal(spawningMarkerFresh({ bank, now: 16_000, windowMs: 15_000 }), false);
  assert.equal(spawningMarkerFresh({ bank, now: 2000, windowMs: 500 }), false);
  assert.equal(spawningMarkerFresh({ bank, now: 1400, windowMs: 500 }), true);
});

test('role registry: every prompts/agents/*.md role is a worker role in ROLE_MODES', () => {
  const dir = join(ROOT, 'prompts/agents');
  const names = readdirSync(dir).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3));
  assert.ok(names.length > 0);
  for (const n of names) assert.equal(roleMode(n), 'worker', `prompts/agents/${n}.md missing from ROLE_MODES as worker`);
});
