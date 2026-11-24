import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, symlinkSync, rmSync, realpathSync, mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { once } from 'node:events';
import vm from 'node:vm';
import { today } from '../infra/time.mjs';
import { runInNewContext } from 'node:vm';
import { tmp, mkput, mkbank, mkrepo, g, putGuard, putSignals, SCRIPT as BANK_CLI } from '../testkit.mjs';

const put = mkput(0);
const unpackState = s => ({ ...s, files: s.files.map(([dir, name, flags, rest]) => ({ ...rest, p: s.dirs[dir] + "/" + name, tracked: !!(flags & 1), ...((flags & 6) ? { curated: !!(flags & 2) } : {}) })) });

const SCRIPT = new URL('./serve.mjs', import.meta.url).pathname;
const raw = (port, path, host) => new Promise((ok, no) => request({ port, path, headers: { host } }, r => { r.resume(); ok(r.statusCode); }).on('error', no).end());

test('serve: list+refs, read, delete to trash, restore; refuses traversal, symlinks, foreign Host, headerless mutations', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash'), out = join(tmp(), 'outside.md');
  writeFileSync(out, 'SECRET');
  put(bank, 'knowledge/p/note-list.md', '---\nsummary:\n  - x\n  - y\n---\nbody\n');
  put(bank, 'knowledge/p/note-a.md', '---\nsource: x\ncreated: 2026-01-01\nsummary: note A\n---\nbody\n');
  put(bank, 'rules/global/r.md', 'RULE ONE, see note-a\n');
  put(bank, 'work/p/docs/x/2026-01-01-y-plan.md', 'plan\n'); put(bank, 'work/p/docs/x/2026-01-02-z-report.html', '<code>2026-01-01-y-plan.html</code>\n'); // an .html name cites its .md sibling
  put(bank, 'work/p/docs/x/2026-01-01-y-report.html', '<title>Hi &amp; page</title><p>hi</p>\n'); put(bank, 'work/p/docs/x/.DS_Store', 'x');
  put(bank, 'docs/q/z.json', '{}\n'); put(bank, 'knowledge/p/stray.txt', 'not a bank file\n');
  put(bank, 'work/p/backlog/a-taken.md', '# a\n- [ ] do\n'); put(bank, 'work/p/backlog/a-taken.claim', 'sess1\ncheckout: /nonexistent/bogus\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/p/backlog/b-blocked.md', '# b\n- [ ] do (blocked: x)\n'); put(bank, 'work/p/backlog/c-plain.md', '# c\n- [ ] do\n');
  symlinkSync(out, join(bank, 'rules/global/link.md'));
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const call = (path, method = 'GET', h = { 'x-bank': '1' }) => fetch(base + path, { method, headers: h });
    const st = async () => unpackState(await (await call('/api/state')).json());

    const stateResponse = await call('/api/state');
    const stateText = await stateResponse.text();
    let s = unpackState(JSON.parse(stateText));
    assert.ok(Buffer.byteLength(stateText) < 20000, 'fixture state payload remains small');
    const knowledgeResponse = await call('/api/tab?k=knowledge');
    const knowledgeText = await knowledgeResponse.text();
    assert.ok(Buffer.byteLength(knowledgeText) < Buffer.byteLength(stateText), 'knowledge tab is smaller than fixture state');
    assert.deepEqual(Object.keys(JSON.parse(knowledgeText)).sort(), ['knowledge/p/note-a.md', 'knowledge/p/note-list.md']);
    assert.deepEqual(s.files.map(f => f.p).sort(), ['docs/q/z.json', 'knowledge/p/note-a.md', 'knowledge/p/note-list.md', 'rules/global/r.md', 'work/p/backlog/a-taken.md', 'work/p/backlog/b-blocked.md', 'work/p/backlog/c-plain.md', 'work/p/docs/x/2026-01-01-y-plan.md', 'work/p/docs/x/2026-01-01-y-report.html', 'work/p/docs/x/2026-01-02-z-report.html']); // symlink, dotfile, non-.md outside docs not listed

    const stOf = n => s.files.find(f => f.p === `work/p/backlog/${n}.md`).state;
    const itOf = n => s.files.find(f => f.p === `work/p/backlog/${n}.md`);
    assert.equal(stOf('a-taken'), 'idle'); assert.equal(itOf('a-taken').drift, 'checkout missing'); // linked, checkout gone
    assert.equal(stOf('b-blocked'), 'open'); assert.deepEqual(itOf('b-blocked').flags, []); assert.equal(stOf('c-plain'), 'open');
    const meta = await (await call('/api/tab')).json();
    assert.equal(meta['knowledge/p/note-a.md'][0], 'note A'); assert.equal(meta['knowledge/p/note-list.md'][0], 'x y');
    const refs = await (await call('/api/refs')).json(); // refs are the slow O(n²) scan: separate endpoint, merged client-side
    assert.deepEqual(refs.refs['knowledge/p/note-a.md'], ['rules/global/r.md']); assert.deepEqual(refs.refs['work/p/docs/x/2026-01-01-y-plan.md'], ['work/p/docs/x/2026-01-02-z-report.html']); assert.deepEqual(refs.refs['work/p/docs/x/2026-01-01-y-report.html'], []); // empty array: listed, unreferenced
    assert.equal(meta['rules/global/r.md'][0], 'RULE ONE, see note-a');

    assert.equal(await (await call('/api/file?p=rules/global/r.md')).text(), 'RULE ONE, see note-a\n');
    assert.equal((await call('/')).status, 200);
    const html = await call('/api/file?p=work/p/docs/x/2026-01-01-y-report.html');
    assert.equal(await html.text(), '<title>Hi &amp; page</title><p>hi</p>\n'); assert.equal(meta['work/p/docs/x/2026-01-01-y-report.html'][0], 'Hi & page'); assert.equal(meta['docs/q/z.json'][0], ''); assert.match(html.headers.get('content-type'), /^text\/plain/); // source view, never rendered in the app origin
    const page = await call('/api/open?p=work/p/docs/x/2026-01-01-y-report.html');
    assert.match(page.headers.get('content-type'), /^text\/html/); assert.equal(page.headers.get('content-security-policy'), 'sandbox allow-scripts'); assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.equal((await call('/api/open?p=work/p/docs/x/2026-01-01-y-plan.md')).status, 404); // only .html opens as a page
    assert.equal((await call('/api/file?p=knowledge/p/stray.txt')).status, 404);
    assert.equal((await call('/api/file?p=work/p/docs/x/.DS_Store')).status, 404);
    assert.equal((await call('/api/file?p=work/p/docs/x/2026-01-01-y-report.html', 'DELETE')).status, 204);
    const hid = (await st()).trash.find(x => x.p === 'work/p/docs/x/2026-01-01-y-report.html').id;
    assert.equal((await call(`/api/restore?id=${hid}&p=work/p/docs/x/2026-01-01-y-report.html`, 'POST')).status, 204);
    assert.ok(existsSync(join(bank, 'work/p/docs/x/2026-01-01-y-report.html')));

    for (const p of ['../outside.md', 'rules/global/link.md', 'rules/global', 'x.md', '/etc/hosts'])
      assert.equal((await call(`/api/file?p=${encodeURIComponent(p)}`, 'DELETE')).status, 404, p);
    assert.ok(existsSync(out));
    assert.equal(await raw(port, '/api/state', 'evil.com'), 403);
    assert.equal((await call('/api/file?p=knowledge/p/note-a.md', 'DELETE', {})).status, 403); // no x-bank header
    assert.ok(existsSync(join(bank, 'knowledge/p/note-a.md')));

    assert.equal((await call('/api/file?p=knowledge/p/note-a.md', 'DELETE')).status, 204);
    assert.ok(!existsSync(join(bank, 'knowledge/p/note-a.md')));
    s = await st();
    assert.deepEqual(s.trash.map(x => x.p), ['knowledge/p/note-a.md']);
    const { id } = s.trash[0];

    assert.equal((await call(`/api/restore?id=${id}&p=../outside.md`, 'POST')).status, 400);
    put(bank, 'knowledge/p/note-a.md', 'new\n'); // late claimant: same path recreated after delete
    assert.equal((await call(`/api/restore?id=${id}&p=knowledge/p/note-a.md`, 'POST')).status, 409);
    put(bank, 'knowledge/p/note-a.md', ''); await call('/api/file?p=knowledge/p/note-a.md', 'DELETE');
    assert.equal((await call(`/api/restore?id=${id}&p=knowledge/p/note-a.md`, 'POST')).status, 204);
    assert.equal((await call('/api/file?p=knowledge/p/note-a.md')).status, 200);
    assert.equal((await call(`/api/restore?id=${id}&p=knowledge/p/note-a.md`, 'POST')).status, 404);
    assert.equal((await st()).trash.length, 1); // the empty file deleted above stays in trash
    const id2 = (await st()).trash[0].id;
    rmSync(join(bank, 'knowledge/p/note-a.md')); symlinkSync(join(tmp(), 'gone.md'), join(bank, 'knowledge/p/note-a.md')); // dangling symlink at the restore target
    assert.equal((await call(`/api/restore?id=${id2}&p=knowledge/p/note-a.md`, 'POST')).status, 409);
  } finally { srv.kill(); }
});

test('serve: state flags curated/dead/done', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  put(bank, 'work/p/log/archive/a.md', 'log A content\n');
  put(bank, 'work/p/log/b.md', 'log B uncurated content\n');
  put(bank, 'work/p/log/archive/arch.md', 'archived log content without fm\n');
  put(bank, 'work/p/log/x-stub-1.md', 'stub content\n');
  put(bank, 'knowledge/p/old.md', '---\ninvalid_at: 2026-01-01\nsummary: old\n---\nbody\n');
  put(bank, 'knowledge/p/active.md', '---\nsummary: active\n---\nbody\n');
  put(bank, 'work/p/backlog/done/z-2026-10-01.md', '# done item\n');
  put(bank, 'work/p/backlog/open.md', '# open item\n- [ ] do\n');

  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1];
    const s = unpackState(await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { 'x-bank': '1' } })).json());

    const byP = Object.fromEntries(s.files.map(f => [f.p, f]));
    assert.equal(byP['work/p/log/archive/a.md'].curated, true);
    assert.equal(byP['work/p/log/b.md'].curated, false);
    assert.equal(byP['work/p/log/archive/arch.md'].curated, true);
    assert.equal(byP['work/p/log/x-stub-1.md'].curated, false);
    assert.equal('curated' in byP['knowledge/p/old.md'], false);
    assert.equal('curated' in byP['knowledge/p/active.md'], false);

    assert.equal(byP['knowledge/p/old.md'].dead, true);
    assert.equal('dead' in byP['knowledge/p/active.md'], false);
    assert.equal('dead' in byP['work/p/log/archive/a.md'], false);

    assert.equal(byP['work/p/backlog/done/z-2026-10-01.md'].status, 'done');
    assert.equal(byP['work/p/backlog/done/z-2026-10-01.md'].state, 'done');
    assert.equal(byP['work/p/backlog/open.md'].state, 'open');
  } finally { srv.kill(); }
});

test('serve: skills layer is listed and deletable/restorable; backlog items carry explicit status, assignee, waitsOn, drift and no Todo-text flags', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash'), sk = 'skills/global/my-skill/SKILL.md';
  put(bank, sk, '---\nname: my-skill\ndescription: d\n---\nbody\n');
  put(bank, 'work/p/backlog/todo-item.md', '---\nkind: feat\nstatus: todo\nwaits-on: blocker\n---\n# todo\n- [ ] do when x happens\n');
  put(bank, 'work/p/backlog/run-drift.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# rd\n- [ ] do\n');
  put(bank, 'work/p/backlog/run-drift.claim', 'sess1\ncheckout: /nonexistent/bogus\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/p/backlog/blk-item.md', '---\nkind: fix\nstatus: blocked\nassignee: dispatcher\n---\n# pb\n- [ ] do\n');
  put(bank, 'work/p/backlog/plain.md', '---\nstatus: ready\nassignee: claude\n---\n# plain\n- [ ] do (blocked: y)\n- [ ] more when x\n');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const base = `http://127.0.0.1:${+String(line).match(/:(\d+)/)[1]}`;
    const call = (path, method = 'GET') => fetch(base + path, { method, headers: { 'x-bank': '1' } });
    const st = async () => unpackState(await (await call('/api/state')).json());
    let s = await st();
    assert.deepEqual(s.kinds, ['rules', 'knowledge', 'work', 'docs', 'skills']);
    assert.ok(s.files.some(f => f.p === sk));
    const skf = s.files.find(f => f.p === sk);
    assert.equal(skf.dir, undefined);
    assert.equal((await (await call('/api/tab?k=skills')).json())[sk][0], 'd');
    const byId = n => s.files.find(f => f.p === `work/p/backlog/${n}.md`);
    assert.equal(byId('todo-item').status, 'todo'); assert.equal(byId('todo-item').waitsOn, 'blocker'); assert.equal(byId('todo-item').drift, ''); assert.deepEqual(byId('todo-item').flags, []);
    assert.equal(byId('run-drift').status, 'running'); assert.equal(byId('run-drift').assignee, 'antigravity'); assert.equal(byId('run-drift').drift, 'checkout missing');
    assert.equal(byId('blk-item').status, 'blocked'); assert.equal(byId('blk-item').assignee, 'dispatcher'); assert.equal(byId('blk-item').drift, '');
    assert.equal(byId('plain').status, 'ready'); assert.equal(byId('plain').assignee, 'claude'); assert.deepEqual(byId('plain').flags, []); assert.equal(byId('plain').waitsOn, '');

    assert.equal((await call(`/api/file?p=${sk}`)).status, 200);
    assert.equal((await call(`/api/file?p=${sk}`, 'DELETE')).status, 204);
    assert.ok(!existsSync(join(bank, sk)));
    s = await st();
    assert.deepEqual(s.trash.map(x => x.p), [sk]);
    assert.equal((await call(`/api/restore?id=${s.trash[0].id}&p=${sk}`, 'POST')).status, 204);
    assert.ok(existsSync(join(bank, sk)));
    assert.ok((await st()).files.some(f => f.p === sk));
  } finally { srv.kill(); }
});

test('serve: /api/search returns hits and handles empty q', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  put(bank, 'knowledge/p/note.md', '---\nsummary: note about quokka\n---\nDistinctiveQuokkaWord in body\n');

  const srv = spawn('node', [SCRIPT, '0', '--no-open'], {
    env: {
      ...process.env,
      MEMORY_BANK: bank,
      BANK_TRASH: trash,
      BANK_EMBED_BUDGET_MS: '1',
      OLLAMA_HOST: 'http://127.0.0.1:1',
    },
  });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const searchRes = await (await fetch(`${base}/api/search?q=DistinctiveQuokkaWord`)).json();
    assert.ok(typeof searchRes.status === 'string');
    assert.ok(Array.isArray(searchRes.hits));
    assert.ok(searchRes.hits.some(h => h.path === 'knowledge/p/note.md'));

    const emptyRes = await (await fetch(`${base}/api/search?q=`)).json();
    assert.deepEqual(emptyRes, { status: '', hits: [] });

    const noQRes = await (await fetch(`${base}/api/search`)).json();
    assert.deepEqual(noQRes, { status: '', hits: [] });
  } finally { srv.kill(); }
});

test('serve: walk never follows a symlinked dir, and a symlinked .md whose target is inside the bank is not listed either', async () => {
  const bank = tmp();
  put(bank, 'knowledge/p/real.md', 'real note\n');
  put(bank, 'knowledge/p/inner.md', 'inner note\n');
  symlinkSync(join(bank, 'knowledge/p/real.md'), join(bank, 'knowledge/p/alias.md')); // symlink target inside the same root
  symlinkSync(join(bank, 'knowledge/p'), join(bank, 'knowledge/loop'), 'dir'); // symlinked dir inside the root
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: join(tmp(), 'trash') } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1];
    const s = unpackState(await (await fetch(`http://127.0.0.1:${port}/api/state`)).json());
    // neither the alias (walk includes it, the lstat isFile check skips it) nor anything under the symlinked dir is listed; no duplicate of the target
    assert.deepEqual(s.files.map(f => f.p).sort(), ['knowledge/p/inner.md', 'knowledge/p/real.md']);
  } finally { srv.kill(); }
});

