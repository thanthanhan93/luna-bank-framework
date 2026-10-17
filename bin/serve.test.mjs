import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { once } from 'node:events';

const SCRIPT = new URL('./serve.mjs', import.meta.url).pathname;
const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'bank-s-')));
const put = (root, rel, s) => { const f = join(root, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); };
const raw = (port, path, host) => new Promise((ok, no) => request({ port, path, headers: { host } }, r => { r.resume(); ok(r.statusCode); }).on('error', no).end());

test('serve: list, read, delete; refuses traversal, symlink escape, non-md, foreign Host', async () => {
  const bank = tmp(), out = join(tmp(), 'outside.md');
  writeFileSync(out, 'SECRET');
  put(bank, 'knowledge/p/a.md', '---\nsource: x\ncreated: 2026-01-01\nsummary: note A\n---\nbody\n');
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  put(bank, 'work/p/state.md', 'state\n');
  symlinkSync(out, join(bank, 'rules/global/link.md'));
  const srv = spawn('node', [SCRIPT, '0'], { env: { ...process.env, MEMORY_BANK: bank } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const list = await (await fetch(`${base}/api/list`)).json();
    assert.deepEqual(list.map(f => f.p).sort(), ['knowledge/p/a.md', 'rules/global/link.md', 'rules/global/r.md', 'work/p/state.md']);
    assert.equal(list.find(f => f.p === 'knowledge/p/a.md').summary, 'note A');
    assert.equal(list.find(f => f.p === 'rules/global/r.md').summary, 'RULE ONE');
    assert.equal(await (await fetch(`${base}/api/file?p=rules/global/r.md`)).text(), 'RULE ONE\n');
    for (const p of ['../outside.md', 'rules/global/link.md', 'rules/global', 'x.md', '/etc/hosts'])
      assert.equal((await fetch(`${base}/api/file?p=${encodeURIComponent(p)}`, { method: 'DELETE' })).status, 404, p);
    assert.ok(existsSync(out));
    assert.equal(await raw(port, '/api/list', 'evil.com'), 403);
    assert.equal((await fetch(`${base}/api/file?p=knowledge/p/a.md`, { method: 'DELETE' })).status, 204);
    assert.ok(!existsSync(join(bank, 'knowledge/p/a.md')));
  } finally { srv.kill(); }
});
