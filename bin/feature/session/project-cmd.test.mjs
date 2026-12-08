import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, mkrepo, run, runT, tmp } from '../../testkit.mjs';
import { readSessionProjects } from '../../entity/session-projects.mjs';
import { projectMain } from './project-cmd.mjs';
import { rulesOutput, skillsOutput } from './context.mjs';

/** @param {() => number} fn */
function capture(fn) {
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  const origLog = console.log, origErr = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  try {
    const code = fn();
    return { code, stdout: out.join('\n'), stderr: err.join('\n') };
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
}

test('project list: matches orca repos to bank projects by path, ignoring displayName mismatch', () => {
  const bank = mkbank();
  mkdirSync(join(bank, 'knowledge/da-etl-catalogue-discovery'), { recursive: true });
  mkdirSync(join(bank, 'work/proj-b'), { recursive: true });
  const repoA = mkrepo('da-etl-catalogue-discovery');
  const repoB = mkrepo('proj-b');
  const repoOther = mkrepo('not-in-bank');

  const orcaResult = {
    repos: [
      { displayName: 'cd-morpheus', path: repoA },
      { displayName: 'proj-b', path: repoB },
      { displayName: 'other', path: repoOther },
    ],
  };

  const r = capture(() => projectMain(['list'], { bank, env: {}, orcaResult }));
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(r.stdout.split('\n'), [
    `da-etl-catalogue-discovery\t${repoA}\t(orca: cd-morpheus)`,
    `proj-b\t${repoB}\t(orca: proj-b)`,
  ]);
});

test('project list: prints nothing and exits 0 when orca fails', () => {
  const bank = mkbank();
  const r = capture(() => projectMain(['list'], { bank, env: {}, orcaResult: null }));
  assert.equal(r.code, 0);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
});

test('project add and show: registers matched project for sessionKey and prints it on show', () => {
  const bank = mkbank();
  mkdirSync(join(bank, 'knowledge/da-etl-catalogue-discovery'), { recursive: true });
  const repoA = mkrepo('da-etl-catalogue-discovery');
  const orcaResult = { repos: [{ displayName: 'cd-morpheus', path: repoA }] };
  const env = { ORCA_AGENT_SESSION_ID: 'sess-bot-1' };

  const addRes = capture(() => projectMain(['add', 'da-etl-catalogue-discovery'], { bank, env, orcaResult }));
  assert.equal(addRes.code, 0, addRes.stderr);
  assert.deepEqual(readSessionProjects('sess-bot-1', bank)?.projects, [
    { name: 'da-etl-catalogue-discovery', path: repoA },
  ]);

  const showRes = capture(() => projectMain(['show'], { bank, env }));
  assert.equal(showRes.code, 0, showRes.stderr);
  assert.equal(showRes.stdout, `da-etl-catalogue-discovery\t${repoA}`);
});

test('project add: rejects unknown project and missing session key with exit 2', () => {
  const bank = mkbank();
  mkdirSync(join(bank, 'knowledge/da-etl-catalogue-discovery'), { recursive: true });
  const repoA = mkrepo('da-etl-catalogue-discovery');
  const orcaResult = { repos: [{ displayName: 'cd-morpheus', path: repoA }] };

  const unknown = capture(() => projectMain(['add', 'cd-morpheus'], { bank, env: { ORCA_AGENT_SESSION_ID: 'sess-1' }, orcaResult }));
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /bank project list/);

  const noKey = capture(() => projectMain(['add', 'da-etl-catalogue-discovery'], { bank, env: {}, orcaResult }));
  assert.equal(noKey.code, 2);
  assert.match(noKey.stderr, /session key/i);
});

test('project CLI: wiring, bad subcommand, and missing bank', () => {
  const bank = mkbank(), repo = mkrepo('proj-cli');
  const showEmpty = run(bank, repo, 'project', 'show');
  assert.equal(showEmpty.status, 0, showEmpty.stderr);
  assert.equal(showEmpty.stdout, '');

  const badSub = run(bank, repo, 'project', 'bogus');
  assert.equal(badSub.status, 2);
  assert.match(badSub.stderr, /^usage: bank\.mjs project /);

  const missing = join(tmp(), 'nobank');
  const nb = runT(missing, 'project', 'show');
  assert.equal(nb.status, 2);
  assert.match(nb.stderr, /^bank: no bank at /);
});

test('project add: prints project rules and skills blocks following the added line', () => {
  const bank = mkbank();
  mkdirSync(join(bank, 'knowledge/proj-ctx'), { recursive: true });
  mkdirSync(join(bank, 'rules/proj-ctx'), { recursive: true });
  mkdirSync(join(bank, 'skills/proj-ctx/my-skill'), { recursive: true });
  writeFileSync(join(bank, 'rules/proj-ctx/r1.md'), '---\nsource: s\ncreated: 2026-01-01\n---\nPROJ CTX RULE\n');
  writeFileSync(join(bank, 'skills/proj-ctx/my-skill/SKILL.md'), '---\ndescription: proj ctx skill\n---\nbody\n');
  const repo = mkrepo('proj-ctx');
  const orcaResult = { repos: [{ displayName: 'proj-ctx', path: repo }] };
  const env = { ORCA_AGENT_SESSION_ID: 'sess-ctx-1' };

  const addRes = capture(() => projectMain(['add', 'proj-ctx'], { bank, env, orcaResult }));
  assert.equal(addRes.code, 0, addRes.stderr);

  const expectedRules = rulesOutput('proj-ctx', false, Infinity, bank).trim();
  const expectedSkills = skillsOutput('proj-ctx', bank).trim();
  const lines = addRes.stdout.split('\n');
  assert.equal(lines[0], `added proj-ctx\t${repo}`);
  const rest = lines.slice(1).join('\n').trim();
  assert.equal(rest, `${expectedRules}\n\n${expectedSkills}`);
});
