import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { once } from 'node:events';
import { tmp, mkput, mkbank, g, putGuard, putSignals, SCRIPT as BANK_CLI } from '../testkit.mjs';

const put = mkput(0);

const SCRIPT = new URL('./serve.mjs', import.meta.url).pathname;
const raw = (port, path, host) => new Promise((ok, no) => request({ port, path, headers: { host } }, r => { r.resume(); ok(r.statusCode); }).on('error', no).end());

test('serve: list+refs, read, delete to trash, restore; refuses traversal, symlinks, foreign Host, headerless mutations', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash'), out = join(tmp(), 'outside.md');
  writeFileSync(out, 'SECRET');
  put(bank, 'knowledge/p/note-list.md', '---\nsummary:\n  - x\n  - y\n---\nbody\n');
  put(bank, 'knowledge/p/note-a.md', '---\nsource: x\ncreated: 2026-01-01\nsummary: note A\n---\nbody\n');
  put(bank, 'rules/global/r.md', 'RULE ONE, see note-a\n');
  put(bank, 'work/p/docs/x/2026-01-01-y-plan.md', 'plan\n');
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
    const st = async () => (await call('/api/state')).json();

    let s = await st();
    assert.deepEqual(s.files.map(f => f.p).sort(), ['docs/q/z.json', 'knowledge/p/note-a.md', 'knowledge/p/note-list.md', 'rules/global/r.md', 'work/p/backlog/a-taken.md', 'work/p/backlog/b-blocked.md', 'work/p/backlog/c-plain.md', 'work/p/docs/x/2026-01-01-y-plan.md', 'work/p/docs/x/2026-01-01-y-report.html']); // symlink, dotfile, non-.md outside docs not listed
    const stOf = n => s.files.find(f => f.p === `work/p/backlog/${n}.md`).state;
    const itOf = n => s.files.find(f => f.p === `work/p/backlog/${n}.md`);
    assert.equal(stOf('a-taken'), 'idle'); assert.equal(itOf('a-taken').reason, 'checkout missing'); // linked, checkout gone
    assert.equal(stOf('b-blocked'), 'open'); assert.deepEqual(itOf('b-blocked').flags, ['blocked']); assert.equal(stOf('c-plain'), 'open');
    const a = s.files.find(f => f.p === 'knowledge/p/note-a.md');
    assert.equal(a.summary, 'note A'); assert.equal(s.files.find(f => f.p === 'knowledge/p/note-list.md').summary, 'x y');
    const refs = await (await call('/api/refs')).json(); // refs are the slow O(n²) scan: separate endpoint, merged client-side
    assert.deepEqual(refs.refs['knowledge/p/note-a.md'], ['rules/global/r.md']); assert.deepEqual(refs.refs['work/p/docs/x/2026-01-01-y-plan.md'], []); // empty array: listed, unreferenced
    assert.equal(s.files.find(f => f.p === 'rules/global/r.md').summary, 'RULE ONE, see note-a');
    assert.equal(await (await call('/api/file?p=rules/global/r.md')).text(), 'RULE ONE, see note-a\n');
    assert.equal((await call('/')).status, 200);
    const html = await call('/api/file?p=work/p/docs/x/2026-01-01-y-report.html');
    assert.equal(await html.text(), '<title>Hi &amp; page</title><p>hi</p>\n'); assert.equal(s.files.find(f => f.p.endsWith('-report.html')).summary, 'Hi & page'); assert.equal(s.files.find(f => f.p === 'docs/q/z.json').summary, ''); assert.match(html.headers.get('content-type'), /^text\/plain/); // source view, never rendered in the app origin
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
    const s = await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { 'x-bank': '1' } })).json();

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

    assert.equal(byP['work/p/backlog/done/z-2026-10-01.md'].state, 'done');
    assert.equal(byP['work/p/backlog/open.md'].state, 'open');
  } finally { srv.kill(); }
});

