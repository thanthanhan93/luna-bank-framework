import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnProc } from './proc.mjs';
import { rawSpawnLines } from './raw-spawn.mjs';
import { RUN_ID_ENV } from '../infra/detach.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('spawnProc: child gets the parent run id, a temp HOME and a temp MEMORY_BANK', async () => {
  const code = `console.log(JSON.stringify([process.env.${RUN_ID_ENV} ?? null, process.env.HOME, process.env.MEMORY_BANK]))`;
  const r = await spawnProc(process.execPath, ['-e', code]).done;
  const [id, home, bank] = JSON.parse(r.out);
  assert.equal(id, process.env[RUN_ID_ENV] ?? null);
  assert.notEqual(home, process.env.HOME);
  assert.match(home, /proc-home-/);
  assert.match(bank, /proc-bank-/);
});

test('spawnProc: an env the caller built keeps its HOME and MEMORY_BANK; untagged drops the run id', async () => {
  const code = `console.log(JSON.stringify([process.env.${RUN_ID_ENV} ?? null, process.env.HOME, process.env.MEMORY_BANK]))`;
  const env = { ...process.env, HOME: '/h/x', MEMORY_BANK: '/b/x', [RUN_ID_ENV]: '1-2' };
  assert.deepEqual(JSON.parse((await spawnProc(process.execPath, ['-e', code], { env }).done).out), ['1-2', '/h/x', '/b/x']);
  assert.deepEqual(JSON.parse((await spawnProc(process.execPath, ['-e', code], { env, untagged: true }).done).out), [null, '/h/x', '/b/x']);
});

test('spawnProc: waitFor resolves on the child output, and rejects when the child exits without it', async () => {
  const p = spawnProc(process.execPath, ['-e', "console.log('ready 42'); setInterval(() => {}, 1000)"]);
  assert.equal((await p.waitFor(/ready (\d+)/))[1], '42');
  p.kill();
  await p.done;
  await assert.rejects(spawnProc(process.execPath, ['-e', "console.log('x')"]).waitFor(/never/), /exited before output matched/);
});

test('spawnProc: the end of the test kills the child and its own children as a group', async t => {
  let grandchild = 0, holder = 0;
  await t.test('inner', async it => {
    const code = "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); console.log(c.pid); setInterval(() => {}, 1000)";
    const p = spawnProc(process.execPath, ['-e', code], { t: it });
    holder = p.pid ?? 0;
    grandchild = Number((await p.waitFor(/^(\d+)/m))[1]);
    assert.equal(alive(grandchild), true);
  });
  for (let i = 0; i < 200 && (alive(grandchild) || alive(holder)); i++) await new Promise(r => setTimeout(r, 25));
  assert.equal(alive(holder), false);
  assert.equal(alive(grandchild), false);
});

/** @param {string} dir @param {string[]} out */
const walk = (dir, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.worktrees', 'graphify-out'].includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.test.mjs')) out.push(p);
  }
  return out;
};

test('guard: no *.test.mjs starts a process with a raw spawn or fork; spawnProc (bin/testkit/proc.mjs) is the one way', () => {
  const bad = [];
  for (const f of walk(ROOT)) for (const n of rawSpawnLines(readFileSync(f, 'utf8'))) bad.push(`${relative(ROOT, f)}:${n}`);
  assert.deepEqual(bad, [], 'raw spawn/fork in a test: use spawnProc from bin/testkit/proc.mjs (spawnSync and execFileSync stay)');
  assert.ok(existsSync(join(ROOT, 'bin/testkit/proc.mjs')));
});

test('guard: rawSpawnLines flags calls and imports, and skips comments, strings and spawnSync', () => {
  assert.deepEqual(rawSpawnLines("const c = spawn('node', []);\nfork('x');\ncp.spawn('y');"), [1, 2, 3]);
  assert.deepEqual(rawSpawnLines("import { spawn, spawnSync } from 'node:child_process';"), [1]);
  assert.deepEqual(rawSpawnLines("const { spawn } = await import('node:child_process');"), [1]);
  assert.deepEqual(rawSpawnLines("import { spawnSync, execFileSync } from 'node:child_process';\nspawnSync('a');\n// spawn(x)\nconst s = 'spawn(x)';\nconst t = `fork(\n)`;"), []);
});