test('bank.mjs ui dispatch starts the server and serves /', async () => {
  const bank = tmp(); put(bank, 'rules/global/r.md', 'R\n');
  const srv = spawn('node', [new URL('../bank.mjs', import.meta.url).pathname, 'ui', '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: join(tmp(), 'trash') }, stdio: ['ignore', 'pipe', 'ignore'] });
  let guard;
  try {
    const dead = new Promise((_, no) => { guard = setTimeout(() => no(new Error('no output in 2.5s')), 2500); srv.on('exit', c => no(new Error(`exited ${c} before printing`))); });
    const [line] = await Promise.race([once(srv.stdout, 'data'), dead]);
    const m = String(line).match(/:(\d+)/); assert.ok(m, `no port in: ${line}`);
    assert.equal((await fetch(`http://127.0.0.1:${m[1]}/`)).status, 200);
  } finally { clearTimeout(guard); srv.kill('SIGKILL'); }
});

test('serve: POST /api/commit without x-bank header returns 403', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1];
    const res = await fetch(`http://127.0.0.1:${port}/api/commit`, { method: 'POST' });
    assert.equal(res.status, 403);
  } finally { srv.kill(); }
});

test('serve: POST /api/commit creates snapshot commit and clears dirty count', async () => {
  const bank = mkbank(), trash = join(tmp(), 'trash');

  put(bank, 'knowledge/x/note.md', '# Note\n');

  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const stBefore = unpackState(await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json());
    assert.equal(stBefore.dirty, 1);

    const res = await fetch(`${base}/api/commit`, { method: 'POST', headers: { 'x-bank': '1' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.committed, true);
    assert.equal(body.stop, false);
    assert.equal(body.code, 0);
    assert.deepEqual(body.held, []);

    const log = g(bank, 'log', '-1', '--pretty=%s').trim();
    assert.ok(log.startsWith('bank:'));

    const stAfter = unpackState(await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json());
    assert.equal(stAfter.dirty, 0);
  } finally { srv.kill(); }
});

test('serve: POST /api/commit on clean bank returns committed: false', async () => {
  const bank = mkbank(), trash = join(tmp(), 'trash');

  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const res = await fetch(`${base}/api/commit`, { method: 'POST', headers: { 'x-bank': '1' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.committed, false);
    assert.equal(body.stop, false);
    assert.equal(body.code, 0);
  } finally { srv.kill(); }
});

test('serve: POST /api/commit holds back file with secret', async () => {
  const bank = mkbank(), trash = join(tmp(), 'trash');

  put(bank, 'knowledge/x/safe.md', '# Safe note\n');
  put(bank, 'knowledge/x/leaky.md', '# Leaky\napi_key: sk-123456789012345678901234\n');

  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const res = await fetch(`${base}/api/commit`, { method: 'POST', headers: { 'x-bank': '1' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.committed, true);
    assert.ok(body.held.includes('knowledge/x/leaky.md'));

    const stAfter = unpackState(await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json());
    assert.equal(stAfter.dirty, 0); // held-back leaky.md is excluded from dirty
    assert.deepEqual(stAfter.held, [{ p: 'knowledge/x/leaky.md', secret: 'api key sk-' }]);

    const ls = g(bank, 'ls-files').split('\n').filter(Boolean);
    assert.ok(ls.includes('knowledge/x/safe.md'));
    assert.ok(!ls.includes('knowledge/x/leaky.md'));
  } finally { srv.kill(); }
});

test('serve: /api/check returns checkData and /api/context reads and writes the switch file', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  put(bank, 'rules/p/r.md', 'PROJECT RULE\n');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const post = (q, h = { 'x-bank': '1' }) => fetch(`${base}/api/context?${q}`, { method: 'POST', headers: h });

    const c = await (await fetch(`${base}/api/check`)).json();
    assert.ok(Array.isArray(c.bad) && Array.isArray(c.warn));
    assert.ok(c.sizes.some(z => z.scope === 'global'));
    assert.ok(c.shared.glossary > 0 && c.shared.protocol > 0 && c.shared.globalRules > 0 && c.shared.globalSkills >= 0); // global rules and skills: always loaded, no switch
    assert.ok(c.sizes.some(z => z.scope === 'p')); // one row per project in the bank, not just the server cwd scope: the UI picks the scope
    const t0 = c.sizes.find(z => z.scope === c.scope).session;

    let x = await (await fetch(`${base}/api/context`)).json();
    assert.deepEqual(x.switchable, ['rules', 'index', 'skills', 'works']);
    assert.deepEqual(x.off, []);
    assert.ok(!('chars' in x)); // per-scope char counts come from the /api/check rows, not the switch state

    x = await (await post('name=works&set=off')).json();
    assert.deepEqual(x.off, ['works']);
    const s1 = (await (await fetch(`${base}/api/check`)).json()).sizes.find(z => z.scope === c.scope);
    assert.equal(s1.session, t0 - s1.works); // works counts in the session-start load
    assert.equal(readFileSync(join(bank, '.cache/context-off'), 'utf8'), 'works\n'); // the file `bank context off` reads
    const cli = spawnSync('node', [BANK_CLI, 'context', 'works'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
    assert.equal(cli.stdout, ''); // the CLI honours what the UI wrote

    x = await (await post('name=works&set=on')).json();
    assert.deepEqual(x.off, []);

    assert.equal((await post('name=glossary&set=off')).status, 400);
    assert.equal((await post('name=works&set=maybe')).status, 400);
    assert.equal((await post('name=works&set=off', {})).status, 403);
  } finally { srv.kill(); }
});

test('serve: /api/check row carries parts and session that move with the switches', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const post = q => fetch(`${base}/api/context?${q}`, { method: 'POST', headers: { 'x-bank': '1' } });
    const rowOf = async () => { const c = await (await fetch(`${base}/api/check`)).json(); return { c, row: c.sizes.find(z => z.scope === c.scope) }; };

    let { c, row } = await rowOf();
    assert.ok(row.parts);
    const sh = c.shared, sum = r => sh.glossary + sh.protocol + sh.globalRules + sh.globalSkills + r.parts.rules + r.parts.skills + r.parts.index + r.parts.works;
    assert.equal(row.session, sum(row));

    const before = row;
    await post('name=works&set=off');
    ({ row } = await rowOf());
    assert.equal(row.parts.works, 0);
    assert.equal(row.session, before.session - before.works);

    const mid = row;
    await post('name=rules&set=off');
    ({ row } = await rowOf());
    assert.equal(row.parts.rules, 0);
    assert.equal(row.session, mid.session - mid.parts.rules);
  } finally { srv.kill(); }
});

test('serve: /api/context group=subagent reads and writes context-off-subagent, rejects works', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1], base = `http://127.0.0.1:${port}`;
    const post = q => fetch(`${base}/api/context?${q}`, { method: 'POST', headers: { 'x-bank': '1' } });
    const subFile = join(bank, '.cache/context-off-subagent');

    let x = await (await fetch(`${base}/api/context`)).json();
    assert.ok(x.subagent);
    assert.deepEqual(x.subagent.switchable, ['rules', 'skills']);
    assert.deepEqual(x.subagent.off, []);

    x = await (await post('name=skills&set=off&group=subagent')).json();
    assert.deepEqual(x.subagent.off, ['skills']);
    assert.deepEqual(x.off, []);
    assert.equal(readFileSync(subFile, 'utf8'), 'skills\n');
    assert.ok(!existsSync(join(bank, '.cache/context-off'))); // a subagent write leaves the main file alone

    x = await (await post('name=rules&set=off')).json();
    assert.deepEqual(x.off, ['rules']);
    assert.deepEqual(x.subagent.off, ['skills']); // a main write leaves the subagent file alone

    assert.equal((await post('name=works&set=off&group=subagent')).status, 400);
    assert.equal(readFileSync(subFile, 'utf8'), 'skills\n');
    assert.equal((await post('name=skills&set=on&group=nope')).status, 400);

    const cli = spawnSync('node', [BANK_CLI, 'context', 'status'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
    assert.match(cli.stdout, /subagent off: skills; on: rules/); // the CLI reads what the UI wrote
  } finally { srv.kill(); }
});

test('serve.html: subagent switch label is current', () => {
  const html = readFileSync(new URL('./serve.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /subagents: bank context --subagent/);
  assert.match(html, /group=subagent/);
});

test('serve.html: cards share one 8-part model', () => {
  const html = readFileSync(new URL('./serve.html', import.meta.url), 'utf8');
  const labels = ['protocol', 'glossary', 'global rules', 'global skills', 'rules', 'index', 'skills', 'works'];
  const parts = (html.match(/const PARTS = \[([\s\S]*?)\n\];/) || [])[1];
  assert.ok(parts, 'PARTS const');
  for (const l of labels) assert.ok(parts.includes(`'${l}'`), `PARTS has ${l}`);
  for (const l of labels) assert.match(html, new RegExp(`--part-${l.replace(' ', '-')}:`), `--part-${l}`);
  assert.doesNotMatch(html, /bar-row/);
  assert.doesNotMatch(html, /hshared/);
  for (const t of ['Always loaded (no switch)', 'Switchable (', 'chars next session', 'Limit ']) assert.ok(html.includes(t), t);
  assert.match(html, /z\.session/);
  assert.doesNotMatch(html, /z\.total/);
  assert.doesNotMatch(html, /shared\.glossary\s*\+\s*[^;]*parts/);
});

test('serve: backlog files carry frontmatter kind; unknown kind, legacy fix- id without kind, and non-backlog files have none', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  put(bank, 'work/p/backlog/zzz.md', '---\nkind: decision\n---\n# z\n- [ ] do\n');
  put(bank, 'work/p/backlog/crlf.md', '---\r\nkind: fix\r\n---\r\n# c\r\n- [ ] do\r\n');
  put(bank, 'work/p/backlog/bogus.md', '---\nkind: bogus\n---\n# b\n- [ ] do\n');
  put(bank, 'work/p/backlog/fix-old.md', '# o\n- [ ] do\n');
  put(bank, 'work/p/backlog/done/old-done-2026-10-01.md', '---\nkind: feat\n---\n# d\n');
  put(bank, 'work/p/docs/x/2026-01-01-y-plan.md', '---\nkind: feat\n---\nplan\n');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1];
    const s = unpackState(await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { 'x-bank': '1' } })).json());
    const byP = Object.fromEntries(s.files.map(f => [f.p, f]));
    assert.equal(byP['work/p/backlog/zzz.md'].kind, 'decision');
    assert.equal(byP['work/p/backlog/crlf.md'].kind, 'fix');
    assert.equal(byP['work/p/backlog/bogus.md'].kind, undefined);
    assert.equal(byP['work/p/backlog/fix-old.md'].kind, undefined); // the id prefix is not read
    assert.equal(byP['work/p/backlog/done/old-done-2026-10-01.md'].kind, 'feat');
    assert.equal(byP['work/p/docs/x/2026-01-01-y-plan.md'].kind, undefined); // only backlog files carry kind
  } finally { srv.kill(); }
});

