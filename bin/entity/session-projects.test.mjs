import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank } from '../testkit.mjs';
import { sessionKey, sessionProjectsPath, readSessionProjects, addSessionProject, sessionProjects, defaultProject, defaultProjectTarget } from './session-projects.mjs';

test('sessionKey: keys on ORCA_AGENT_SESSION_ID (ignores ORCA_TERMINAL_HANDLE) and validates handle', () => {
  assert.equal(sessionKey({ ORCA_TERMINAL_HANDLE: ' term_1 ', ORCA_AGENT_SESSION_ID: ' sess_2 ' }), 'sess_2');
  assert.equal(sessionKey({ ORCA_TERMINAL_HANDLE: 'term_1', ORCA_AGENT_SESSION_ID: '   ' }), '');
  assert.equal(sessionKey({ ORCA_TERMINAL_HANDLE: 'term_1' }), '');
  assert.equal(sessionKey({ ORCA_AGENT_SESSION_ID: 'sess_2' }), 'sess_2');
  assert.equal(sessionKey({}), '');
  assert.equal(sessionKey({ ORCA_TERMINAL_HANDLE: '../escape', ORCA_AGENT_SESSION_ID: 'sess_2' }), 'sess_2');
  assert.equal(sessionKey({ ORCA_AGENT_SESSION_ID: '../escape' }), '');
});

test('sessionProjectsPath: builds path under .cache/session-projects and rejects invalid keys', () => {
  assert.equal(sessionProjectsPath('term_1', '/b').endsWith('/.cache/session-projects/term_1.json'), true);
  assert.equal(sessionProjectsPath('../bad', '/b'), '');
  assert.equal(sessionProjectsPath('', '/b'), '');
});

test('readSessionProjects and addSessionProject: persists list, ensures cache gitignore, and is idempotent by name', () => {
  const bank = mkbank();
  assert.equal(readSessionProjects('sess_1', bank), null);

  addSessionProject('sess_1', { name: 'alpha', path: '/repos/alpha' }, bank);
  assert.equal(readFileSync(join(bank, '.cache/.gitignore'), 'utf8'), '*\n');

  const first = readSessionProjects('sess_1', bank);
  assert.ok(first);
  assert.equal(first.key, 'sess_1');
  assert.deepEqual(first.projects, [{ name: 'alpha', path: '/repos/alpha' }]);
  assert.ok(first.updatedAt);

  addSessionProject('sess_1', { name: 'alpha', path: '/repos/alpha' }, bank);
  assert.deepEqual(readSessionProjects('sess_1', bank)?.projects, [{ name: 'alpha', path: '/repos/alpha' }]);

  addSessionProject('sess_1', { name: 'beta', path: '/repos/beta' }, bank);
  assert.deepEqual(readSessionProjects('sess_1', bank)?.projects, [
    { name: 'alpha', path: '/repos/alpha' },
    { name: 'beta', path: '/repos/beta' },
  ]);

  assert.throws(() => addSessionProject('../bad', { name: 'alpha', path: '/repos/alpha' }, bank));

  writeFileSync(sessionProjectsPath('corrupt', bank), '{bad json');
  assert.equal(readSessionProjects('corrupt', bank), null);
});

test('sessionProjects: returns registered names when present, else falls back to cwd project', () => {
  const bank = mkbank();
  assert.deepEqual(sessionProjects({ bank, env: { ORCA_AGENT_SESSION_ID: 's1' }, fallback: () => 'cwd-p' }), ['cwd-p']);
  assert.deepEqual(sessionProjects({ bank, env: {}, fallback: () => '' }), []);
  addSessionProject('s1', { name: 'alpha', path: '/repos/alpha' }, bank);
  addSessionProject('s1', { name: 'beta', path: '/repos/beta' }, bank);
  assert.deepEqual(sessionProjects({ bank, env: { ORCA_AGENT_SESSION_ID: 's1' }, fallback: () => 'cwd-p' }), ['alpha', 'beta']);
});

test('defaultProject: returns cwd project when non-empty, else first registered session project, else empty', () => {
  const bank = mkbank();
  addSessionProject('s1', { name: 'alpha', path: '/repos/alpha' }, bank);
  addSessionProject('s1', { name: 'beta', path: '/repos/beta' }, bank);
  assert.equal(defaultProject('/repo', { bank, env: { ORCA_AGENT_SESSION_ID: 's1' }, fallback: () => 'cwd-p' }), 'cwd-p');
  assert.equal(defaultProject('/bot', { bank, env: { ORCA_AGENT_SESSION_ID: 's1' }, fallback: () => '' }), 'alpha');
  assert.equal(defaultProject('/bot', { bank, env: {}, fallback: () => '' }), '');
});

test('defaultProjectTarget: returns cwd target when in repo, else first registered session project entry, else empty', () => {
  const bank = mkbank();
  addSessionProject('s1', { name: 'alpha', path: '/repos/alpha' }, bank);
  addSessionProject('s1', { name: 'beta', path: '/repos/beta' }, bank);
  assert.deepEqual(defaultProjectTarget('/repo', { bank, env: { ORCA_AGENT_SESSION_ID: 's1' }, fallback: () => 'cwd-p' }), { name: 'cwd-p', path: '/repo', fromSession: false });
  assert.deepEqual(defaultProjectTarget('/bot', { bank, env: { ORCA_AGENT_SESSION_ID: 's1' }, fallback: () => '' }), { name: 'alpha', path: '/repos/alpha', fromSession: true });
  assert.deepEqual(defaultProjectTarget('/bot', { bank, env: {}, fallback: () => '' }), { name: '', path: '', fromSession: false });
});

test('sessionProjects: two distinct ORCA_AGENT_SESSION_IDs sharing ORCA_TERMINAL_HANDLE register as two distinct sessions', () => {
  const bank = mkbank();
  const envA = { ORCA_TERMINAL_HANDLE: 'term_shared', ORCA_AGENT_SESSION_ID: 'sess_a' };
  const envB = { ORCA_TERMINAL_HANDLE: 'term_shared', ORCA_AGENT_SESSION_ID: 'sess_b' };

  addSessionProject(sessionKey(envA), { name: 'alpha', path: '/repos/alpha' }, bank);
  addSessionProject(sessionKey(envB), { name: 'beta', path: '/repos/beta' }, bank);

  assert.deepEqual(sessionProjects({ bank, env: envA, fallback: () => '' }), ['alpha']);
  assert.deepEqual(sessionProjects({ bank, env: envB, fallback: () => '' }), ['beta']);
});
