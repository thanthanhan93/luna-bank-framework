import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';

const SCRIPT = new URL('./bank.mjs', import.meta.url).pathname;
const made = [];
const tmp = () => { const d = realpathSync(mkdtempSync(join(tmpdir(), 'uninstall-t-'))); made.push(d); return d; };
after(() => { for (const d of made) try { rmSync(d, { recursive: true, force: true }); } catch {} });

const bin = n => dirname(spawnSync('sh', ['-c', `command -v ${n}`], { encoding: 'utf8' }).stdout.trim());
const BASE = [...new Set([bin('node'), bin('git'), '/usr/bin', '/bin'])].join(':');
const mk = (home, extra = {}, path = BASE) => { const env = { ...process.env, HOME: home, PATH: path, ...extra }; delete env.MEMORY_BANK; return { ...env, ...extra }; };
const run = (env, ...a) => spawnSync('node', [SCRIPT, ...a], { env, encoding: 'utf8' });
const stubClaude = (dir, log, listOut = 'luna-bank@luna-bank') => {
  mkdirSync(dir, { recursive: true });
  const f = join(dir, 'claude');
  writeFileSync(f, `#!/bin/sh\necho "$@" >> ${log}\n[ "$1 $2" = "plugin list" ] && echo "${listOut}"\n[ "$1 $2 $3" = "plugin marketplace list" ] && echo "${listOut}"\nexit 0\n`);
  chmodSync(f, 0o755);
};

test('setup then uninstall removes symlinks and runs plugin uninstall; bank data kept', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt');
  stubClaude(sd, log);
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`);

  const rSetup = run(env, 'setup');
  assert.equal(rSetup.status, 0, rSetup.stdout + rSetup.stderr);

  // Foreign file and foreign symlink
  const foreignReal = join(tmp(), 'foreign.txt');
  writeFileSync(foreignReal, 'stay');
  const foreignClaudeSkill = join(home, '.claude/skills/foreign');
  spawnSync('ln', ['-s', foreignReal, foreignClaudeSkill]);

  const foreignCli = join(home, '.local/bin/other');
  writeFileSync(foreignCli, 'cli');

  const rUn = run(env, 'uninstall');
  assert.equal(rUn.status, 0, rUn.stdout + rUn.stderr);

  // Framework symlinks removed
  assert.equal(existsSync(join(home, '.local/bin/bank')), false);
  assert.equal(existsSync(join(home, '.config/luna-bank/framework')), false);
  assert.equal(existsSync(join(home, '.config/luna-bank/bank')), false);
  assert.equal(existsSync(join(home, '.claude/skills/curate')), false);
  assert.equal(existsSync(join(home, '.claude/rules/bank')), false);
  assert.equal(existsSync(join(home, '.claude/agents/curate-extractor.md')), false);
  assert.equal(existsSync(join(home, '.config/opencode/plugins/memory-bank.js')), false);

  // Foreign file and foreign symlink kept untouched
  assert.ok(existsSync(foreignClaudeSkill));
  assert.ok(existsSync(foreignCli));
  assert.match(rUn.stdout, /skip .*\.claude\/skills\/foreign/);

  // Bank data kept
  assert.ok(existsSync(join(home, 'bank/rules/global')));

  // Plugin uninstall calls
  const calls = readFileSync(log, 'utf8');
  assert.match(calls, /plugin uninstall luna-bank@luna-bank/);
  assert.match(calls, /plugin marketplace remove luna-bank/);

  // Rerun is no-op
  const r2 = run(env, 'uninstall');
  assert.equal(r2.status, 0, r2.stdout);
  assert.doesNotMatch(r2.stdout, /^removed /m);
});

test('--dry removes nothing', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt');
  stubClaude(sd, log);
  const env = mk(home, {}, `${sd}:${BASE}`);
  assert.equal(run(env, 'setup').status, 0);

  const r = run(env, 'uninstall', '--dry');
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /would remove/);
  assert.ok(existsSync(join(home, '.local/bin/bank')));
  assert.ok(existsSync(join(home, '.claude/skills/curate')));
});

test('plugin not installed: uninstall skips claude plugin commands and exits 0', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt');
  stubClaude(sd, log, 'other-plugin');
  const env = mk(home, {}, `${sd}:${BASE}`);
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /uninstall|marketplace remove/);
});