test('serve.html: no id-prefix regex for the backlog kind chip', () => {
  const html = readFileSync(new URL('./serve.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /\/\^\(fix\|feat\|discuss\|spec\|chore\)-\//);
  assert.doesNotMatch(html, /fix\|feat\|discuss\|spec\|chore\)-/);
});

test('serve.html: backlog row without kind falls back to the generic chip; kind chip stays', () => {
  const html = readFileSync(new URL('./serve.html', import.meta.url), 'utf8');
  assert.match(html, /if \(wt === 'backlog' && f\.kind\) sub\.append\(chip\(f\.kind, 'chip-t chip-t-' \+ f\.kind\)\);[^\n]*\n\s*else sub\.append\(chip\(wt, 'chip-t chip-t-' \+ wt\)\);/);
  assert.match(html, /\.chip-t-backlog \{/);
});

test('serve.html: workType supports draft and preserves historical doc types', () => {
  const html = serveHtml();
  assert.match(html, /\.chip-t-draft \{/);
  const workType = runInNewContext(`(${fnSrc(html, 'workType')}\n})`, {});
  for (const t of ['plan', 'draft', 'proposal', 'spec', 'report', 'design', 'eval', 'audit']) {
    assert.equal(workType(`work/p/docs/x/2026-11-22-y-${t}.md`), t, t);
  }
  assert.equal(workType('work/p/docs/x/2026-11-22-y-draft.html'), 'draft');
  assert.equal(workType('work/p/docs/x/2026-11-22-notes.md'), 'doc');
  assert.equal(workType('work/p/log/2026-11-22-1000-s.md'), 'log');
  assert.equal(workType('work/p/log/2026-11-22-1000-stub-abc12345.md'), 'stub');
  assert.equal(workType('work/p/backlog/item.md'), 'backlog');
  assert.equal(workType('docs/p/proposals/2026-11-22-x-proposal.md'), '');

  const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')).replace(/\bload\(\);\s*$/, '');
  const makeNode = (tag, id = '') => {
    const node = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      title: '',
      textContent: '',
      value: '',
      checked: false,
      style: {},
      children: [],
      attrs: {},
      get firstChild() { return node.children[0] || null; },
      classList: { toggle() {}, add() {}, remove() {}, contains: c => node.className.split(/\s+/).includes(c) },
      setAttribute(k, v) { node.attrs[k] = String(v); },
      getAttribute(k) { return node.attrs[k] ?? null; },
      append(...xs) {
        for (const x of xs) if (x != null && x !== false) node.children.push(typeof x === 'string' ? { nodeType: 3, textContent: x, children: [] } : x);
      },
      replaceChildren(...xs) { node.children = []; node.append(...xs); },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      dispatchEvent() {},
    };
    return node;
  };
  const ids = new Map();
  for (const id of ['q', 'k', 'pj', 's', 'hd', 'uc', 'bpath', 'cnt', 'dirty', 'ahead', 'warn', 't', 'r', 'kinds', 'guardsBtn', 'refreshBtn']) {
    ids.set(id, makeNode('div', id));
  }
  ids.get('s').value = 'created';
  const ctx = vm.createContext({
    document: { getElementById: id => ids.get(id) || makeNode('div', id), createElement: tag => makeNode(tag) },
    window: {},
    location: { hash: '' },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async () => ({ ok: false, json: async () => ({ files: [], trash: [], kinds: [] }) }),
    Event: class Event { constructor(t) { this.type = t; } },
    encodeURIComponent,
    Set, Map, Array, Object, String, Number, Boolean, RegExp, JSON, Date, Math,
  });
  vm.runInContext(script, ctx);
  vm.runInContext(`S = ${JSON.stringify({ bank: '/bank', curate: '', files: [] })};`, ctx);
  const rows = vm.runInContext(`[
    row({ p: 'work/p/docs/x/2026-11-22-y-draft.md', dir: 'work/p/docs/x', summary: '', created: '2026-11-22', mtime: '2026-11-22' }, false),
    row({ p: 'work/p/docs/x/2026-11-22-y-proposal.md', dir: 'work/p/docs/x', summary: '', created: '2026-11-22', mtime: '2026-11-22' }, false),
  ]`, ctx);
  const walk = (n, pred, out = []) => {
    if (pred(n)) out.push(n);
    for (const c of n.children || []) walk(c, pred, out);
    return out;
  };
  const chipTexts = Array.from(rows).flatMap(r => walk(r, n => typeof n.className === 'string' && n.className.split(/\s+/).includes('chip-t')))
    .map(c => [c.className, c.textContent]);
  assert.deepEqual(chipTexts, [
    ['chip chip-t chip-t-draft', 'draft'],
    ['chip chip-t chip-t-proposal', 'proposal'],
  ]);
});

test('serve.html: stateChips, isOpenWork, blockedCount and CSS use explicit status lanes and drift', () => {
  const html = serveHtml();
  for (const cls of ['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'drift', 'assignee', 'waits-on', 'done']) {
    assert.match(html, new RegExp(`\\.chip-${cls}\\b`), `missing .chip-${cls}`);
  }
  assert.match(html, /chip\('drift: ' \+ f\.drift, 'chip-drift'\)/);
  assert.match(html, /chip\('@' \+ f\.assignee, 'chip-assignee'\)/);
  assert.match(html, /chip\('waits-on: ' \+ f\.waitsOn, 'chip-waits-on'\)/);
  assert.match(html, /const isOpenWork = f => \['running', 'review', 'blocked', 'ready'\]\.includes\(f\.status\)/);
  assert.match(html, /openWork\.filter\(f => f\.status === 'blocked'\)\.length/);
  assert.doesNotMatch(html, /\(f\.flags \|\| \[\]\)\.includes\('blocked'\)/);
});

test('serve: /api/state reports closed PR drift on review with worktree, no drift on running review-fix loop, and worktree missing drift', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash'), repo = mkrepo('srvd', 'main'), cd = realpathSync(join(repo, '.git'));
  g(repo, 'worktree', 'add', '-q', join(tmp(), 'wt-rev'), '-b', 'feat-rev');
  g(repo, 'worktree', 'add', '-q', join(tmp(), 'wt-fix'), '-b', 'feat-fix');
  put(bank, 'work/srvd/backlog/rev-closed.md', '---\nkind: fix\nstatus: review\nassignee: claude\n---\n# Rev Closed\n');
  put(bank, 'work/srvd/backlog/rev-closed.claim', `feat-rev\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/srvd/backlog/run-fix.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# Run Fix\n');
  put(bank, 'work/srvd/backlog/run-fix.claim', `feat-fix\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/srvd/backlog/run-nowt.md', '---\nkind: feat\nstatus: running\nassignee: opencode\n---\n# Run Nowt\n');
  put(bank, 'work/srvd/backlog/run-nowt.claim', `feat-nowt\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, '.cache/backlog-sync.json', JSON.stringify({
    'srvd/rev-closed': { pr: 12, prState: 'CLOSED', base: 'main', at: '2026-11-21T00:00:00.000Z', ghOk: true },
    'srvd/run-fix': { pr: 15, prState: 'OPEN', base: 'main', at: '2026-11-21T00:00:00.000Z', ghOk: true },
    'srvd/run-nowt': { pr: 16, prState: 'OPEN', base: 'main', at: '2026-11-21T00:00:00.000Z', ghOk: true },
  }));
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1];
    const s = unpackState(await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { 'x-bank': '1' } })).json());
    const byId = n => s.files.find(f => f.p === `work/srvd/backlog/${n}.md`);
    assert.equal(byId('rev-closed').drift, 'closed PR');
    assert.equal(byId('rev-closed').pr, 12);
    assert.equal(byId('run-fix').drift, '');
    assert.equal(byId('run-fix').pr, 15);
    assert.equal(byId('run-nowt').drift, 'worktree missing');
    assert.equal(byId('run-nowt').pr, 16);
  } finally { srv.kill(); }
});

test('serve.html: dashboard Open work displays drift chips alongside status chips', () => {
  const html = serveHtml();
  const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')).replace(/\bload\(\);\s*$/, '');
  const makeNode = (tag, id = '') => {
    const node = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      textContent: '',
      value: '',
      checked: false,
      style: {},
      children: [],
      attrs: {},
      get firstChild() { return node.children[0] || null; },
      classList: { toggle() {}, add() {}, remove() {} },
      setAttribute(k, v) { node.attrs[k] = String(v); },
      getAttribute(k) { return node.attrs[k] ?? null; },
      append(...xs) { for (const x of xs) if (x != null) node.children.push(typeof x === 'string' ? { tagName: '#text', textContent: x, children: [] } : x); },
      replaceChildren(...xs) { node.children = []; node.append(...xs); },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      dispatchEvent() {},
    };
    return node;
  };
  const ids = new Map();
  for (const id of ['q', 'k', 'pj', 's', 'hd', 'uc', 'bpath', 'cnt', 'dirty', 'ahead', 'warn', 't', 'r', 'kinds', 'guardsBtn', 'refreshBtn']) {
    ids.set(id, makeNode('div', id));
  }
  const ctx = vm.createContext({
    document: { getElementById: id => ids.get(id) || makeNode('div', id), createElement: tag => makeNode(tag) },
    window: {},
    location: { hash: '' },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async () => ({ ok: false, json: async () => ({ files: [], trash: [], kinds: [] }) }),
    Event: class Event { constructor(t) { this.type = t; } },
    encodeURIComponent,
    Set, Map, Array, Object, String, Number, Boolean, RegExp, JSON, Date, Math,
  });
  vm.runInContext(script, ctx);
  vm.runInContext(`S = ${JSON.stringify({
    bank: '/bank',
    curate: '',
    files: [
      { p: 'work/p/backlog/rev-closed.md', status: 'review', assignee: 'claude', drift: 'closed PR', pr: 12, created: '2026-11-21', mtime: '2026-11-21' },
      { p: 'work/p/backlog/run-nowt.md', status: 'running', assignee: 'opencode', drift: 'worktree missing', pr: 16, created: '2026-11-20', mtime: '2026-11-20' },
      { p: 'work/p/backlog/todo-wt.md', status: 'todo', waitsOn: 'other', drift: 'in worktree', created: '2026-11-19', mtime: '2026-11-19' },
      { p: 'work/p/backlog/run-fix.md', status: 'running', assignee: 'antigravity', drift: '', pr: 15, created: '2026-11-18', mtime: '2026-11-18' },
    ],
  })}; dash();`, ctx);
  const walk = (n, pred, out = []) => {
    if (pred(n)) out.push(n);
    for (const c of n.children || []) walk(c, pred, out);
    return out;
  };
  const items = walk(ids.get('r'), n => typeof n.className === 'string' && n.className.split(' ').includes('dash-item'));
  const itemByPath = p => items.find(i => i.attrs['aria-label'] === p);
  const chipsOf = p => walk(itemByPath(p), n => typeof n.className === 'string' && n.className.split(' ').includes('chip')).map(c => [c.className, c.textContent]);

  assert.deepEqual(chipsOf('work/p/backlog/rev-closed.md'), [
    ['chip ', 'p'],
    ['chip chip-review', 'review PR 12'],
    ['chip chip-assignee', '@claude'],
    ['chip chip-drift', 'drift: closed PR'],
  ]);
  assert.deepEqual(chipsOf('work/p/backlog/run-nowt.md'), [
    ['chip ', 'p'],
    ['chip chip-running', 'running PR 16'],
    ['chip chip-assignee', '@opencode'],
    ['chip chip-drift', 'drift: worktree missing'],
  ]);
  assert.deepEqual(chipsOf('work/p/backlog/todo-wt.md'), [
    ['chip ', 'p'],
    ['chip chip-todo', 'todo'],
    ['chip chip-waits-on', 'waits-on: other'],
    ['chip chip-drift', 'drift: in worktree'],
  ]);
  assert.deepEqual(chipsOf('work/p/backlog/run-fix.md'), [
    ['chip ', 'p'],
    ['chip chip-running', 'running PR 15'],
    ['chip chip-assignee', '@antigravity'],
  ]);
});

test('serve: GET /api/guards lists guards with counts, fm and body; read-only', async () => {
  const bank = tmp();
  putGuard(bank, 'global', 'g-one', { fm: { effect: 'block', behaviour: 'stop it' }, body: 'BODY ONE' });
  putGuard(bank, 'p', 'g-two');
  const dir = putGuard(bank, 'q', 'g-nofm');
  writeFileSync(join(dir, 'GUARD.md'), 'no frontmatter\n'); // readGuards gives fm: null
  await putSignals(bank, 'global', [{ guard: 'g-one', version: 'ffffffff', kind: 'run' }, { guard: 'g-one', version: 'ffffffff', kind: 'fire' }]);
  const bare = tmp(), lone = tmp(); // no guards/ dir; a guard with no signal files
  putGuard(lone, 'global', 'solo');
  const open = async b => {
    const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: b, BANK_TRASH: join(tmp(), 'trash') } });
    const [line] = await once(srv.stdout, 'data');
    return { srv, base: `http://127.0.0.1:${+String(line).match(/:(\d+)/)[1]}` };
  };
  const get = async base => { const res = await fetch(base + '/api/guards'); assert.equal(res.status, 200); return res.json(); };
  const a = await open(bank), b = await open(bare), c = await open(lone);
  try {
    const rows = await get(a.base);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map(r => `${r.scope}/${r.id}`), ['global/g-one', 'p/g-two', 'q/g-nofm']);
    const [one, two, nofm] = rows;
    assert.equal(one.effect, 'block'); assert.equal(one.runs, 1); assert.equal(one.fires, 1); assert.equal(one.errors, 0);
    assert.notEqual(one.last, '-'); assert.equal(one.behaviour, 'stop it'); assert.equal(one.fm.event, 'before-tool'); assert.equal(one.body.trim(), 'BODY ONE');
    assert.equal(two.runs, 0); assert.equal(two.last, '-');
    assert.deepEqual(nofm.fm, {});
    assert.deepEqual(one.event, ['before-tool']); assert.deepEqual(nofm.event, []);
    assert.equal((await fetch(a.base + '/api/guards', { method: 'POST', headers: { 'x-bank': '1' } })).status, 404);
    assert.equal((await fetch(a.base + '/api/guards', { method: 'DELETE', headers: { 'x-bank': '1' } })).status, 404);
    assert.deepEqual(await get(b.base), []);
    const [solo] = await get(c.base);
    assert.equal(solo.runs, 0); assert.equal(solo.fires, 0); assert.equal(solo.errors, 0); assert.equal(solo.last, '-');
  } finally { a.srv.kill(); b.srv.kill(); c.srv.kill(); }
});

const serveHtml = () => readFileSync(new URL('./serve.html', import.meta.url), 'utf8');
const fnSrc = (html, name) => { const at = html.indexOf(`function ${name}`); assert.ok(at > 0, `${name} exists`); return html.slice(at, html.indexOf('\n}\n', at)); };

test('serve.html: Guards is a view-bar button routed by #guards, not a tab and not on the dashboard', () => {
  const html = serveHtml(), hdr = html.slice(html.indexOf('<header id=hdr>'), html.indexOf('</header>')), tabs = html.slice(html.indexOf('id=kinds'), html.indexOf('</div>', html.indexOf('id=kinds')));
  assert.match(hdr, /<nav class="views"[\s\S]*<button[^>]*data-view="guards"[^>]*>\s*Guards/);
  assert.doesNotMatch(tabs, /Guards/);
  assert.doesNotMatch(tabs, /data-val="guards"/);
  assert.doesNotMatch(html, /refreshBtn/);
  assert.match(fnSrc(html, 'hashFile'), /p === 'guards'[\s\S]*openGuards\(\)/);
  assert.match(fnSrc(html, 'openGuards'), /\/api\/guards[\s\S]*guardsView\(/);
  assert.doesNotMatch(fnSrc(html, 'dash'), /guardsCard|guardsView/, 'dash() must not render guards');
  assert.doesNotMatch(html, /health-col|function guardsCard/);
});

test('serve.html: guardsView groups by moment, tints block red and inject blue, text via el only', () => {
  const html = serveHtml(), fn = fnSrc(html, 'guardsView');
  assert.match(html, /\/api\/guards/);
  assert.doesNotMatch(fn, /innerHTML/);
  assert.match(html, /MOMENTS\s*=\s*\[\s*'prompt-submit',\s*'before-tool',\s*'after-tool',\s*'pre-compact',\s*'subagent-start'\s*\]/);
  assert.match(fn, /No guards\./);
  const css = n => (html.match(new RegExp(`\\.chip-eff-${n}\\s*\\{([^}]*)\\}`)) || [])[1];
  assert.ok(css('block'), 'block chip rule'); assert.ok(css('inject'), 'inject chip rule'); assert.ok(css('other'), 'fallback chip rule');
  assert.match(css('block'), /var\(--danger/);
  assert.notEqual(css('block'), css('inject'));
  assert.match(html, /\.gbox-block\s*\{[^}]*border-left[^}]*var\(--danger/);
});

test('serve.html: Guards declaration is closed by default and wraps long lines', () => {
  const html = serveHtml(), fn = fnSrc(html, 'guardsView');
  assert.doesNotMatch(fn, /\.open\s*=\s*true|setAttribute\(\s*['"]open/);
  assert.match(fn, /'Declaration'/);
  assert.match(html, /\.gdecl\s*\{[^}]*white-space:\s*pre-wrap[^}]*overflow-wrap:\s*anywhere[^}]*min-width:\s*0/);
});

test('serve.html: Subagents is one compact row, switches keep their aria-labels', () => {
  const html = serveHtml(), fn = fnSrc(html, 'contextCard');
  assert.doesNotMatch(fn, /subHead|marginTop/);
  assert.match(fn, /aria-label', group === 'subagent' \? `subagent \$\{n\}`/);
  assert.match(fn, /group=subagent/);
  assert.match(fn, /'Subagents'/);
});

const openSrv = async bank => {
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: join(tmp(), 'trash') } });
  const [line] = await once(srv.stdout, 'data');
  return { srv, base: `http://127.0.0.1:${+String(line).match(/:(\d+)/)[1]}` };
};
const stateOf = async base => { const res = await fetch(base + '/api/state'); assert.equal(res.status, 200); return unpackState(await res.json()); };

test('serve: /api/state carries curate notice line', async () => {
  const bank = tmp(), bare = tmp();
  put(bank, '.cache/curate/bg-skip.json', JSON.stringify({ project: 'zz', reason: 'no-key', at: Date.now() }));
  const a = await openSrv(bank), b = await openSrv(bare);
  try {
    assert.match((await stateOf(a.base)).curate, /bg curate skipped: no-key/);
    assert.equal((await stateOf(b.base)).curate, '');
  } finally { a.srv.kill(); b.srv.kill(); }
});

test('serve: /api/state ahead counts unpushed commits, null without upstream', async () => {
  const lone = mkbank(), bank = mkbank(), remote = tmp();
  g(remote, 'init', '--bare', '-q');
  g(bank, 'remote', 'add', 'origin', remote);
  g(bank, 'push', '-q', '-u', 'origin', 'HEAD');
  const a = await openSrv(lone), b = await openSrv(bank);
  try {
    assert.equal((await stateOf(a.base)).ahead, null);
    assert.equal((await stateOf(b.base)).ahead, 0);
    g(bank, 'commit', '-q', '--allow-empty', '-m', 'x');
    assert.equal((await stateOf(b.base)).ahead, 1);
  } finally { a.srv.kill(); b.srv.kill(); }
});

test('serve.html: curate line and status chip unpushed count exist', () => {
  const html = readFileSync(new URL('./serve.html', import.meta.url), 'utf8');
  assert.match(html, /id="status-text"/);
  assert.match(html, /unpushed/);
  assert.match(html, /S\.curate/);
});

test('serve: delete refuses a log or stub in work/<p>/log/, allows other files and the archive', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  const lg = 'work/p/log/2026-11-14-1000-x.md', stub = 'work/p/log/2026-11-14-1000-stub-abcdefgh.md', old = 'work/p/log/archive/2026-11-01-0900-old.md';
  for (const p of [lg, stub, old, 'work/p/state.md']) put(bank, p, 'x\n');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const base = `http://127.0.0.1:${+String(line).match(/:(\d+)/)[1]}`;
    const del = p => fetch(`${base}/api/file?p=${encodeURIComponent(p)}`, { method: 'DELETE', headers: { 'x-bank': '1' } });
    for (const p of [lg, stub]) { assert.equal((await del(p)).status, 403, p); assert.ok(existsSync(join(bank, p)), p); }
    for (const p of [old, 'work/p/state.md']) assert.equal((await del(p)).status, 204, p);
  } finally { srv.kill(); }
});

test('serve.html: Kanban is a view-bar view (not in #kinds), shares /api/state state/flags model, and allows wrapped chips', () => {
  const html = serveHtml();
  const hdr = html.slice(html.indexOf('<header id=hdr>'), html.indexOf('</header>'));
  const tabs = html.slice(html.indexOf('id=kinds'), html.indexOf('</div>', html.indexOf('id=kinds')));
  assert.match(hdr, /<button[^>]*data-view="kanban"[^>]*>\s*Kanban\s*<\/button>/);
  assert.doesNotMatch(tabs, /data-val="kanban"/);
  assert.match(html, /KANBAN_STATES\s*=\s*\[\s*'triage',\s*'todo',\s*'ready',\s*'running',\s*'review',\s*'blocked',\s*'done'\s*\]/);
  const fn = fnSrc(html, 'kanbanView');
  assert.doesNotMatch(fn, /innerHTML/);
  assert.match(fn, /filterFiles\('kanban'\)/);
  assert.doesNotMatch(fn, /fetch\(|api\(['"]\/api\/(?!state)/);
  assert.match(fnSrc(html, 'hashFile'), /p === 'kanban'[\s\S]*kanbanView\(/);
  const chipCss = (html.match(/\.chip\s*\{([^}]*)\}/) || [])[1];
  assert.ok(chipCss, '.chip rule');
  assert.doesNotMatch(chipCss, /(?:^|[\s;])height:/);
  assert.match(chipCss, /min-height:\s*18px/);
  assert.match(chipCss, /max-width:\s*100%/);
  assert.match(chipCss, /overflow-wrap:\s*anywhere/);
  assert.match(html, /\.kcard-chips\s*\{[^}]*min-width:\s*0/);
  const narrowCss = html.slice(html.indexOf('@media (max-width: 800px)'), html.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(narrowCss, /#r:has\(>\s*\.kanban\)\s*\{[^}]*align-items:\s*flex-start/);
  assert.match(narrowCss, /\.kanban-board\s*\{[^}]*flex:\s*none/);
});

function createDom(html, base) {
  const byId = new Map(), attrs = (el, n, v) => v === undefined ? el._a.get(n) : el._a.set(n, String(v));
  const mk = (tag, id = '') => {
    const e = {
      tagName: tag.toUpperCase(), id, _a: new Map(), _ls: new Map(), children: [], style: {},
      value: '', checked: false, disabled: false, open: false, tabIndex: -1, scrollTop: 0,
      textContent: '', _cls: '', title: '', href: '',
      get className() { return this._cls; },
      set className(v) { this._cls = String(v || ''); this.classList._set(this._cls); },
      classList: {
        _s: new Set(),
        _set(c) { this._s = new Set(String(c).split(/\s+/).filter(Boolean)); },
        add(...xs) { xs.forEach(x => this._s.add(x)); e._cls = [...this._s].join(' '); },
        remove(...xs) { xs.forEach(x => this._s.delete(x)); e._cls = [...this._s].join(' '); },
        toggle(x, f) { const on = f === undefined ? !this._s.has(x) : !!f; on ? this._s.add(x) : this._s.delete(x); e._cls = [...this._s].join(' '); return on; },
        contains(x) { return this._s.has(x); },
      },
      setAttribute(n, v) { attrs(this, n, v); if (n === 'id') { this.id = String(v); byId.set(this.id, this); } },
      getAttribute(n) { return attrs(this, n) ?? null; },
      append(...xs) { for (const x of xs) if (x != null && x !== false) { if (typeof x === 'object') x._parent = this; this.children.push(typeof x === 'string' ? { nodeType: 3, textContent: x, children: [] } : x); } },
      replaceChildren(...xs) { this.children = []; this.append(...xs); },
      addEventListener(t, fn) { (this._ls.get(t) || this._ls.set(t, []).get(t)).push(fn); },
      dispatchEvent(ev) { for (const fn of this._ls.get(ev.type) || []) fn(ev); },
      click() { this.onclick?.({ stopPropagation() {} }); },
      remove() { const p = this._parent; if (p) { const i = p.children.indexOf(this); if (i >= 0) p.children.splice(i, 1); } },
      focus() {}, scrollIntoView() {},
      get firstChild() { return this.children[0] || null; },
      set innerHTML(v) { this._html = String(v); this.children = []; },
      get innerHTML() { return this._html || ''; },
      querySelectorAll(sel) {
        const matchOne = (x, part) => {
          if (!x.tagName) return false;
          if (part === 'button[role="tab"]') return x.tagName === 'BUTTON' && x.getAttribute('role') === 'tab';
          if (part === 'button[data-val]') return x.tagName === 'BUTTON' && x.getAttribute('data-val') !== null;
          if (part === 'button[data-view]') return x.tagName === 'BUTTON' && x.getAttribute('data-view') !== null;
          const attrM = part.match(/^([a-zA-Z0-9]+)\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
          if (attrM) return x.tagName.toLowerCase() === attrM[1].toLowerCase() && x.getAttribute(attrM[2]) === attrM[3];
          if (part.startsWith('.')) return x.classList?.contains(part.slice(1));
          return x.tagName.toLowerCase() === part.toLowerCase();
        };
        if (sel.startsWith(':scope > ')) {
          const parts = sel.slice(9).split(' > ');
          let cur = [this];
          for (const part of parts) cur = cur.flatMap(n => (n.children || []).filter(c => matchOne(c, part)));
          return cur;
        }
        const out = [];
        const walk = n => { for (const c of n.children || []) { if (matchOne(c, sel)) out.push(c); walk(c); } };
        walk(this); return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      textAll() { return (this.textContent || '') + (this.children || []).map(c => c.textAll ? c.textAll() : c.textContent || '').join(' '); },
    };
    if (id) byId.set(id, e);
    return e;
  };
  const bodyHtml = html.slice(0, html.indexOf('<script>'));
  for (const m of bodyHtml.matchAll(/<([a-zA-Z0-9]+)\b([^>]*\bid=(?:"([^"]+)"|([a-zA-Z0-9_-]+))[^>]*)>/g)) {
    const node = mk(m[1], m[3] || m[4]);
    const al = m[2].match(/\baria-label="([^"]*)"/);
    if (al) node.setAttribute('aria-label', al[1]);
  }
  const kinds = byId.get('kinds');
  for (const m of html.match(/<div id=kinds[\s\S]*?<\/div>/)[0].matchAll(/<button([^>]*)>([^<]*)<\/button>/g)) {
    const valM = m[1].match(/\bdata-val="([^"]*)"/);
    if (!valM) continue;
    const b = mk('button');
    b.setAttribute('data-val', valM[1]);
    const clsM = m[1].match(/\bclass=(?:"([^"]+)"|([a-zA-Z0-9_-]+))/);
    if (clsM) b.className = clsM[1] || clsM[2];
    b.textContent = m[2].trim();
    kinds.append(b);
  }
  const barFilters = byId.get('bar-filters');
  const bfM = bodyHtml.match(/<div id=bar-filters>[\s\S]*?<\/div>/);
  if (barFilters && bfM) {
    for (const m of bfM[0].matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)) {
      const lbl = mk('label');
      const fM = m[1].match(/\bfor=(?:"([^"]+)"|([a-zA-Z0-9_-]+))/);
      if (fM) lbl.setAttribute('for', fM[1] || fM[2]);
      lbl.textContent = m[2].replace(/<select[\s\S]*?<\/select>/g, '').replace(/<[^>]+>/g, '').trim();
      const target = fM && byId.get(fM[1] || fM[2]);
      if (target) lbl.append(target);
      barFilters.append(lbl);
    }
  }
  const barToggles = byId.get('bar-toggles');
  const btM = bodyHtml.match(/<div id=bar-toggles>[\s\S]*?<\/div>/);
  if (barToggles && btM) {
    for (const m of btM[0].matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)) {
      const lbl = mk('label');
      const clsM = m[1].match(/\bclass=(?:"([^"]+)"|([a-zA-Z0-9_-]+))/);
      if (clsM) lbl.className = clsM[1] || clsM[2];
      lbl.textContent = m[2].replace(/<[^>]+>/g, '').trim();
      const idM = m[2].match(/\bid=(?:"([^"]+)"|([a-zA-Z0-9_-]+))/);
      const target = idM && byId.get(idM[1] || idM[2]);
      if (target) lbl.append(target);
      barToggles.append(lbl);
    }
  }
  const views = byId.get('views');
  for (const m of html.match(/<nav[\s\S]*?<\/nav>/)[0].matchAll(/<button[^>]*data-view="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)) {
    const b = mk('button'); b.setAttribute('data-view', m[1]); b.textContent = m[2].replace(/<[^>]+>/g, '').trim(); views.append(b);
  }
  const themePop = byId.get('theme-pop');
  if (themePop) {
    const popM = html.match(/<div id="?theme-pop"?[\s\S]*?<\/div>/);
    if (popM) {
      for (const m of popM[0].matchAll(/<button[^>]*data-theme="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)) {
        const b = mk('button'); b.setAttribute('data-theme', m[1]); b.textContent = m[2].replace(/<[^>]+>/g, '').trim(); themePop.append(b);
      }
    }
  }
  const s = byId.get('s'); s.value = 'created';
  const pending = new Set(), requests = [];
  const track = p => {
    const w = Promise.resolve(p).finally(() => pending.delete(w));
    pending.add(w);
    return p;
  };
  const winLs = new Map(), docLs = new Map();
  const win = {
    onhashchange: null,
    addEventListener(t, fn) { (winLs.get(t) || winLs.set(t, []).get(t)).push(fn); },
    dispatchEvent(ev) { for (const fn of winLs.get(ev.type) || []) fn(ev); },
  };
  const storage = new Map(), location = { _h: '', get hash() { return this._h; }, set hash(v) { this._h = v.startsWith('#') || !v ? v : '#' + v; track(Promise.resolve().then(() => win.onhashchange?.())); } };
  const doc = {
    documentElement: { dataset: {} },
    body: mk('body'),
    getElementById: id => byId.get(id) || null, createElement: tag => mk(tag), activeElement: null, visibilityState: 'visible',
    addEventListener(t, fn) { (docLs.get(t) || docLs.set(t, []).get(t)).push(fn); },
    dispatchEvent(ev) { for (const fn of docLs.get(ev.type) || []) fn(ev); },
  };
  let nowOffset = 0;
  const FakeDate = class extends Date { static now() { return Date.now() + nowOffset; } };
  const ctx = {
    document: doc, window: win, location,
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
    fetch: (p, o) => {
      requests.push(p);
      return track(fetch(base + p, o).then(r => ({
        ok: r.ok, status: r.status, headers: r.headers,
        text: () => track(r.text()),
        json: () => track(r.json()),
      })));
    },
    Event: class { constructor(type) { this.type = type; } },
    confirm: () => true, alert: () => {}, prompt: () => null,
    encodeURIComponent, decodeURIComponent, encodeURI, URL, Map, Set, Array, Object, String, Number, Boolean, Date: FakeDate, JSON, Math, RegExp, Promise, Error,
  };
  const settled = async () => {
    for (let i = 0; i < 50; i++) {
      await new Promise(r => setImmediate(r));
      if (!pending.size) {
        await new Promise(r => setImmediate(r));
        if (!pending.size) return;
      }
      await Promise.allSettled([...pending]);
    }
    throw new Error(`pending async work did not settle (${pending.size} remaining)`);
  };
  return { ctx, byId, win, location, requests, settled, advanceMs: ms => { nowOffset += ms; } };
}

test('serve.html: Kanban tab renders explicit status lanes, flags, filters, excludes non-items, and avoids dashboard fetch on search keystrokes', async () => {
  const bank = tmp(), repo = mkrepo('repo', 'main'), wt = join(tmp(), 'wt-one');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat/wt-item');
  const common = g(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim();

  put(bank, 'work/p/backlog/README.md', '# Backlog README\n');
  put(bank, 'work/p/backlog/notes/extra.md', '---\ncreated: 2026-11-20\n---\n# Extra notes\n');
  put(bank, 'work/p/backlog/done/README.md', '# Done README\n');
  put(bank, 'work/p/backlog/done/undated.md', '# Undated\n');
  put(bank, 'work/p/backlog/open-item.md', '---\ncreated: 2026-11-20\nkind: feat\nstatus: blocked\nwaits-on: dep\n---\n# Open item\n- [ ] wait when dep (blocked: dep)\n');
  put(bank, 'work/p/backlog/wt-item.md', '---\ncreated: 2026-11-21\nkind: fix\nstatus: running\n---\n# WT item\n- [ ] step\n');
  put(bank, 'work/p/backlog/wt-item.claim', `feat/wt-item\ncheckout: ${common}\nlinked: 2026-11-21T00:00:00.000Z\n`);
  put(bank, 'work/p/backlog/rev-item.md', '---\ncreated: 2026-11-19\nkind: chore\nstatus: review\n---\n# Rev item\n- [ ] step\n');
  put(bank, 'work/p/backlog/rev-item.claim', `feat/rev-item\ncheckout: ${common}\nlinked: 2026-11-19T00:00:00.000Z\n`);
  put(bank, 'work/p/backlog/idle-item.md', '---\ncreated: 2026-11-18\nstatus: ready\n---\n# Idle item\n- [ ] step\n');
  put(bank, 'work/p/backlog/idle-item.claim', `feat/idle-item\ncheckout: ${common}\nlinked: 2026-11-18T00:00:00.000Z\n`);
  const nowD = new Date();
  const recentDone = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`;
  put(bank, `work/p/backlog/done/finished-${recentDone}.md`, '---\ncreated: 2026-10-01\nkind: feat\n---\n# Finished item\n');
  put(bank, 'work/q/backlog/other-proj.md', '---\ncreated: 2026-11-21\nstatus: todo\n---\n# Other proj\n- [ ] do\n');
  put(bank, 'work/q/backlog/legacy.md', '---\ncreated: 2026-11-21\nkind: chore\n---\n# Legacy\n');
  put(bank, '.cache/backlog-sync.json', JSON.stringify({
    'p/rev-item': { pr: 42, prState: 'OPEN', ghOk: true, at: new Date().toISOString() },
    'p/idle-item': { pr: null, prState: null, ghOk: false, at: new Date(Date.now() - 3 * 3600 * 1000).toISOString() },
  }));

  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    const r = dom.byId.get('r'), t = dom.byId.get('t');
    assert.ok(r.querySelector('.dash'), 'initial dashboard rendered');

    // Non-item backlog markdown must not get state or open/done chip in /api/state or tree
    const state = unpackState(await (await fetch(base + '/api/state')).json());
    for (const nonItem of ['work/p/backlog/README.md', 'work/p/backlog/notes/extra.md', 'work/p/backlog/done/README.md', 'work/p/backlog/done/undated.md']) {
      const f = state.files.find(x => x.p === nonItem);
      assert.equal(f.state, undefined, `${nonItem} has no state`);
      const row = t.querySelectorAll('.f').find(x => x.title === nonItem);
      assert.ok(row, `${nonItem} in tree`);
      assert.equal(row.querySelector('.chip-open'), null, `${nonItem} has no open chip`);
      assert.equal(row.querySelector('.chip-done'), null, `${nonItem} has no done chip`);
    }

    // Typing in search, toggling filters, or changing sort on dashboard must not refetch /api/check or /api/context
    dom.requests.length = 0;
    const q = dom.byId.get('q'), s = dom.byId.get('s'), hd = dom.byId.get('hd'), uc = dom.byId.get('uc'), pj = dom.byId.get('pj');
    q.value = 'o'; q.oninput();
    q.value = 'op'; q.oninput();
    s.value = 'modified'; s.onchange();
    hd.checked = true; hd.oninput();
    uc.checked = true; uc.oninput();
    await dom.settled();
    assert.deepEqual(dom.requests, [], 'no dashboard API requests on search/sort/toggles');
    q.value = ''; s.value = 'created'; hd.checked = false; uc.checked = false; q.oninput(); s.onchange(); hd.oninput(); uc.oninput();

    // Changing project on dashboard refreshes dashboard cards
    pj.value = 'p'; pj.oninput();
    await dom.settled();
    assert.ok(dom.requests.includes('/api/check') && dom.requests.includes('/api/context'), 'project filter refreshes dashboard');
    pj.value = ''; pj.oninput();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    assert.equal(dom.location.hash, '#kanban');
    const cols = r.querySelectorAll('.kanban-col');
    assert.deepEqual(cols.map(c => c.getAttribute('data-state')), ['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'done']);

    const colCards = st => cols.find(c => c.getAttribute('data-state') === st).querySelectorAll('.kcard');
    assert.deepEqual(colCards('triage').map(c => c.title), ['work/q/backlog/legacy.md']);
    assert.deepEqual(colCards('todo').map(c => c.title), ['work/q/backlog/other-proj.md']);
    assert.deepEqual(colCards('running').map(c => c.title), ['work/p/backlog/wt-item.md']);
    assert.deepEqual(colCards('review').map(c => c.title), ['work/p/backlog/rev-item.md']);
    assert.deepEqual(colCards('ready').map(c => c.title), ['work/p/backlog/idle-item.md']);
    assert.deepEqual(colCards('done').map(c => c.title), [`work/p/backlog/done/finished-${recentDone}.md`]);
    for (const bad of ['README', 'extra', 'Undated']) assert.ok(!r.textAll().includes(bad), `non-item ${bad} excluded from kanban`);

    const openCard = colCards('blocked').find(c => c.title.endsWith('open-item.md'));
    assert.equal(openCard.getAttribute('aria-label'), null, 'card omits aria-label so details stay exposed');
    const openText = openCard.textAll();
    assert.match(openText, /waits-on: dep/);
    assert.match(colCards('review')[0].textAll(), /PR 42/);
    assert.match(colCards('ready')[0].textAll(), /worktree missing/);
    assert.match(colCards('ready')[0].textAll(), /gh as of/);

    pj.value = 'p'; pj.oninput();
    assert.deepEqual(r.querySelectorAll('.kanban-col')[5].querySelectorAll('.kcard').map(c => c.title), ['work/p/backlog/open-item.md']);

    q.value = 'rev-item'; q.oninput();
    assert.equal(r.querySelectorAll('.kcard').length, 1);
    assert.equal(r.querySelectorAll('.kcard')[0].title, 'work/p/backlog/rev-item.md');
    q.value = ''; q.oninput();

    // #uc filters tree and kanban identically
    uc.checked = true; uc.oninput();
    assert.equal(t.querySelectorAll('.f').length, 0, 'tree empty when uc is checked on backlog items');
    assert.equal(r.querySelectorAll('.kcard').length, 0, 'kanban empty when uc is checked');
    uc.checked = false; uc.oninput();
    assert.equal(r.querySelectorAll('.kcard').length, 5, 'kanban restored when uc unchecked');

    // Navigate into an item doc and back to kanban
    r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/open-item.md').click();
    await dom.settled();
    assert.equal(dom.location.hash, '#work/p/backlog/open-item.md');
    assert.ok(r.querySelector('.doc'), 'item doc rendered');
    const cls = r.querySelector('.doc-bar').children.find(b => b.textContent === '✕');
    assert.equal(cls.title, 'Back to kanban');
    cls.click();
    await dom.settled();
    assert.equal(dom.location.hash, '#kanban');
    assert.equal(r.querySelectorAll('.kanban-col').length, 7);

    // Home returns to dashboard and resets tab
    dom.ctx.home();
    await dom.settled();
    assert.equal(dom.location.hash, '');
    assert.ok(r.querySelector('.dash'), 'dashboard rendered');
    assert.equal(dom.byId.get('k').value, '');
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});

test('serve.html: layout shell has 5 data-view buttons, status chip with doCommit, no refreshBtn, no kanban in #kinds, and panel state helpers', () => {
  const html = serveHtml();
  const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
  for (const v of ['dash', 'files', 'kanban', 'guards', 'trash']) {
    assert.match(nav, new RegExp(`data-view="${v}"`), `nav has data-view=${v}`);
  }
  assert.doesNotMatch(html, /id=refreshBtn/);
  assert.doesNotMatch(html, /id=cnt\b/);
  assert.match(html, /visibilitychange/);
  assert.match(html, /id="status-chip"/);
  assert.match(html, /id="status-commit"/);
  assert.match(html, /\$\('status-commit'\)\)\s*\$\('status-commit'\)\.onclick\s*=\s*doCommit/);
  const kinds = html.slice(html.indexOf('id=kinds'), html.indexOf('</div>', html.indexOf('id=kinds')));
  assert.doesNotMatch(kinds, /data-val="kanban"/);
  for (const k of ['', 'rules', 'knowledge', 'work', 'docs', 'skills']) {
    assert.match(kinds, new RegExp(`data-val="${k}"`), `missing kind chip ${k || 'all'}`);
  }
  assert.match(html, /function savePanelState\s*\(/);
  assert.match(html, /function restorePanelState\s*\(/);
  assert.match(html, /function setSide\s*\(/);
  assert.match(html, /function trashView\s*\(/);
  assert.doesNotMatch(fnSrc(html, 'draw'), /group\('Deleted'/);
});

test('serve.html: restoreFilters resets stale kanban kind in localStorage to empty', async () => {
  const bank = tmp();
  put(bank, 'knowledge/p/note.md', '# Note\n');
  put(bank, 'work/p/backlog/item.md', '---\ncreated: 2026-11-20\nstatus: todo\n---\n# Item\n');
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const st = await stateOf(base);
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    dom.ctx.localStorage.setItem('bank-ui-filters:' + st.bank, JSON.stringify({ q: 'Note', k: 'kanban', pj: '', s: 'modified', hd: true, uc: false }));
    runInNewContext(script, dom.ctx);
    await dom.settled();

    assert.equal(dom.byId.get('k').value, '');
    assert.equal(dom.byId.get('q').value, 'Note');
    assert.equal(dom.byId.get('s').value, 'modified');
    assert.equal(dom.byId.get('hd').checked, true);
    const allChip = dom.byId.get('kinds').querySelectorAll('button[data-val]').find(b => b.getAttribute('data-val') === '');
    assert.ok(allChip.classList.contains('on'), 'All chip active');
    assert.equal(allChip.getAttribute('aria-pressed'), 'true');
    assert.equal(dom.byId.get('kinds').querySelectorAll('button[data-val]').find(b => b.getAttribute('data-val') === 'kanban'), undefined);
    assert.ok(dom.byId.get('t').querySelectorAll('.f').some(f => f.title === 'knowledge/p/note.md'));
    assert.equal(JSON.parse(dom.ctx.localStorage.getItem('bank-ui-filters:' + st.bank)).k, '');
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});

test('serve.html: status-commit disables when clean or in-flight and status chip mirrors commitMsg', async () => {
  const bank = mkbank();
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    const chip = dom.byId.get('status-chip'), txt = dom.byId.get('status-text'), btn = dom.byId.get('status-commit');
    assert.equal(btn.disabled, true, 'disabled when clean');
    assert.match(txt.textContent, /^0 uncommitted/);
    assert.equal(chip.classList.contains('dirty'), false);
    assert.equal(chip.classList.contains('ok'), false);
    assert.equal(chip.classList.contains('err'), false);

    dom.requests.length = 0;
    btn.click();
    await dom.settled();
    assert.ok(!dom.requests.includes('/api/commit'), 'click when clean does not call /api/commit');

    put(bank, 'knowledge/p/new.md', '# New\n');
    dom.advanceMs(2500);
    dom.win.dispatchEvent(new dom.ctx.Event('focus'));
    await dom.settled();
    assert.equal(btn.disabled, false, 'enabled when dirty');
    assert.match(txt.textContent, /^1 uncommitted/);
    assert.equal(chip.classList.contains('dirty'), true);

    dom.requests.length = 0;
    btn.click();
    assert.equal(btn.disabled, true, 'disabled while commit is in-flight');
    assert.equal(btn.textContent, 'Committing...');
    await dom.settled();

    assert.ok(dom.requests.includes('/api/commit'));
    assert.equal(btn.textContent, 'Commit');
    assert.equal(btn.disabled, true, 'disabled again once clean');
    assert.equal(chip.classList.contains('ok'), true);
    assert.equal(chip.classList.contains('err'), false);
    assert.match(txt.textContent, /^Committed\. · 0 uncommitted/);
    assert.equal(chip.title, 'Committed.');
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});

test('serve.html: left panel auto-collapses on kanban/trash without persisting toggle and keeps state on same-view reload', async () => {
  const bank = tmp();
  put(bank, 'knowledge/p/note.md', '# Note\n');
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const st = await stateOf(base);
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    const side = dom.byId.get('l'), tog = dom.byId.get('tog');
    assert.equal(side.classList.contains('collapsed'), false, 'expanded on dash');

    dom.location.hash = '#kanban';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), true, 'auto-collapsed on kanban');

    tog.click();
    assert.equal(side.classList.contains('collapsed'), false, 'temporarily expanded on kanban');
    dom.advanceMs(2500);
    dom.win.dispatchEvent(new dom.ctx.Event('focus'));
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), false, 'same-view reload preserves temporary toggle');

    tog.click();
    assert.equal(side.classList.contains('collapsed'), true);
    dom.location.hash = '';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), false, 'dash stays expanded; kanban toggle not persisted');

    dom.location.hash = '#files';
    await dom.settled();
    tog.click();
    assert.equal(side.classList.contains('collapsed'), true, 'collapsed on files');
    assert.equal(JSON.parse(dom.ctx.localStorage.getItem('bank-ui-panel:' + st.bank)).collapsed, true);

    dom.location.hash = '#trash';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), true, 'auto-collapsed on trash');
    tog.click();
    assert.equal(side.classList.contains('collapsed'), false, 'temporarily expanded on trash');

    dom.location.hash = '#files';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), true, 'files keeps persisted collapsed state');
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});

test('serve.html: kanban delete redirects back to #kanban and focus reload is throttled', async () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/del-item.md', '---\ncreated: 2026-11-20\nstatus: todo\n---\n# Del item\n');
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    const r = dom.byId.get('r');
    dom.location.hash = '#kanban';
    await dom.settled();
    r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/del-item.md').click();
    await dom.settled();
    assert.equal(dom.location.hash, '#work/p/backlog/del-item.md');

    const delBtn = r.querySelector('.doc-bar').children.find(b => b.textContent === 'Delete');
    delBtn.click();
    await dom.settled();
    assert.equal(dom.location.hash, '#kanban', 'delete from kanban item redirects to #kanban');
    assert.equal(r.querySelectorAll('.kcard').length, 0);

    dom.requests.length = 0;
    dom.ctx.document.visibilityState = 'hidden';
    dom.ctx.document.dispatchEvent(new dom.ctx.Event('visibilitychange'));
    await dom.settled();
    assert.deepEqual(dom.requests, [], 'no reload when document is hidden');

    dom.ctx.document.visibilityState = 'visible';
    dom.ctx.document.dispatchEvent(new dom.ctx.Event('visibilitychange'));
    dom.win.dispatchEvent(new dom.ctx.Event('focus'));
    await dom.settled();
    assert.equal(dom.requests.filter(p => p === '/api/state').length, 0, 'unchanged focus does not reload');
    put(bank, 'knowledge/p/changed.md', 'changed\n');
    dom.requests.length = 0;
    dom.win.dispatchEvent(new dom.ctx.Event('focus'));
    await dom.settled();
    assert.equal(dom.requests.filter(p => p === '/api/state').length, 1, 'changed bank reloads on focus');
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});

const openSrvEnv = async (bank, extraEnv = {}) => {
  const env = { ...process.env, MEMORY_BANK: bank, ...extraEnv };
  if (!('BANK_TRASH' in extraEnv)) delete env.BANK_TRASH;
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env });
  const [line] = await once(srv.stdout, 'data');
  return { srv, base: `http://127.0.0.1:${+String(line).match(/:(\d+)/)[1]}` };
};

test('serve: default per-bank trash dir under .cache/ui-trash and restore works', async () => {
  const bank = tmp(), home = tmp();
  put(bank, 'knowledge/p/note.md', 'note body\n');
  const { srv, base } = await openSrvEnv(bank, { HOME: home });
  try {
    const del = await fetch(`${base}/api/file?p=knowledge/p/note.md`, { method: 'DELETE', headers: { 'x-bank': '1' } });
    assert.equal(del.status, 204);
    assert.ok(!existsSync(join(bank, 'knowledge/p/note.md')));

    const st = await stateOf(base);
    assert.equal(st.trash.length, 1);
    assert.equal(st.trash[0].p, 'knowledge/p/note.md');
    const id = st.trash[0].id;
    assert.ok(existsSync(join(bank, '.cache', 'ui-trash', id, 'knowledge/p/note.md')), 'trash entry lands under <bank>/.cache/ui-trash');
    assert.ok(existsSync(join(bank, '.cache', '.gitignore')), 'per-bank trash ensures .cache/.gitignore exists');
    assert.ok(!existsSync(join(home, '.cache', 'bank-ui-trash')), 'legacy homedir trash not created');

    const res = await fetch(`${base}/api/restore?id=${id}&p=knowledge/p/note.md`, { method: 'POST', headers: { 'x-bank': '1' } });
    assert.equal(res.status, 204);
    assert.ok(existsSync(join(bank, 'knowledge/p/note.md')));
    assert.equal((await stateOf(base)).trash.length, 0);
  } finally { srv.kill(); }
});

test('serve: migrates legacy shared ~/.cache/bank-ui-trash entries lazily without deleting legacy dir', async () => {
  const bank = tmp(), home = tmp();
  const legacyDir = join(home, '.cache', 'bank-ui-trash');
  const id = String(Date.now() - 1000);
  put(legacyDir, `${id}/knowledge/global/old.md`, 'legacy note\n');
  const { srv, base } = await openSrvEnv(bank, { HOME: home });
  try {
    const st = await stateOf(base);
    assert.deepEqual(st.trash, [{ id, p: 'knowledge/global/old.md' }]);
    assert.ok(existsSync(join(bank, '.cache', 'ui-trash', id, 'knowledge/global/old.md')));
    assert.ok(existsSync(join(bank, '.cache', '.gitignore')), 'migrated per-bank trash ensures .cache/.gitignore exists');
    assert.ok(existsSync(legacyDir), 'legacy dir itself is preserved');
    assert.ok(!existsSync(join(legacyDir, id)), 'migrated entry moved out of legacy dir');

    const res = await fetch(`${base}/api/restore?id=${id}&p=knowledge/global/old.md`, { method: 'POST', headers: { 'x-bank': '1' } });
    assert.equal(res.status, 204);
    assert.equal(readFileSync(join(bank, 'knowledge/global/old.md'), 'utf8'), 'legacy note\n');
  } finally { srv.kill(); }
});

test('serve: auto-purges expired trash entries on /api/state and honours BANK_TRASH_MAX_AGE_DAYS', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  const day = 864e5;
  const oldId = String(Date.now() - 31 * day);
  const youngId = String(Date.now() - 2 * day);
  put(trash, `${oldId}/knowledge/p/old.md`, 'old\n');
  put(trash, `${youngId}/knowledge/p/young.md`, 'young\n');

  const a = await openSrvEnv(bank, { BANK_TRASH: trash });
  try {
    const st = await stateOf(a.base);
    assert.equal(st.trashMaxAgeDays, 30);
    assert.deepEqual(st.trash.map(x => x.id), [youngId]);
    assert.ok(!existsSync(join(trash, oldId)), 'expired entry removed from disk');
    assert.ok(existsSync(join(trash, youngId)), 'young entry kept on disk');
  } finally { a.srv.kill(); }

  const bank2 = tmp(), trash2 = join(tmp(), 'trash2');
  const sixDays = String(Date.now() - 6 * day);
  const twoDays = String(Date.now() - 2 * day);
  put(trash2, `${sixDays}/rules/p/r1.md`, 'r1\n');
  put(trash2, `${twoDays}/rules/p/r2.md`, 'r2\n');
  const b = await openSrvEnv(bank2, { BANK_TRASH: trash2, BANK_TRASH_MAX_AGE_DAYS: '5' });
  try {
    const st = await stateOf(b.base);
    assert.equal(st.trashMaxAgeDays, 5);
    assert.deepEqual(st.trash.map(x => x.id), [twoDays]);
    assert.ok(!existsSync(join(trash2, sixDays)));
    assert.ok(existsSync(join(trash2, twoDays)));
  } finally { b.srv.kill(); }
});

test('serve: POST /api/purge purges by kind, validates kind and x-bank header', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  const now = Date.now();
  const id1 = String(now - 1000), id2 = String(now - 2000), id3 = String(now - 3000);
  put(trash, `${id1}/knowledge/p/a.md`, 'a\n');
  put(trash, `${id2}/knowledge/p/b.md`, 'b\n');
  put(trash, `${id3}/rules/p/r.md`, 'r\n');
  const { srv, base } = await openSrvEnv(bank, { BANK_TRASH: trash });
  try {
    assert.equal((await fetch(`${base}/api/purge?kind=knowledge`, { method: 'POST' })).status, 403);
    assert.equal((await fetch(`${base}/api/purge?kind=bogus`, { method: 'POST', headers: { 'x-bank': '1' } })).status, 400);
    assert.equal((await fetch(`${base}/api/purge`, { method: 'POST', headers: { 'x-bank': '1' } })).status, 400);

    const res = await fetch(`${base}/api/purge?kind=knowledge`, { method: 'POST', headers: { 'x-bank': '1' } });
    assert.equal(res.status, 204);

    const st = await stateOf(base);
    assert.deepEqual(st.trash, [{ id: id3, p: 'rules/p/r.md' }]);
    assert.ok(!existsSync(join(trash, id1)));
    assert.ok(!existsSync(join(trash, id2)));
    assert.ok(existsSync(join(trash, id3, 'rules/p/r.md')));
  } finally { srv.kill(); }
});
test('serve.html: doc view renders folded Referenced-by card below body with grouped limits, show-all, stub hiding, and empty fallback', async () => {
  const bank = tmp();
  put(bank, 'knowledge/p/target.md', '# Target\nBody paragraph\n');
  put(bank, 'knowledge/p/lonely.md', '# Lonely\nNo refs here\n');
  put(bank, 'rules/global/r1.md', 'refs p/target\n');
  put(bank, 'rules/p/r2.md', 'refs p/target\n');
  for (let i = 1; i <= 12; i++) put(bank, `knowledge/p/k${String(i).padStart(2, '0')}.md`, 'refs p/target\n');
  put(bank, 'skills/global/s1/SKILL.md', '---\nname: s1\ndescription: d\n---\nrefs p/target\n');
  put(bank, 'docs/p/d1.md', 'refs p/target\n');
  put(bank, 'work/p/log/2026-11-01-0900-l1.md', 'refs p/target\n');
  put(bank, 'work/p/log/archive/2026-11-02-0900-l2.md', 'refs p/target\n');
  put(bank, 'work/p/log/2026-11-03-0900-stub-aaaaaaaa.md', 'refs p/target\n');
  put(bank, 'work/p/log/archive/2026-11-04-0900-stub-bbbbbbbb.md', 'refs p/target\n');
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    dom.location.hash = '#knowledge/p/target.md';
    await dom.settled();

    const r = dom.byId.get('r');
    const doc = r.querySelector('.doc');
    assert.ok(doc, 'doc rendered');
    const bodyIdx = doc.children.findIndex(c => c.classList?.contains('doc-body'));
    const refsIdx = doc.children.findIndex(c => c.classList?.contains('refs'));
    assert.ok(bodyIdx >= 0 && refsIdx > bodyIdx, 'refs card sits below doc-body');

    const refs = doc.children[refsIdx];
    assert.equal(refs.tagName, 'DETAILS');
    assert.equal(refs.open, false, 'refs card collapsed by default');
    const sum = refs.querySelector('summary');
    assert.match(sum.textAll(), /Referenced by 20 files/);
    const chipTexts = sum.querySelectorAll('.chip').map(c => c.textAll().trim());
    assert.ok(chipTexts.some(t => /rules\s+2/.test(t)), 'rules count chip');
    assert.ok(chipTexts.some(t => /knowledge\s+12/.test(t)), 'knowledge count chip');
    assert.ok(chipTexts.some(t => /skills\s+1/.test(t)), 'skills count chip');
    assert.ok(chipTexts.some(t => /docs\s+1/.test(t)), 'docs count chip');
    assert.ok(chipTexts.some(t => /work logs\s+4/.test(t)), 'work logs count chip');

    const grps = refs.querySelectorAll('.grp');
    const kGrp = grps.find(g => /knowledge \(12\)/.test(g.textAll()));
    assert.ok(kGrp, 'knowledge group rendered');
    assert.equal(kGrp.querySelectorAll('a').length, 10, 'at most 10 links rendered initially');
    const showAllBtn = kGrp.querySelectorAll('button').find(b => /show all 12/i.test(b.textContent));
    assert.ok(showAllBtn, 'show all 12 button present');
    showAllBtn.click();
    assert.equal(kGrp.querySelectorAll('a').length, 12, 'show all reveals remaining links');

    const wGrp = grps.find(g => /work logs \(4\)/.test(g.textAll()));
    assert.ok(wGrp, 'work logs group rendered');
    assert.equal(wGrp.querySelectorAll('a').length, 2, 'only non-stub logs shown initially');
    assert.match(wGrp.textAll(), /\+ 2 stub logs \(hidden\)/);
    const stubBtn = wGrp.querySelectorAll('button').find(b => /^show$/i.test(b.textContent.trim()));
    assert.ok(stubBtn, 'stub show button present');
    stubBtn.click();
    assert.equal(wGrp.querySelectorAll('a').length, 4, 'show reveals stub logs');

    dom.location.hash = '#knowledge/p/lonely.md';
    await dom.settled();
    const lonelyDoc = r.querySelector('.doc');
    const lBodyIdx = lonelyDoc.children.findIndex(c => c.classList?.contains('doc-body'));
    const lRefsIdx = lonelyDoc.children.findIndex(c => c.classList?.contains('doc-refs'));
    assert.ok(lBodyIdx >= 0 && lRefsIdx > lBodyIdx, 'empty-refs line sits below doc-body');
    assert.equal(lonelyDoc.querySelector('.refs'), null);
    assert.match(lonelyDoc.children[lRefsIdx].textAll(), /Referenced by: none/);
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});
test('serve.html: kanban rails default, X collapses, rail click expands, choices persist per bank in localStorage, blocked reason, parent grouping/filter, done 14d window + showall, conditional chips', async () => {
  const bank = tmp();
  const fmtDate = ms => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const recentDoneDate = fmtDate(Date.now() - 3 * 86400000);
  const oldDoneDate = fmtDate(Date.now() - 30 * 86400000);

  put(bank, 'work/p/backlog/triage-a.md', '---\ncreated: 2026-11-20\nstatus: triage\n---\n# Triage A\n');
  put(bank, 'work/p/backlog/todo-p1.md', '---\ncreated: 2026-11-20\nstatus: todo\nassignee: claude\n---\n# Todo P1\nParent: alpha\n');
  put(bank, 'work/p/backlog/ready-p1.md', '---\ncreated: 2026-11-20\nstatus: ready\n---\n# Ready P1\nParent: alpha\n');
  put(bank, 'work/p/backlog/ready-free.md', '---\ncreated: 2026-11-19\nstatus: ready\n---\n# Ready Free\n');
  put(bank, 'work/p/backlog/run-b.md', '---\ncreated: 2026-11-20\nstatus: running\n---\n# Run B\nParent: beta\n');
  put(bank, 'work/p/backlog/blk-1.md', '---\ncreated: 2026-11-20\nstatus: blocked\nwaits-on: dep\n---\n# Blk 1\nParent: alpha\nTodo:\n- [ ] normal step\n- [ ] ship it (blocked: user approval)\n- [ ] second (blocked: ignored)\n');
  put(bank, 'work/p/backlog/ready-stale.md', '---\ncreated: 2026-11-18\nstatus: ready\n---\n# Ready Stale\nTodo:\n- [ ] old (blocked: should not show on non-blocked card)\n');
  put(bank, `work/p/backlog/done/recent-one-${recentDoneDate}.md`, '---\ncreated: 2026-11-01\n---\n# Recent One\nParent: alpha\n');
  put(bank, `work/p/backlog/done/old-one-${oldDoneDate}.md`, '---\ncreated: 2026-10-01\n---\n# Old One\n');
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const st = await stateOf(base);
    const byP = Object.fromEntries(st.files.map(f => [f.p, f]));
    assert.equal(byP['work/p/backlog/todo-p1.md'].parent, 'alpha');
    assert.equal(byP['work/p/backlog/ready-free.md'].parent, '');
    assert.equal(byP['work/p/backlog/blk-1.md'].blockedReason, 'user approval');
    assert.equal(byP['work/p/backlog/done/recent-one-' + recentDoneDate + '.md'].doneDate, recentDoneDate);
    assert.equal(byP['work/p/backlog/done/old-one-' + oldDoneDate + '.md'].doneDate, oldDoneDate);
    
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    const r = dom.byId.get('r');
    const colOf = s => r.querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === s);

    // 1. Default rails: triage, done, and empty review are rails; non-empty todo/ready/running/blocked are expanded
    assert.equal(colOf('triage').classList.contains('rail'), true, 'triage defaults to rail');
    assert.equal(colOf('done').classList.contains('rail'), true, 'done defaults to rail');
    assert.equal(colOf('review').classList.contains('rail'), true, 'empty review defaults to rail');
    for (const s of ['todo', 'ready', 'running', 'blocked']) {
      assert.equal(colOf(s).classList.contains('rail'), false, `${s} defaults expanded`);
    }

    // 2. X button collapses a column to rail, clicking rail expands it, choices persist in localStorage
    colOf('todo').querySelector('.x').click();
    assert.equal(colOf('todo').classList.contains('rail'), true, 'X collapses todo to rail');
    colOf('triage').click();
    assert.equal(colOf('triage').classList.contains('rail'), false, 'clicking rail expands triage');
    const saved = JSON.parse(dom.ctx.localStorage.getItem('bank-ui-kanban:' + st.bank));
    assert.equal(saved.cols.todo, true);
    assert.equal(saved.cols.triage, false);

    // Reload into a fresh DOM with the same localStorage
    const dom2 = createDom(html, base);
    dom2.ctx.localStorage.setItem('bank-ui-kanban:' + st.bank, JSON.stringify(saved));
    runInNewContext(script, dom2.ctx);
    await dom2.settled();
    dom2.location.hash = '#kanban';
    await dom2.settled();
    const colOf2 = s => dom2.byId.get('r').querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === s);
    assert.equal(colOf2('todo').classList.contains('rail'), true, 'persisted collapsed todo');
    assert.equal(colOf2('triage').classList.contains('rail'), false, 'persisted expanded triage');
    await dom2.settled();

    // 3. Done column shows last 14 days only + showall reveals older done items
    const doneCardsInitial = colOf('done').querySelectorAll('.kcard').map(c => c.title);
    assert.deepEqual(doneCardsInitial, [`work/p/backlog/done/recent-one-${recentDoneDate}.md`]);
    const showAllBtn = colOf('done').querySelector('.showall');
    assert.ok(showAllBtn, 'showall button present when older done items exist');
    showAllBtn.click();
    const doneCardsAll = colOf('done').querySelectorAll('.kcard').map(c => c.title);
    assert.equal(doneCardsAll.length, 2);
    assert.ok(doneCardsAll.includes(`work/p/backlog/done/old-one-${oldDoneDate}.md`));

    // 4. Blocked card shows first (blocked:) Todo reason; non-blocked card does not
    const blkCard = colOf('blocked').querySelectorAll('.kcard')[0];
    assert.match(blkCard.querySelector('.why').textContent, /user approval/);
    const staleCard = colOf('ready').querySelectorAll('.kcard').find(c => c.title.endsWith('ready-stale.md'));
    assert.equal(staleCard.querySelector('.why'), null, 'non-blocked card omits .why');

    // 5. Assignee / waits-on chips only on items that have them
    const todoCard = colOf('todo').querySelectorAll('.kcard')[0];
    assert.ok(todoCard.querySelector('.chip-assignee'), 'todo card has assignee chip');
    assert.equal(todoCard.querySelector('.chip-waits-on'), null, 'todo card omits waits-on chip');
    assert.ok(blkCard.querySelector('.chip-waits-on'), 'blk card has waits-on chip');
    assert.equal(blkCard.querySelector('.chip-assignee'), null, 'blk card omits assignee chip');
    assert.equal(staleCard.querySelector('.chip-assignee'), null, 'stale card omits assignee chip');
    assert.equal(staleCard.querySelector('.chip-waits-on'), null, 'stale card omits waits-on chip');

    // 6. Parent grouping (default = parent) & parent filter
    const readyGroups = colOf('ready').querySelectorAll('.group-label').map(g => g.textContent);
    assert.equal(readyGroups.length, 2);
    assert.match(readyGroups[0], /alpha \(1\)/);
    assert.match(readyGroups[1], /no parent \(2\)/);

    const grpSel = r.querySelector('.kb-grp');
    assert.equal(grpSel.value, 'parent');
    grpSel.value = 'none'; grpSel.onchange();
    assert.equal(colOf('ready').querySelectorAll('.group-label').length, 0, 'no group labels when grouping is none');

    const parSel = r.querySelector('.kb-par');
    const parOpts = parSel.querySelectorAll('option').map(o => o.value);
    assert.deepEqual(parOpts, ['', 'alpha', 'beta']);
    parSel.value = 'alpha'; parSel.onchange();
    const visibleTitles = r.querySelectorAll('.kcard').map(c => c.title);
    assert.ok(visibleTitles.every(t => t.includes('p1') || t.includes('blk-1') || t.includes('recent-one')));
    assert.equal(visibleTitles.some(t => t.includes('run-b')), false);
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});
test('serve.html: trash view shows age/purge countdown, max age meta line, and Purge-now button per kind', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  put(bank, 'knowledge/p/k.md', 'k\n');
  put(bank, 'rules/p/r.md', 'r\n');
  const { srv, base } = await openSrvEnv(bank, { BANK_TRASH: trash, BANK_TRASH_MAX_AGE_DAYS: '30' });
  let dom;
  try {
    await fetch(`${base}/api/file?p=knowledge/p/k.md`, { method: 'DELETE', headers: { 'x-bank': '1' } });
    await fetch(`${base}/api/file?p=rules/p/r.md`, { method: 'DELETE', headers: { 'x-bank': '1' } });

    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    dom.advanceMs(3 * 864e5);
    dom.location.hash = '#trash';
    await dom.settled();

    const r = dom.byId.get('r');
    assert.match(r.textAll(), /Files purge automatically 30 days after delete \(trash\.max_age_days\)\. Restore puts the file back at its path\./);

    const ages = r.querySelectorAll('.age').map(a => a.textContent);
    assert.equal(ages.length, 2);
    for (const txt of ages) assert.match(txt, /^deleted 3d ago · purges in 2[67]d$/);

    const grps = r.querySelectorAll('.trash-grp');
    assert.equal(grps.length, 2);
    const kGrp = grps.find(g => g.querySelector('.h').textAll().includes('knowledge'));
    const purgeBtn = kGrp.querySelector('.h').querySelectorAll('button').find(b => /Purge 1 now/.test(b.textContent));
    assert.ok(purgeBtn, 'Purge N now button in kind header');

    dom.requests.length = 0;
    purgeBtn.click();
    await dom.settled();
    assert.ok(dom.requests.includes('/api/purge?kind=knowledge'), 'Purge click POSTs /api/purge?kind=knowledge');
    assert.equal(r.querySelectorAll('.trash-grp').length, 1, 'purged kind removed after reload');
    assert.ok(r.querySelector('.trash-grp').textAll().includes('rules/p/r.md'), 'other kind intact');
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});
test('serve.html: theme picker defaults to indigo, switches and persists via localStorage, and toggles popover on button and outside click', async () => {
  const bank = tmp();
  put(bank, 'knowledge/p/note.md', '# Note\n');
  const { srv, base } = await openSrv(bank);
  let dom, dom2;
  try {
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    const docEl = dom.ctx.document.documentElement;
    assert.equal(docEl.dataset.theme, 'indigo', 'default theme is indigo when nothing is stored');

    const btn = dom.byId.get('theme-btn'), pop = dom.byId.get('theme-pop');
    assert.ok(btn, 'theme-btn exists');
    assert.ok(pop, 'theme-pop exists');
    const entries = pop.querySelectorAll('button');
    assert.deepEqual(entries.map(b => b.getAttribute('data-theme')), ['indigo', 'light', 'dark', 'terminal']);
    assert.equal(entries.find(b => b.getAttribute('data-theme') === 'indigo').classList.contains('on'), true);

    assert.equal(pop.classList.contains('open'), false);
    btn.click();
    assert.equal(pop.classList.contains('open'), true, 'theme button opens popover');
    btn.click();
    assert.equal(pop.classList.contains('open'), false, 'theme button toggles popover closed');

    btn.click();
    assert.equal(pop.classList.contains('open'), true);
    dom.ctx.document.dispatchEvent(new dom.ctx.Event('click'));
    assert.equal(pop.classList.contains('open'), false, 'outside click closes popover');

    btn.click();
    const terminalEntry = entries.find(b => b.getAttribute('data-theme') === 'terminal');
    terminalEntry.click();
    assert.equal(docEl.dataset.theme, 'terminal');
    assert.equal(dom.ctx.localStorage.getItem('bank-ui-theme'), 'terminal');
    assert.equal(terminalEntry.classList.contains('on'), true);
    assert.equal(entries.find(b => b.getAttribute('data-theme') === 'indigo').classList.contains('on'), false);
    assert.equal(pop.classList.contains('open'), false, 'clicking entry closes popover');

    dom2 = createDom(html, base);
    dom2.ctx.localStorage.setItem('bank-ui-theme', 'dark');
    runInNewContext(script, dom2.ctx);
    await dom2.settled();
    assert.equal(dom2.ctx.document.documentElement.dataset.theme, 'dark', 'stored theme applied on load');
    assert.equal(dom2.byId.get('theme-pop').querySelectorAll('button').find(b => b.getAttribute('data-theme') === 'dark').classList.contains('on'), true);
  } finally {
    await dom?.settled().catch(() => {});
    await dom2?.settled().catch(() => {});
    srv.kill();
  }
});

test('serve: /api/state excludes held secret files from dirty and clears dirty when only held files remain', async () => {
  const bank = mkbank();
  put(bank, 'knowledge/p/base.md', '# Base\n');
  g(bank, 'add', '-A');
  g(bank, 'commit', '-q', '-m', 'base');

  put(bank, 'knowledge/p/base.md', '# Base edited\n');
  const secretPath = 'knowledge/p/secret.md';
  put(bank, secretPath, 'token ghp_' + 'a'.repeat(36) + '\n');

  const { srv, base } = await openSrv(bank);
  try {
    let st = await stateOf(base);
    assert.equal(st.dirty, 1);
    assert.deepEqual(st.held, [{ p: secretPath, secret: 'github token' }]);

    g(bank, 'checkout', '--', 'knowledge/p/base.md');
    st = await stateOf(base);
    assert.equal(st.dirty, 0);
    assert.deepEqual(st.held, [{ p: secretPath, secret: 'github token' }]);
  } finally { srv.kill(); }
});

test('serve.html: held-back banner renders middle-ellipsis short name with full path in title and clears dirty banner when dirty is 0', async () => {
  const bank = mkbank();
  const longPath = 'knowledge/very-long-project-scope-name/nested-directory-segment/sub-segment/secret-token-notes.md';
  put(bank, 'knowledge/p/normal.md', '# Normal\n');
  g(bank, 'add', '-A');
  g(bank, 'commit', '-q', '-m', 'base');

  put(bank, 'knowledge/p/normal.md', '# Normal edited\n');
  put(bank, longPath, 'token ghp_' + 'a'.repeat(36) + '\n');

  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    const warn = dom.byId.get('warn');
    assert.equal(warn.style.display, 'flex');
    const heldIdx = warn.children.findIndex(c => c.id === 'warn-held');
    const bodyIdx = warn.children.findIndex(c => c.id === 'warn-body');
    assert.ok(heldIdx >= 0, '#warn-held rendered');
    assert.ok(bodyIdx > heldIdx, '#warn-held appears above #warn-body');
    const heldEl = warn.children[heldIdx];
    assert.match(heldEl.textAll(), /Held back \(possible secret\) — not committed or synced/);
    const fileEl = heldEl.querySelector('.warn-held-file');
    assert.ok(fileEl, 'held file row rendered');
    assert.ok(fileEl.textContent.includes('…'), 'short name uses middle ellipsis');
    assert.ok(fileEl.textContent.length < longPath.length, 'short name is shorter than full path');
    assert.ok(fileEl.title.includes(longPath), 'title carries full path');
    assert.ok(fileEl.title.includes('github token'), 'title carries secret pattern name');

    g(bank, 'checkout', '--', 'knowledge/p/normal.md');
    dom.advanceMs(2500);
    dom.win.dispatchEvent(new dom.ctx.Event('focus'));
    await dom.settled();

    assert.equal(warn.style.display, 'flex');
    assert.ok(warn.children.some(c => c.id === 'warn-held'), '#warn-held stays visible');
    assert.ok(!warn.children.some(c => c.id === 'warn-body'), '#warn-body clears when only held files remain');
    assert.match(dom.byId.get('status-text').textContent, /^0 uncommitted/);
    assert.equal(dom.byId.get('status-commit').disabled, true);
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});

test('serve.html: Files panel groups controls with segmented kind tabs in order, labelled Project/Sort dropdowns, and working switch toggles', async () => {
  const bank = tmp();
  put(bank, 'rules/global/r1.md', '# Rule 1\n');
  put(bank, 'skills/global/s1/SKILL.md', '---\nname: s1\ndescription: Skill one\n---\n');
  put(bank, 'knowledge/p/alive.md', '---\nsummary: alive\n---\n# Alive\n');
  put(bank, 'knowledge/p/dead.md', '---\ninvalid_at: 2026-01-01\nsummary: dead\n---\n# Dead\n');
  put(bank, 'docs/p/d1.md', '# Doc 1\n');
  put(bank, 'work/p/log/archive/curated.md', 'Curated log\n');
  put(bank, 'work/p/log/uncurated.md', 'Uncurated log\n');
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();

    const kinds = dom.byId.get('kinds');
    const tabs = kinds.querySelectorAll('button[data-val]');
    assert.deepEqual(tabs.map(b => b.textContent.trim()), ['All', 'Rules', 'Skills', 'Knowledge', 'Docs', 'Work']);
    assert.deepEqual(tabs.map(b => b.getAttribute('data-val')), ['', 'rules', 'skills', 'knowledge', 'docs', 'work']);

    const kInput = dom.byId.get('k');
    assert.equal(kInput.value, '');
    assert.equal(tabs[0].classList.contains('on'), true);

    const skillsTab = tabs.find(b => b.getAttribute('data-val') === 'skills');
    dom.requests.length = 0;
    skillsTab.click();
    await dom.settled();
    assert.ok(dom.requests.includes('/api/tab?k=skills'));
    assert.equal(kInput.value, 'skills');
    assert.equal(skillsTab.classList.contains('on'), true);
    assert.equal(skillsTab.getAttribute('aria-pressed'), 'true');
    assert.equal(tabs[0].classList.contains('on'), false);
    assert.equal(tabs[0].getAttribute('aria-pressed'), 'false');
    const t = dom.byId.get('t');
    assert.deepEqual(t.querySelectorAll('.f').map(f => f.title), ['skills/global/s1/SKILL.md']);

    tabs[0].click();
    assert.equal(kInput.value, '');
    assert.equal(tabs[0].classList.contains('on'), true);
    assert.equal(skillsTab.classList.contains('on'), false);

    const barFilters = dom.byId.get('bar-filters');
    const pj = dom.byId.get('pj'), s = dom.byId.get('s');
    const pjLbl = barFilters.querySelector('label[for="pj"]');
    const sLbl = barFilters.querySelector('label[for="s"]');
    assert.ok(pjLbl, 'Project label present for #pj');
    assert.equal(pjLbl.textContent, 'Project');
    assert.equal(pj.getAttribute('aria-label'), 'Filter by project');
    assert.ok(sLbl, 'Sort label present for #s');
    assert.equal(sLbl.textContent, 'Sort');
    assert.equal(s.getAttribute('aria-label'), 'Sort files');

    const hd = dom.byId.get('hd'), uc = dom.byId.get('uc');
    const visiblePaths = () => t.querySelectorAll('.f').map(f => f.title);
    assert.ok(visiblePaths().includes('knowledge/p/dead.md'), 'dead note visible before #hd checked');
    hd.checked = true; hd.oninput();
    assert.equal(visiblePaths().includes('knowledge/p/dead.md'), false, '#hd hides dead notes');
    assert.ok(visiblePaths().includes('knowledge/p/alive.md'), '#hd keeps non-dead notes');
    hd.checked = false; hd.oninput();
    assert.ok(visiblePaths().includes('knowledge/p/dead.md'), 'dead note restored when #hd unchecked');

    uc.checked = true; uc.oninput();
    assert.deepEqual(visiblePaths(), ['work/p/log/uncurated.md'], '#uc shows uncurated files only');
    uc.checked = false; uc.oninput();
    assert.ok(visiblePaths().includes('work/p/log/archive/curated.md'), 'curated files restored when #uc unchecked');
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});

test('serve: restore failure cases (400 bad id/path, 404 not in trash, 409 target exists, 400 symlinked dir) keep trash copy', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash'), symTarget = tmp();
  put(bank, 'knowledge/p/a.md', 'note a\n');
  put(bank, 'knowledge/sym/b.md', 'note b\n');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const base = `http://127.0.0.1:${+String(line).match(/:(\d+)/)[1]}`;
    const call = (path, method = 'GET') => fetch(base + path, { method, headers: { 'x-bank': '1' } });
    const st = async () => unpackState(await (await call('/api/state')).json());

    assert.equal((await call('/api/file?p=knowledge/p/a.md', 'DELETE')).status, 204);
    assert.equal((await call('/api/file?p=knowledge/sym/b.md', 'DELETE')).status, 204);
    const tr = (await st()).trash;
    const idA = tr.find(x => x.p === 'knowledge/p/a.md').id;
    const idB = tr.find(x => x.p === 'knowledge/sym/b.md').id;

    assert.equal((await call(`/api/restore?id=notnum&p=knowledge/p/a.md`, 'POST')).status, 400);
    assert.equal((await call(`/api/restore?id=${idA}&p=../evil.md`, 'POST')).status, 400);
    assert.equal((await call(`/api/restore?id=${idA}&p=knowledge/p/missing.md`, 'POST')).status, 404);
    put(bank, 'knowledge/p/a.md', 'collision\n');
    assert.equal((await call(`/api/restore?id=${idA}&p=knowledge/p/a.md`, 'POST')).status, 409);

    rmSync(join(bank, 'knowledge/sym'), { recursive: true, force: true });
    symlinkSync(symTarget, join(bank, 'knowledge/sym'));
    assert.equal((await call(`/api/restore?id=${idB}&p=knowledge/sym/b.md`, 'POST')).status, 400);

    const after = (await st()).trash;
    assert.ok(after.some(x => x.id === idA && x.p === 'knowledge/p/a.md'));
    assert.ok(after.some(x => x.id === idB && x.p === 'knowledge/sym/b.md'));
  } finally { srv.kill(); }
});

test('serve: port in use prints busy, opens that URL, and old server keeps serving', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash'), bin = tmp(), opened = join(tmp(), 'opened.txt');
  put(bank, 'knowledge/p/a.md', 'note a\n');
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  writeFileSync(join(bin, opener), `#!/bin/sh\nprintf '%s\\n' "$1" > ${JSON.stringify(opened)}\n`);
  chmodSync(join(bin, opener), 0o755);

  const srv1 = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv1.stdout, 'data');
    const port = +String(line).match(/:(\d+)/)[1];
    const r2 = spawnSync('node', [SCRIPT, String(port)], {
      env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash, PATH: `${bin}:${process.env.PATH}` },
      encoding: 'utf8',
    });
    assert.equal(r2.status, 0, r2.stderr);
    assert.match(r2.stdout, new RegExp(`bank ui: port ${port} busy, assuming it is already running: http://127\\.0\\.0\\.1:${port}`));
    assert.equal(readFileSync(opened, 'utf8'), `http://127.0.0.1:${port}\n`);
    const live = await fetch(`http://127.0.0.1:${port}/api/state`);
    assert.equal(live.status, 200);
  } finally { srv1.kill(); }
});

