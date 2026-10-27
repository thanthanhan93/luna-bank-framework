import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, lstatSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';

const SCRIPT = new URL('./bank.mjs', import.meta.url).pathname;
// Teardown: every tmp() dir is removed after this file's run; they used to pile up in tmpdir.
const made = [];
const tmp = () => { const d = realpathSync(mkdtempSync(join(tmpdir(), 'setup-t-'))); made.push(d); return d; };
after(() => { for (const d of made) try { rmSync(d, { recursive: true, force: true }); } catch {} });
const bin = n => dirname(spawnSync('sh', ['-c', `command -v ${n}`], { encoding: 'utf8' }).stdout.trim());
const BASE = [...new Set([bin('node'), bin('git'), '/usr/bin', '/bin'])].join(':');
const mk = (home, extra = {}, path = BASE) => { const env = { ...process.env, HOME: home, PATH: path, ...extra }; delete env.MEMORY_BANK; return { ...env, ...extra }; };
const run = (env, ...a) => spawnSync('node', [SCRIPT, ...a], { env, encoding: 'utf8' });
const stubClaude = (dir, log, listOut = '') => { mkdirSync(dir, { recursive: true }); const f = join(dir, 'claude'); writeFileSync(f, `#!/bin/sh\necho "$@" >> ${log}\n[ "$1 $2" = "plugin list" ] && echo "${listOut}"\nexit 0\n`); chmodSync(f, 0o755); };
// PATH without claude: BASE may hold a real one; filter by checking
const cleanPath = () => { const d = tmp(); for (const n of ['node', 'git']) spawnSync('ln', ['-s', join(bin(n), n), join(d, n)]); return d; }; // only node+git: no claude

test('fresh run creates all, rerun all ok', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log);
  const env = mk(home, {}, `${sd}:${BASE}`);
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /created .*\.config\/luna-bank\/framework/);
  assert.ok(lstatSync(join(home, '.local/bin/bank')).isSymbolicLink());
  assert.ok(existsSync(join(home, 'bank/rules/global')) && existsSync(join(home, '.claude/skills/curate')) && existsSync(join(home, '.claude/rules/bank')));
  const calls = readFileSync(log, 'utf8'); assert.match(calls, /plugin marketplace add/); assert.match(calls, /plugin install luna-bank@luna-bank/);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout);
  assert.doesNotMatch(r2.stdout, /^created /m); assert.match(r2.stdout, /^ok .*bin\/bank/m);
});

test('curate agents linked into claude and opencode, rerun ok', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`), src = join(dirname(SCRIPT), '..', 'agent-skills/curate/agents');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['curate-extractor.md', 'curate-writer.md', 'curate-drafter.md']) for (const d of ['.claude/agents', '.config/opencode/agents']) {
    const p = join(home, d, f); assert.ok(lstatSync(p).isSymbolicLink(), p); assert.equal(realpathSync(p), realpathSync(join(src, f)));
  }
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*curate-/m);
});

test('orchestrate agents linked into claude and opencode, rerun ok', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`), src = join(dirname(SCRIPT), '..', 'agent-skills/orchestrate/agents');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['implementer.md']) for (const d of ['.claude/agents', '.config/opencode/agents']) {
    const p = join(home, d, f); assert.ok(lstatSync(p).isSymbolicLink(), p); assert.equal(realpathSync(p), realpathSync(join(src, f)));
  }
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*implementer/m);
});

test('overview skill linked into claude and opencode command, rerun ok', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`), src = join(dirname(SCRIPT), '..', 'agent-skills/overview');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const cs = join(home, '.claude/skills/overview'), oc = join(home, '.config/opencode/commands/overview.md');
  assert.ok(existsSync(cs) && lstatSync(cs).isSymbolicLink(), cs); assert.equal(realpathSync(cs), realpathSync(src));
  assert.ok(existsSync(oc) && lstatSync(oc).isSymbolicLink(), oc); assert.equal(realpathSync(oc), realpathSync(join(src, 'SKILL.md')));
  const fm = (readFileSync(join(src, 'SKILL.md'), 'utf8').match(/^---\n([\s\S]*?)\n---/) || ['', ''])[1];
  assert.match(fm, /^name: overview$/m); assert.match(fm, /^disable-model-invocation: true$/m);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*overview/m);
});

test('conflict leaves foreign file, exit 1', () => {
  const home = tmp(); mkdirSync(join(home, '.local/bin'), { recursive: true });
  writeFileSync(join(home, '.local/bin/bank'), 'mine');
  const r = run(mk(home), 'setup'); assert.equal(r.status, 1);
  assert.match(r.stdout, /conflict .*\.local\/bin\/bank/); assert.equal(readFileSync(join(home, '.local/bin/bank'), 'utf8'), 'mine');
});

test('--dry creates nothing', () => {
  const home = tmp(), r = run(mk(home), 'setup', '--dry');
  assert.match(r.stdout, /would create/); assert.equal(existsSync(join(home, '.local')), false); assert.equal(existsSync(join(home, 'bank')), false);
});

test('no claude: commands printed', () => {
  const r = run(mk(tmp(), {}, cleanPath()), 'setup'); assert.match(r.stdout, /claude plugin marketplace add/); assert.match(r.stdout, /claude plugin install luna-bank@luna-bank/);
});

test('bank resolved via config link; MEMORY_BANK overrides', () => {
  const home = tmp(), real = join(tmp(), 'b'); mkdirSync(join(real, 'rules/global'), { recursive: true }); writeFileSync(join(real, 'rules/global/g.md'), 'VIA CFG\n');
  mkdirSync(join(home, '.config/luna-bank'), { recursive: true });
  spawnSync('ln', ['-s', real, join(home, '.config/luna-bank/bank')]);
  const o = run(mk(home), 'context', 'rules', '--global').stdout;
  assert.match(o, /VIA CFG/); assert.ok(run(mk(home), 'context', 'protocol').stdout.includes(real)); // bank path now comes from the protocol command
  const other = join(tmp(), 'o'); mkdirSync(join(other, 'rules/global'), { recursive: true }); writeFileSync(join(other, 'rules/global/g.md'), 'VIA ENV\n');
  assert.match(run(mk(home, { MEMORY_BANK: other }), 'context', 'rules', '--global').stdout, /VIA ENV/);
});
