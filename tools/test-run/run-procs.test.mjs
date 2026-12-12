import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { isAlive, killPids } from './run-procs.mjs';

function spawnTermIgnoringOrphan() {
  const orphan = `process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000);`;
  const code = `const c = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(orphan)}], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] }); c.stdout.once('data', () => { console.log(c.pid); process.exit(0); });`;
  return Number(execFileSync(process.execPath, ['-e', code], { encoding: 'utf8' }).trim());
}

test('killPids: a pid that ignores SIGTERM is gone when killPids returns', () => {
  const pid = spawnTermIgnoringOrphan();
  assert.ok(pid > 0, `orphan pid ${pid}`);
  try {
    killPids([pid], 1000);
    assert.equal(isAlive(pid), false);
  } finally {
    try { process.kill(pid, 'SIGKILL'); } catch {}
  }
});