test('serve: missing bank exits non-zero without starting a server', () => {
  const missing = join(tmp(), 'no-such-bank');
  const r = spawnSync('node', [BANK_CLI, 'ui', '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: missing }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /ENOENT/);
});

test('serve: POST /api/backlog-status moves a card through the backlog status code; lane-required input is refused, never defaulted; done, unknown, foreign Host and headerless are refused', async () => {
  const bank = tmp(), f = 'work/p/backlog/mv-item.md', file = join(bank, f);
  put(bank, f, '---\ncreated: 2026-11-20\nkind: feat\nstatus: ready\n---\n# Mv item\nIntent: finish it\nTodo:\n');
  const tri = 'work/p/backlog/tri-1.md', triFile = join(bank, tri);
  put(bank, tri, '---\ncreated: 2026-11-20\nkind: feat\nstatus: triage\n---\n# Tri 1\nTodo:\n'); // no Intent: nothing may leave triage
  const { srv, base } = await openSrv(bank);
  const post = (p, st, h = { 'x-bank': '1' }) => fetch(`${base}/api/backlog-status?p=${encodeURIComponent(p)}&status=${st}`, { method: 'POST', headers: h });
  const postQ = qs => fetch(`${base}/api/backlog-status?${qs}`, { method: 'POST', headers: { 'x-bank': '1' } });
  const qf = p => encodeURIComponent(p);
  try {
    const before = readFileSync(file, 'utf8');
    assert.ok((await post(f, 'bogus')).status >= 400, 'bogus refused');
    assert.equal(readFileSync(file, 'utf8'), before, 'refused move leaves the file unchanged');
    const done = await post(f, 'done');
    assert.equal(done.status, 400); assert.match(await done.text(), /backlog done/);
    assert.equal(readFileSync(file, 'utf8'), before, 'done drop leaves the file unchanged');
    assert.equal((await post('work/p/backlog/nope.md', 'ready')).status, 404);
    assert.equal((await post('work/p/backlog/done/x-2026-01-01.md', 'ready')).status, 404);
    assert.equal((await post('knowledge/p/x.md', 'ready')).status, 404);
    assert.equal((await post('work/../backlog/evil.md', 'ready')).status, 404); // proj '..' escapes the project backlog
    assert.equal((await post('work/./p/backlog/mv-item.md', 'ready')).status, 404);
    assert.equal((await post(f, 'review', {})).status, 403); // no x-bank header
    assert.equal(await raw(+base.split(':').pop(), `/api/backlog-status?p=${f}&status=review`, 'evil.test'), 403);
    assert.equal(readFileSync(file, 'utf8'), before);
    const ok = await post(f, 'review');
    assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { id: 'mv-item', from: 'ready', status: 'review' });
    assert.match(readFileSync(file, 'utf8'), /^status: review$/m);
    assert.equal((await stateOf(base)).files.find(x => x.p === f).status, 'review'); // reload shows the new column
    // blocked without a reason: refused with the CLI message, no placeholder comment written
    const bl = await post(f, 'blocked');
    assert.equal(bl.status, 409); assert.match(await bl.text(), /blocked requires --comment/);
    assert.match(readFileSync(file, 'utf8'), /^status: review$/m, 'refused blocked move leaves the file unchanged');
    assert.doesNotMatch(readFileSync(file, 'utf8'), /moved to blocked in bank ui/, 'placeholder comment is gone');
    // blocked with a reason: the reason travels with the drop and lands as a comment
    const bl2 = await postQ(`p=${encodeURIComponent(f)}&status=blocked&comment=${encodeURIComponent('owner must rebase')}`);
    assert.equal(bl2.status, 200);
    assert.match(readFileSync(file, 'utf8'), /^status: blocked$/m);
    assert.match(readFileSync(file, 'utf8'), /bank-ui: owner must rebase/);
    assert.match((await stateOf(base)).files.find(x => x.p === f).blockedReason, /owner must rebase/); // card shows the reason
    // todo without waits-on: refused, no default waits-on; with waits-on it moves and records it
    const td = await post(f, 'todo');
    assert.equal(td.status, 409); assert.match(await td.text(), /todo requires --waits-on/);
    assert.match(readFileSync(file, 'utf8'), /^status: blocked$/m, 'refused todo move leaves the file unchanged');
    assert.doesNotMatch(readFileSync(file, 'utf8'), /owner moved it to todo in bank ui/, 'default waits-on is gone');
    const td2 = await postQ(`p=${encodeURIComponent(f)}&status=todo&waits-on=${encodeURIComponent('other-item')}`);
    assert.equal(td2.status, 200); assert.match(readFileSync(file, 'utf8'), /^status: todo$/m); assert.match(readFileSync(file, 'utf8'), /^waits-on: other-item$/m);
    // running needs an assignee: without one in frontmatter or on the drop, refused; with one, assign + status run in one atomic mutation
    const run = await post(f, 'running');
    assert.equal(run.status, 409); assert.match(await run.text(), /running requires an assignee/);
    const run2 = await postQ(`p=${qf(f)}&status=running&assignee=${encodeURIComponent('worker-x')}`);
    assert.equal(run2.status, 200);
    assert.match(readFileSync(file, 'utf8'), /^status: running$/m); assert.match(readFileSync(file, 'utf8'), /^assignee: worker-x$/m);
    assert.match(readFileSync(file, 'utf8'), /assignee worker-x$/m); // the assign comment
    const back = await post(f, 'review'); assert.equal(back.status, 200);
    const run3 = await post(f, 'running'); // assignee already in frontmatter: no assignee param needed
    assert.equal(run3.status, 200); assert.match(readFileSync(file, 'utf8'), /^status: running$/m);
    // CLI value formats are enforced on the API too: a spaced agent id and a list waits-on are refused, files unchanged
    const beforeBad = readFileSync(file, 'utf8');
    const badA = await postQ(`p=${qf(f)}&status=review&assignee=${encodeURIComponent('bad agent')}`);
    assert.equal(badA.status, 409); assert.match(await badA.text(), /--assignee needs a non-empty agent id/);
    const badW = await postQ(`p=${qf(f)}&status=todo&waits-on=${encodeURIComponent('[a,b]')}`);
    assert.equal(badW.status, 409); assert.match(await badW.text(), /--waits-on needs a single item id or condition/);
    assert.equal(readFileSync(file, 'utf8'), beforeBad, 'bad values write nothing');
    // atomic assign + move: a refused running move (no Intent) writes no assignee
    const atomic = await postQ(`p=${qf(tri)}&status=running&assignee=${encodeURIComponent('worker-x')}`);
    assert.equal(atomic.status, 409); assert.match(await atomic.text(), /cannot leave triage without an Intent/);
    assert.doesNotMatch(readFileSync(triFile, 'utf8'), /^assignee:/m, 'refused move writes no assignee');
    assert.doesNotMatch(readFileSync(triFile, 'utf8'), /assignee worker-x/);
    assert.match(readFileSync(triFile, 'utf8'), /^status: triage$/m);
  } finally { srv.kill(); }
});

test('serve: POST /api/backlog-edit writes assignee, intent, waits-on, comment and blocked reason through the backlog code paths', async () => {
  const bank = tmp(), f = 'work/p/backlog/edit-item.md', file = join(bank, f);
  put(bank, f, '---\ncreated: 2026-11-20\nkind: feat\nstatus: todo\nwaits-on: other\n---\n# Edit item\nIntent: first line\nTodo:\n');
  const { srv, base } = await openSrv(bank);
  const edit = (field, value) => fetch(`${base}/api/backlog-edit?p=${encodeURIComponent(f)}&field=${field}&value=${encodeURIComponent(value)}`, { method: 'POST', headers: { 'x-bank': '1' } });
  try {
    assert.equal((await edit('assignee', 'worker-x')).status, 200);
    assert.match(readFileSync(file, 'utf8'), /^assignee: worker-x$/m);
    assert.match(readFileSync(file, 'utf8'), /bank-ui: assignee worker-x$/m); // assign comment logged
    assert.equal((await edit('intent', 'new finish line')).status, 200);
    assert.match(readFileSync(file, 'utf8'), /^Intent: new finish line$/m);
    assert.match(readFileSync(file, 'utf8'), /^status: todo$/m); // an intent edit keeps the lane
    assert.match(readFileSync(file, 'utf8'), /^waits-on: other$/m); // waits-on untouched by an intent edit
    assert.equal((await edit('waits-on', 'cond-2')).status, 200);
    assert.match(readFileSync(file, 'utf8'), /^waits-on: cond-2$/m);
    assert.equal((await edit('comment', 'a note from the ui')).status, 200);
    assert.match(readFileSync(file, 'utf8'), /a note from the ui/);
    assert.equal((await edit('reason', 'needs rebase')).status, 200);
    assert.match(readFileSync(file, 'utf8'), /bank-ui: needs rebase/);
    assert.equal((await edit('bogus', 'x')).status, 400);
    assert.equal((await edit('comment', '')).status, 400);
    assert.equal((await edit('assignee', 'bad agent')).status, 409); // CLI agent format enforced through the core
    assert.doesNotMatch(readFileSync(file, 'utf8'), /^assignee: bad agent$/m);
    assert.equal((await fetch(`${base}/api/backlog-edit?p=${encodeURIComponent('work/p/backlog/nope.md')}&field=comment&value=x`, { method: 'POST', headers: { 'x-bank': '1' } })).status, 404);
    assert.equal((await fetch(`${base}/api/backlog-edit?p=${encodeURIComponent(f)}&field=comment&value=x`, { method: 'POST' })).status, 403); // no x-bank header
    // waits-on edit on a non-todo lane moves the item to todo, the same as `backlog status <id> --waits-on`
    put(bank, f, readFileSync(file, 'utf8').replace(/^status: todo$/m, 'status: ready'));
    assert.equal((await edit('waits-on', 'cond-3')).status, 200);
    assert.match(readFileSync(file, 'utf8'), /^status: todo$/m);
    assert.match(readFileSync(file, 'utf8'), /^waits-on: cond-3$/m);
  } finally { srv.kill(); }
});

test('serve.html: kanban card edit dialog prefills, posts only changed fields through /api/backlog-edit; a drag into a lane that needs input prompts for it and sends it, a cancel keeps the card', async () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/blk-1.md', '---\ncreated: 2026-11-20\nstatus: blocked\nwaits-on: dep\n---\n# Blk 1\nIntent: ship it\nTodo:\n');
  put(bank, 'work/p/backlog/ready-1.md', '---\ncreated: 2026-11-20\nstatus: ready\n---\n# Ready 1\nIntent: be ready\nTodo:\n');
  put(bank, `work/p/backlog/done/fin-1-${today()}.md`, '---\ncreated: 2026-11-20\n---\n# Fin 1\n');
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();

    const r = dom.byId.get('r');
    const colOf = s => r.querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === s);
    const fileOf = id => join(bank, 'work/p/backlog', id + '.md');

    // Edit dialog: prefills with the card's fields, posts only the changed non-empty ones
    const card = colOf('blocked').querySelector('.kcard');
    const editBtn = card.querySelectorAll('button').find(b => b.title === 'Edit card');
    assert.ok(editBtn, 'edit button on the card');
    editBtn.click();
    const modal = dom.ctx.document.body.querySelector('.modal-ov');
    assert.ok(modal, 'edit dialog opens');
    const inputs = modal.querySelectorAll('input');
    assert.equal(inputs.length, 5, 'assignee, intent, waits-on, comment, reason');
    assert.equal(inputs[1].value, 'ship it', 'intent prefilled');
    assert.equal(inputs[2].value, 'dep', 'waits-on prefilled');
    assert.equal(inputs[0].value, '', 'assignee empty');
    inputs[2].value = 'dep'; // unchanged waits-on on a blocked card: must not be reposted
    inputs[4].value = 'needs review';
    const posts = () => dom.requests.filter(p => String(p).startsWith('/api/backlog-edit'));
    const before = posts().length;
    [...modal.querySelectorAll('button')].find(b => b.textContent === 'Save').click();
    await dom.settled();
    assert.equal(posts().length - before, 1, 'only the changed field posted; the unchanged waits-on was not reposted');
    assert.ok(posts().some(p => String(p).includes('field=reason')), 'reason posted');
    assert.ok(!posts().some(p => String(p).includes('field=waits-on')), 'unchanged waits-on not reposted (would fail on a blocked card)');
    assert.match(readFileSync(fileOf('blk-1'), 'utf8'), /bank-ui: needs review/);
    assert.equal(dom.ctx.document.body.querySelector('.modal-ov'), null, 'dialog closes after save');

    // Done cards carry no edit button; a non-blocked card dialog has no blocked-reason field
    const doneCard = colOf('done').querySelector('.kcard');
    assert.ok(doneCard, 'done card rendered');
    assert.equal(doneCard.querySelectorAll('button').find(b => b.title === 'Edit card'), undefined, 'no edit button on a done card');
    const readyCard = colOf('ready').querySelector('.kcard');
    readyCard.querySelectorAll('button').find(b => b.title === 'Edit card').click();
    const readyModal = dom.ctx.document.body.querySelector('.modal-ov');
    assert.ok(readyModal, 'edit dialog opens on a non-blocked card');
    assert.equal(readyModal.querySelectorAll('input').length, 4, 'no blocked-reason field off the blocked lane');
    [...readyModal.querySelectorAll('button')].find(b => b.textContent === 'Cancel').click();
    assert.equal(dom.ctx.document.body.querySelector('.modal-ov'), null, 'cancel closes the dialog');

    // Drag to running prompts for the missing assignee and sends it with the drop
    dom.ctx.prompt = () => 'worker-y';
    const drop = { dataTransfer: { getData: () => 'work/p/backlog/ready-1.md' }, preventDefault() {} };
    colOf('running').ondrop(drop);
    await dom.settled();
    const stReq = dom.requests.filter(p => String(p).startsWith('/api/backlog-status')).map(String);
    assert.ok(stReq.some(p => p.includes('status=running') && p.includes('assignee=worker-y')), 'assignee travels with the drop');
    assert.match(readFileSync(fileOf('ready-1'), 'utf8'), /^status: running$/m);
    assert.match(readFileSync(fileOf('ready-1'), 'utf8'), /^assignee: worker-y$/m);

    // Cancel in the prompt: no POST, card stays
    const reqsBefore = dom.requests.length;
    dom.ctx.prompt = () => null;
    colOf('todo').ondrop({ dataTransfer: { getData: () => 'work/p/backlog/blk-1.md' }, preventDefault() {} });
    await dom.settled();
    assert.equal(dom.requests.length, reqsBefore, 'cancelled prompt posts nothing');
    assert.match(readFileSync(fileOf('blk-1'), 'utf8'), /^status: blocked$/m);
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});