test('serve: skills layer is listed and deletable/restorable; backlog items carry derived state and flags', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash'), sk = 'skills/global/my-skill/SKILL.md';
  put(bank, sk, '---\nname: my-skill\ndescription: d\n---\nbody\n');
  put(bank, 'work/p/backlog/park.md', '# park\n- [ ] do when x happens\n');
  put(bank, 'work/p/backlog/park-taken.md', '# pt\n- [ ] do when x\n'); put(bank, 'work/p/backlog/park-taken.claim', 'sess1\ncheckout: /nonexistent/bogus\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/p/backlog/park-blocked.md', '# pb\n- [ ] do when x (blocked: y)\n');
  put(bank, 'work/p/backlog/plain.md', '# plain\n- [ ] do\n- [ ] more when x\n');
  const srv = spawn('node', [SCRIPT, '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash } });
  try {
    const [line] = await once(srv.stdout, 'data');
    const base = `http://127.0.0.1:${+String(line).match(/:(\d+)/)[1]}`;
    const call = (path, method = 'GET') => fetch(base + path, { method, headers: { 'x-bank': '1' } });
    const st = async () => (await call('/api/state')).json();
    let s = await st();
    assert.deepEqual(s.kinds, ['rules', 'knowledge', 'work', 'docs', 'skills']);
    assert.ok(s.files.some(f => f.p === sk));
    const skf = s.files.find(f => f.p === sk);
    assert.equal(skf.dir, 'skills/global'); assert.equal(skf.summary, 'd');
    const stOf = n => s.files.find(f => f.p === `work/p/backlog/${n}.md`).state;
    const flagsOf = n => s.files.find(f => f.p === `work/p/backlog/${n}.md`).flags;
    assert.equal(stOf('park'), 'open'); assert.deepEqual(flagsOf('park'), ['parked: when x happens']);
    assert.equal(stOf('park-taken'), 'idle'); assert.equal(stOf('park-blocked'), 'open'); assert.deepEqual(flagsOf('park-blocked'), ['blocked', 'parked: when x (blocked: y)']);
    assert.equal(stOf('plain'), 'open'); assert.deepEqual(flagsOf('plain'), []);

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
    const s = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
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
    const stBefore = await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json();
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

    const stAfter = await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json();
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

    const stAfter = await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json();
    assert.equal(stAfter.dirty, 1); // leaky.md remains uncommitted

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
    const s = await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { 'x-bank': '1' } })).json();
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

test('serve.html: Guards is a header button routed by #guards, not a tab and not on the dashboard', () => {
  const html = serveHtml(), hdr = html.slice(html.indexOf('<header id=hdr>'), html.indexOf('</header>')), tabs = html.slice(html.indexOf('id=kinds'), html.indexOf('</div>', html.indexOf('id=kinds')));
  assert.match(hdr, /<button[^>]*id=guardsBtn[^>]*>\s*Guards/);
  assert.match(hdr, /id=guardsBtn[^>]*class="btn btn-sm"/, 'guardsBtn is styled as a button, not a badge');
  assert.doesNotMatch(tabs, /Guards/);
  assert.doesNotMatch(tabs, /data-val="guards"/);
  assert.match(html, /guardsBtn'\)\.onclick\s*=\s*\(\)\s*=>\s*\{\s*location\.hash\s*=\s*'#guards'/);
  assert.match(hdr, /<button[^>]*id=refreshBtn[^>]*>/);
  assert.match(html, /refreshBtn'\)\.onclick\s*=\s*\(\)\s*=>\s*\{\s*load\(\)/);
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
const stateOf = async base => { const res = await fetch(base + '/api/state'); assert.equal(res.status, 200); return res.json(); };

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

test('serve.html: curate line and ahead badge exist', () => {
  const html = readFileSync(new URL('./serve.html', import.meta.url), 'utf8');
  assert.match(html, /id=ahead/);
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