test('serve: /api/state carries idle age and tier for open items only; Kanban idle chip beside the date with a stale only filter', async () => {
  const bank = tmp(), repo = mkrepo('kbstale', 'main');
  const pad = n => String(n).padStart(2, '0');
  const old = new Date(Date.now() - 40 * 864e5);
  const oldDate = `${old.getFullYear()}-${pad(old.getMonth() + 1)}-${pad(old.getDate())}`;
  const t = new Date();
  const todayStr = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  put(bank, 'work/p/backlog/stale-item.md', `---\ncreated: ${oldDate}\nkind: feat\nstatus: ready\n---\n# Stale\n- [ ] x\n`);
  put(bank, 'work/p/backlog/fresh-item.md', `---\ncreated: ${todayStr}\nkind: feat\nstatus: ready\n---\n# Fresh\n- [ ] x\n`);
  put(bank, `work/p/backlog/done/closed-${todayStr}.md`, `---\ncreated: ${oldDate}\nkind: feat\n---\n# Closed\n`);
  const { srv, base } = await openSrv(bank);
  let dom;
  try {
    const s = await stateOf(base);
    const stale = s.files.find(f => f.p === 'work/p/backlog/stale-item.md');
    assert.equal(stale.idle, 40);
    assert.equal(stale.idleTier, 'red'); // 40d >= red tier (30)
    assert.equal(s.files.find(f => f.p === 'work/p/backlog/fresh-item.md').idle, 0);
    const done = s.files.find(f => f.p === `work/p/backlog/done/closed-${todayStr}.md`);
    assert.equal(done.state, 'done');
    assert.equal('idle' in done, false, 'done item carries no idle');
    assert.equal('idleTier' in done, false, 'done item carries no idleTier');

    const html = await (await fetch(base + '/')).text();
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    dom = createDom(html, base);
    runInNewContext(script, dom.ctx);
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();
    const r = dom.byId.get('r');
    const cardOf = name => r.querySelectorAll('.kcard').find(c => c.title.endsWith(name));
    const staleCard = cardOf('stale-item.md');
    assert.ok(staleCard, 'stale card rendered');
    const meta = staleCard.querySelector('.kcard-meta');
    const tierChip = meta && meta.querySelectorAll('.chip-idle-red')[0];
    assert.ok(tierChip, 'idle chip is in the meta row with the red tier class');
    assert.match(tierChip.textAll(), /idle 40d/);
    assert.equal(cardOf('fresh-item.md').querySelectorAll('.chip-idle-red, .chip-idle-orange, .chip-idle-amber').length, 0, 'fresh card has no idle chip');
    assert.equal(cardOf(`closed-${todayStr}.md`).querySelectorAll('.chip-idle-red, .chip-idle-orange, .chip-idle-amber').length, 0, 'done card has no idle chip');

    const cb = r.querySelector('.kb-stale')?.querySelector('input');
    assert.ok(cb, 'stale only toggle on the kanban head');
    cb.checked = true; cb.onchange();
    await dom.settled();
    assert.deepEqual(r.querySelectorAll('.kcard').map(c => c.title), ['work/p/backlog/stale-item.md'], 'stale only hides fresh and done cards');
    cb.checked = false; cb.onchange();
    await dom.settled();
    assert.equal(r.querySelectorAll('.kcard').length, 3, 'stale only off restores every card');
  } finally {
    await dom?.settled().catch(() => {});
    srv.kill();
  }
});
