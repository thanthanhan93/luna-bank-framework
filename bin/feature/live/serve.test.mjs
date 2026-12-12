import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, symlinkSync, rmSync, realpathSync, mkdirSync, chmodSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { spawnProc } from '../../testkit/proc.mjs';
import { request } from 'node:http';
import { gunzipSync } from 'node:zlib';
import { once } from 'node:events';
import { tmp, mkput, mkbank, mkrepo, g, putGuard, putSignals, spawnBank, waitUntil } from '../../testkit.mjs';
import { today } from '../../infra/time.mjs';
import { cfgDefault } from '../../infra/config.mjs';
import { ROOT } from '../../infra/roots.mjs';
import { repoRoot } from '../../infra/git.mjs';
import * as uiState from '../ui/core/state.mjs';
import * as uiFilesCore from '../ui/core/files.mjs';
import * as uiFilesView from '../ui/views/files.mjs';
import * as uiDashboardView from '../ui/views/dashboard.mjs';
import * as uiGuardsView from '../ui/views/guards.mjs';
import * as uiTrashView from '../ui/views/trash.mjs';
import * as uiKanbanState from '../ui/core/kanban-state.mjs';
import * as uiKanbanCore from '../ui/core/kanban.mjs';
import * as uiKanbanSidebar from '../ui/views/kanban/sidebar.mjs';
import * as uiKanbanDrawer from '../ui/views/kanban/drawer.mjs';
import * as uiKanbanCard from '../ui/views/kanban/card.mjs';
import * as uiKanbanBoard from '../ui/views/kanban/board.mjs';
import { ask } from '../../entity/question.mjs';

let putAge = 0;
/** @param {string} root @param {string} rel @param {string} s @param {number} [age] */
const put = (root, rel, s, age = putAge) => mkput(age)(root, rel, s);
/** @typedef {{ p: string, tracked: boolean, curated?: boolean, state?: string, drift?: string, flags?: unknown[], [k: string]: unknown }} UnpackedFile */
/** @typedef {{ files: UnpackedFile[], trash: Array<{ id: string, p: string }>, dirs: string[], [k: string]: unknown }} UnpackedState */
/** @param {{ dirs: string[], files: Array<[number, string, number, Record<string, unknown>?]>, trash: Array<{ id: string, p: string }>, [k: string]: unknown }} s @returns {UnpackedState} */
const unpackState = s => ({ ...s, files: s.files.map(([dir, name, flags, rest]) => ({ ...rest, p: s.dirs[dir] + "/" + name, tracked: !!(flags & 1), ...((flags & 6) ? { curated: !!(flags & 2) } : {}) })) });

/** @param {string} base @param {(s: UnpackedState) => boolean} ready @returns {Promise<UnpackedState>} */
async function stateWhen(base, ready) {
  let s = unpackState(await (await fetch(base + '/api/state')).json());
  await waitUntil(async () => {
    if (ready(s)) return true;
    s = unpackState(await (await fetch(base + '/api/state')).json());
    return ready(s);
  }, { pollMs: 25 });
  return s;
}

/** @param {UnpackedState} s */
const anyWorkers = s => s.files.some(f => f.workers);

const SCRIPT = new URL('./serve.mjs', import.meta.url).pathname;
const INDEX_HTML = readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8');
const MAIN_SRC = () => readFileSync(new URL('../ui/main.mjs', import.meta.url), 'utf8');
const SERVE_CSS = () => [...INDEX_HTML.matchAll(/<link\s+rel=stylesheet\s+href="(\/ui\/styles\/[^"]+)"/g)]
  .map(([, href]) => readFileSync(new URL(`..${href}`, import.meta.url), 'utf8'))
  .join('\n');
const REAL_FETCH = globalThis.fetch;
const REAL_DATE = globalThis.Date;
const GLOBAL_KEYS = ['document', 'window', 'localStorage', 'location', 'history', 'fetch', 'confirm', 'alert', 'Date', 'Event', 'setInterval'];
/** @type {Map<string, PropertyDescriptor | undefined>} */
const BASELINE_GLOBALS = new Map(GLOBAL_KEYS.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const restoreGlobals = () => {
  uiKanbanSidebar.stopQuestionsPoll();
  for (const [k, desc] of BASELINE_GLOBALS) {
    if (desc) Object.defineProperty(globalThis, k, desc);
    else Reflect.deleteProperty(globalThis, k);
  }
};
const resetUiState = () => {
  const { ui } = uiState;
  ui.S = { files: [], trash: [], kinds: [] };
  ui.cur = null;
  ui.raw = false;
  ui.semHits = null;
  ui.fromTree = false;
  ui.fromDash = false;
  ui.fromKanban = false;
  ui.opened = new Set(['#open']);
  ui.$ = (id) => /** @type {any} */ (globalThis).document.getElementById(id);
  ui.api = (path, method = 'GET') => fetch(path, { method, headers: method === 'GET' ? {} : { 'x-bank': '1' } });
  uiFilesView.init({});
  uiDashboardView.init({});
  uiGuardsView.init({});
  uiTrashView.init({});
  const { kb } = uiKanbanState;
  kb.quotaState = { data: null, error: null, fetchedAt: 0, inFlight: null };
  kb.questionsState = { data: null, error: null, fetchedAt: 0, inFlight: null };
  kb.drawerPath = null;
  kb.drawerParsed = null;
  kb.commentOrder = 'newest';
  kb.authorFilter = 'all';
  kb.expandedTodos = new Set();
  kb.openWorkerBoxes = new Set();
  kb.pendingBlockedPrompt = null;
  kb.kanbanState = { cols: {}, view: 'swimlane', swimBy: 'parent', collapsed: {}, parent: '', tags: [], hiddenCols: [], sidebarOpen: false, sidebarTab: 'questions' };
  kb.kanbanBank = null;
  kb.showAllDone = false;
  kb.lastSidebarNarrow = false;
  uiKanbanSidebar.init({});
  uiKanbanBoard.init({});
  uiKanbanDrawer.init({});
  uiKanbanCard.init({});
};
let runSeq = 0;
/** @param {Record<string, unknown>} env */
const runPage = async (env) => {
  const g = /** @type {Record<string, unknown>} */ (globalThis);
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined) g[k] = v;
  }
  resetUiState();
  g.setInterval = () => 0;
  try {
    await import(new URL(`../ui/main.mjs?run=${++runSeq}`, import.meta.url).href);
  } finally {
    const desc = BASELINE_GLOBALS.get('setInterval');
    if (desc) Object.defineProperty(globalThis, 'setInterval', desc);
    else Reflect.deleteProperty(globalThis, 'setInterval');
  }
};
/** @param {number} port @param {string} path @param {string} host */
const raw = (port, path, host) => new Promise((ok, no) => request({ port, path, headers: { host } }, r => { r.resume(); ok(r.statusCode); }).on('error', no).end());

/** @param {string} d @param {string | null} [keep] */
const clearDir = (d, keep = null) => {
  if (!existsSync(d)) return;
  for (const e of readdirSync(d)) if (e !== keep) rmSync(join(d, e), { recursive: true, force: true });
};

/** @type {import('node:child_process').ChildProcess} */
let sharedSrv;
/** @type {string} */
let sharedBase;
/** @type {string} */
let sharedBank;
/** @type {string} */
let sharedTrash;
/** @type {number} */
let sharedPort;
/** @type {import('node:child_process').ChildProcess} */
let sharedGitSrv;
/** @type {string} */
let sharedGitBase;
/** @type {string} */
let sharedGitBank;
/** @type {string} */
let sharedGitTrash;
/** @type {string} */
let sharedGitHead;

const SRV_HOME = tmp('srv-home-');

/** @param {string} bank @param {Record<string, string | undefined>} [extraEnv] */
const startSrv = async (bank, extraEnv = {}) => {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, HOME: SRV_HOME, MEMORY_BANK: bank, ...extraEnv };
  if (!('BANK_TRASH' in extraEnv)) delete env.BANK_TRASH;
  const srv = spawnProc('node', [SCRIPT, '0', '--no-open'], { env });
  const [line] = await once(srv.stdout, 'data');
  const port = +/** @type {RegExpMatchArray} */ (String(line).match(/:(\d+)/))[1];
  return { srv, port, base: `http://127.0.0.1:${port}` };
};

before(async () => {
  sharedBank = tmp('srv-bank-');
  sharedTrash = join(tmp('srv-trash-'), 'trash');
  sharedGitBank = mkbank();
  sharedGitTrash = join(tmp('srv-gtrash-'), 'trash');
  sharedGitHead = g(sharedGitBank, 'rev-parse', 'HEAD').trim();
  const [a, b] = await Promise.all([
    startSrv(sharedBank, { BANK_TRASH: sharedTrash }),
    startSrv(sharedGitBank, { BANK_TRASH: sharedGitTrash }),
  ]);
  sharedSrv = a.srv; sharedBase = a.base; sharedPort = a.port;
  sharedGitSrv = b.srv; sharedGitBase = b.base;
});

after(() => {
  sharedSrv?.kill();
  sharedGitSrv?.kill();
});

const useBank = () => {
  putAge += 0.1;
  clearDir(sharedBank);
  clearDir(sharedTrash);
  return { bank: sharedBank, trash: sharedTrash, base: sharedBase, port: sharedPort };
};

const useGitBank = () => {
  putAge += 0.1;
  clearDir(sharedGitBank, '.git');
  clearDir(sharedGitTrash);
  if (readFileSync(join(sharedGitBank, '.git/config'), 'utf8').includes('[remote "origin"]')) {
    g(sharedGitBank, 'remote', 'remove', 'origin');
  }
  g(sharedGitBank, 'reset', '--hard', '-q', sharedGitHead);
  return { bank: sharedGitBank, trash: sharedGitTrash, base: sharedGitBase };
};

test('serve: list+refs, read, delete to trash, restore; refuses traversal, symlinks, foreign Host, headerless mutations', async () => {
  const { bank, base, port } = useBank(), out = join(tmp(), 'outside.md');
  writeFileSync(out, 'SECRET');
  put(bank, 'knowledge/p/note-list.md', '---\nsummary:\n  - x\n  - y\n---\nbody\n');
  put(bank, 'knowledge/p/note-a.md', '---\nsource: x\ncreated: 2026-01-01\nsummary: note A\n---\nbody\n');
  put(bank, 'rules/global/r.md', 'RULE ONE, see note-a\n');
  put(bank, 'work/p/docs/x/2026-01-01-y-plan.md', 'plan\n'); put(bank, 'work/p/docs/x/2026-01-02-z-report.html', '<code>2026-01-01-y-plan.html</code>\n');
  put(bank, 'work/p/docs/x/2026-01-01-y-report.html', '<title>Hi &amp; page</title><p>hi</p>\n'); put(bank, 'work/p/docs/x/.DS_Store', 'x');
  put(bank, 'docs/q/z.json', '{}\n'); put(bank, 'knowledge/p/stray.txt', 'not a bank file\n');
  put(bank, 'work/p/backlog/a-taken.md', '# a\n- [ ] do\n'); put(bank, 'work/p/backlog/a-taken.claim', 'sess1\ncheckout: /nonexistent/bogus\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/p/backlog/b-blocked.md', '# b\n- [ ] do (blocked: x)\n'); put(bank, 'work/p/backlog/c-plain.md', '# c\n- [ ] do\n');
  symlinkSync(out, join(bank, 'rules/global/link.md'));
  /** @param {string} path @param {string} [method] @param {Record<string, string>} [h] */
  const call = (path, method = 'GET', h = /** @type {Record<string, string>} */ ({ 'x-bank': '1' })) => fetch(base + path, { method, headers: h });
  const st = async () => unpackState(await (await call('/api/state')).json());

  const stateResponse = await call('/api/state');
  const stateText = await stateResponse.text();
  let s = unpackState(JSON.parse(stateText));
  assert.ok(Buffer.byteLength(stateText) < 20000, 'fixture state payload remains small');
  const knowledgeResponse = await call('/api/tab?k=knowledge');
  const knowledgeText = await knowledgeResponse.text();
  assert.ok(Buffer.byteLength(knowledgeText) < Buffer.byteLength(stateText), 'knowledge tab is smaller than fixture state');
  assert.deepEqual(Object.keys(JSON.parse(knowledgeText)).sort(), ['knowledge/p/note-a.md', 'knowledge/p/note-list.md']);
  assert.deepEqual(s.files.map(f => f.p).sort(), ['docs/q/z.json', 'knowledge/p/note-a.md', 'knowledge/p/note-list.md', 'rules/global/r.md', 'work/p/backlog/a-taken.md', 'work/p/backlog/b-blocked.md', 'work/p/backlog/c-plain.md', 'work/p/docs/x/2026-01-01-y-plan.md', 'work/p/docs/x/2026-01-01-y-report.html', 'work/p/docs/x/2026-01-02-z-report.html']);

  /** @param {string} n */
  const stOf = n => /** @type {UnpackedFile} */ (s.files.find(f => f.p === `work/p/backlog/${n}.md`)).state;
  /** @param {string} n */
  const itOf = n => /** @type {UnpackedFile} */ (s.files.find(f => f.p === `work/p/backlog/${n}.md`));
  assert.equal(stOf('a-taken'), 'idle'); assert.equal(itOf('a-taken').drift, 'checkout missing');
  assert.equal(stOf('b-blocked'), 'open'); assert.deepEqual(itOf('b-blocked').flags, []); assert.equal(stOf('c-plain'), 'open');
  const meta = await (await call('/api/tab')).json();
  assert.equal(meta['knowledge/p/note-a.md'][0], 'note A'); assert.equal(meta['knowledge/p/note-list.md'][0], 'x y');
  const refs = await (await call('/api/refs')).json();
  assert.deepEqual(refs.refs['knowledge/p/note-a.md'], ['rules/global/r.md']); assert.deepEqual(refs.refs['work/p/docs/x/2026-01-01-y-plan.md'], ['work/p/docs/x/2026-01-02-z-report.html']); assert.deepEqual(refs.refs['work/p/docs/x/2026-01-01-y-report.html'], []);
  assert.equal(meta['rules/global/r.md'][0], 'RULE ONE, see note-a');

  assert.equal(await (await call('/api/file?p=rules/global/r.md')).text(), 'RULE ONE, see note-a\n');
  assert.equal((await call('/')).status, 200);
  const html = await call('/api/file?p=work/p/docs/x/2026-01-01-y-report.html');
  assert.equal(await html.text(), '<title>Hi &amp; page</title><p>hi</p>\n'); assert.equal(meta['work/p/docs/x/2026-01-01-y-report.html'][0], 'Hi & page'); assert.equal(meta['docs/q/z.json'][0], ''); assert.match(/** @type {string} */ (html.headers.get('content-type')), /^text\/plain/);
  const page = await call('/api/open?p=work/p/docs/x/2026-01-01-y-report.html');
  assert.match(/** @type {string} */ (page.headers.get('content-type')), /^text\/html/); assert.equal(page.headers.get('content-security-policy'), 'sandbox allow-scripts'); assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal((await call('/api/open?p=work/p/docs/x/2026-01-01-y-plan.md')).status, 404);
  assert.equal((await call('/api/file?p=knowledge/p/stray.txt')).status, 404);
  assert.equal((await call('/api/file?p=work/p/docs/x/.DS_Store')).status, 404);
  assert.equal((await call('/api/file?p=work/p/docs/x/2026-01-01-y-report.html', 'DELETE')).status, 204);
  const hid = /** @type {{ id: string }} */ ((await st()).trash.find(x => x.p === 'work/p/docs/x/2026-01-01-y-report.html')).id;
  assert.equal((await call(`/api/restore?id=${hid}&p=work/p/docs/x/2026-01-01-y-report.html`, 'POST')).status, 204);
  assert.ok(existsSync(join(bank, 'work/p/docs/x/2026-01-01-y-report.html')));

  for (const p of ['../outside.md', 'rules/global/link.md', 'rules/global', 'x.md', '/etc/hosts'])
    assert.equal((await call(`/api/file?p=${encodeURIComponent(p)}`, 'DELETE')).status, 404, p);
  assert.ok(existsSync(out));
  assert.equal(await raw(port, '/api/state', 'evil.com'), 403);
  assert.equal((await call('/api/file?p=knowledge/p/note-a.md', 'DELETE', {})).status, 403);
  assert.ok(existsSync(join(bank, 'knowledge/p/note-a.md')));

  assert.equal((await call('/api/file?p=knowledge/p/note-a.md', 'DELETE')).status, 204);
  assert.ok(!existsSync(join(bank, 'knowledge/p/note-a.md')));
  s = await st();
  assert.deepEqual(s.trash.map(x => x.p), ['knowledge/p/note-a.md']);
  const { id } = s.trash[0];

  assert.equal((await call(`/api/restore?id=${id}&p=../outside.md`, 'POST')).status, 400);
  put(bank, 'knowledge/p/note-a.md', 'new\n');
  assert.equal((await call(`/api/restore?id=${id}&p=knowledge/p/note-a.md`, 'POST')).status, 409);
  put(bank, 'knowledge/p/note-a.md', ''); await call('/api/file?p=knowledge/p/note-a.md', 'DELETE');
  assert.equal((await call(`/api/restore?id=${id}&p=knowledge/p/note-a.md`, 'POST')).status, 204);
  assert.equal((await call('/api/file?p=knowledge/p/note-a.md')).status, 200);
  assert.equal((await call(`/api/restore?id=${id}&p=knowledge/p/note-a.md`, 'POST')).status, 404);
  assert.equal((await st()).trash.length, 1);
  const id2 = (await st()).trash[0].id;
  rmSync(join(bank, 'knowledge/p/note-a.md')); symlinkSync(join(tmp(), 'gone.md'), join(bank, 'knowledge/p/note-a.md'));
  assert.equal((await call(`/api/restore?id=${id2}&p=knowledge/p/note-a.md`, 'POST')).status, 409);
});

test('serve: the static dashboard routes are retired', async () => {
  const { base } = useBank();
  assert.equal((await fetch(`${base}/api/dashboard?project=p`)).status, 404);
  assert.equal((await fetch(`${base}/api/dashboard/regenerate`, { method: 'POST', headers: { 'x-bank': '1' } })).status, 404);
});

test('serve: state flags curated/dead/done', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/log/archive/a.md', 'log A content\n');
  put(bank, 'work/p/log/b.md', 'log B uncurated content\n');
  put(bank, 'work/p/log/archive/arch.md', 'archived log content without fm\n');
  put(bank, 'work/p/log/x-stub-1.md', 'stub content\n');
  put(bank, 'knowledge/p/old.md', '---\ninvalid_at: 2026-01-01\nsummary: old\n---\nbody\n');
  put(bank, 'knowledge/p/active.md', '---\nsummary: active\n---\nbody\n');
  put(bank, 'work/p/backlog/done/z-2026-10-01.md', '# done item\n');
  put(bank, 'work/p/backlog/open.md', '# open item\n- [ ] do\n');

  const s = unpackState(await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json());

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
});

test('serve: skills layer is listed and deletable/restorable; backlog items carry explicit status, assignee, waitsOn, drift and no Todo-text flags', async () => {
  const { bank, base } = useBank(), sk = 'skills/global/my-skill/SKILL.md';
  put(bank, sk, '---\nname: my-skill\ndescription: d\n---\nbody\n');
  put(bank, 'work/p/backlog/todo-item.md', '---\nkind: feat\nstatus: todo\nwaits-on: blocker\n---\n# todo\n- [ ] do when x happens\n');
  put(bank, 'work/p/backlog/run-drift.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# rd\n- [ ] do\n');
  put(bank, 'work/p/backlog/run-drift.claim', 'sess1\ncheckout: /nonexistent/bogus\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/p/backlog/blk-item.md', '---\nkind: fix\nstatus: blocked\nassignee: dispatcher\n---\n# pb\n- [ ] do\n');
  put(bank, 'work/p/backlog/plain.md', '---\nstatus: ready\nassignee: claude\n---\n# plain\n- [ ] do (blocked: y)\n- [ ] more when x\n');
  /** @param {string} path @param {string} [method] */
  const call = (path, method = 'GET') => fetch(base + path, { method, headers: { 'x-bank': '1' } });
  const st = async () => unpackState(await (await call('/api/state')).json());
  let s = await st();
  assert.deepEqual(s.kinds, ['rules', 'knowledge', 'work', 'docs', 'skills']);
  assert.ok(s.files.some(f => f.p === sk));
  const skf = /** @type {UnpackedFile} */ (s.files.find(f => f.p === sk));
  assert.equal(skf.dir, undefined);
  assert.equal((await (await call('/api/tab?k=skills')).json())[sk][0], 'd');
  /** @param {string} n */
  const byId = n => /** @type {UnpackedFile} */ (s.files.find(f => f.p === `work/p/backlog/${n}.md`));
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
});

test('serve: /api/search returns hits and handles empty q', async () => {
  const bank = tmp(), trash = join(tmp(), 'trash');
  put(bank, 'knowledge/p/note.md', '---\nsummary: note about quokka\n---\nDistinctiveQuokkaWord in body\n');

  const srv = spawnProc('node', [SCRIPT, '0', '--no-open'], {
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
    const port = +/** @type {RegExpMatchArray} */ (String(line).match(/:(\d+)/))[1], base = `http://127.0.0.1:${port}`;
    const searchRes = await (await fetch(`${base}/api/search?q=DistinctiveQuokkaWord`)).json();
    assert.ok(typeof searchRes.status === 'string');
    assert.ok(Array.isArray(searchRes.hits));
    assert.ok(searchRes.hits.some(/** @param {{ path: string }} h */ h => h.path === 'knowledge/p/note.md'));

    const emptyRes = await (await fetch(`${base}/api/search?q=`)).json();
    assert.deepEqual(emptyRes, { status: '', hits: [] });

    const noQRes = await (await fetch(`${base}/api/search`)).json();
    assert.deepEqual(noQRes, { status: '', hits: [] });
  } finally { srv.kill(); }
});

test('serve: walk never follows a symlinked dir, and a symlinked .md whose target is inside the bank is not listed either', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/p/real.md', 'real note\n');
  put(bank, 'knowledge/p/inner.md', 'inner note\n');
  symlinkSync(join(bank, 'knowledge/p/real.md'), join(bank, 'knowledge/p/alias.md'));
  symlinkSync(join(bank, 'knowledge/p'), join(bank, 'knowledge/loop'), 'dir');
  const s = unpackState(await (await fetch(`${base}/api/state`)).json());
  assert.deepEqual(s.files.map(f => f.p).sort(), ['knowledge/p/inner.md', 'knowledge/p/real.md']);
});

test('bank.mjs ui dispatch starts the server and serves /', async () => {
  const bank = tmp(); put(bank, 'rules/global/r.md', 'R\n');
  const srv = spawnProc('node', [new URL('../../bank.mjs', import.meta.url).pathname, 'ui', '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: join(tmp(), 'trash') } });
  try {
    const m = await srv.waitFor(/:(\d+)/);
    assert.equal((await fetch(`http://127.0.0.1:${m[1]}/`)).status, 200);
  } finally { srv.kill('SIGKILL'); }
});

test('serve: POST /api/commit without x-bank header returns 403', async () => {
  const { base } = useBank();
  const res = await fetch(`${base}/api/commit`, { method: 'POST' });
  assert.equal(res.status, 403);
});

test('serve: POST /api/commit creates snapshot commit and clears dirty count', async () => {
  const { bank, base } = useGitBank();

  put(bank, 'knowledge/x/note.md', '# Note\n');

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
});

test('serve: POST /api/commit on clean bank returns committed: false', async () => {
  const { base } = useGitBank();
  const res = await fetch(`${base}/api/commit`, { method: 'POST', headers: { 'x-bank': '1' } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.committed, false);
  assert.equal(body.stop, false);
  assert.equal(body.code, 0);
});

test('serve: POST /api/commit returns 500 outside a git repo and 409 during a merge, with the sync message and nothing committed', async () => {
  const { bank: plain, base: plainBase } = useBank();
  put(plain, 'knowledge/x/note.md', '# Note\n');
  const notRepo = await fetch(`${plainBase}/api/commit`, { method: 'POST', headers: { 'x-bank': '1' } });
  assert.equal(notRepo.status, 500);
  const notRepoBody = await notRepo.json();
  assert.equal(notRepoBody.committed, false);
  assert.deepEqual(notRepoBody.messages, ['bank sync: not a git repository']);
  assert.equal(existsSync(join(plain, '.git')), false);

  const { bank, base } = useGitBank();
  const head = g(bank, 'rev-parse', 'HEAD').trim();
  writeFileSync(join(bank, '.git/MERGE_HEAD'), head + '\n');
  try {
    put(bank, 'knowledge/x/note.md', '# Note\n');
    const merging = await fetch(`${base}/api/commit`, { method: 'POST', headers: { 'x-bank': '1' } });
    assert.equal(merging.status, 409);
    const mergingBody = await merging.json();
    assert.equal(mergingBody.committed, false);
    assert.deepEqual(mergingBody.messages, ['bank sync: merge in progress, skipped (finish or abort it)']);
    assert.equal(g(bank, 'rev-parse', 'HEAD').trim(), head);
  } finally { rmSync(join(bank, '.git/MERGE_HEAD'), { force: true }); }
});

test('serve: POST /api/commit holds back file with secret', async () => {
  const { bank, base } = useGitBank();

  put(bank, 'knowledge/x/safe.md', '# Safe note\n');
  put(bank, 'knowledge/x/leaky.md', '# Leaky\napi_key: sk-123456789012345678901234\n');

  const res = await fetch(`${base}/api/commit`, { method: 'POST', headers: { 'x-bank': '1' } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.committed, true);
  assert.ok(body.held.includes('knowledge/x/leaky.md'));

  const stAfter = unpackState(await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json());
  assert.equal(stAfter.dirty, 0);
  assert.deepEqual(stAfter.held, [{ p: 'knowledge/x/leaky.md', secret: 'api key sk-' }]);

  const ls = g(bank, 'ls-files').split('\n').filter(Boolean);
  assert.ok(ls.includes('knowledge/x/safe.md'));
  assert.ok(!ls.includes('knowledge/x/leaky.md'));
});

test('serve: /api/check returns checkData and /api/context reads and writes the switch file', async () => {
  const { bank, base } = useBank();
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  put(bank, 'rules/p/r.md', 'PROJECT RULE\n');
  /** @param {string} q @param {Record<string, string>} [h] */
  const post = (q, h = /** @type {Record<string, string>} */ ({ 'x-bank': '1' })) => fetch(`${base}/api/context?${q}`, { method: 'POST', headers: h });

  const c = await (await fetch(`${base}/api/check`)).json();
  assert.ok(Array.isArray(c.bad) && Array.isArray(c.warn));
  assert.equal(c.limit, cfgDefault('context.total_warn_chars'));
  assert.ok(c.sizes.some(/** @param {{ scope: string }} z */ z => z.scope === 'global'));
  assert.ok(c.shared.glossary > 0 && c.shared.protocol > 0 && c.shared.globalRules > 0 && c.shared.globalSkills >= 0);
  assert.ok(c.sizes.some(/** @param {{ scope: string }} z */ z => z.scope === 'p'));
  const t0 = c.sizes.find(/** @param {{ scope: string }} z */ z => z.scope === c.scope).session;

  let x = await (await fetch(`${base}/api/context`)).json();
  assert.deepEqual(x.switchable, ['rules', 'index', 'skills']);
  assert.deepEqual(x.off, []);
  assert.ok(!('chars' in x));

  x = await (await post('name=index&set=off')).json();
  assert.deepEqual(x.off, ['index']);
  const s1 = (await (await fetch(`${base}/api/check`)).json()).sizes.find(/** @param {{ scope: string }} z */ z => z.scope === c.scope);
  assert.equal(s1.session, t0 - s1.index);
  assert.equal(readFileSync(join(bank, '.cache/context-off'), 'utf8'), 'index\n');
  const cli = spawnBank(['context', 'index'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp() });
  assert.equal(cli.stdout, '');

  x = await (await post('name=index&set=on')).json();
  assert.deepEqual(x.off, []);

  assert.equal((await post('name=glossary&set=off')).status, 400);
  assert.equal((await post('name=index&set=maybe')).status, 400);
  assert.equal((await post('name=index&set=off', {})).status, 403);
});

test('serve: /api/context shared sizes equal checkData shared, follow rule edits, and toggles show on the next GET', async () => {
  const { bank, base } = useBank();
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  /** @param {string} q */
  const post = q => fetch(`${base}/api/context?${q}`, { method: 'POST', headers: { 'x-bank': '1' } });
  const ctx = async () => await (await fetch(`${base}/api/context`)).json();

  const c0 = await ctx();
  assert.deepEqual(c0.shared, (await (await fetch(`${base}/api/check`)).json()).shared);

  put(bank, 'rules/global/r2.md', 'A SECOND RULE WITH MORE TEXT\n');
  const c1 = await ctx();
  assert.ok(c1.shared.globalRules > c0.shared.globalRules, 'edited rules change shared sizes');
  assert.deepEqual(c1.shared, (await (await fetch(`${base}/api/check`)).json()).shared);

  assert.deepEqual((await ctx()).off, []);
  await post('name=rules&set=off');
  assert.deepEqual((await ctx()).off, ['rules']);
  await post('name=skills&set=off&group=subagent');
  assert.deepEqual((await ctx()).subagent.off, ['skills']);
  await post('name=rules&set=on');
  assert.deepEqual((await ctx()).off, []);
});

test('serve: /api/check filters bad/warn to the scope param, sizes stay all-scope', async () => {
  const { bank, base } = useBank();
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  put(bank, 'knowledge/p/bad-p.md', 'no frontmatter');
  put(bank, 'knowledge/q/bad-q.md', 'no frontmatter');
  put(bank, 'knowledge/global/big.md', `---\nsource: s\ncreated: 2026-01-01\nsummary: big\n---\n${'x'.repeat(10100)}\n`);
  /** @param {string} [scope] */
  const get = async scope => await (await fetch(`${base}/api/check${scope ? `?scope=${scope}` : ''}`)).json();

  const p = await get('p'), gl = await get('global');
  assert.ok(p.bad.some(/** @param {string} m */ m => m.includes('knowledge/p/bad-p.md')), 'project scope shows its own bad');
  assert.ok(!p.bad.some(/** @param {string} m */ m => m.includes('knowledge/q/bad-q.md')), 'project scope hides other projects');
  assert.ok(p.warn.some(/** @param {string} m */ m => m.includes('knowledge/global/big.md')), 'project scope keeps global warns');
  assert.ok(gl.warn.some(/** @param {string} m */ m => m.includes('knowledge/global/big.md')), 'global scope shows global warns');
  assert.ok(!gl.bad.some(/** @param {string} m */ m => m.includes('knowledge/p/')) && !gl.warn.some(/** @param {string} m */ m => m.includes('knowledge/p/')), 'global scope hides project messages');
  assert.ok(p.sizes.some(/** @param {{ scope: string }} z */ z => z.scope === 'q') && gl.sizes.some(/** @param {{ scope: string }} z */ z => z.scope === 'p'), 'sizes still cover every scope');

  const cli = spawnBank(['check'], { env: { ...process.env, HOME: SRV_HOME, MEMORY_BANK: bank }, cwd: mkrepo('p') });
  const [head] = String(cli.stdout).split('\n');
  const m = /** @type {RegExpMatchArray} */ (head.match(/bank check: (\d+) error, (\d+) warn/));
  assert.ok(m, `CLI header: ${head}`);
  assert.equal(+m[1], p.bad.length); assert.equal(+m[2], p.warn.length);
});

test('serve: /api/check row carries parts and session that move with the switches', async () => {
  const { bank, base } = useBank();
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  put(bank, 'knowledge/p/n.md', '---\nsource: x\ncreated: 2026-01-01\nsummary: NOTE\n---\nbody\n');
  /** @param {string} q */
  const post = q => fetch(`${base}/api/context?${q}`, { method: 'POST', headers: { 'x-bank': '1' } });
  const rowOf = async () => { const c = await (await fetch(`${base}/api/check`)).json(); return { c, row: c.sizes.find(/** @param {{ scope: string }} z */ z => z.scope === c.scope) }; };

  let { c, row } = await rowOf();
  assert.ok(row.parts);
  const sh = c.shared;
  /** @param {{ parts: { rules: number, skills: number, index: number } }} r */
  const sum = r => sh.glossary + sh.protocol + sh.globalRules + sh.globalSkills + r.parts.rules + r.parts.skills + r.parts.index;
  assert.equal(row.session, sum(row));

  const before = row;
  await post('name=index&set=off');
  ({ row } = await rowOf());
  assert.equal(row.parts.index, 0);
  assert.equal(row.session, before.session - before.index);

  const mid = row;
  await post('name=rules&set=off');
  ({ row } = await rowOf());
  assert.equal(row.parts.rules, 0);
  assert.equal(row.session, mid.session - mid.parts.rules);
});

test('serve: /api/context group=subagent reads and writes context-off-subagent, rejects works', async () => {
  const { bank, base } = useBank();
  put(bank, 'rules/global/r.md', 'RULE ONE\n');
  /** @param {string} q */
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
  assert.ok(!existsSync(join(bank, '.cache/context-off')));

  x = await (await post('name=rules&set=off')).json();
  assert.deepEqual(x.off, ['rules']);
  assert.deepEqual(x.subagent.off, ['skills']);

  assert.equal((await post('name=works&set=off&group=subagent')).status, 400);
  assert.equal(readFileSync(subFile, 'utf8'), 'skills\n');
  assert.equal((await post('name=skills&set=on&group=nope')).status, 400);

  const cli = spawnBank(['context', 'status'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp() });
  assert.match(cli.stdout, /subagent off: skills; on: rules/);
});

test('serve: backlog files carry frontmatter kind; unknown kind, legacy fix- id without kind, and non-backlog files have none', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/zzz.md', '---\nkind: decision\n---\n# z\n- [ ] do\n');
  put(bank, 'work/p/backlog/crlf.md', '---\r\nkind: fix\r\n---\r\n# c\r\n- [ ] do\r\n');
  put(bank, 'work/p/backlog/bogus.md', '---\nkind: bogus\n---\n# b\n- [ ] do\n');
  put(bank, 'work/p/backlog/fix-old.md', '# o\n- [ ] do\n');
  put(bank, 'work/p/backlog/done/old-done-2026-10-01.md', '---\nkind: feat\n---\n# d\n');
  put(bank, 'work/p/docs/x/2026-01-01-y-plan.md', '---\nkind: feat\n---\nplan\n');
  const s = unpackState(await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json());
  const byP = Object.fromEntries(s.files.map(f => [f.p, f]));
  assert.equal(byP['work/p/backlog/zzz.md'].kind, 'decision');
  assert.equal(byP['work/p/backlog/crlf.md'].kind, 'fix');
  assert.equal(byP['work/p/backlog/bogus.md'].kind, undefined);
  assert.equal(byP['work/p/backlog/fix-old.md'].kind, undefined);
  assert.equal(byP['work/p/backlog/done/old-done-2026-10-01.md'].kind, 'feat');
  assert.equal(byP['work/p/docs/x/2026-01-01-y-plan.md'].kind, undefined);
});

test('ui: workType supports draft and preserves historical doc types', async () => {
  assert.match(SERVE_CSS(), /\.chip-t-draft \{/);
  const { workType } = uiFilesCore;
  for (const t of ['plan', 'draft', 'proposal', 'spec', 'report', 'design', 'eval', 'audit', 'decision']) {
    assert.equal(workType(`work/p/docs/x/2026-11-22-y-${t}.md`), t, t);
  }
  assert.equal(workType('work/p/docs/x/2026-11-22-y-draft.html'), 'draft');
  assert.equal(workType('work/p/docs/x/2026-11-22-notes.md'), 'doc');
  assert.equal(workType('work/p/log/2026-11-22-1000-s.md'), 'log');
  assert.equal(workType('work/p/log/2026-11-22-1000-stub-abc12345.md'), 'stub');
  assert.equal(workType('work/p/backlog/item.md'), 'backlog');
  assert.equal(workType('docs/p/proposals/2026-11-22-x-proposal.md'), '');

  /** @param {string} tag @param {string} [id] */
  const makeNode = (tag, id = '') => {
    const node = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      title: '',
      textContent: '',
      value: '',
      checked: false,
      style: /** @type {Record<string, string>} */ ({}),
      children: /** @type {unknown[]} */ ([]),
      attrs: /** @type {Record<string, string>} */ ({}),
      get firstChild() { return node.children[0] || null; },
      classList: {
        toggle() {}, add() {}, remove() {},
        /** @param {string} c */
        contains: c => node.className.split(/\s+/).includes(c),
      },
      /** @param {string} k @param {unknown} v */
      setAttribute(k, v) { node.attrs[k] = String(v); },
      /** @param {string} k */
      getAttribute(k) { return node.attrs[k] ?? null; },
      /** @param {...unknown} xs */
      append(...xs) {
        for (const x of xs) if (x != null && x !== false) node.children.push(typeof x === 'string' ? { nodeType: 3, textContent: x, children: [] } : x);
      },
      /** @param {...unknown} xs */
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
  try {
    await runPage({
      document: {
        documentElement: { dataset: /** @type {Record<string, string>} */ ({}) },
        /** @param {string} id */
        getElementById: id => ids.get(id) || makeNode('div', id),
        /** @param {string} tag */
        createElement: tag => makeNode(tag),
      },
      window: {},
      location: { hash: '' },
      localStorage: { getItem: () => null, setItem() {} },
      fetch: () => new Promise(() => {}),
      Event: class Event {
        /** @param {string} t */
        constructor(t) { this.type = t; }
      },
    });
    uiState.ui.S = { bank: '/bank', curate: '', files: [], trash: [], kinds: [] };
    const rows = [
      uiFilesView.row(/** @type {any} */ ({ p: 'work/p/docs/x/2026-11-22-y-draft.md', dir: 'work/p/docs/x', summary: '', created: '2026-11-22', mtime: '2026-11-22' }), false),
      uiFilesView.row(/** @type {any} */ ({ p: 'work/p/docs/x/2026-11-22-y-proposal.md', dir: 'work/p/docs/x', summary: '', created: '2026-11-22', mtime: '2026-11-22' }), false),
    ];
    /** @param {any} n @param {(n: any) => boolean} pred @param {any[]} [out] */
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
  } finally {
    restoreGlobals();
  }
});

test('serve: /api/state reports closed PR drift on review with worktree, no drift on running review-fix loop, and worktree missing drift', async () => {
  const { bank, base } = useBank(), repo = mkrepo('srvd', 'main'), cd = realpathSync(join(repo, '.git'));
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
  const s = unpackState(await (await fetch(`${base}/api/state`, { headers: { 'x-bank': '1' } })).json());
  /** @param {string} n */
  const byId = n => /** @type {UnpackedFile} */ (s.files.find(f => f.p === `work/srvd/backlog/${n}.md`));
  assert.equal(byId('rev-closed').drift, 'closed PR');
  assert.equal(byId('rev-closed').pr, 12);
  assert.equal(byId('run-fix').drift, '');
  assert.equal(byId('run-fix').pr, 15);
  assert.equal(byId('run-nowt').drift, 'worktree missing');
  assert.equal(byId('run-nowt').pr, 16);
});

test('serve: GET /api/guards lists guards with counts, fm and body; read-only', async () => {
  const { bank, base } = useBank();
  putGuard(bank, 'global', 'g-one', { fm: { effect: 'block', behaviour: 'stop it' }, body: 'BODY ONE' });
  putGuard(bank, 'p', 'g-two');
  const dir = putGuard(bank, 'q', 'g-nofm');
  writeFileSync(join(dir, 'GUARD.md'), 'no frontmatter\n');
  await putSignals(bank, 'global', [{ guard: 'g-one', version: 'ffffffff', kind: 'run' }, { guard: 'g-one', version: 'ffffffff', kind: 'fire' }]);
  const get = async () => { const res = await fetch(base + '/api/guards'); assert.equal(res.status, 200); return res.json(); };

  const rows = await get();
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(/** @param {{ scope: string, id: string }} r */ r => `${r.scope}/${r.id}`), ['global/g-one', 'p/g-two', 'q/g-nofm']);
  const [one, two, nofm] = rows;
  assert.equal(one.effect, 'block'); assert.equal(one.runs, 1); assert.equal(one.fires, 1); assert.equal(one.errors, 0);
  assert.notEqual(one.last, '-'); assert.equal(one.behaviour, 'stop it'); assert.equal(one.fm.event, 'before-tool'); assert.equal(one.body.trim(), 'BODY ONE');
  assert.equal(two.runs, 0); assert.equal(two.last, '-');
  assert.deepEqual(nofm.fm, {});
  assert.deepEqual(one.event, ['before-tool']); assert.deepEqual(nofm.event, []);
  assert.equal((await fetch(base + '/api/guards', { method: 'POST', headers: { 'x-bank': '1' } })).status, 404);
  assert.equal((await fetch(base + '/api/guards', { method: 'DELETE', headers: { 'x-bank': '1' } })).status, 404);

  useBank();
  assert.deepEqual(await get(), []);

  const { bank: lone } = useBank();
  putGuard(lone, 'global', 'solo');
  const [solo] = await get();
  assert.equal(solo.runs, 0); assert.equal(solo.fires, 0); assert.equal(solo.errors, 0); assert.equal(solo.last, '-');
});

test('serve: GET /api/guards with unreadable signals returns 200 and zero counts', async () => {
  const { bank, base } = useBank();
  putGuard(bank, 'global', 'g-sig');
  await putSignals(bank, 'global', [{ guard: 'g-sig', version: 'ffffffff', kind: 'run' }, { guard: 'g-sig', version: 'ffffffff', kind: 'fire' }]);
  const sigDir = join(bank, '.cache/guards/global');
  assert.equal(readdirSync(sigDir).some(f => f.endsWith('.jsonl')), true);
  chmodSync(sigDir, 0o000);
  try {
    const res = await fetch(base + '/api/guards');
    assert.equal(res.status, 200);
    const [row] = await res.json();
    assert.equal(row.id, 'g-sig');
    assert.equal(row.runs, 0); assert.equal(row.fires, 0); assert.equal(row.errors, 0); assert.equal(row.last, '-');
  } finally { chmodSync(sigDir, 0o755); }
});

const serveHtml = () => INDEX_HTML;
/** @param {string} html @param {string} name */
const fnSrc = (html, name) => {
  const at = html.indexOf(`function ${name}`);
  assert.ok(at > 0, `${name} exists`);
  const end = html.indexOf('\n}\n', at);
  return html.slice(at, end === -1 ? html.length : end);
};

test('ui: #guards routes to the guards view grouped by moment with closed declarations, not on dashboard or tabs', async () => {
  const { bank, base } = useBank();
  putGuard(bank, 'global', 'g-blk', { fm: { event: 'before-tool', effect: 'block', behaviour: 'block rm' }, body: 'stop rm' });
  putGuard(bank, 'p', 'g-inj', { fm: { event: 'prompt-submit', effect: 'inject', behaviour: 'inject hint' }, body: 'remember hint' });
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const viewsEl = dom.byId.get('views');
    assert.ok(viewsEl);
    const views = viewsEl.querySelectorAll('button[data-view]').map(b => b.getAttribute('data-view'));
    assert.ok(views.includes('guards'));
    const kindsEl = dom.byId.get('kinds');
    assert.ok(kindsEl);
    assert.ok(!kindsEl.querySelectorAll('button[data-val]').some(b => b.getAttribute('data-val') === 'guards'));
    const r = dom.byId.get('r');
    assert.ok(r);
    assert.ok(!r.textAll().includes('g-blk'), 'dashboard does not render guards');

    dom.location.hash = '#guards';
    await dom.settled();
    assert.ok(dom.requests.includes('/api/guards'));
    const text = r.textAll();
    assert.ok(text.includes('before-tool') && text.includes('g-blk') && text.includes('block rm'));
    assert.ok(text.includes('prompt-submit') && text.includes('g-inj') && text.includes('inject hint'));
    assert.ok(r.querySelector('.chip-eff-block'), 'block chip rendered');
    assert.ok(r.querySelector('.chip-eff-inject'), 'inject chip rendered');
    const decls = r.querySelectorAll('details');
    assert.equal(decls.length, 2);
    for (const d of decls) assert.equal(d.open, false, 'declaration closed by default');
  } finally {
    await dom?.dispose();
  }
});

test('ui: Subagents is one compact row, switches keep their aria-labels', async () => {
  const { bank, base } = useBank();
  put(bank, 'rules/global/r.md', 'rule one\n');
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    dom.location.hash = '#config';
    await dom.settled();

    const r = dom.byId.get('r');
    assert.ok(r);
    const subRows = r.querySelectorAll('.sub-row');
    assert.equal(subRows.length, 1, 'one compact Subagents row');
    const subRow = subRows[0];
    assert.equal(subRow.querySelector('.sub-label')?.textContent, 'Subagents');
    const subSwitches = subRow.querySelectorAll('button[role="switch"]');
    assert.deepEqual(subSwitches.map(b => b.getAttribute('aria-label')), ['subagent rules', 'subagent skills']);
    assert.deepEqual(subSwitches.map(b => b.getAttribute('aria-checked')), ['true', 'true']);

    const allSwitches = r.querySelectorAll('button[role="switch"]');
    assert.deepEqual(allSwitches.map(b => b.getAttribute('aria-label')), ['rules', 'index', 'skills', 'subagent rules', 'subagent skills']);

    subSwitches[1].click();
    await dom.settled();
    assert.ok(dom.requests.includes('/api/context?name=skills&set=off&group=subagent'));
    const updatedSubRow = r.querySelector('.sub-row');
    assert.ok(updatedSubRow);
    const updatedSub = updatedSubRow.querySelectorAll('button[role="switch"]');
    assert.deepEqual(updatedSub.map(b => b.getAttribute('aria-checked')), ['true', 'false']);
    assert.equal(r.querySelectorAll('.sub-sw')[1].classList.contains('off'), true);
  } finally {
    await dom?.dispose();
  }
});

/** @param {string} base */
const stateOf = async base => { const res = await fetch(base + '/api/state'); assert.equal(res.status, 200); return unpackState(await res.json()); };

test('serve: /api/state carries curate notice line', async () => {
  const { bank, base } = useBank();
  put(bank, '.cache/curate/bg-skip.json', JSON.stringify({ project: 'zz', reason: 'no-key', at: Date.now() }));
  assert.match(/** @type {string} */ ((await stateOf(base)).curate), /bg curate skipped: no-key/);
  useBank();
  assert.equal((await stateOf(base)).curate, '');
});

test('serve: /api/state ahead counts unpushed commits, null without upstream', async () => {
  const { bank, base } = useGitBank(), remote = tmp();
  assert.equal((await stateOf(base)).ahead, null);
  g(remote, 'init', '--bare', '-q');
  g(bank, 'remote', 'add', 'origin', remote);
  g(bank, 'push', '-q', '-u', 'origin', 'HEAD');
  assert.equal((await stateOf(base)).ahead, 0);
  g(bank, 'commit', '-q', '--allow-empty', '-m', 'x');
  assert.equal((await stateOf(base)).ahead, 1);
});

test('serve: delete refuses a log or stub in work/<p>/log/, allows other files and the archive', async () => {
  const { bank, base } = useBank();
  const lg = 'work/p/log/2026-11-14-1000-x.md', stub = 'work/p/log/2026-11-14-1000-stub-abcdefgh.md', old = 'work/p/log/archive/2026-11-01-0900-old.md';
  for (const p of [lg, stub, old, 'work/p/state.md']) put(bank, p, 'x\n');
  /** @param {string} p */
  const del = p => fetch(`${base}/api/file?p=${encodeURIComponent(p)}`, { method: 'DELETE', headers: { 'x-bank': '1' } });
  for (const p of [lg, stub]) { assert.equal((await del(p)).status, 403, p); assert.ok(existsSync(join(bank, p)), p); }
  for (const p of [old, 'work/p/state.md']) assert.equal((await del(p)).status, 204, p);
});

test('ui: Kanban is a view-bar view (not in #kinds), shares /api/state state/flags model, and allows wrapped chips', () => {
  const html = serveHtml();
  const hdr = html.slice(html.indexOf('<header id=hdr>'), html.indexOf('</header>'));
  const tabs = html.slice(html.indexOf('id=kinds'), html.indexOf('</div>', html.indexOf('id=kinds')));
  assert.match(hdr, /<button[^>]*data-view="kanban"[^>]*>\s*Kanban\s*<\/button>/);
  assert.doesNotMatch(tabs, /data-val="kanban"/);
  const boardSrc = readFileSync(new URL('../ui/views/kanban/board.mjs', import.meta.url), 'utf8');
  assert.match(boardSrc, /import\s*\{[^}]*\bKANBAN_STATES\b[^}]*\}\s*from\s*'\.\.\/\.\.\/core\/chips\.mjs'/);
  const fn = fnSrc(boardSrc, 'kanbanView');
  assert.doesNotMatch(fn, /innerHTML/);
  assert.match(fn, /filterFiles\('kanban'\)/);
  assert.doesNotMatch(fn, /fetch\(|api\(['"]\/api\/(?!state)/);
  assert.match(fnSrc(MAIN_SRC(), 'hashFile'), /p === 'kanban'[\s\S]*kanbanView\(/);
  const css = SERVE_CSS();
  const chipCss = (css.match(/\.chip\s*\{([^}]*)\}/) || [])[1];
  assert.ok(chipCss, '.chip rule');
  assert.doesNotMatch(chipCss, /(?:^|[\s;])height:/);
  assert.match(chipCss, /min-height:\s*18px/);
  assert.match(chipCss, /max-width:\s*100%/);
  assert.match(chipCss, /overflow-wrap:\s*anywhere/);
  assert.match(css, /\.d-body\s*\{[^}]*min-width:\s*0/);
  const narrowCss = css.slice(css.indexOf('@media (max-width: 800px)'), css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(narrowCss, /#r:has\(>\s*\.kanban\)\s*\{[^}]*align-items:\s*flex-start/);
  assert.match(narrowCss, /\.kanban-board\s*\{[^}]*flex:\s*none/);
});

/**
 * @typedef {{
 *   tagName: string, id: string, _a: Map<string, string>, _ls: Map<string, Array<(ev: unknown) => void>>,
 *   children: DomNode[], style: Record<string, string>, value: string, checked: boolean, disabled: boolean,
 *   open: boolean, hidden: boolean, tabIndex: number, scrollTop: number, textContent: string, _cls: string, title: string,
 *   href: string, _html?: string, onclick?: ((ev: unknown) => void) | null, onkeydown?: ((ev: unknown) => void) | null, oninput?: (() => void) | null, onchange?: (() => void) | null, ondrop?: ((ev: unknown) => void) | null, className: string,
 *   classList: { _s: Set<string>, _set(c: string): void, add(...xs: string[]): void, remove(...xs: string[]): void, toggle(x: string, f?: boolean): boolean, contains(x: string): boolean },
 *   setAttribute(n: string, v: unknown): void, getAttribute(n: string): string | null,
 *   append(...xs: unknown[]): void, replaceChildren(...xs: unknown[]): void,
 *   addEventListener(t: string, fn: (ev: unknown) => void): void, dispatchEvent(ev: { type: string }): void,
 *   click(): void, focus(): void, scrollIntoView(): void, readonly firstChild: DomNode | null,
 *   innerHTML: string, querySelectorAll(sel: string): DomNode[], querySelector(sel: string): DomNode | null, textAll(): string
 * }} DomNode
 */
/** @param {string} html @param {string} base */
function createDom(html, base) {
  /** @type {Map<string, DomNode>} */
  const byId = new Map();
  /** @param {DomNode} el @param {string} n @param {unknown} [v] */
  const attrs = (el, n, v) => v === undefined ? el._a.get(n) : el._a.set(n, String(v));
  /** @param {string} tag @param {string} [id] @returns {DomNode} */
  const mk = (tag, id = '') => {
    /** @type {DomNode} */
    const e = {
      tagName: tag.toUpperCase(), id, _a: new Map(), _ls: new Map(), children: [], style: {},
      value: '', checked: false, disabled: false, open: false, hidden: false, tabIndex: -1, scrollTop: 0,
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
      getAttribute(n) { return /** @type {string | undefined} */ (attrs(this, n)) ?? null; },
      append(...xs) { for (const x of xs) if (x != null && x !== false) this.children.push(typeof x === 'string' ? /** @type {DomNode} */ (/** @type {unknown} */ ({ nodeType: 3, textContent: x, children: [] })) : /** @type {DomNode} */ (x)); },
      replaceChildren(...xs) { this.children = []; this.append(...xs); },
      addEventListener(t, fn) { /** @type {Array<(ev: unknown) => void>} */ (this._ls.get(t) || this._ls.set(t, []).get(t)).push(fn); },
      dispatchEvent(ev) { for (const fn of this._ls.get(ev.type) || []) fn(ev); },
      click() { this.onclick?.({ stopPropagation() {} }); },
      focus() {}, scrollIntoView() {},
      get firstChild() { return this.children[0] || null; },
      set innerHTML(v) { this._html = String(v); this.children = []; },
      get innerHTML() { return this._html || ''; },
      querySelectorAll(sel) {
        /** @param {DomNode} x @param {string} part */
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
        /** @type {DomNode[]} */
        const out = [];
        /** @param {DomNode} n */
        const walk = n => { for (const c of n.children || []) { if (matchOne(c, sel)) out.push(c); walk(c); } };
        walk(this); return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      textAll() { return (this.textContent || '') + (this.children || []).map(c => c.textAll ? c.textAll() : c.textContent || '').join(' '); },
    };
    if (id) byId.set(id, e);
    return e;
  };
  const scriptAt = html.indexOf('<script type=module');
  const bodyHtml = scriptAt === -1 ? html : html.slice(0, scriptAt);
  for (const m of bodyHtml.matchAll(/<([a-zA-Z0-9]+)\b([^>]*\bid=(?:"([^"]+)"|([a-zA-Z0-9_-]+))[^>]*)>/g)) {
    const node = mk(m[1], m[3] || m[4]);
    const al = m[2].match(/\baria-label="([^"]*)"/);
    if (al) node.setAttribute('aria-label', al[1]);
  }
  const kinds = /** @type {DomNode} */ (byId.get('kinds'));
  for (const m of /** @type {RegExpMatchArray} */ (html.match(/<div id=kinds[\s\S]*?<\/div>/))[0].matchAll(/<button([^>]*)>([^<]*)<\/button>/g)) {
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
  const hdr = byId.get('hdr');
  const h1M = hdr && bodyHtml.match(/<header\b[^>]*>[\s\S]*?<h1\b([^>]*)>([\s\S]*?)<\/h1>/);
  if (hdr && h1M) {
    const idM = h1M[1].match(/\bid=(?:"([^"]+)"|([a-zA-Z0-9_-]+))/);
    const h1 = (idM && byId.get(idM[1] || idM[2])) || mk('h1');
    h1.textContent = h1M[2].replace(/<[^>]+>/g, '').trim();
    hdr.append(h1);
  }
  const views = /** @type {DomNode} */ (byId.get('views'));
  for (const m of /** @type {RegExpMatchArray} */ (html.match(/<nav[\s\S]*?<\/nav>/))[0].matchAll(/<button[^>]*data-view="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)) {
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
  const s = /** @type {DomNode} */ (byId.get('s')); s.value = 'created';
  const pending = new Set();
  /** @type {string[]} */
  const requests = [];
  /** @template T @param {Promise<T>} p @returns {Promise<T>} */
  const track = p => {
    const w = Promise.resolve(p).finally(() => pending.delete(w));
    pending.add(w);
    return p;
  };
  /** @type {Map<string, Array<(ev: unknown) => void>>} */
  const winLs = new Map();
  /** @type {Map<string, Array<(ev: unknown) => void>>} */
  const docLs = new Map();
  const win = {
    innerWidth: /** @type {number | undefined} */ (undefined),
    onhashchange: /** @type {(() => void) | null} */ (null),
    /** @param {string} t @param {(ev: unknown) => void} fn */
    addEventListener(t, fn) { /** @type {Array<(ev: unknown) => void>} */ (winLs.get(t) || winLs.set(t, []).get(t)).push(fn); },
    /** @param {{ type: string }} ev */
    dispatchEvent(ev) { for (const fn of winLs.get(ev.type) || []) fn(ev); },
  };
  const storage = new Map(), location = { _h: '', get hash() { return this._h; }, set hash(v) { this._h = v.startsWith('#') || !v ? v : '#' + v; track(Promise.resolve().then(() => win.onhashchange?.())); } };
  const doc = {
    documentElement: { dataset: /** @type {Record<string, string>} */ ({}) },
    /** @param {string} id */
    getElementById: id => byId.get(id) || null,
    /** @param {string} tag */
    createElement: tag => mk(tag),
    activeElement: /** @type {DomNode | null} */ (null),
    visibilityState: 'visible',
    /** @param {string} t @param {(ev: unknown) => void} fn */
    addEventListener(t, fn) { /** @type {Array<(ev: unknown) => void>} */ (docLs.get(t) || docLs.set(t, []).get(t)).push(fn); },
    /** @param {{ type: string, key?: string }} ev */
    dispatchEvent(ev) { for (const fn of docLs.get(ev.type) || []) fn(ev); },
  };
  let nowOffset = 0;
  const FakeDate = class extends REAL_DATE { static now() { return REAL_DATE.now() + nowOffset; } };
  const FakeEvent = class {
    /** @param {string} type */
    constructor(type) { this.type = type; }
  };
  const localStorage = {
    /** @param {string} k */
    getItem: k => storage.get(k) ?? null,
    /** @param {string} k @param {unknown} v */
    setItem: (k, v) => storage.set(k, String(v)),
  };
  /** @param {string} p @param {RequestInit} [o] */
  const defaultFetch = (p, o) => {
    if (typeof p === 'string' && /^https?:\/\//.test(p)) return REAL_FETCH(p, o);
    requests.push(p);
    if (p === '/api/quota') {
      return track(Promise.resolve({
        ok: true, status: 200, headers: new globalThis.Headers(),
        text: () => track(Promise.resolve('{"rows":[],"errors":{}}')),
        json: () => track(Promise.resolve({ rows: [], errors: {} })),
      }));
    }
    return track(REAL_FETCH(base + p, o).then(r => ({
      ok: r.ok, status: r.status, headers: r.headers,
      text: () => track(r.text()),
      json: () => track(r.json()),
    })));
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
  const dom = {
    byId, win, document: doc, location, localStorage, fetch: defaultFetch, Date: FakeDate, Event: FakeEvent, requests, settled,
    /** @param {number} ms */
    advanceMs: ms => { nowOffset += ms; },
    async run() {
      await runPage({
        document: doc,
        window: win,
        location,
        localStorage,
        fetch: dom.fetch,
        confirm: () => true,
        alert: () => {},
        Date: dom.Date,
        Event: dom.Event,
      });
    },
    async dispose() {
      await settled().catch(() => {});
      restoreGlobals();
    },
  };
  return dom;
}

/** @param {ReturnType<typeof createDom>} dom @param {string} base */
async function columnsView(dom, base) {
  dom.localStorage.setItem('bank-ui-kanban:' + (await stateOf(base)).bank, JSON.stringify({ view: 'columns' }));
}

test('ui: Kanban tab renders explicit status lanes, flags, filters, excludes non-items, and avoids dashboard fetch on search keystrokes', async () => {
  const { bank, base } = useBank(), repo = mkrepo('repo', 'main'), wt = join(tmp(), 'wt-one');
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
  const recentDone = today();
  put(bank, `work/p/backlog/done/finished-${recentDone}.md`, '---\ncreated: 2026-10-01\nkind: feat\n---\n# Finished item\n');
  put(bank, 'work/p/backlog/epic-one.md', '---\ncreated: 2026-11-17\nkind: feat\nstatus: todo\n---\n# Epic one\n');
  put(bank, 'work/p/backlog/child-open.md', '---\ncreated: 2026-11-17\nkind: feat\nstatus: todo\n---\n# Child open\nParent: epic-one\n');
  put(bank, `work/p/backlog/done/child-done-${recentDone}.md`, '---\ncreated: 2026-10-02\nkind: feat\n---\n# Child done\nParent: epic-one\n');
  put(bank, 'work/p/knowledge/other-note.md', '---\ncreated: 2026-11-17\n---\n# Other note\nParent: epic-one\n');
  put(bank, 'work/q/backlog/other-proj.md', '---\ncreated: 2026-11-21\nstatus: todo\n---\n# Other proj\n- [ ] do\n');
  put(bank, 'work/q/backlog/legacy.md', '---\ncreated: 2026-11-21\nkind: chore\n---\n# Legacy\n');
  put(bank, '.cache/backlog-sync.json', JSON.stringify({
    'p/rev-item': { pr: 42, prState: 'OPEN', ghOk: true, at: new Date().toISOString() },
    'p/idle-item': { pr: null, prState: null, ghOk: false, at: new Date(Date.now() - 3 * 3600 * 1000).toISOString() },
  }));

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r')), t = /** @type {DomNode} */ (dom.byId.get('t'));
    assert.ok(r.querySelector('.dash'), 'initial dashboard rendered');

    const state = unpackState(await (await fetch(base + '/api/state')).json());
    for (const nonItem of ['work/p/backlog/README.md', 'work/p/backlog/notes/extra.md', 'work/p/backlog/done/README.md', 'work/p/backlog/done/undated.md']) {
      const f = /** @type {UnpackedFile} */ (state.files.find(x => x.p === nonItem));
      assert.equal(f.state, undefined, `${nonItem} has no state`);
      const row = t.querySelectorAll('.f').find(x => x.title === nonItem);
      assert.ok(row, `${nonItem} in tree`);
      assert.equal(row.querySelector('.chip-open'), null, `${nonItem} has no open chip`);
      assert.equal(row.querySelector('.chip-done'), null, `${nonItem} has no done chip`);
    }

    dom.requests.length = 0;
    const q = /** @type {DomNode} */ (dom.byId.get('q'));
    const s = /** @type {DomNode} */ (dom.byId.get('s'));
    const hd = /** @type {DomNode} */ (dom.byId.get('hd'));
    const uc = /** @type {DomNode} */ (dom.byId.get('uc'));
    const pj = /** @type {DomNode} */ (dom.byId.get('pj'));
    q.value = 'o'; /** @type {() => void} */ (q.oninput)();
    q.value = 'op'; /** @type {() => void} */ (q.oninput)();
    s.value = 'modified'; /** @type {() => void} */ (s.onchange)();
    hd.checked = true; /** @type {() => void} */ (hd.oninput)();
    uc.checked = true; /** @type {() => void} */ (uc.oninput)();
    await dom.settled();
    assert.deepEqual(dom.requests, [], 'no dashboard API requests on search/sort/toggles');
    q.value = ''; s.value = 'created'; hd.checked = false; uc.checked = false; /** @type {() => void} */ (q.oninput)(); /** @type {() => void} */ (s.onchange)(); /** @type {() => void} */ (hd.oninput)(); /** @type {() => void} */ (uc.oninput)();

    dom.requests.length = 0;
    dom.location.hash = '#config';
    await dom.settled();
    dom.requests.length = 0;
    pj.value = 'p'; /** @type {() => void} */ (pj.oninput)();
    await dom.settled();
    assert.ok(/** @type {string[]} */ (dom.requests).some(r => r.startsWith('/api/check')) && /** @type {string[]} */ (dom.requests).includes('/api/context'), 'project filter refreshes config');
    pj.value = ''; /** @type {() => void} */ (pj.oninput)();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    assert.equal(dom.location.hash, '#kanban');
    const cols = r.querySelectorAll('.kanban-col');
    assert.deepEqual(cols.map(c => c.getAttribute('data-state')), ['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'done']);

    /** @param {string} st */
    const colCards = st => /** @type {DomNode} */ (cols.find(c => c.getAttribute('data-state') === st)).querySelectorAll('.kcard');
    assert.deepEqual(colCards('triage').map(c => c.title), ['work/q/backlog/legacy.md']);
    assert.deepEqual(colCards('todo').map(c => c.title), ['work/p/backlog/child-open.md', 'work/q/backlog/other-proj.md', 'work/p/backlog/epic-one.md']);
    assert.deepEqual(colCards('running').map(c => c.title), ['work/p/backlog/wt-item.md']);
    assert.deepEqual(colCards('review').map(c => c.title), ['work/p/backlog/rev-item.md']);
    assert.deepEqual(colCards('ready').map(c => c.title), ['work/p/backlog/idle-item.md']);
    assert.deepEqual(colCards('done').map(c => c.title), [`work/p/backlog/done/child-done-${recentDone}.md`, `work/p/backlog/done/finished-${recentDone}.md`]);
    for (const bad of ['README', 'extra', 'Undated']) assert.ok(!r.textAll().includes(bad), `non-item ${bad} excluded from kanban`);

    const openCard = /** @type {DomNode} */ (colCards('blocked').find(c => c.title.endsWith('open-item.md')));
    assert.equal(openCard.getAttribute('aria-label'), null, 'card omits aria-label so details stay exposed');
    const openText = openCard.textAll();
    assert.match(openText, /⏸ dep/);
    assert.match(colCards('review')[0].textAll(), /PR 42/);
    assert.match(colCards('ready')[0].textAll(), /worktree missing/);
    assert.equal(colCards('ready')[0].textAll().includes('gh as of'), false);
    assert.ok(r.querySelector('.gh-warn'), 'board header shows gh sync warning once');

    pj.value = 'p'; /** @type {() => void} */ (pj.oninput)();
    assert.deepEqual(r.querySelectorAll('.kanban-col')[5].querySelectorAll('.kcard').map(c => c.title), ['work/p/backlog/open-item.md']);

    q.value = 'rev-item'; /** @type {() => void} */ (q.oninput)();
    assert.equal(r.querySelectorAll('.kcard').length, 1);
    assert.equal(r.querySelectorAll('.kcard')[0].title, 'work/p/backlog/rev-item.md');
    q.value = ''; /** @type {() => void} */ (q.oninput)();

    uc.checked = true; /** @type {() => void} */ (uc.oninput)();
    assert.equal(t.querySelectorAll('.f').length, 0, 'tree empty when uc is checked on backlog items');
    assert.equal(r.querySelectorAll('.kcard').length, 0, 'kanban empty when uc is checked');
    uc.checked = false; /** @type {() => void} */ (uc.oninput)();
    assert.equal(r.querySelectorAll('.kcard').length, 8, 'kanban restored when uc unchecked');

    const epicCard = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/epic-one.md'));
    assert.ok(epicCard.classList.contains('kcard-parent'), 'parent card has kcard-parent class');
    assert.equal(/** @type {DomNode} */ (epicCard.querySelector('.parent-badge'))?.textContent, 'PARENT');
    const progChip = /** @type {DomNode} */ (epicCard.querySelector('.parent-prog-chip'));
    assert.ok(progChip, 'parent card has progress chip');
    assert.equal(progChip.textContent, '1/2 done');
    assert.equal(progChip.getAttribute('data-filter-parent'), 'epic-one');

    const childOpenCard = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/child-open.md'));
    const childDoneCard = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === `work/p/backlog/done/child-done-${recentDone}.md`));
    assert.equal(childOpenCard.classList.contains('kcard-parent'), false, 'child card has no kcard-parent');
    assert.equal(childDoneCard.classList.contains('kcard-parent'), false, 'done child card has no kcard-parent');
    assert.equal(childOpenCard.querySelector('.par'), null, '↳ parent omitted while grouping is on');
    assert.equal(childDoneCard.querySelector('.par'), null, '↳ parent omitted on done card while grouping is on');

    let chipStopped = false;
    const hashBeforeChip = dom.location.hash;
    /** @type {(ev: { stopPropagation: () => void }) => void} */ (progChip.onclick)({ stopPropagation() { chipStopped = true; } });
    assert.equal(chipStopped, true, 'chip click stops propagation');
    assert.equal(dom.location.hash, hashBeforeChip, 'chip click does not open item');
    const parChip = /** @type {DomNode} */ (r.querySelectorAll('.kb-pchip').find(c => c.getAttribute('data-parent') === 'epic-one'));
    assert.ok(parChip.classList.contains('on'), 'chip click sets parent filter');
    assert.deepEqual(r.querySelectorAll('.kcard').map(c => c.title).sort(), [`work/p/backlog/done/child-done-${recentDone}.md`, 'work/p/backlog/child-open.md', 'work/p/backlog/epic-one.md'].sort());
    parChip.click();
    assert.equal(r.querySelectorAll('.kb-pchip').some(c => c.classList.contains('on')), false, 'a second click on the parent chip clears the filter');

    /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/open-item.md')).click();
    await dom.settled();
    assert.equal(dom.location.hash, '#kanban', 'card click keeps kanban board active');
    const drawer = /** @type {DomNode} */ (dom.byId.get('kb-drawer'));
    assert.ok(drawer && drawer.classList.contains('open'), 'drawer opens on card click');
    /** @type {DomNode} */ (drawer.querySelector('.drawer-close')).click();
    await dom.settled();
    assert.equal(drawer.classList.contains('open'), false, 'close button closes drawer');
    assert.equal(dom.location.hash, '#kanban');
    assert.equal(r.querySelectorAll('.kanban-col').length, 7);

    /** @type {DomNode} */ (dom.byId.get('home')).click();
    await dom.settled();
    assert.equal(dom.location.hash, '');
    assert.ok(r.querySelector('.dash'), 'dashboard rendered');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('k')).value, '');
  } finally {
    await dom?.dispose();
  }
});

test('ui: kanban drawer renders sections, timeline controls, owner order pin, breadcrumb, children, and closes on Esc', async () => {
  const { bank, base } = useBank();
  const recentDone = today();
  put(bank, 'knowledge/p/note.md', '---\ncreated: 2026-11-20\n---\n# Note\nPlain knowledge note\n');
  put(bank, 'work/p/backlog/epic-parent.md', [
    '---',
    'key: LBF-68',
    'created: 2026-12-03',
    'kind: feat',
    'status: ready',
    '---',
    '# Orca role bots',
    'Intent: Run role bots across projects per LBF-72',
    '',
    '## Notes',
    '- Design note on `prompts/bots/`',
    '',
    '## Comments',
  ].join('\n'));
  put(bank, `work/p/backlog/done/child-done-${recentDone}.md`, [
    '---',
    'key: LBF-69',
    'created: 2026-12-03',
    'kind: feat',
    '---',
    '# Done child',
    'Parent: epic-parent',
  ].join('\n'));
  put(bank, 'work/p/backlog/child-item.md', [
    '---',
    'key: LBF-72',
    'created: 2026-12-04',
    'kind: feat',
    'status: running',
    'assignee: claude-lead',
    'pr: 845',
    'dispatch: ctx_84b5530faf66',
    '---',
    '# Lead calls Reviewer bot',
    'Intent: Call Reviewer bot directly on worktree; see LBF-68',
    'Parent: epic-parent',
    'Todo:',
    '- [ ] First long todo step that definitely exceeds twenty four characters in its opening sentence; more details follow after semicolon; Tests: served-HTML test',
    '- [x] Second completed step; result: green',
    '',
    '## Notes',
    '- Note one with `code`',
    '### Subheading',
    '- Note two',
    '',
    '## Comments',
    '- 2026-12-03 14:25 dispatcher: assignee claude-lead',
    '- 2026-12-03 18:58 claude-lead: PR #845 opened; full suite green',
    '- 2026-12-03 19:00 dispatcher: Owner order 2026-12-03: HOLD merge',
    '- 2026-12-05 00:18 brainstormer: Owner order 2026-12-05: back to todo',
    '- 2026-12-05 00:25 user: work the Reviewer part now on PR 845 and ctx_84b5530faf66 for LBF-68',
  ].join('\n'));

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    dom.location.hash = '#kanban';
    await dom.settled();

    const card = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/child-item.md'));
    card.click();
    await dom.settled();

    const drawer = /** @type {DomNode} */ (dom.byId.get('kb-drawer'));
    assert.ok(drawer.classList.contains('open'), 'drawer open');
    assert.equal(drawer.getAttribute('aria-hidden'), 'false');
    assert.ok(card.classList.contains('active'), 'clicked card marked active');
    assert.equal(dom.location.hash, '#kanban', 'hash remains #kanban');

    const dText = drawer.textAll();
    assert.match(dText, /LBF-72/);
    assert.match(dText, /Lead calls Reviewer bot/);
    assert.match(dText, /ctx_84b5530faf66/);
    assert.ok(drawer.querySelector('.intent-box'), 'intent box rendered');
    assert.match(/** @type {DomNode} */ (drawer.querySelector('.intent-box')).textAll(), /Call Reviewer bot directly/);

    assert.equal(/** @type {DomNode} */ (drawer.querySelector('.todo-prog')).textAll().trim(), '1/2');
    const todoItems = drawer.querySelectorAll('.todo-item');
    assert.equal(todoItems.length, 2);
    assert.ok(todoItems[1].classList.contains('done'));
    assert.match(/** @type {DomNode} */ (todoItems[0].querySelector('.todo-tests')).textAll(), /Tests: served-HTML test/);
    assert.equal(/** @type {DomNode} */ (todoItems[0].querySelector('.todo-more')).textContent, 'more');
    todoItems[0].click();
    assert.equal(/** @type {DomNode} */ (drawer.querySelectorAll('.todo-item')[0].querySelector('.todo-more')).textContent, 'less');

    const pin = /** @type {DomNode} */ (drawer.querySelector('.owner-pin'));
    assert.ok(pin, 'owner order pinned');
    assert.match(pin.textAll(), /work the Reviewer part now/, 'latest flip-flop owner order is pinned');
    assert.doesNotMatch(pin.textAll(), /HOLD merge/);

    assert.equal(drawer.querySelectorAll('.day-group').length, 2, 'two day groups');
    assert.equal(/** @type {DomNode} */ (drawer.querySelector('.day-hdr')).textContent, '2026-12-05', 'newest day first');
    const rowsNewest = drawer.querySelectorAll('.c-row');
    assert.ok(rowsNewest[0].classList.contains('is-order'));
    assert.ok(rowsNewest[3].classList.contains('is-result'));
    assert.ok(rowsNewest[4].classList.contains('is-event'));
    assert.ok(rowsNewest[0].querySelector('.role-user'), 'author role class applied');
    assert.ok(rowsNewest[0].querySelector('.chip-pr'), 'PR ref rendered as chip');
    assert.ok(rowsNewest[0].querySelector('.chip-ctx'), 'ctx ref rendered as chip');
    assert.ok(rowsNewest[0].querySelector('.chip-ref'), 'LBF ref rendered as clickable chip');

    /** @type {DomNode} */ (drawer.querySelectorAll('.btn').find(b => b.id === 'toggleOrderBtn')).click();
    assert.equal(/** @type {DomNode} */ (drawer.querySelector('.day-hdr')).textContent, '2026-12-03', 'oldest day first after toggle');

    const dispBtn = /** @type {DomNode} */ (drawer.querySelectorAll('.f-btn').find(b => b.getAttribute('data-filter-author') === 'dispatcher'));
    dispBtn.click();
    assert.equal(drawer.querySelectorAll('.c-row').length, 2, 'author filter narrows comments');

    const notesBox = /** @type {DomNode} */ (drawer.querySelector('.notes-box'));
    assert.equal(notesBox.open, false, 'notes collapsed by default');
    assert.match(notesBox.textAll(), /Subheading/);

    const crumbBtn = /** @type {DomNode} */ (drawer.querySelector('.breadcrumb')).querySelector('button');
    assert.ok(crumbBtn, 'breadcrumb button rendered');
    crumbBtn.click();
    await dom.settled();
    assert.match(/** @type {DomNode} */ (drawer.querySelector('.drawer-title')).textContent, /Orca role bots/);
    assert.equal(/** @type {DomNode} */ (drawer.querySelector('.parent-prog-chip')).textContent, '1/2 done');
    const childRows = drawer.querySelectorAll('.child-row');
    assert.equal(childRows.length, 2);
    assert.ok(childRows.some(c => c.classList.contains('is-done')));

    dom.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(drawer.classList.contains('open'), false, 'Escape closes drawer');
    assert.equal(drawer.getAttribute('aria-hidden'), 'true');
    assert.equal(r.querySelectorAll('.kanban-col').length, 7, 'board still visible');

    uiFilesView.show('knowledge/p/note.md');
    await dom.settled();
    assert.ok(r.querySelector('.doc'), 'non-kanban files still use show()');
  } finally {
    await dom?.dispose();
  }
});

test('ui: kanban drawer shows done item titles (not slugs) in breadcrumb and children', async () => {
  const { bank, base } = useBank();
  const recentDone = today();
  put(bank, `work/p/backlog/done/done-epic-${recentDone}.md`, [
    '---',
    'key: LBF-60',
    'created: 2026-12-03',
    'kind: feat',
    '---',
    '# Done Epic Title',
    'summary: sluggy-summary-should-not-be-used',
  ].join('\n'));
  put(bank, `work/p/backlog/done/done-kid-${recentDone}.md`, [
    '---',
    'key: LBF-61',
    'created: 2026-12-03',
    'kind: feat',
    '---',
    '# Done Child Title',
    'Parent: done-epic',
  ].join('\n'));
  put(bank, 'work/p/backlog/open-kid.md', [
    '---',
    'key: LBF-62',
    'created: 2026-12-04',
    'kind: feat',
    'status: ready',
    '---',
    '# Open Child Title',
    'Parent: done-epic',
  ].join('\n'));

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    dom.location.hash = '#kanban';
    await dom.settled();

    const openCard = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/open-kid.md'));
    openCard.click();
    await dom.settled();

    const drawer = /** @type {DomNode} */ (dom.byId.get('kb-drawer'));
    const crumbText = /** @type {DomNode} */ (drawer.querySelector('.breadcrumb')).textAll();
    assert.match(crumbText, /LBF-60 · Done Epic Title/, 'done parent breadcrumb uses title');
    assert.doesNotMatch(crumbText, /done-epic/, 'done parent breadcrumb does not fall back to slug');

    const crumbBtn = /** @type {DomNode} */ (drawer.querySelector('.breadcrumb')).querySelector('button');
    assert.ok(crumbBtn, 'breadcrumb button rendered');
    crumbBtn.click();
    await dom.settled();
    assert.match(/** @type {DomNode} */ (drawer.querySelector('.drawer-title')).textContent, /Done Epic Title/);

    const doneChildRow = drawer.querySelectorAll('.child-row').find(c => c.classList.contains('is-done'));
    assert.ok(doneChildRow, 'done child row rendered');
    assert.match(doneChildRow.textAll(), /Done Child Title/, 'done child row displays title');
    assert.doesNotMatch(doneChildRow.textAll(), /done-kid/, 'done child row does not display slug');
  } finally {
    await dom?.dispose();
  }
});

test('ui: kanban drawer shows error state instead of empty drawer when /api/file fails', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/broken-item.md', '---\nkey: LBF-99\nkind: fix\nstatus: ready\n---\n# Broken Item\n');

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    const origFetch = dom.fetch;
    dom.fetch = /** @type {typeof origFetch} */ ((p, o) => {
      if (String(p).startsWith('/api/file?')) {
        return Promise.resolve(/** @type {Awaited<ReturnType<typeof origFetch>>} */ (/** @type {unknown} */ ({ ok: false, status: 500, text: async () => 'boom' })));
      }
      return origFetch(p, o);
    });
    await dom.run();
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    dom.location.hash = '#kanban';
    await dom.settled();

    const card = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/broken-item.md'));
    card.click();
    await dom.settled();

    const drawer = /** @type {DomNode} */ (dom.byId.get('kb-drawer'));
    assert.ok(drawer.classList.contains('open'), 'drawer opens');
    const errEl = drawer.querySelector('.drawer-error');
    assert.ok(errEl, 'drawer renders error element on failed /api/file');
    assert.match(errEl.textAll(), /Failed to load/i);
    const closeBtn = /** @type {DomNode} */ (drawer.querySelector('.drawer-close'));
    assert.ok(closeBtn, 'close button still available on error');
    closeBtn.click();
    assert.equal(drawer.classList.contains('open'), false, 'close button closes error drawer');
  } finally {
    await dom?.dispose();
  }
});

test('ui: kanban drawer renders numbered Todo checklists', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/numbered-todo.md', [
    '---',
    'key: LBF-64',
    'created: 2026-12-02',
    'kind: feat',
    'status: blocked',
    '---',
    '# retrieval-rerun',
    'Intent: Rebuild index and rerun retrieval methods A-D',
    'Todo:',
    '1. [ ] Count real ingested sources in ~/bank/wiki/pages/sources/; proceed only when >= 30',
    '2. [x] Reinstall qmd models and rebuild the index',
    '3. [X] Rerun methods A-D with a fresh question set',
    '4. [ ] Refresh the winner table in plan doc 13b',
    '## Notes',
    '- Trigger note',
  ].join('\n'));

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    dom.location.hash = '#kanban';
    await dom.settled();

    const card = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/numbered-todo.md'));
    card.click();
    await dom.settled();

    const drawer = /** @type {DomNode} */ (dom.byId.get('kb-drawer'));
    assert.ok(drawer.classList.contains('open'), 'drawer open');
    const prog = /** @type {DomNode} */ (drawer.querySelector('.todo-prog'));
    assert.ok(prog, 'todo progress header rendered');
    assert.equal(prog.textAll().trim(), '2/4');
    const todoItems = drawer.querySelectorAll('.todo-item');
    assert.equal(todoItems.length, 4);
    assert.equal(todoItems[0].classList.contains('done'), false);
    assert.equal(todoItems[1].classList.contains('done'), true);
    assert.equal(todoItems[2].classList.contains('done'), true);
    assert.equal(todoItems[3].classList.contains('done'), false);
    assert.match(/** @type {DomNode} */ (todoItems[0].querySelector('.todo-text')).textAll(), /^Count real ingested sources/);
    assert.match(/** @type {DomNode} */ (todoItems[3].querySelector('.todo-text')).textAll(), /^Refresh the winner table/);
  } finally {
    await dom?.dispose();
  }
});

test('ui: drawer notes summary resets global summary, drawer code is styled, and theme-pop layers above drawer', () => {
  const css = SERVE_CSS();
  const notesSummary = css.match(/details\.notes-box summary\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(notesSummary, /position:\s*static/, 'notes summary overrides global sticky positioning');
  assert.match(notesSummary, /background:\s*transparent/, 'notes summary overrides global side-bg');
  assert.match(css, /details\.notes-box summary::before\s*\{[^}]*content:\s*none/, 'notes summary disables global chevron pseudo-element');
  assert.match(css, /\.drawer code\s*\{[^}]*--code-bg/, 'drawer inline code has code-bg styling');

  /** @param {string} sel */
  const zOf = sel => {
    const m = css.match(new RegExp(sel + '\\s*\\{[^}]*z-index:\\s*(\\d+)'));
    return m ? Number(m[1]) : -1;
  };
  assert.ok(zOf('\\.theme-pop') > zOf('\\.drawer'), 'theme-pop z-index is higher than drawer');
  assert.ok(zOf('\\.theme-pop') > zOf('\\.drawer-backdrop'), 'theme-pop z-index is higher than drawer-backdrop');
});

test('ui: drawer notes-box disables flex-shrink inside overflowing flex-column drawer-body', () => {
  const css = SERVE_CSS();
  const drawerBody = css.match(/\.drawer-body\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(drawerBody, /flex-direction:\s*column/, 'drawer-body is a flex column');
  assert.match(drawerBody, /overflow-y:\s*auto/, 'drawer-body scrolls vertically on overflow');
  const notesBox = css.match(/details\.notes-box\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(notesBox, /flex-shrink:\s*0/, 'notes-box must not shrink to 2px border height when drawer-body overflows');
});

test('ui: done parent card under backlog/done matches children without date suffix', async () => {
  const { bank, base } = useBank();
  const recentDone = today();
  put(bank, `work/p/backlog/done/parent-x-${recentDone}.md`, '---\ncreated: 2026-11-01\nkind: feat\n---\n# Parent X\n');
  put(bank, 'work/p/backlog/child-x-open.md', '---\ncreated: 2026-11-21\nkind: feat\nstatus: todo\n---\n# Child X Open\nParent: parent-x\n');
  put(bank, `work/p/backlog/done/child-x-done-${recentDone}.md`, '---\ncreated: 2026-11-02\nkind: feat\n---\n# Child X Done\nParent: parent-x\n');

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const parentCard = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === `work/p/backlog/done/parent-x-${recentDone}.md`));
    assert.ok(parentCard, 'done parent card rendered');
    assert.ok(parentCard.classList.contains('kcard-parent'), 'done parent card has kcard-parent class');
    assert.equal(/** @type {DomNode} */ (parentCard.querySelector('.parent-badge'))?.textContent, 'PARENT');
    const progChip = /** @type {DomNode} */ (parentCard.querySelector('.parent-prog-chip'));
    assert.ok(progChip, 'done parent card has progress chip');
    assert.equal(progChip.textContent, '1/2 done');
    assert.equal(progChip.getAttribute('data-filter-parent'), 'parent-x');

    /** @type {(ev: { stopPropagation: () => void }) => void} */ (progChip.onclick)({ stopPropagation() {} });
    assert.ok(r.querySelectorAll('.kb-pchip').find(c => c.getAttribute('data-parent') === 'parent-x')?.classList.contains('on'), 'chip click sets parent filter to parent-x');
    assert.deepEqual(
      r.querySelectorAll('.kcard').map(c => c.title).sort(),
      ['work/p/backlog/child-x-open.md', `work/p/backlog/done/child-x-done-${recentDone}.md`, `work/p/backlog/done/parent-x-${recentDone}.md`],
    );
  } finally {
    await dom?.dispose();
  }
});

test('ui: restoreFilters restores a saved header project and Dashboard reads it', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/alpha/a.md', '---\nsummary: Alpha note\ncreated: 2026-12-01\n---\n# Alpha\n');
  put(bank, 'knowledge/beta/b.md', '---\nsummary: Beta note\ncreated: 2026-12-01\n---\n# Beta\n');
  let dom;
  try {
    const st = await stateOf(base);
    dom = createDom(INDEX_HTML, base);
    dom.localStorage.setItem('bank-ui-filters:' + st.bank, JSON.stringify({ q: '', k: '', pj: 'alpha', s: 'created', hd: false, uc: false }));
    await dom.run();
    await dom.settled();
    assert.equal(/** @type {DomNode} */ (dom.byId.get('pj')).value, 'alpha');
    dom.location.hash = '#config';
    await dom.settled();
    const cfg = dom.document.getElementById('r')?.textAll() || '';
    assert.match(cfg, /alpha/);
  } finally {
    await dom?.dispose();
  }
});

test('ui: restoreFilters resets stale kanban kind in localStorage to empty', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/p/note.md', '# Note\n');
  put(bank, 'work/p/backlog/item.md', '---\ncreated: 2026-11-20\nstatus: todo\n---\n# Item\n');
  let dom;
  try {
    const st = await stateOf(base);
    dom = createDom(INDEX_HTML, base);
    dom.localStorage.setItem('bank-ui-filters:' + st.bank, JSON.stringify({ q: 'Note', k: 'kanban', pj: '', s: 'modified', hd: true, uc: false }));
    await dom.run();
    await dom.settled();

    assert.equal(/** @type {DomNode} */ (dom.byId.get('k')).value, '');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('q')).value, 'Note');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('s')).value, 'modified');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('hd')).checked, true);
    const allChip = /** @type {DomNode} */ (/** @type {DomNode} */ (dom.byId.get('kinds')).querySelectorAll('button[data-val]').find(b => b.getAttribute('data-val') === ''));
    assert.ok(allChip.classList.contains('on'), 'All chip active');
    assert.equal(allChip.getAttribute('aria-pressed'), 'true');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('kinds')).querySelectorAll('button[data-val]').find(b => b.getAttribute('data-val') === 'kanban'), undefined);
    assert.ok(/** @type {DomNode} */ (dom.byId.get('t')).querySelectorAll('.f').some(f => f.title === 'knowledge/p/note.md'));
    assert.equal(JSON.parse(/** @type {string} */ (dom.localStorage.getItem('bank-ui-filters:' + st.bank))).k, '');
  } finally {
    await dom?.dispose();
  }
});

test('ui: status-commit disables when clean or in-flight and status chip mirrors commitMsg', async () => {
  const { bank, base } = useGitBank();
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const chip = /** @type {DomNode} */ (dom.byId.get('status-chip'));
    const txt = /** @type {DomNode} */ (dom.byId.get('status-text'));
    const btn = /** @type {DomNode} */ (dom.byId.get('status-commit'));
    assert.equal(btn.disabled, true, 'disabled when clean');
    assert.match(txt.textContent, /^clean · /);
    assert.equal(chip.classList.contains('dirty'), false);
    assert.equal(chip.classList.contains('ok'), false);
    assert.equal(chip.classList.contains('err'), false);

    dom.requests.length = 0;
    btn.click();
    await dom.settled();
    assert.ok(!dom.requests.includes('/api/commit'), 'click when clean does not call /api/commit');

    put(bank, 'knowledge/p/new.md', '# New\n');
    dom.advanceMs(2500);
    dom.win.dispatchEvent(new dom.Event('focus'));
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
    assert.match(txt.textContent, /^Committed\. · clean · /);
    assert.equal(chip.title, 'Committed.');
  } finally {
    await dom?.dispose();
  }
});

test('ui: left panel auto-collapses on kanban/trash without persisting toggle and keeps state on same-view reload', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/p/note.md', '# Note\n');
  let dom;
  try {
    const st = await stateOf(base);
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const side = /** @type {DomNode} */ (dom.byId.get('l')), tog = /** @type {DomNode} */ (dom.byId.get('tog'));
    assert.equal(side.classList.contains('collapsed'), true, 'auto-collapsed on dash');

    dom.location.hash = '#kanban';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), true, 'auto-collapsed on kanban');

    tog.click();
    assert.equal(side.classList.contains('collapsed'), false, 'temporarily expanded on kanban');
    dom.advanceMs(2500);
    dom.win.dispatchEvent(new dom.Event('focus'));
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), false, 'same-view reload preserves temporary toggle');

    tog.click();
    assert.equal(side.classList.contains('collapsed'), true);
    dom.location.hash = '#files';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), false, 'files stays expanded; kanban toggle not persisted');

    tog.click();
    assert.equal(side.classList.contains('collapsed'), true, 'collapsed on files');
    assert.equal(JSON.parse(/** @type {string} */ (dom.localStorage.getItem('bank-ui-panel:' + st.bank))).collapsed, true);

    dom.location.hash = '#config';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), true, 'auto-collapsed on config');

    dom.location.hash = '#trash';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), true, 'auto-collapsed on trash');
    tog.click();
    assert.equal(side.classList.contains('collapsed'), false, 'temporarily expanded on trash');

    dom.location.hash = '#files';
    await dom.settled();
    assert.equal(side.classList.contains('collapsed'), true, 'files keeps persisted collapsed state');
  } finally {
    await dom?.dispose();
  }
});

test('ui: kanban delete redirects back to #kanban and focus reload is throttled', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/del-item.md', '---\ncreated: 2026-11-20\nstatus: todo\n---\n# Del item\n');
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    dom.location.hash = '#kanban';
    await dom.settled();
    uiFilesView.show('work/p/backlog/del-item.md', { fromKanban: true });
    await dom.settled();
    assert.equal(dom.location.hash, '#work/p/backlog/del-item.md');

    const delBtn = /** @type {DomNode} */ (/** @type {DomNode} */ (r.querySelector('.doc-bar')).children.find(b => b.textContent === 'Delete'));
    delBtn.click();
    await dom.settled();
    assert.equal(dom.location.hash, '#kanban', 'delete from kanban item redirects to #kanban');
    assert.equal(r.querySelectorAll('.kcard').length, 0);

    dom.requests.length = 0;
    dom.document.visibilityState = 'hidden';
    dom.document.dispatchEvent(new dom.Event('visibilitychange'));
    await dom.settled();
    assert.deepEqual(dom.requests, [], 'no reload when document is hidden');

    dom.document.visibilityState = 'visible';
    dom.document.dispatchEvent(new dom.Event('visibilitychange'));
    dom.win.dispatchEvent(new dom.Event('focus'));
    await dom.settled();
    assert.equal(dom.requests.filter(p => p === '/api/state').length, 0, 'unchanged focus does not reload');
    put(bank, 'knowledge/p/changed.md', 'changed\n');
    dom.requests.length = 0;
    dom.win.dispatchEvent(new dom.Event('focus'));
    await dom.settled();
    assert.equal(dom.requests.filter(p => p === '/api/state').length, 1, 'changed bank reloads on focus');
  } finally {
    await dom?.dispose();
  }
});

const openSrvEnv = startSrv;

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
  const { trash, base } = useBank();
  const day = 864e5;
  const oldId = String(Date.now() - 31 * day);
  const youngId = String(Date.now() - 2 * day);
  put(trash, `${oldId}/knowledge/p/old.md`, 'old\n');
  put(trash, `${youngId}/knowledge/p/young.md`, 'young\n');

  const st1 = await stateOf(base);
  assert.equal(st1.trashMaxAgeDays, 30);
  assert.deepEqual(st1.trash.map(x => x.id), [youngId]);
  assert.ok(!existsSync(join(trash, oldId)), 'expired entry removed from disk');
  assert.ok(existsSync(join(trash, youngId)), 'young entry kept on disk');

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
  const { trash, base } = useBank();
  const now = Date.now();
  const id1 = String(now - 1000), id2 = String(now - 2000), id3 = String(now - 3000);
  put(trash, `${id1}/knowledge/p/a.md`, 'a\n');
  put(trash, `${id2}/knowledge/p/b.md`, 'b\n');
  put(trash, `${id3}/rules/p/r.md`, 'r\n');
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
});
test('ui: doc view renders folded Referenced-by card below body with grouped limits, show-all, stub hiding, and empty fallback', async () => {
  const { bank, base } = useBank();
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
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    dom.location.hash = '#knowledge/p/target.md';
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const doc = r.querySelector('.doc');
    assert.ok(doc, 'doc rendered');
    const bodyIdx = doc.children.findIndex(c => c.classList?.contains('doc-body'));
    const refsIdx = doc.children.findIndex(c => c.classList?.contains('refs'));
    assert.ok(bodyIdx >= 0 && refsIdx > bodyIdx, 'refs card sits below doc-body');

    const refs = doc.children[refsIdx];
    assert.equal(refs.tagName, 'DETAILS');
    assert.equal(refs.open, false, 'refs card collapsed by default');
    const sum = /** @type {DomNode} */ (refs.querySelector('summary'));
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
    const lonelyDoc = /** @type {DomNode} */ (r.querySelector('.doc'));
    const lBodyIdx = lonelyDoc.children.findIndex(c => c.classList?.contains('doc-body'));
    const lRefsIdx = lonelyDoc.children.findIndex(c => c.classList?.contains('doc-refs'));
    assert.ok(lBodyIdx >= 0 && lRefsIdx > lBodyIdx, 'empty-refs line sits below doc-body');
    assert.equal(lonelyDoc.querySelector('.refs'), null);
    assert.match(lonelyDoc.children[lRefsIdx].textAll(), /Referenced by: none/);
  } finally {
    await dom?.dispose();
  }
});
test('ui: kanban rails default, X collapses, rail click expands, choices persist per bank in localStorage, blocked reason, parent grouping/filter, done 14d window + showall, conditional chips', async () => {
  const { bank, base } = useBank();
  const recentDoneDate = today(new Date(Date.now() - 3 * 86400000));
  const oldDoneDate = today(new Date(Date.now() - 30 * 86400000));

  put(bank, 'work/p/backlog/triage-a.md', '---\ncreated: 2026-11-20\nstatus: triage\n---\n# Triage A\n');
  put(bank, 'work/p/backlog/todo-p1.md', '---\ncreated: 2026-11-20\nstatus: todo\nassignee: claude\n---\n# Todo P1\nParent: alpha\n');
  put(bank, 'work/p/backlog/ready-p1.md', '---\ncreated: 2026-11-20\nstatus: ready\n---\n# Ready P1\nParent: alpha\n');
  put(bank, 'work/p/backlog/ready-free.md', '---\ncreated: 2026-11-19\nstatus: ready\n---\n# Ready Free\n');
  put(bank, 'work/p/backlog/run-b.md', '---\ncreated: 2026-11-20\nstatus: running\n---\n# Run B\nParent: beta\n');
  put(bank, 'work/p/backlog/blk-1.md', '---\ncreated: 2026-11-20\nstatus: blocked\nwaits-on: dep\n---\n# Blk 1\nParent: alpha\nTodo:\n- [ ] normal step\n- [ ] ship it (blocked: user approval)\n- [ ] second (blocked: ignored)\n');
  put(bank, 'work/p/backlog/ready-stale.md', '---\ncreated: 2026-11-18\nstatus: ready\n---\n# Ready Stale\nTodo:\n- [ ] old (blocked: should not show on non-blocked card)\n');
  put(bank, `work/p/backlog/done/recent-one-${recentDoneDate}.md`, '---\ncreated: 2026-11-01\n---\n# Recent One\nParent: alpha\n');
  put(bank, `work/p/backlog/done/old-one-${oldDoneDate}.md`, '---\ncreated: 2026-10-01\n---\n# Old One\n');
  let dom;
  try {
    const st = await stateOf(base);
    const byP = Object.fromEntries(st.files.map(f => [f.p, f]));
    assert.equal(byP['work/p/backlog/todo-p1.md'].parent, 'alpha');
    assert.equal(byP['work/p/backlog/ready-free.md'].parent, '');
    assert.equal(byP['work/p/backlog/blk-1.md'].blockedReason, 'user approval');
    assert.equal(byP['work/p/backlog/done/recent-one-' + recentDoneDate + '.md'].doneDate, recentDoneDate);
    assert.equal(byP['work/p/backlog/done/old-one-' + oldDoneDate + '.md'].doneDate, oldDoneDate);
    
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    /** @param {string} s */
    const colOf = s => /** @type {DomNode} */ (r.querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === s));

    assert.equal(colOf('triage').classList.contains('rail'), true, 'triage defaults to rail');
    assert.equal(colOf('done').classList.contains('rail'), true, 'done defaults to rail');
    assert.equal(colOf('review').classList.contains('rail'), true, 'empty review defaults to rail');
    for (const s of ['todo', 'ready', 'running', 'blocked']) {
      assert.equal(colOf(s).classList.contains('rail'), false, `${s} defaults expanded`);
    }

    /** @type {DomNode} */ (colOf('todo').querySelector('.x')).click();
    assert.equal(colOf('todo').classList.contains('rail'), true, 'X collapses todo to rail');
    colOf('triage').click();
    assert.equal(colOf('triage').classList.contains('rail'), false, 'clicking rail expands triage');
    const saved = JSON.parse(/** @type {string} */ (dom.localStorage.getItem('bank-ui-kanban:' + st.bank)));
    assert.equal(saved.cols.todo, true);
    assert.equal(saved.cols.triage, false);

    const doneCardsInitial = colOf('done').querySelectorAll('.kcard').map(c => c.title);
    assert.deepEqual(doneCardsInitial, [`work/p/backlog/done/recent-one-${recentDoneDate}.md`]);
    const showAllBtn = colOf('done').querySelector('.showall');
    assert.ok(showAllBtn, 'showall button present when older done items exist');
    showAllBtn.click();
    const doneCardsAll = colOf('done').querySelectorAll('.kcard').map(c => c.title);
    assert.equal(doneCardsAll.length, 2);
    assert.ok(doneCardsAll.includes(`work/p/backlog/done/old-one-${oldDoneDate}.md`));

    const blkCard = colOf('blocked').querySelectorAll('.kcard')[0];
    assert.match(/** @type {DomNode} */ (blkCard.querySelector('.blocked-flat')).textAll(), /user approval/);
    const staleCard = /** @type {DomNode} */ (colOf('ready').querySelectorAll('.kcard').find(c => c.title.endsWith('ready-stale.md')));
    assert.equal(staleCard.querySelector('.blocked-flat'), null, 'non-blocked card omits .blocked-flat');

    const todoCard = colOf('todo').querySelectorAll('.kcard')[0];
    assert.ok(todoCard.querySelector('.chip-assignee'), 'todo card has assignee chip');
    assert.equal(todoCard.querySelector('.waits-flat'), null, 'todo card omits waits-flat');
    assert.ok(blkCard.querySelector('.waits-flat'), 'blk card has waits-flat');
    assert.equal(blkCard.querySelector('.chip-assignee'), null, 'blk card omits assignee chip');
    assert.equal(staleCard.querySelector('.chip-assignee'), null, 'stale card omits assignee chip');
    assert.equal(staleCard.querySelector('.chip-waits-on'), null, 'stale card omits waits-on chip');

    const readyGroups = colOf('ready').querySelectorAll('.group-label').map(g => g.textContent);
    assert.equal(readyGroups.length, 2);
    assert.match(readyGroups[0], /alpha \(1\)/);
    assert.match(readyGroups[1], /no parent \(2\)/);

    assert.equal(r.querySelector('.kb-grp'), null, 'group by parent select is gone');
    assert.equal(r.querySelector('.kb-par'), null, 'parent: all dropdown is gone');
    const parChips = r.querySelectorAll('.kb-pchip');
    assert.deepEqual(parChips.map(c => c.getAttribute('data-parent')), ['alpha', 'beta']);
    /** @type {() => void} */ (/** @type {DomNode} */ (parChips[0]).onclick)();
    const visibleTitles = r.querySelectorAll('.kcard').map(c => c.title);
    assert.ok(visibleTitles.every(t => t.includes('p1') || t.includes('blk-1') || t.includes('recent-one')));
    assert.equal(visibleTitles.some(t => t.includes('run-b')), false);

    const dom2 = createDom(INDEX_HTML, base);
    dom2.localStorage.setItem('bank-ui-kanban:' + st.bank, JSON.stringify(saved));
    await dom2.run();
    await dom2.settled();
    dom2.location.hash = '#kanban';
    await dom2.settled();
    /** @param {string} s */
    const colOf2 = s => /** @type {DomNode} */ (/** @type {DomNode} */ (dom2.byId.get('r')).querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === s));
    assert.equal(colOf2('todo').classList.contains('rail'), true, 'persisted collapsed todo');
    assert.equal(colOf2('triage').classList.contains('rail'), false, 'persisted expanded triage');
    await dom2.settled();
  } finally {
    await dom?.dispose();
  }
});
test('ui: trash view shows age/purge countdown, max age meta line, and Purge-now button per kind', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/p/k.md', 'k\n');
  put(bank, 'rules/p/r.md', 'r\n');
  let dom;
  try {
    await fetch(`${base}/api/file?p=knowledge/p/k.md`, { method: 'DELETE', headers: { 'x-bank': '1' } });
    await fetch(`${base}/api/file?p=rules/p/r.md`, { method: 'DELETE', headers: { 'x-bank': '1' } });

    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    dom.advanceMs(3 * 864e5);
    dom.location.hash = '#trash';
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    assert.match(r.textAll(), /Files purge automatically 30 days after delete \(trash\.max_age_days\)\. Restore puts the file back at its path\./);

    const ages = r.querySelectorAll('.age').map(a => a.textContent);
    assert.equal(ages.length, 2);
    for (const txt of ages) assert.match(txt, /^deleted 3d ago · purges in 2[67]d$/);

    const grps = r.querySelectorAll('.trash-grp');
    assert.equal(grps.length, 2);
    const kGrp = /** @type {DomNode} */ (grps.find(g => /** @type {DomNode} */ (g.querySelector('.h')).textAll().includes('knowledge')));
    const purgeBtn = /** @type {DomNode} */ (kGrp.querySelector('.h')).querySelectorAll('button').find(b => /Purge 1 now/.test(b.textContent));
    assert.ok(purgeBtn, 'Purge N now button in kind header');

    dom.requests.length = 0;
    purgeBtn.click();
    await dom.settled();
    assert.ok(dom.requests.includes('/api/purge?kind=knowledge'), 'Purge click POSTs /api/purge?kind=knowledge');
    assert.equal(r.querySelectorAll('.trash-grp').length, 1, 'purged kind removed after reload');
    assert.ok(/** @type {DomNode} */ (r.querySelector('.trash-grp')).textAll().includes('rules/p/r.md'), 'other kind intact');
  } finally {
    await dom?.dispose();
  }
});
test('ui: theme picker defaults to indigo, switches and persists via localStorage, and toggles popover on button and outside click', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/p/note.md', '# Note\n');
  let dom, dom2;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const docEl = /** @type {{ dataset: Record<string, string> }} */ (dom.document.documentElement);
    assert.equal(docEl.dataset.theme, 'indigo', 'default theme is indigo when nothing is stored');

    const btn = dom.byId.get('theme-btn'), pop = dom.byId.get('theme-pop');
    assert.ok(btn, 'theme-btn exists');
    assert.ok(pop, 'theme-pop exists');
    const entries = pop.querySelectorAll('button');
    assert.deepEqual(entries.map(b => b.getAttribute('data-theme')), ['indigo', 'light', 'dark', 'terminal']);
    assert.equal(/** @type {DomNode} */ (entries.find(b => b.getAttribute('data-theme') === 'indigo')).classList.contains('on'), true);

    assert.equal(pop.classList.contains('open'), false);
    btn.click();
    assert.equal(pop.classList.contains('open'), true, 'theme button opens popover');
    btn.click();
    assert.equal(pop.classList.contains('open'), false, 'theme button toggles popover closed');

    btn.click();
    assert.equal(pop.classList.contains('open'), true);
    dom.document.dispatchEvent(new dom.Event('click'));
    assert.equal(pop.classList.contains('open'), false, 'outside click closes popover');

    btn.click();
    const terminalEntry = /** @type {DomNode} */ (entries.find(b => b.getAttribute('data-theme') === 'terminal'));
    terminalEntry.click();
    assert.equal(docEl.dataset.theme, 'terminal');
    assert.equal(dom.localStorage.getItem('bank-ui-theme'), 'terminal');
    assert.equal(terminalEntry.classList.contains('on'), true);
    assert.equal(/** @type {DomNode} */ (entries.find(b => b.getAttribute('data-theme') === 'indigo')).classList.contains('on'), false);
    assert.equal(pop.classList.contains('open'), false, 'clicking entry closes popover');

    dom2 = createDom(INDEX_HTML, base);
    dom2.localStorage.setItem('bank-ui-theme', 'dark');
    await dom2.run();
    await dom2.settled();
    assert.equal(/** @type {{ dataset: Record<string, string> }} */ (dom2.document.documentElement).dataset.theme, 'dark', 'stored theme applied on load');
    assert.equal(/** @type {DomNode} */ (/** @type {DomNode} */ (dom2.byId.get('theme-pop')).querySelectorAll('button').find(b => b.getAttribute('data-theme') === 'dark')).classList.contains('on'), true);
  } finally {
    await dom?.dispose();
    await dom2?.dispose();
  }
});

test('serve: /api/state excludes held secret files from dirty and clears dirty when only held files remain', async () => {
  const { bank, base } = useGitBank();
  put(bank, 'knowledge/p/base.md', '# Base\n');
  g(bank, 'add', '-A');
  g(bank, 'commit', '-q', '-m', 'base');

  put(bank, 'knowledge/p/base.md', '# Base edited\n');
  const secretPath = 'knowledge/p/secret.md';
  put(bank, secretPath, 'token ghp_' + 'a'.repeat(36) + '\n');

  let st = await stateOf(base);
  assert.equal(st.dirty, 1);
  assert.deepEqual(st.held, [{ p: secretPath, secret: 'github token' }]);

  g(bank, 'checkout', '--', 'knowledge/p/base.md');
  st = await stateOf(base);
  assert.equal(st.dirty, 0);
  assert.deepEqual(st.held, [{ p: secretPath, secret: 'github token' }]);
});

test('ui: held-back banner renders middle-ellipsis short name with full path in title and clears dirty banner when dirty is 0', async () => {
  const { bank, base } = useGitBank();
  const longPath = 'knowledge/very-long-project-scope-name/nested-directory-segment/sub-segment/secret-token-notes.md';
  put(bank, 'knowledge/p/normal.md', '# Normal\n');
  g(bank, 'add', '-A');
  g(bank, 'commit', '-q', '-m', 'base');

  put(bank, 'knowledge/p/normal.md', '# Normal edited\n');
  put(bank, longPath, 'token ghp_' + 'a'.repeat(36) + '\n');

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const warn = /** @type {DomNode} */ (dom.byId.get('warn'));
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
    dom.win.dispatchEvent(new dom.Event('focus'));
    await dom.settled();

    assert.equal(warn.style.display, 'flex');
    assert.ok(warn.children.some(c => c.id === 'warn-held'), '#warn-held stays visible');
    assert.ok(!warn.children.some(c => c.id === 'warn-body'), '#warn-body clears when only held files remain');
    assert.match(/** @type {DomNode} */ (dom.byId.get('status-text')).textContent, /^clean · /);
    assert.equal(/** @type {DomNode} */ (dom.byId.get('status-commit')).disabled, true);
  } finally {
    await dom?.dispose();
  }
});

test('ui: Files panel groups controls with segmented kind tabs in order, labelled Project/Sort dropdowns, and working switch toggles', async () => {
  const { bank, base } = useBank();
  put(bank, 'rules/global/r1.md', '# Rule 1\n');
  put(bank, 'skills/global/s1/SKILL.md', '---\nname: s1\ndescription: Skill one\n---\n');
  put(bank, 'knowledge/p/alive.md', '---\nsummary: alive\n---\n# Alive\n');
  put(bank, 'knowledge/p/dead.md', '---\ninvalid_at: 2026-01-01\nsummary: dead\n---\n# Dead\n');
  put(bank, 'docs/p/d1.md', '# Doc 1\n');
  put(bank, 'work/p/log/archive/curated.md', 'Curated log\n');
  put(bank, 'work/p/log/uncurated.md', 'Uncurated log\n');
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const kinds = /** @type {DomNode} */ (dom.byId.get('kinds'));
    const tabs = kinds.querySelectorAll('button[data-val]');
    assert.deepEqual(tabs.map(b => b.textContent.trim()), ['All', 'Rules', 'Skills', 'Knowledge', 'Docs', 'Work']);
    assert.deepEqual(tabs.map(b => b.getAttribute('data-val')), ['', 'rules', 'skills', 'knowledge', 'docs', 'work']);

    const kInput = /** @type {DomNode} */ (dom.byId.get('k'));
    assert.equal(kInput.value, '');
    assert.equal(tabs[0].classList.contains('on'), true);

    const skillsTab = /** @type {DomNode} */ (tabs.find(b => b.getAttribute('data-val') === 'skills'));
    dom.requests.length = 0;
    skillsTab.click();
    await dom.settled();
    assert.ok(dom.requests.includes('/api/tab?k=skills'));
    assert.equal(kInput.value, 'skills');
    assert.equal(skillsTab.classList.contains('on'), true);
    assert.equal(skillsTab.getAttribute('aria-pressed'), 'true');
    assert.equal(tabs[0].classList.contains('on'), false);
    assert.equal(tabs[0].getAttribute('aria-pressed'), 'false');
    const t = /** @type {DomNode} */ (dom.byId.get('t'));
    assert.deepEqual(t.querySelectorAll('.f').map(f => f.title), ['skills/global/s1/SKILL.md']);

    tabs[0].click();
    assert.equal(kInput.value, '');
    assert.equal(tabs[0].classList.contains('on'), true);
    assert.equal(skillsTab.classList.contains('on'), false);

    const barFilters = /** @type {DomNode} */ (dom.byId.get('bar-filters'));
    const pj = /** @type {DomNode} */ (dom.byId.get('pj')), s = /** @type {DomNode} */ (dom.byId.get('s'));
    assert.equal(barFilters.querySelector('label[for="pj"]'), null, '#pj moved out of #bar-filters');
    assert.match(INDEX_HTML, /<header id=hdr>[\s\S]*<select id=pj[\s\S]*<\/header>/, '#pj moved into #hdr');
    const sLbl = barFilters.querySelector('label[for="s"]');
    assert.equal(pj.getAttribute('aria-label'), 'Filter by project');
    assert.ok(sLbl, 'Sort label present for #s');
    assert.equal(sLbl.textContent, 'Sort');
    assert.equal(s.getAttribute('aria-label'), 'Sort files');

    const hd = /** @type {DomNode} */ (dom.byId.get('hd')), uc = /** @type {DomNode} */ (dom.byId.get('uc'));
    const visiblePaths = () => t.querySelectorAll('.f').map(f => f.title);
    assert.ok(visiblePaths().includes('knowledge/p/dead.md'), 'dead note visible before #hd checked');
    hd.checked = true; /** @type {() => void} */ (hd.oninput)();
    assert.equal(visiblePaths().includes('knowledge/p/dead.md'), false, '#hd hides dead notes');
    assert.ok(visiblePaths().includes('knowledge/p/alive.md'), '#hd keeps non-dead notes');
    hd.checked = false; /** @type {() => void} */ (hd.oninput)();
    assert.ok(visiblePaths().includes('knowledge/p/dead.md'), 'dead note restored when #hd unchecked');

    uc.checked = true; /** @type {() => void} */ (uc.oninput)();
    assert.deepEqual(visiblePaths(), ['work/p/log/uncurated.md'], '#uc shows uncurated files only');
    uc.checked = false; /** @type {() => void} */ (uc.oninput)();
    assert.ok(visiblePaths().includes('work/p/log/archive/curated.md'), 'curated files restored when #uc unchecked');
  } finally {
    await dom?.dispose();
  }
});

test('serve: restore failure cases (400 bad id/path, 404 not in trash, 409 target exists, 400 symlinked dir) keep trash copy', async () => {
  const { bank, base } = useBank(), symTarget = tmp();
  put(bank, 'knowledge/p/a.md', 'note a\n');
  put(bank, 'knowledge/sym/b.md', 'note b\n');
  /** @param {string} path @param {string} [method] */
  const call = (path, method = 'GET') => fetch(base + path, { method, headers: { 'x-bank': '1' } });
  const st = async () => unpackState(await (await call('/api/state')).json());

  assert.equal((await call('/api/file?p=knowledge/p/a.md', 'DELETE')).status, 204);
  assert.equal((await call('/api/file?p=knowledge/sym/b.md', 'DELETE')).status, 204);
  const tr = (await st()).trash;
  const idA = /** @type {{ id: string }} */ (tr.find(x => x.p === 'knowledge/p/a.md')).id;
  const idB = /** @type {{ id: string }} */ (tr.find(x => x.p === 'knowledge/sym/b.md')).id;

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
});

test('serve: port in use prints busy, opens that URL, and old server keeps serving', async () => {
  const { bank, trash, port } = useBank(), bin = tmp(), opened = join(tmp(), 'opened.txt');
  put(bank, 'knowledge/p/a.md', 'note a\n');
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  writeFileSync(join(bin, opener), `#!/bin/sh\nprintf '%s\\n' "$1" > ${JSON.stringify(opened)}\n`);
  chmodSync(join(bin, opener), 0o755);

  const r2 = spawnSync('node', [SCRIPT, String(port)], {
    env: { ...process.env, MEMORY_BANK: bank, BANK_TRASH: trash, PATH: `${bin}:${process.env.PATH}` },
    encoding: 'utf8',
  });
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, new RegExp(`bank ui: port ${port} busy, assuming it is already running: http://127\\.0\\.0\\.1:${port}`));
  assert.equal(readFileSync(opened, 'utf8'), `http://127.0.0.1:${port}\n`);
  const live = await fetch(`http://127.0.0.1:${port}/api/state`);
  assert.equal(live.status, 200);
});

test('serve: missing bank exits non-zero without starting a server', () => {
  const missing = join(tmp(), 'no-such-bank');
  const r = spawnBank(['ui', '0', '--no-open'], { env: { ...process.env, MEMORY_BANK: missing } });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /ENOENT/);
});

test('serve: POST /api/backlog-status moves a card through the backlog status code; done, unknown, foreign Host and headerless are refused', async () => {
  const { bank, base } = useBank(), f = 'work/p/backlog/mv-item.md', file = join(bank, f);
  put(bank, f, '---\ncreated: 2026-11-20\nkind: feat\nstatus: ready\nassignee: a\n---\n# Mv item\nIntent: finish it\nTodo:\n');
  /** @param {string} p @param {string} st @param {Record<string, string>} [h] */
  const post = (p, st, h = /** @type {Record<string, string>} */ ({ 'x-bank': '1' })) => fetch(`${base}/api/backlog-status?p=${encodeURIComponent(p)}&status=${st}`, { method: 'POST', headers: h });
  const before = readFileSync(file, 'utf8');
  assert.ok((await post(f, 'bogus')).status >= 400, 'bogus refused');
  assert.equal(readFileSync(file, 'utf8'), before, 'refused move leaves the file unchanged');
  const done = await post(f, 'done');
  assert.equal(done.status, 400); assert.match(await done.text(), /backlog done/);
  assert.equal(readFileSync(file, 'utf8'), before, 'done drop leaves the file unchanged');
  assert.equal((await post('work/p/backlog/nope.md', 'ready')).status, 404);
  assert.equal((await post('work/p/backlog/done/x-2026-01-01.md', 'ready')).status, 404);
  assert.equal((await post('knowledge/p/x.md', 'ready')).status, 404);
  assert.equal((await post('work/../backlog/evil.md', 'ready')).status, 404);
  assert.equal((await post('work/./p/backlog/mv-item.md', 'ready')).status, 404);
  assert.equal((await post(f, 'review', {})).status, 403);
  assert.equal(await raw(+/** @type {string} */ (base.split(':').pop()), `/api/backlog-status?p=${f}&status=review`, 'evil.test'), 403);
  assert.equal(readFileSync(file, 'utf8'), before);
  const ok = await post(f, 'review');
  assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { id: 'mv-item', from: 'ready', status: 'review' });
  assert.match(readFileSync(file, 'utf8'), /^status: review$/m);
  assert.equal(/** @type {UnpackedFile} */ ((await stateOf(base)).files.find(x => x.p === f)).status, 'review');
  const bl = await post(f, 'blocked');
  assert.equal(bl.status, 200); assert.match(readFileSync(file, 'utf8'), /^status: blocked$/m);
  assert.equal(/** @type {UnpackedFile} */ ((await stateOf(base)).files.find(x => x.p === f)).blockedReason, 'moved to blocked in bank ui');
  const blReason = await fetch(`${base}/api/backlog-status?p=${encodeURIComponent(f)}&status=blocked&comment=${encodeURIComponent('waiting on API key')}`, { method: 'POST', headers: { 'x-bank': '1' } });
  assert.equal(blReason.status, 200);
  assert.match(readFileSync(file, 'utf8'), /bank ui: waiting on API key/);
  assert.equal(/** @type {UnpackedFile} */ ((await stateOf(base)).files.find(x => x.p === f)).blockedReason, 'waiting on API key');
  const td = await post(f, 'todo');
  assert.equal(td.status, 200); assert.match(readFileSync(file, 'utf8'), /^status: todo$/m); assert.match(readFileSync(file, 'utf8'), /^waits-on: /m);
});

test('serve: /api/state carries color and tags for open and done items', async () => {
  const { bank, base } = useBank(), recentDone = today();
  put(bank, 'work/p/backlog/epic-c.md', '---\ncreated: 2026-11-20\nkind: feat\nstatus: ready\ncolor: teal\ntags: audit, ui\n---\n# Epic C\nIntent: group\n');
  put(bank, `work/p/backlog/done/kid-d-${recentDone}.md`, '---\ncreated: 2026-11-20\nkind: feat\ncolor: rose\ntags: audit\n---\n# Kid D\nParent: epic-c\n');
  put(bank, 'work/p/backlog/plain.md', '---\ncreated: 2026-11-20\nkind: feat\nstatus: ready\n---\n# Plain\nIntent: none\n');
  const files = /** @type {UnpackedFile[]} */ ((await stateOf(base)).files);
  const byName = (/** @type {string} */ n) => /** @type {UnpackedFile} */ (files.find(x => x.p.includes(n)));
  assert.deepEqual([byName('epic-c').color, byName('epic-c').tags], ['teal', ['audit', 'ui']]);
  assert.deepEqual([byName('kid-d').color, byName('kid-d').tags], ['rose', ['audit']]);
  assert.deepEqual([byName('plain').color, byName('plain').tags], ['', []]);
});

test('serve: POST /api/backlog-tag adds and removes a tag on open and done items through the backlog tag code; bad input, foreign Host and headerless are refused', async () => {
  const { bank, base } = useBank(), recentDone = today();
  const open = 'work/p/backlog/tag-open.md', done = `work/p/backlog/done/tag-done-${recentDone}.md`;
  put(bank, open, '---\ncreated: 2026-11-20\nkind: feat\nstatus: ready\ncolor: teal\n---\n# Tag open\nIntent: tag it\n');
  put(bank, done, '---\ncreated: 2026-11-20\nkind: feat\nkey: LBF-91\n---\n# Tag done\n');
  put(bank, 'work/p/backlog/tag-done.md', '---\ncreated: 2026-11-20\nkind: feat\nstatus: ready\n---\n# Open item that reuses the archived id\nIntent: x\n');
  /** @param {string} p @param {string} action @param {string} tag @param {Record<string, string>} [h] */
  const post = (p, action, tag, h = /** @type {Record<string, string>} */ ({ 'x-bank': '1' })) => fetch(`${base}/api/backlog-tag?p=${encodeURIComponent(p)}&action=${action}&tag=${encodeURIComponent(tag)}`, { method: 'POST', headers: h });
  const tagsOf = (/** @type {string} */ f) => readFileSync(join(bank, f), 'utf8').match(/^tags: (.*)$/m)?.[1] ?? '';
  const before = readFileSync(join(bank, open), 'utf8');

  assert.equal((await post(open, 'add', 'Bad Tag')).status, 400);
  assert.equal((await post(open, 'toggle', 'ok')).status, 400);
  assert.equal((await post('work/p/backlog/nope.md', 'add', 'ok')).status, 404);
  assert.equal((await post('knowledge/p/x.md', 'add', 'ok')).status, 404);
  assert.equal((await post('work/../backlog/evil.md', 'add', 'ok')).status, 404);
  assert.equal((await post(open, 'add', 'ok', {})).status, 403);
  assert.equal(await raw(+/** @type {string} */ (base.split(':').pop()), `/api/backlog-tag?p=${open}&action=add&tag=ok`, 'evil.test'), 403);
  assert.equal(readFileSync(join(bank, open), 'utf8'), before, 'refused calls leave the file unchanged');

  const added = await post(open, 'add', 'audit');
  assert.equal(added.status, 200); assert.deepEqual(await added.json(), { id: 'tag-open', tag: 'audit', action: 'add', message: 'tag audit added' });
  assert.equal(tagsOf(open), 'audit');
  assert.match(readFileSync(join(bank, open), 'utf8'), /^color: teal$/m, 'unrelated fields survive');
  assert.equal((await post(open, 'add', 'ui')).status, 200);
  assert.equal(tagsOf(open), 'audit, ui');
  assert.deepEqual(/** @type {UnpackedFile} */ ((await stateOf(base)).files.find(x => x.p === open)).tags, ['audit', 'ui']);
  assert.equal((await post(open, 'rm', 'audit')).status, 200);
  assert.equal(tagsOf(open), 'ui');
  assert.match(await (await post(open, 'rm', 'audit')).text(), /not present/);

  assert.equal((await post(done, 'add', 'archive')).status, 200);
  assert.equal(tagsOf(done), 'archive', 'a done item is tagged through its own key');
  assert.equal(tagsOf('work/p/backlog/tag-done.md'), '', 'the open item that reuses the archived id is untouched');
  assert.equal((await post(done, 'rm', 'archive')).status, 200);
  assert.equal(tagsOf(done), '');
});

test('ui: kanban opens in swimlane with group colours; a card tag added in the browser lands in the item file through POST /api/backlog-tag', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/lbf-7-epic.md', '---\nkey: LBF-7\ncreated: 2026-12-05\nkind: feat\nstatus: ready\ncolor: teal\n---\n# Epic\nIntent: group\n');
  put(bank, 'work/p/backlog/kid-run.md', '---\ncreated: 2026-12-05\nkind: feat\nstatus: running\ntags: audit\n---\n# Kid run\nParent: lbf-7-epic\n');
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();
    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    assert.equal(r.querySelectorAll('.kanban-col').length, 0, 'no columns on first open');
    const hdr = /** @type {DomNode} */ (r.querySelectorAll('.swim').find(h => h.getAttribute('data-lane') === 'parent:lbf-7-epic'));
    assert.ok(hdr, 'one lane for the parent group');
    assert.match(hdr.textAll(), /LBF-7 · Epic/);
    assert.equal(hdr.style.cssText, '--h:173', 'teal maps to its hue');
    const kid = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/kid-run.md'));
    assert.deepEqual(kid.querySelectorAll('.kc-tag').map(t => t.children[0].textContent), ['#audit']);

    /** @type {DomNode} */ (kid.querySelector('.kc-tag-add')).click();
    const input = /** @type {DomNode} */ (kid.querySelector('.kc-tag-input'));
    input.value = 'Needs Review';
    /** @type {(ev: { key: string, stopPropagation: () => void }) => void} */ (input.onkeydown)({ key: 'Enter', stopPropagation() {} });
    await dom.settled();
    assert.match(readFileSync(join(bank, 'work/p/backlog/kid-run.md'), 'utf8'), /^tags: audit, needs-review$/m);
    const kid2 = /** @type {DomNode} */ ((/** @type {DomNode} */ (dom.byId.get('r'))).querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/kid-run.md'));
    assert.deepEqual(kid2.querySelectorAll('.kc-tag').map(t => t.children[0].textContent), ['#audit', '#needs-review'], 'the board re-renders from the saved item');
  } finally {
    await dom?.dispose();
  }
});

test('serve: blockedReason ignores later assignee and DEFAULT comments and picks the latest obstacle comment', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/blk-assign.md', [
    '---',
    'created: 2026-12-05',
    'kind: feat',
    'status: blocked',
    '---',
    '# Blk Assign',
    'Intent: ship it',
    '## Comments',
    '- 2026-12-05 10:00 dispatcher: waiting on API key',
    '- 2026-12-05 10:05 dispatcher: assignee claude -> codex',
    '- 2026-12-05 10:06 dispatcher: DEFAULT: switched agy account',
    '',
  ].join('\n'));
  put(bank, 'work/p/backlog/blk-only-assign.md', [
    '---',
    'created: 2026-12-05',
    'kind: feat',
    'status: blocked',
    '---',
    '# Blk Only Assign',
    'Intent: ship it',
    '## Comments',
    '- 2026-12-05 10:05 dispatcher: assignee claude',
    '',
  ].join('\n'));
  const files = (await stateOf(base)).files;
  const withReason = /** @type {UnpackedFile} */ (files.find(x => x.p === 'work/p/backlog/blk-assign.md'));
  const onlyAssign = /** @type {UnpackedFile} */ (files.find(x => x.p === 'work/p/backlog/blk-only-assign.md'));
  assert.equal(withReason.blockedReason, 'waiting on API key');
  assert.equal(onlyAssign.blockedReason, '');
});

test('serve: /api/state exposes finishedAt, finishedDateOnly, and pr for done items, plus todoDone/todoTotal for open items', async () => {
  const { bank, base } = useBank();
  const touchedSameDay = new Date(2026, 11, 5, 12, 30, 0).toISOString();
  put(bank, 'work/p/backlog/open-todos.md', '---\ncreated: 2026-12-05\nstatus: running\n---\n# Open Todos\nTodo:\n- [x] a\n- [ ] b\n- [X] c\n');
  put(bank, 'work/p/backlog/done/exact-2026-12-05.md', `---\ncreated: 2026-12-01\ntouched: ${touchedSameDay}\n---\n# Exact\nDone: PR 858 merged 2026-12-05, branch b\n`);
  put(bank, 'work/p/backlog/done/drift-2026-12-03.md', `---\ncreated: 2026-12-01\ntouched: ${touchedSameDay}\n---\n# Drift\nDone: closed by hand\n`);
  const files = (await stateOf(base)).files;
  const open = /** @type {UnpackedFile} */ (files.find(x => x.p === 'work/p/backlog/open-todos.md'));
  const exact = /** @type {UnpackedFile} */ (files.find(x => x.p === 'work/p/backlog/done/exact-2026-12-05.md'));
  const drift = /** @type {UnpackedFile} */ (files.find(x => x.p === 'work/p/backlog/done/drift-2026-12-03.md'));
  assert.equal(open.todoDone, 2);
  assert.equal(open.todoTotal, 3);
  assert.equal(exact.finishedAt, touchedSameDay);
  assert.equal(exact.finishedDateOnly, false);
  assert.equal(exact.pr, 858);
  assert.equal(drift.finishedAt, '2026-12-03');
  assert.equal(drift.finishedDateOnly, true);
  assert.equal(drift.pr, undefined);
});

test('serve: /api/state carries idle age and tier for open items only; Kanban idle chip beside the date and no stale only filter', async () => {
  const { bank, base } = useBank();
  const oldDate = today(new Date(Date.now() - 40 * 864e5));
  const todayStr = today();
  put(bank, 'work/p/backlog/stale-item.md', `---\ncreated: ${oldDate}\nkind: feat\nstatus: ready\n---\n# Stale\n- [ ] x\n`);
  put(bank, 'work/p/backlog/fresh-item.md', `---\ncreated: ${todayStr}\nkind: feat\nstatus: ready\n---\n# Fresh\n- [ ] x\n`);
  put(bank, `work/p/backlog/done/closed-${todayStr}.md`, `---\ncreated: ${oldDate}\nkind: feat\n---\n# Closed\n`);
  let dom;
  try {
    const s = await stateOf(base);
    const stale = /** @type {UnpackedFile} */ (s.files.find(f => f.p === 'work/p/backlog/stale-item.md'));
    assert.equal(stale.idle, 40);
    assert.equal(stale.idleTier, 'red');
    assert.equal(/** @type {UnpackedFile} */ (s.files.find(f => f.p === 'work/p/backlog/fresh-item.md')).idle, 0);
    const done = /** @type {UnpackedFile} */ (s.files.find(f => f.p === `work/p/backlog/done/closed-${todayStr}.md`));
    assert.equal(done.state, 'done');
    assert.equal('idle' in done, false, 'done item carries no idle');
    assert.equal('idleTier' in done, false, 'done item carries no idleTier');

    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();
    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    /** @param {string} name */
    const cardOf = name => /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title.endsWith(name)));
    const staleCard = cardOf('stale-item.md');
    assert.ok(staleCard, 'stale card rendered');
    const foot = staleCard.querySelector('.d-foot');
    const tierChip = foot && foot.querySelectorAll('.chip-idle-red')[0];
    assert.ok(tierChip, 'idle chip is in the footer row with the red tier class');
    assert.match(tierChip.textAll(), /idle 40d/);
    for (const cls of ['.chip-idle-red', '.chip-idle-orange', '.chip-idle-amber']) {
      assert.equal(cardOf('fresh-item.md').querySelectorAll(cls).length, 0, 'fresh card has no idle chip');
      assert.equal(cardOf(`closed-${todayStr}.md`).querySelectorAll(cls).length, 0, 'done card has no idle chip');
    }

    assert.equal(r.querySelector('.kb-stale'), null, 'stale only is gone from the kanban head');
    assert.equal(r.querySelectorAll('.kcard').length, 3, 'every card stays on the board');
  } finally {
    await dom?.dispose();
  }
});

test('serve: /guide/ auto-builds a missing site, 404s with the build hint when the build fails, and on traversal', async () => {
  const repo = tmp('srv-repo-'), bank = tmp('srv-gbank-');
  mkdirSync(join(repo, 'docs', 'guide'), { recursive: true });
  writeFileSync(join(repo, 'docs', 'guide', 'index.md'), '# guide\n');
  const { srv, port, base } = await startSrv(bank, { BANK_REPO_ROOT: repo, BANK_TRASH: join(tmp(), 'trash'), BANK_UI_GUIDE_BUILD_TIMEOUT_MS: '1' });
  try {
    const r0 = await fetch(base + '/guide/');
    assert.equal(r0.status, 404, 'repo without mkdocs.yml cannot auto-build');
    assert.match(await r0.text(), /auto-build failed; run: uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build/);
    mkdirSync(join(repo, 'site'), { recursive: true });
    writeFileSync(join(repo, 'site', 'index.html'), '<h1>guide</h1>');
    const r = await fetch(base + '/guide/');
    assert.equal(r.status, 200);
    assert.match(/** @type {string} */ (r.headers.get('content-type')), /text\/html/);
    assert.equal(await raw(port, '/guide/../../bin/feature/serve.mjs', `127.0.0.1:${port}`), 404, 'traversal outside the site root 404s');
  } finally { srv.kill(); }
});

test('serve: /guide/<subpage>/ serves <subpage>/index.html while asset dirs without index.html 404', async () => {
  const repo = tmp('srv-gsub-'), bank = tmp('srv-gsbank-');
  mkdirSync(join(repo, 'site', 'backlog'), { recursive: true });
  mkdirSync(join(repo, 'site', 'en', 'backlog'), { recursive: true });
  mkdirSync(join(repo, 'site', 'assets'), { recursive: true });
  writeFileSync(join(repo, 'site', 'index.html'), '<h1>guide</h1>');
  writeFileSync(join(repo, 'site', 'backlog', 'index.html'), '<h1>backlog</h1>');
  writeFileSync(join(repo, 'site', 'en', 'index.html'), '<h1>en guide</h1>');
  writeFileSync(join(repo, 'site', 'en', 'backlog', 'index.html'), '<h1>en backlog</h1>');
  writeFileSync(join(repo, 'site', 'assets', 'app.css'), 'body{}');
  const { srv, base } = await startSrv(bank, { BANK_REPO_ROOT: repo, BANK_TRASH: join(tmp(), 'trash') });
  try {
    const sub = await fetch(base + '/guide/backlog/');
    assert.equal(sub.status, 200);
    assert.match(/** @type {string} */ (sub.headers.get('content-type')), /text\/html/);
    assert.equal(await sub.text(), '<h1>backlog</h1>');

    const en = await fetch(base + '/guide/en/backlog/');
    assert.equal(en.status, 200);
    assert.equal(await en.text(), '<h1>en backlog</h1>');

    const noSlash = await fetch(base + '/guide/en/backlog', { redirect: 'manual' });
    assert.equal(noSlash.status, 301, 'a page dir without trailing slash redirects so relative theme assets resolve');
    assert.equal(noSlash.headers.get('location'), '/guide/en/backlog/');
    const outside = await fetch(base + '/guide/..%2f', { redirect: 'manual' });
    assert.equal(outside.status, 404, 'a directory outside the site root never redirects');
    const enHome = await fetch(base + '/guide/en', { redirect: 'manual' });
    assert.equal(enHome.headers.get('location'), '/guide/en/');

    const assetDir = await fetch(base + '/guide/assets/');
    assert.equal(assetDir.status, 404, 'asset directory without index.html 404s');

    const assetFile = await fetch(base + '/guide/assets/app.css');
    assert.equal(assetFile.status, 200);
    assert.match(/** @type {string} */ (assetFile.headers.get('content-type')), /text\/css/);
  } finally { srv.kill(); }
});

test('serve: /overview/ serves docs/overview/*.html and blocks traversal', async () => {
  const repo = tmp('srv-ov-'), bank = tmp('srv-ovbank-');
  mkdirSync(join(repo, 'docs', 'overview'), { recursive: true });
  writeFileSync(join(repo, 'docs', 'overview', '01-component-map.html'), '<h1>map</h1>');
  const { srv, port, base } = await startSrv(bank, { BANK_REPO_ROOT: repo, BANK_TRASH: join(tmp(), 'trash') });
  try {
    const ok = await fetch(base + '/overview/01-component-map.html');
    assert.equal(ok.status, 200);
    assert.match(/** @type {string} */ (ok.headers.get('content-type')), /text\/html/);
    assert.equal(await ok.text(), '<h1>map</h1>');
    assert.equal((await fetch(base + '/overview/')).status, 404);
    assert.equal((await fetch(base + '/overview/missing.html')).status, 404);
    assert.equal(await raw(port, '/overview/../../bin/feature/serve.mjs', `127.0.0.1:${port}`), 404, 'traversal outside docs/overview 404s');
  } finally { srv.kill(); }
});

test('serve: /ui/ serves ui/styles/*.css with text/css, every <link href> in / returns 200, and blocks traversal', async () => {
  const baseRes = await fetch(`${sharedBase}/ui/styles/base.css`);
  assert.equal(baseRes.status, 200);
  assert.match(/** @type {string} */ (baseRes.headers.get('content-type')), /text\/css/);

  const html = await (await fetch(`${sharedBase}/`)).text();
  const hrefs = [...html.matchAll(/<link\s+rel=stylesheet\s+href="([^"]+)"/g)].map(([, h]) => h);
  assert.ok(hrefs.length > 0, 'served / contains stylesheet links');
  for (const href of hrefs) {
    const r = await fetch(`${sharedBase}${href}`);
    assert.equal(r.status, 200, `${href} returns 200`);
    assert.match(/** @type {string} */ (r.headers.get('content-type')), /text\/css/, `${href} has text/css content-type`);
  }

  assert.equal(await raw(sharedPort, '/ui/../serve.mjs', `127.0.0.1:${sharedPort}`), 404, 'traversal outside bin/feature/ui 404s');
});

test('ui: kanban card displays <key> <title> when key is present and title/slug alone without key', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/keyed-item.md', '---\nkey: PK-42\nkind: feat\nstatus: ready\n---\n# Keyed Item\nIntent: ship\n');
  put(bank, 'work/p/backlog/plain-item.md', '---\nkind: fix\nstatus: ready\n---\n# Plain Item\nIntent: fix\n');
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();
    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    /** @param {string} name */
    const cardOf = name => /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === `work/p/backlog/${name}`));
    assert.equal(/** @type {DomNode} */ (cardOf('keyed-item.md').querySelector('.card-key')).textContent, 'PK-42');
    assert.equal(/** @type {DomNode} */ (cardOf('keyed-item.md').querySelector('.kcard-title')).textAll(), 'Keyed Item');
    assert.equal(cardOf('plain-item.md').querySelector('.card-key'), null);
    assert.equal(/** @type {DomNode} */ (cardOf('plain-item.md').querySelector('.kcard-title')).textAll(), 'Plain Item');
  } finally {
    await dom?.dispose();
  }
});

test('serve: /api/state includes workers for running items with orca on PATH and omits without orca', async () => {
  const bank = tmp('srv-wbank-');
  const fakeBin = tmp('srv-worca-');
  const orcaBin = join(fakeBin, 'orca');
  writeFileSync(orcaBin, `#!/bin/sh
if [ "$2" = "worker-list" ]; then
  cat <<'EOF'
{"result":{"workers":[
  {"dispatchId":"d-lead","state":"running","liveness":"live","workspace":"local::/repo/.worktrees/LBF-50"},
  {"dispatchId":"d-ok","state":"succeeded","liveness":"stopped","workspace":"local::/repo/.worktrees/LBF-50"},
  {"dispatchId":"d-fail","state":"failed","liveness":"stopped","workspace":"local::/repo/.worktrees/LBF-50-fix"},
  {"dispatchId":"d-rev","state":"running","liveness":"live","workspace":"local::/repo/.worktrees/LBF-51"}
]}}
EOF
  exit 0
fi
if [ "$2" = "worker-show" ]; then
  case "$4" in
    d-lead|d-rev) echo '{"result":{"dispatch":{"depth":1,"creatorDispatchId":null}}}' ;;
    d-ok|d-fail) echo '{"result":{"dispatch":{"depth":2,"creatorDispatchId":"d-lead"}}}' ;;
  esac
  exit 0
fi
exit 1
`);
  chmodSync(orcaBin, 0o755);
  put(bank, 'work/p/backlog/run-item.md', '---\nkey: LBF-50\nkind: feat\nstatus: running\n---\n# Run Item\nIntent: ship\n');
  put(bank, 'work/p/backlog/run-item.claim', 'LBF-50\ncheckout: /repo\nlinked: 2026-12-01T00:00:00.000Z\n');
  put(bank, 'work/p/backlog/rev-item.md', '---\nkey: LBF-51\nkind: feat\nstatus: review\n---\n# Review Item\nIntent: check\n');
  put(bank, 'work/p/backlog/rev-item.claim', 'LBF-51\ncheckout: /repo\nlinked: 2026-12-01T00:00:00.000Z\n');
  put(bank, 'work/p/backlog/ready-item.md', '---\nkey: LBF-52\nkind: feat\nstatus: ready\n---\n# Ready Item\nIntent: wait\n');
  put(bank, 'work/p/ledger/2026-12.jsonl', [
    JSON.stringify({ t: '2026-12-01T10:00:00.000Z', action: 'dispatch', role: 'lead', meta: { dispatch_id: 'd-lead' } }),
    JSON.stringify({ t: '2026-12-01T10:01:00.000Z', action: 'dispatch', role: 'researcher', meta: { dispatch_id: 'd-ok' } }),
    JSON.stringify({ t: '2026-12-01T10:02:00.000Z', action: 'dispatch', role: 'implementer', meta: { dispatch_id: 'd-fail' } }),
    JSON.stringify({ t: '2026-12-01T10:03:00.000Z', action: 'dispatch', role: 'reviewer', meta: { dispatch_id: 'd-rev' } }),
  ].join('\n') + '\n');

  const withOrca = await startSrv(bank, {
    BANK_TRASH: join(tmp(), 'trash'),
    PATH: `${fakeBin}:${process.env.PATH}`,
  });
  try {
    const cold = unpackState(await (await fetch(withOrca.base + '/api/state')).json());
    assert.equal(anyWorkers(cold), false, 'cold request returns without waiting for orca');
    const s = await stateWhen(withOrca.base, anyWorkers);
    const runFile = s.files.find(f => f.p === 'work/p/backlog/run-item.md');
    const revFile = s.files.find(f => f.p === 'work/p/backlog/rev-item.md');
    const readyFile = s.files.find(f => f.p === 'work/p/backlog/ready-item.md');
    assert.ok(runFile?.workers, 'running item has workers field when orca is on PATH');
    const w = /** @type {{ leads: Array<{ role: string, state: string, worktree: string, children: Array<{ role: string, state: string, worktree: string }> }>, flags: string[] }} */ (runFile.workers);
    assert.equal(w.leads.length, 1);
    assert.equal(w.leads[0].state, 'running');
    assert.equal(w.leads[0].children.length, 2);
    assert.deepEqual(w.flags, ['1 worker dead']);
    assert.ok(revFile?.workers, 'review item with a dispatch gets workers field');
    const rw = /** @type {{ leads: Array<{ role: string, state: string }>, flags: string[] }} */ (revFile.workers);
    assert.equal(rw.leads.length, 1);
    assert.equal(rw.leads[0].role, 'reviewer');
    assert.deepEqual(rw.flags, [], 'workerFlags still returns [] off running');
    assert.equal(readyFile?.workers, undefined, 'ready item has no workers field');
  } finally {
    withOrca.srv.kill();
  }

  const noOrcaBin = tmp('srv-noorca-');
  symlinkSync(process.execPath, join(noOrcaBin, 'node'));
  const noOrca = await startSrv(bank, {
    BANK_TRASH: join(tmp(), 'trash'),
    PATH: noOrcaBin,
  });
  try {
    const s = unpackState(await (await fetch(noOrca.base + '/api/state')).json());
    const runFile = s.files.find(f => f.p === 'work/p/backlog/run-item.md');
    assert.equal(runFile?.workers, undefined, 'running item omits workers when orca is absent');
  } finally {
    noOrca.srv.kill();
  }
});

test('serve: /api/state serves cached workers within serve.worker_cache_ttl_ms and refreshes them once it has elapsed', async () => {
  const bank = tmp('srv-ttlbank-'), fakeBin = tmp('srv-ttlorca-');
  const stateFile = join(fakeBin, 'state'), callsFile = join(fakeBin, 'calls');
  writeFileSync(stateFile, 'running');
  writeFileSync(join(fakeBin, 'orca'), `#!/bin/sh
if [ "$2" = "worker-list" ]; then
  echo call >> "${callsFile}"
  printf '{"result":{"workers":[{"dispatchId":"d-lead","state":"%s","liveness":"live","workspace":"local::/repo/.worktrees/LBF-60"}]}}' "$(cat "${stateFile}")"
  exit 0
fi
if [ "$2" = "worker-show" ]; then echo '{"result":{"dispatch":{"depth":1,"creatorDispatchId":null}}}'; exit 0; fi
exit 1
`);
  chmodSync(join(fakeBin, 'orca'), 0o755);
  put(bank, 'work/p/backlog/ttl-item.md', '---\nkey: LBF-60\nkind: feat\nstatus: running\n---\n# TTL Item\nIntent: ship\n');
  put(bank, 'work/p/backlog/ttl-item.claim', 'LBF-60\ncheckout: /repo\nlinked: 2026-12-01T00:00:00.000Z\n');
  put(bank, 'work/p/ledger/2026-12.jsonl', JSON.stringify({ t: '2026-12-01T10:00:00.000Z', action: 'dispatch', role: 'lead', meta: { dispatch_id: 'd-lead' } }) + '\n');
  /** @param {UnpackedState} s */
  const leadState = s => /** @type {{ leads: Array<{ state: string }> } | undefined} */ (s.files.find(f => f.p === 'work/p/backlog/ttl-item.md')?.workers)?.leads[0]?.state;
  const calls = () => readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).length;
  const env = { BANK_TRASH: join(tmp(), 'trash'), PATH: `${fakeBin}:${process.env.PATH}` };

  const cached = await startSrv(bank, { ...env, BANK_SERVE_WORKER_CACHE_TTL_MS: '600000' });
  try {
    await stateWhen(cached.base, s => leadState(s) === 'running');
    const filled = calls();
    writeFileSync(stateFile, 'failed');
    for (let i = 0; i < 5; i++) assert.equal(leadState(unpackState(await (await fetch(cached.base + '/api/state')).json())), 'running');
    assert.equal(calls(), filled, 'no orca call while the cache is fresh');
  } finally { cached.srv.kill(); }

  writeFileSync(stateFile, 'running');
  const expiring = await startSrv(bank, { ...env, BANK_SERVE_WORKER_CACHE_TTL_MS: '0' });
  try {
    await stateWhen(expiring.base, s => leadState(s) === 'running');
    writeFileSync(stateFile, 'failed');
    await stateWhen(expiring.base, s => leadState(s) === 'failed');
  } finally { expiring.srv.kill(); }
});

test('serve: /api/state attaches workers to review items even when project has no running item', async () => {
  const bank = tmp('srv-revonly-');
  const fakeBin = tmp('srv-revorca-');
  const orcaBin = join(fakeBin, 'orca');
  writeFileSync(orcaBin, `#!/bin/sh
if [ "$2" = "worker-list" ]; then
  echo '{"result":{"workers":[{"dispatchId":"d-rev1","state":"succeeded","liveness":"exited","workspace":"local::/repo/.worktrees/LBF-72"}]}}'
  exit 0
fi
if [ "$2" = "worker-show" ]; then
  echo '{"result":{"dispatch":{"depth":1,"creatorDispatchId":null}}}'
  exit 0
fi
exit 1
`);
  chmodSync(orcaBin, 0o755);
  put(bank, 'work/p/backlog/rev-only.md', '---\nkey: LBF-72\nkind: feat\nstatus: review\n---\n# Review Only\nIntent: verify\n');
  put(bank, 'work/p/backlog/rev-only.claim', 'LBF-72\ncheckout: /repo\nlinked: 2026-12-01T00:00:00.000Z\n');
  put(bank, 'work/p/ledger/2026-12.jsonl', JSON.stringify({ t: '2026-12-01T10:00:00.000Z', action: 'dispatch', role: 'lead', meta: { dispatch_id: 'd-rev1' } }) + '\n');

  const srv = await startSrv(bank, {
    BANK_TRASH: join(tmp(), 'trash'),
    PATH: `${fakeBin}:${process.env.PATH}`,
  });
  try {
    const s = await stateWhen(srv.base, anyWorkers);
    const revFile = s.files.find(f => f.p === 'work/p/backlog/rev-only.md');
    assert.ok(revFile?.workers, 'review-only project still fetches workers');
    const w = /** @type {{ leads: Array<{ dispatchId: string, role: string }>, flags: string[] }} */ (revFile.workers);
    assert.equal(w.leads.length, 1);
    assert.equal(w.leads[0].dispatchId, 'd-rev1');
    assert.deepEqual(w.flags, []);
  } finally {
    srv.srv.kill();
  }
});

test('ui: kanbanCard renders flat V3 worker header, numbered rows with indented retry, model popover, local start HH:MM, toggles without opening card', async () => {
  const bank = tmp('srv-whtml-');
  const fakeBin = tmp('srv-worca2-');
  const orcaBin = join(fakeBin, 'orca');
  const t0 = '2026-12-01T10:00:00.000Z';
  const t1 = '2026-12-01T10:01:00.000Z';
  const t2 = '2026-12-01T10:02:00.000Z';
  const t2End = '2026-12-01T10:04:00.000Z';
  const t3 = '2026-12-01T10:05:00.000Z';
  writeFileSync(orcaBin, `#!/bin/sh
if [ "$2" = "worker-list" ]; then
  cat <<'EOF'
{"result":{"workers":[
  {"dispatchId":"d-lead","state":"running","liveness":"live","workspace":"local::/repo/.worktrees/LBF-50"},
  {"dispatchId":"d-ok","state":"succeeded","liveness":"stopped","workspace":"local::/repo/.worktrees/LBF-50"},
  {"dispatchId":"d-fail","state":"failed","liveness":"stopped","workspace":"local::/repo/.worktrees/LBF-50-fix"},
  {"dispatchId":"d-retry","state":"succeeded","liveness":"stopped","workspace":"local::/repo/.worktrees/LBF-50-fix"}
]}}
EOF
  exit 0
fi
if [ "$2" = "worker-show" ]; then
  case "$4" in
    d-lead) echo '{"result":{"dispatch":{"depth":1,"creatorDispatchId":null,"retryOfDispatchId":null,"dispatchedAt":"${t0}","completedAt":null}}}' ;;
    d-ok) echo '{"result":{"dispatch":{"depth":2,"creatorDispatchId":"d-lead","retryOfDispatchId":null,"dispatchedAt":"${t1}","completedAt":"${t2}"}}}' ;;
    d-fail) echo '{"result":{"dispatch":{"depth":2,"creatorDispatchId":"d-lead","retryOfDispatchId":null,"dispatchedAt":"${t2}","completedAt":"${t2End}"}}}' ;;
    d-retry) echo '{"result":{"dispatch":{"depth":2,"creatorDispatchId":"d-lead","retryOfDispatchId":"d-fail","dispatchedAt":"${t3}","completedAt":"2026-12-01T10:08:00.000Z"}}}' ;;
  esac
  exit 0
fi
exit 1
`);
  chmodSync(orcaBin, 0o755);
  put(bank, 'work/p/backlog/run-item.md', '---\nkey: LBF-50\nkind: feat\nstatus: running\n---\n# Run Item\nIntent: ship\n');
  put(bank, 'work/p/backlog/run-item.claim', 'LBF-50\ncheckout: /repo\nlinked: 2026-12-01T00:00:00.000Z\n');
  put(bank, 'work/p/ledger/2026-12.jsonl', [
    JSON.stringify({ t: t0, action: 'dispatch', role: 'lead', meta: { dispatch_id: 'd-lead', target_cli: 'claude', model: 'role-lead' } }),
    JSON.stringify({ t: t1, action: 'dispatch', role: 'researcher', meta: { dispatch_id: 'd-ok', target_cli: 'agy', model: 'gemini-4-hydrogen-medium' } }),
    JSON.stringify({ t: t2, action: 'dispatch', role: 'implementer', meta: { dispatch_id: 'd-fail', target_cli: 'agy', model: 'gemini-4-neon-medium' } }),
    JSON.stringify({ t: t3, action: 'dispatch', role: 'implementer', meta: { dispatch_id: 'd-retry', target_cli: 'agy', model: 'gemini-4-neon-medium' } }),
  ].join('\n') + '\n');

  const srv = await startSrv(bank, {
    BANK_TRASH: join(tmp(), 'trash'),
    PATH: `${fakeBin}:${process.env.PATH}`,
  });
  let dom;
  try {
    await stateWhen(srv.base, anyWorkers);
    dom = createDom(INDEX_HTML, srv.base);
    await dom.run();
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();
    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const card = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/run-item.md'));
    assert.ok(card, 'running card rendered');
    const box = card.querySelector('.wbox');
    assert.ok(box, 'wbox rendered');
    assert.equal(box.classList.contains('open'), false, 'collapsed by default');
    const summary = /** @type {DomNode} */ (box.querySelector('.wbox-hdr'));
    assert.ok(summary.classList.contains('is-alert'), 'red class per lead.red');
    assert.ok(summary.querySelector('.wbox-hdr-txt'), 'header text uses nowrap/ellipsis span');
    assert.equal(summary.getAttribute('aria-expanded'), 'false');
    assert.match(summary.textAll().replace(/\s+/g, ' '), /claude lead ● running · 3\/4 · live /);

    const hashBefore = dom.location.hash;
    summary.click();
    assert.equal(box.classList.contains('open'), true, 'click expands wbox');
    assert.equal(summary.getAttribute('aria-expanded'), 'true');
    assert.equal(dom.location.hash, hashBefore, 'clicking summary does not open card');

    const rows = box.querySelectorAll('.wrow');
    assert.equal(rows.length, 4, 'lead + ok + fail + retry rows');
    assert.equal(rows[0].querySelector('.w-num')?.textContent, '1.');
    assert.equal(rows[1].querySelector('.w-num')?.textContent, '2.');
    assert.equal(rows[2].querySelector('.w-num')?.textContent, '3.');
    assert.equal(rows[3].querySelector('.w-num')?.textContent, '3b');
    assert.equal(rows[3].classList.contains('is-retry'), true, 'retry row indented');
    assert.equal(rows[2].classList.contains('is-fail'), true, 'failed row marked is-fail');
    assert.equal(rows[1].querySelector('.w-cli')?.textContent, 'agy');
    assert.equal(rows[1].querySelector('.w-role')?.textContent, 'researcher');
    assert.equal(rows[1].querySelector('.w-ok')?.textContent, '✓ ok');
    assert.equal(rows[2].querySelector('.w-fail')?.textContent, '✗ failed');
    assert.match(rows[1].querySelector('.w-model-txt')?.textContent || '', /hydrogen-med/);
    assert.match(rows[1].querySelector('.w-model')?.querySelector('.pop')?.textAll() || '', /gemini-4-hydrogen-medium/);
    const pad2 = (/** @type {number} */ n) => String(n).padStart(2, '0');
    const d1 = new Date(t1);
    const expectedLocal = `${pad2(d1.getHours())}:${pad2(d1.getMinutes())}`;
    assert.ok(rows[1].querySelector('.w-t')?.textContent.includes(expectedLocal), 'row shows local start HH:MM');
    assert.ok(rows[1].querySelector('.w-t')?.textContent.includes('1m'), 'row shows run time');

    const workerList = /** @type {DomNode} */ (box.querySelector('.wbox-rows'));
    let listClickStopped = false;
    workerList.onclick?.({ stopPropagation() { listClickStopped = true; } });
    assert.equal(listClickStopped, true, 'wbox-rows click stops propagation so row click does not open card');
    let listKeyStopped = false;
    workerList.onkeydown?.({ key: 'Enter', stopPropagation() { listKeyStopped = true; } });
    assert.equal(listKeyStopped, true, 'wbox-rows Enter stops propagation');
  } finally {
    await dom?.dispose();
    srv.srv.kill();
  }
});
test('ui: kanban right sidebar rail closed by default, opens on clicked tab, persists state, folds triage/done under 1600px without mutating cols', async () => {
  const { bank, base } = useBank();
  const recentDoneDate = today(new Date(Date.now() - 3 * 86400000));
  put(bank, 'work/p/backlog/triage-a.md', '---\ncreated: 2026-11-20\nstatus: triage\n---\n# Triage A\n');
  put(bank, `work/p/backlog/done/recent-one-${recentDoneDate}.md`, '---\ncreated: 2026-11-01\n---\n# Recent One\n');

  let dom;
  try {
    const st = await stateOf(base);
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    dom.win.innerWidth = 1700;
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const kanban = /** @type {DomNode} */ (r.querySelector('.kanban'));
    assert.ok(kanban, 'kanban root rendered');
    assert.equal(kanban.classList.contains('sidebar-open'), false, 'sidebar closed by default');
    const rail = /** @type {DomNode} */ (dom.byId.get('right-rail'));
    assert.ok(rail, 'right rail present');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-q-count')).textContent, '0');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-quota-dot')).hidden, true);
    assert.ok(dom.byId.get('kquota'), 'kquota placeholder present');

    /** @type {DomNode} */ (dom.byId.get('rail-btn-quota')).click();
    assert.equal(/** @type {DomNode} */ (r.querySelector('.kanban')).classList.contains('sidebar-open'), true, 'clicking quota rail opens sidebar');
    const quotaTab = /** @type {DomNode} */ (r.querySelector('button[data-sb-tab="quota"]'));
    const qTab = /** @type {DomNode} */ (r.querySelector('button[data-sb-tab="questions"]'));
    assert.equal(quotaTab.classList.contains('on'), true, 'quota tab active');
    assert.equal(qTab.classList.contains('on'), false);

    const saved = JSON.parse(/** @type {string} */ (dom.localStorage.getItem('bank-ui-kanban:' + st.bank)));
    assert.equal(saved.sidebarOpen, true);
    assert.equal(saved.sidebarTab, 'quota');

    /** @param {DomNode} root @param {string} s */
    const colOf = (root, s) => /** @type {DomNode} */ (root.querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === s));
    colOf(r, 'triage').click();
    colOf(r, 'done').click();
    assert.equal(colOf(r, 'triage').classList.contains('rail'), false, 'triage expanded by user');
    assert.equal(colOf(r, 'done').classList.contains('rail'), false, 'done expanded by user');

    dom.win.innerWidth = 1400;
    dom.win.dispatchEvent(new dom.Event('resize'));
    assert.equal(colOf(r, 'triage').classList.contains('rail'), true, 'triage folds when sidebar open and width < 1600');
    assert.equal(colOf(r, 'done').classList.contains('rail'), true, 'done folds when sidebar open and width < 1600');

    const savedNarrow = JSON.parse(/** @type {string} */ (dom.localStorage.getItem('bank-ui-kanban:' + st.bank)));
    assert.equal(savedNarrow.cols.triage, false, 'forced fold not written to cols');
    assert.equal(savedNarrow.cols.done, false, 'forced fold not written to cols');

    /** @type {DomNode} */ (dom.byId.get('sb-close')).click();
    assert.equal(colOf(r, 'triage').classList.contains('rail'), false, 'closing sidebar restores triage');
    assert.equal(colOf(r, 'done').classList.contains('rail'), false, 'closing sidebar restores done');

    const dom2 = createDom(INDEX_HTML, base);
    dom2.win.innerWidth = 1700;
    dom2.localStorage.setItem('bank-ui-kanban:' + st.bank, JSON.stringify(saved));
    await dom2.run();
    await dom2.settled();
    dom2.location.hash = '#kanban';
    await dom2.settled();
    const r2 = /** @type {DomNode} */ (dom2.byId.get('r'));
    assert.equal(/** @type {DomNode} */ (r2.querySelector('.kanban')).classList.contains('sidebar-open'), true, 'persisted sidebarOpen');
    assert.equal(/** @type {DomNode} */ (r2.querySelector('button[data-sb-tab="quota"]')).classList.contains('on'), true, 'persisted sidebarTab');

    /** @type {DomNode} */ (r2.querySelector('button[data-sb-tab="questions"]')).click();
    const saved2 = JSON.parse(/** @type {string} */ (dom2.localStorage.getItem('bank-ui-kanban:' + st.bank)));
    assert.equal(saved2.sidebarTab, 'questions');

    /** @type {DomNode} */ (dom2.byId.get('sb-close')).click();
    assert.equal(/** @type {DomNode} */ (r2.querySelector('.kanban')).classList.contains('sidebar-open'), false, 'close button closes sidebar');
    const saved3 = JSON.parse(/** @type {string} */ (dom2.localStorage.getItem('bank-ui-kanban:' + st.bank)));
    assert.equal(saved3.sidebarOpen, false);
    await dom2.settled();
  } finally {
    await dom?.dispose();
  }
});

test('serve: GET /api/quota returns 200 with { rows, errors } even when 9router and orca are absent', async () => {
  const bank = tmp('srv-quota-bank-');
  const emptyHome = tmp('srv-quota-home-');
  const binDir = tmp('srv-quota-bin-');
  symlinkSync(process.execPath, join(binDir, 'node'));
  const srv = await startSrv(bank, { HOME: emptyHome, PATH: binDir });
  try {
    const res = await fetch(`${srv.base}/api/quota`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.rows));
    assert.equal(typeof body.errors, 'object');
    assert.ok(body.errors.agy);
    assert.ok(body.errors.router);
  } finally {
    srv.srv.kill();
  }
});

test('ui: kanban quota tab renders grouped CLI blocks, bar colour thresholds 49/50/89/90, isolated row error, rail dot >=90, 30s cache, and fetch failure', async () => {
  const { base } = useBank();
  /** @type {Array<{ ok: boolean, status: number, json: () => Promise<unknown> }>} */
  const responses = [
    {
      ok: true,
      status: 200,
      json: async () => ({
        rows: [
          { cli: 'agy', name: 'agy-1', session: { usedPercent: 49, resetsAt: new Date(Date.now() + 3600000).toISOString() }, weekly: { usedPercent: 50, resetsAt: new Date(Date.now() + 86400000).toISOString() } },
          { cli: 'agy', name: 'agy-2', session: { usedPercent: 89, resetsAt: null }, weekly: { usedPercent: 90, resetsAt: null } },
          { cli: 'claude', name: 'Claude Main', session: { usedPercent: 20, resetsAt: null }, weekly: { usedPercent: 60, resetsAt: null } },
          { cli: 'claude', name: 'Claude Backup', session: null, weekly: null, error: '9router unreadable' },
          { cli: 'codex', name: 'Codex One', session: { usedPercent: 10, resetsAt: null }, weekly: { usedPercent: 5, resetsAt: null } },
        ],
        errors: {},
      }),
    },
    {
      ok: true,
      status: 200,
      json: async () => ({
        rows: [
          { cli: 'agy', name: 'agy-1', session: { usedPercent: 49, resetsAt: null }, weekly: { usedPercent: 89, resetsAt: null } },
        ],
        errors: {},
      }),
    },
    {
      ok: false,
      status: 500,
      json: async () => ({ error: 'boom' }),
    },
  ];
  let quotaCalls = 0;

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    const origFetch = dom.fetch;
    dom.fetch = /** @type {typeof origFetch} */ ((p, o) => {
      if (p === '/api/quota') {
        const next = responses[Math.min(quotaCalls, responses.length - 1)];
        quotaCalls++;
        return Promise.resolve(/** @type {Awaited<ReturnType<typeof origFetch>>} */ (/** @type {unknown} */ (next)));
      }
      return origFetch(p, o);
    });
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    assert.equal(quotaCalls, 1, 'fetches /api/quota once on Kanban load even while sidebar closed');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-quota-dot')).hidden, false, 'rail dot red when any slot >= 90');

    /** @type {DomNode} */ (dom.byId.get('rail-btn-quota')).click();
    await dom.settled();
    assert.equal(quotaCalls, 1, '30s cache avoids refetch when opening Quota tab immediately');

    const kquota = /** @type {DomNode} */ (dom.byId.get('kquota'));
    const groups = kquota.querySelectorAll('.qt-grp');
    assert.equal(groups.length, 3, 'grouped into 3 CLI sections');
    assert.ok(groups[0].querySelector('.qt-grp-hdr')?.textAll().includes('agy'));
    assert.ok(groups[1].querySelector('.qt-grp-hdr')?.textAll().includes('Claude Code'));
    assert.ok(groups[2].querySelector('.qt-grp-hdr')?.textAll().includes('Codex'));

    const cards = kquota.querySelectorAll('.qt-card');
    assert.equal(cards.length, 5, 'one compact block per account');
    const agy1Bars = cards[0].querySelectorAll('.qt-bar');
    assert.equal(agy1Bars[0].classList.contains('ok'), true, '49% is green (ok)');
    assert.equal(agy1Bars[1].classList.contains('warn'), true, '50% is amber (warn)');
    const agy2Bars = cards[1].querySelectorAll('.qt-bar');
    assert.equal(agy2Bars[0].classList.contains('warn'), true, '89% is amber (warn)');
    assert.equal(agy2Bars[1].classList.contains('full'), true, '90% is red (full)');

    const errCard = cards[3];
    assert.equal(errCard.classList.contains('qt-err'), true, 'error row marked qt-err');
    assert.equal(errCard.querySelectorAll('.qt-bar').length, 0, 'error row has no bars');
    assert.ok(errCard.textAll().includes('9router unreadable'), 'error row shows error text');
    assert.equal(cards[4].querySelectorAll('.qt-bar').length, 2, 'other rows unaffected by error row');

    const origNow = dom.Date.now;
    let fakeNow = origNow() + 31000;
    dom.Date.now = () => fakeNow;

    /** @type {DomNode} */ (/** @type {DomNode} */ (dom.byId.get('r')).querySelector('button[data-sb-tab="questions"]')).click();
    /** @type {DomNode} */ (/** @type {DomNode} */ (dom.byId.get('r')).querySelector('button[data-sb-tab="quota"]')).click();
    await dom.settled();
    assert.equal(quotaCalls, 2, 'refetches after 30s cache expiry');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-quota-dot')).hidden, true, 'rail dot hides when all slots < 90');

    fakeNow += 31000;
    /** @type {DomNode} */ (/** @type {DomNode} */ (dom.byId.get('r')).querySelector('button[data-sb-tab="questions"]')).click();
    /** @type {DomNode} */ (/** @type {DomNode} */ (dom.byId.get('r')).querySelector('button[data-sb-tab="quota"]')).click();
    await dom.settled();
    assert.equal(quotaCalls, 3, 'refetches on third expiry');
    const kquotaAfterFail = /** @type {DomNode} */ (dom.byId.get('kquota'));
    assert.equal(kquotaAfterFail.querySelectorAll('.qt-card').length, 0, 'no cards on whole-endpoint failure');
    assert.ok(kquotaAfterFail.textAll().trim().length > 0, 'whole-endpoint failure shows one line in tab');
  } finally {
    await dom?.dispose();
  }
});

test('ui: renderQuota shows .qt-card.qt-err for missing-CLI errors alongside working rows', async () => {
  const { base } = useBank();
  const responses = [
    {
      ok: true,
      status: 200,
      json: async () => ({
        rows: [
          { cli: 'agy', name: 'agy-1', session: { usedPercent: 10, resetsAt: null }, weekly: { usedPercent: 20, resetsAt: null } },
        ],
        errors: { router: '9router unreadable' },
      }),
    },
    {
      ok: true,
      status: 200,
      json: async () => ({
        rows: [
          { cli: 'claude', name: 'Claude Main', session: { usedPercent: 15, resetsAt: null }, weekly: { usedPercent: 25, resetsAt: null } },
        ],
        errors: { agy: 'agy unreadable' },
      }),
    },
  ];
  let quotaCalls = 0;

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    const origFetch = dom.fetch;
    dom.fetch = /** @type {typeof origFetch} */ ((p, o) => {
      if (p === '/api/quota') {
        const next = responses[Math.min(quotaCalls, responses.length - 1)];
        quotaCalls++;
        return Promise.resolve(/** @type {Awaited<ReturnType<typeof origFetch>>} */ (/** @type {unknown} */ (next)));
      }
      return origFetch(p, o);
    });
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();
    /** @type {DomNode} */ (dom.byId.get('rail-btn-quota')).click();
    await dom.settled();

    const kquota = /** @type {DomNode} */ (dom.byId.get('kquota'));
    assert.equal(kquota.querySelectorAll('.qt-bar').length, 2, 'working agy row renders bars');
    const routerErrCards = kquota.querySelectorAll('.qt-card').filter(c => c.classList.contains('qt-err'));
    assert.equal(routerErrCards.length, 1, 'renders .qt-card.qt-err for errors.router when no claude/codex row');
    assert.ok(routerErrCards[0].textAll().includes('9router unreadable'), 'router error card displays error text');

    const origNow = dom.Date.now;
    dom.Date.now = () => origNow() + 31000;
    /** @type {DomNode} */ (/** @type {DomNode} */ (dom.byId.get('r')).querySelector('button[data-sb-tab="questions"]')).click();
    /** @type {DomNode} */ (/** @type {DomNode} */ (dom.byId.get('r')).querySelector('button[data-sb-tab="quota"]')).click();
    await dom.settled();

    assert.equal(kquota.querySelectorAll('.qt-bar').length, 2, 'working claude row renders bars');
    const agyErrCards = kquota.querySelectorAll('.qt-card').filter(c => c.classList.contains('qt-err'));
    assert.equal(agyErrCards.length, 1, 'renders .qt-card.qt-err for errors.agy when no agy row');
    assert.ok(agyErrCards[0].textAll().includes('agy unreadable'), 'agy error card displays error text');
  } finally {
    await dom?.dispose();
  }
});

test('ui: kanbanView refreshes quota and rail dot after cache expiry while sidebar is closed', async () => {
  const { base } = useBank();
  const responses = [
    {
      ok: true,
      status: 200,
      json: async () => ({
        rows: [{ cli: 'agy', name: 'agy-1', session: { usedPercent: 10, resetsAt: null }, weekly: { usedPercent: 10, resetsAt: null } }],
        errors: {},
      }),
    },
    {
      ok: true,
      status: 200,
      json: async () => ({
        rows: [{ cli: 'agy', name: 'agy-1', session: { usedPercent: 95, resetsAt: null }, weekly: { usedPercent: 10, resetsAt: null } }],
        errors: {},
      }),
    },
  ];
  let quotaCalls = 0;

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    const origFetch = dom.fetch;
    dom.fetch = /** @type {typeof origFetch} */ ((p, o) => {
      if (p === '/api/quota') {
        const next = responses[Math.min(quotaCalls, responses.length - 1)];
        quotaCalls++;
        return Promise.resolve(/** @type {Awaited<ReturnType<typeof origFetch>>} */ (/** @type {unknown} */ (next)));
      }
      return origFetch(p, o);
    });
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();
    assert.equal(quotaCalls, 1, 'fetches on initial kanban load');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-quota-dot')).hidden, true, 'rail dot initially hidden');

    const origNow = dom.Date.now;
    dom.Date.now = () => origNow() + 31000;
    dom.location.hash = '';
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();

    assert.equal(quotaCalls, 2, 'refetches on kanbanView after cache expiry even with sidebar closed');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-quota-dot')).hidden, false, 'rail dot updates to visible');
  } finally {
    await dom?.dispose();
  }
});

test('ui: hasHighQuota rounds usedPercent to match bar colour and ignores error rows', async () => {
  const { base } = useBank();
  const responses = [
    {
      ok: true,
      status: 200,
      json: async () => ({
        rows: [{ cli: 'agy', name: 'agy-1', session: { usedPercent: 89.6, resetsAt: null }, weekly: { usedPercent: 10, resetsAt: null } }],
        errors: {},
      }),
    },
    {
      ok: true,
      status: 200,
      json: async () => ({
        rows: [{ cli: 'agy', name: 'agy-bad', session: { usedPercent: 95, resetsAt: null }, weekly: null, error: 'agy unreadable' }],
        errors: {},
      }),
    },
  ];
  let quotaCalls = 0;

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    const origFetch = dom.fetch;
    dom.fetch = /** @type {typeof origFetch} */ ((p, o) => {
      if (p === '/api/quota') {
        const next = responses[Math.min(quotaCalls, responses.length - 1)];
        quotaCalls++;
        return Promise.resolve(/** @type {Awaited<ReturnType<typeof origFetch>>} */ (/** @type {unknown} */ (next)));
      }
      return origFetch(p, o);
    });
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();
    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-quota-dot')).hidden, false, '89.6% rounds to 90% and lights rail dot');

    const origNow = dom.Date.now;
    dom.Date.now = () => origNow() + 31000;
    dom.location.hash = '';
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();

    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-quota-dot')).hidden, true, 'error rows are ignored by hasHighQuota');
  } finally {
    await dom?.dispose();
  }
});

test('serve: GET /api/questions returns rows from item ## Questions and work/<p>/questions.md across projects', async () => {
  const { bank, base } = useBank();
  const d1 = today(new Date(Date.now() - 2 * 86400000));
  const d2 = today(new Date(Date.now() - 86400000));
  put(bank, 'work/alpha/backlog/item-one.md', `---\ncreated: ${d1}\nstatus: running\nkey: ALP-1\n---\n# Item One\n\n## Questions\n- #1 | ${d1} 09:00 | rec:A | session:- | First Q?\n  - A: Do A\n  - B: No\n`);
  put(bank, 'work/alpha/questions.md', `# Questions\n\n## Questions\n- #2 | ${d2} 10:00 | rec:A | session:- | Unattached Q?\n  - A: Do B\n  - B: No\n`);
  put(bank, 'work/beta/backlog/item-two.md', `---\ncreated: ${d2}\nstatus: ready\n---\n# Item Two\n\n## Questions\n- #3 | ${d2} 11:00 | rec:A | session:- | Beta Q?\n  - A: Do C\n  - B: No\n`);

  const res = await fetch(`${base}/api/questions`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.rows));
  assert.equal(body.rows.length, 3);
  assert.deepEqual(body.rows[0], { proj: 'alpha', item: 'item-one', key: 'ALP-1', title: 'Item One', n: 1, at: `${d1} 09:00`, text: 'First Q?', opts: [{ key: 'A', text: 'Do A' }, { key: 'B', text: 'No' }], rec: 'A. Do A', recLetter: 'A' });
  assert.deepEqual(body.rows[1], { proj: 'alpha', item: '', key: '', title: '', n: 2, at: `${d2} 10:00`, text: 'Unattached Q?', opts: [{ key: 'A', text: 'Do B' }, { key: 'B', text: 'No' }], rec: 'A. Do B', recLetter: 'A' });
  assert.deepEqual(body.rows[2], { proj: 'beta', item: 'item-two', key: '', title: 'Item Two', n: 3, at: `${d2} 11:00`, text: 'Beta Q?', opts: [{ key: 'A', text: 'Do C' }, { key: 'B', text: 'No' }], rec: 'A. Do C', recLetter: 'A' });
});

test('serve: GET /api/questions formats rec as "<LETTER>. <label>" and exposes recLetter', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/alpha/backlog/item-one.md', `---\ncreated: ${today()}\nstatus: running\nkey: ALP-1\n---\n# Item One\n`);
  const seeded = ask('alpha', {
    item: 'ALP-1',
    text: 'Ship now?',
    options: [{ key: 'A', text: 'Ship today' }, { key: 'B', text: 'Wait' }],
    rec: 'A',
  }, { bank });
  assert.equal(seeded.ok, true);

  const res = await fetch(`${base}/api/questions`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.rows.length, 1);
  assert.equal(body.rows[0].rec, 'A. Ship today');
  assert.equal(body.rows[0].recLetter, 'A');
  assert.deepEqual(body.rows[0].opts, [{ key: 'A', text: 'Ship today' }, { key: 'B', text: 'Wait' }]);
});

test('serve: POST /api/questions/answer settles or skips an open question, /api/questions/done lists both, POST /api/questions/unskip reopens skipped ones; bad input and headerless calls are refused', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/alpha/backlog/item-one.md', `---\ncreated: ${today()}\nstatus: running\nkey: ALP-1\n---\n# Item One\n`);
  for (const text of ['Ship now?', 'Rename?'])
    assert.equal(ask('alpha', { item: 'ALP-1', text, options: [{ key: 'A', text: 'Yes' }, { key: 'B', text: 'No' }], rec: 'A' }, { bank }).ok, true);
  const H = { method: 'POST', headers: { 'x-bank': '1' } };
  /** @param {string} path */
  const openNs = async path => (await (await fetch(`${base}${path}`)).json()).rows.map(/** @param {{ n: number }} r */ r => r.n).sort();
  const [n1, n2] = await openNs('/api/questions');

  assert.equal((await fetch(`${base}/api/questions/answer?proj=alpha&n=${n1}&answer=A`, { method: 'POST' })).status, 403);
  assert.equal((await fetch(`${base}/api/questions/answer?proj=nope&n=${n1}&answer=A`, H)).status, 404);
  assert.equal((await fetch(`${base}/api/questions/answer?proj=alpha&n=0&answer=A`, H)).status, 400);
  assert.equal((await fetch(`${base}/api/questions/answer?proj=alpha&n=${n1}&answer=%20`, H)).status, 400);

  const settled = await fetch(`${base}/api/questions/answer?proj=alpha&n=${n1}&answer=A`, H);
  assert.equal(settled.status, 200);
  const sBody = await settled.json();
  assert.equal(sBody.status, 'settled');
  assert.equal(sBody.sent, false);
  assert.equal(sBody.sendReason, 'no dispatcher role file');
  assert.equal((await fetch(`${base}/api/questions/answer?proj=alpha&n=${n1}&answer=A`, H)).status, 409, 'already answered');

  const skipped = await fetch(`${base}/api/questions/answer?proj=alpha&n=${n2}&answer=X`, H);
  assert.equal(skipped.status, 200);
  assert.equal((await skipped.json()).status, 'skipped');
  assert.deepEqual(await openNs('/api/questions'), []);
  assert.deepEqual(await openNs('/api/questions/done'), [n1, n2]);

  assert.equal((await fetch(`${base}/api/questions/unskip?proj=nope&item=ALP-1`, H)).status, 404);
  assert.equal((await fetch(`${base}/api/questions/unskip?proj=alpha&item=NOPE-9`, H)).status, 409);
  const reopened = await fetch(`${base}/api/questions/unskip?proj=alpha&item=ALP-1`, H);
  assert.equal(reopened.status, 200);
  assert.deepEqual((await reopened.json()).reopened.map(/** @param {{ n: number }} q */ q => q.n), [n2]);
  assert.deepEqual(await openNs('/api/questions'), [n2]);
});

test('ui: kanban questions tab renders by project and item, respects #pj filter, badges, ordering, empty and error states', async () => {
  const { bank, base } = useBank();
  const dOld = today(new Date(Date.now() - 3 * 86400000));
  const dMid = today(new Date(Date.now() - 2 * 86400000));
  const dNew = today(new Date(Date.now() - 86400000));
  put(bank, 'work/alpha/backlog/a-one.md', `---\ncreated: ${dOld}\nstatus: running\nkey: ALP-1\n---\n# Alpha One\n\n## Questions\n- #2 | ${dNew} 12:00 | rec:A | session:- | Newer on a-one\n  - A: Rec 2\n  - B: No\n- #1 | ${dOld} 08:00 | rec:A | session:- | Older on a-one\n  - A: Rec 1\n  - B: No\n`);
  put(bank, 'work/alpha/backlog/a-two.md', `---\ncreated: ${dMid}\nstatus: ready\n---\n# Alpha Two\n\n## Questions\n- #4 | ${dMid} 09:00 | rec:A | session:- | Mid on a-two\n  - A: Rec 3\n  - B: No\n`);
  put(bank, 'work/alpha/questions.md', `# Questions\n\n## Questions\n- #3 | ${dOld} 08:00 | rec:A | session:- | Tied unattached\n  - A: Rec 0\n  - B: No\n`);
  put(bank, 'work/beta/backlog/b-one.md', `---\ncreated: ${dNew}\nstatus: blocked\nkey: BET-2\n---\n# Beta One\n\n## Questions\n- #5 | ${dNew} 14:00 | rec:A | session:- | Beta question\n  - A: Rec B\n  - B: No\n`);
  put(bank, 'work/gamma/backlog/g-one.md', `---\ncreated: ${dNew}\nstatus: triage\n---\n# Gamma Empty\n`);

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    const railBadge = /** @type {DomNode} */ (dom.byId.get('rail-q-count'));
    const sbBadge = /** @type {DomNode} */ (dom.byId.get('sb-q-count'));
    assert.equal(railBadge.textContent, '5', 'rail badge shows total across projects while sidebar closed');
    assert.equal(railBadge.classList.contains('empty'), false);
    assert.equal(sbBadge.textContent, '5');

    /** @type {DomNode} */ (dom.byId.get('rail-btn-questions')).click();
    await dom.settled();

    const panel = /** @type {DomNode} */ (dom.byId.get('sb-panel-questions'));
    const projHdrs = panel.querySelectorAll('.q-proj-hdr').map(n => n.textAll().trim());
    assert.deepEqual(projHdrs, ['alpha · 4', 'beta · 1']);
    assert.ok(panel.querySelectorAll('.q-settle').length >= 1, 'focused card has a settle button');
    assert.equal(panel.querySelectorAll('input').length, 0, 'free-answer input stays hidden until requested');
    const foot = /** @type {DomNode} */ (dom.byId.get('sb-foot-questions'));
    assert.ok(foot.textAll().includes('Trả lời tại đây hoặc trong chat'));

    const pj = /** @type {DomNode} */ (dom.byId.get('pj'));
    pj.value = 'alpha';
    /** @type {() => void} */ (pj.oninput)();
    await dom.settled();

    const railBadge2 = /** @type {DomNode} */ (dom.byId.get('rail-q-count'));
    const sbBadge2 = /** @type {DomNode} */ (dom.byId.get('sb-q-count'));
    const panel2 = /** @type {DomNode} */ (dom.byId.get('sb-panel-questions'));
    assert.equal(railBadge2.textContent, '4');
    assert.equal(sbBadge2.textContent, '4');
    assert.equal(panel2.querySelectorAll('.q-proj-hdr').length, 0, 'single project hides project headers');
    const itemHdrs = panel2.querySelectorAll('.q-item-hdr').map(n => n.textAll().trim());
    assert.deepEqual(itemHdrs, ['ALP-1 · Alpha One · 2', 'không gắn item · 1', 'a-two · 1'], 'oldest first, unattached last on tie, fallback id');

    const itemGroups = panel2.querySelectorAll('.q-item-grp');
    const focusedText = itemGroups[0].querySelectorAll('.q-card-text').map(n => n.textAll().trim());
    const otherRows = itemGroups[0].querySelectorAll('.q-row-text').map(n => n.textAll().trim());
    assert.deepEqual([...focusedText, ...otherRows], ['Older on a-one', 'Newer on a-one'], 'oldest is the focused card, the rest collapse to rows');
    assert.ok(itemGroups[0].querySelector('.q-tile-rec')?.textAll().includes('đề xuất'));
    assert.ok(/\d+[smhd]/.test(itemGroups[0].querySelector('.q-card-age')?.textAll() || ''), 'card shows age');

    pj.value = 'gamma';
    /** @type {() => void} */ (pj.oninput)();
    await dom.settled();
    const railBadge3 = /** @type {DomNode} */ (dom.byId.get('rail-q-count'));
    const sbBadge3 = /** @type {DomNode} */ (dom.byId.get('sb-q-count'));
    const panel3 = /** @type {DomNode} */ (dom.byId.get('sb-panel-questions'));
    assert.equal(railBadge3.textContent, '0');
    assert.equal(railBadge3.classList.contains('empty'), true);
    assert.equal(sbBadge3.textContent, '0');
    assert.ok(panel3.textAll().includes('Không có câu hỏi nào đang chờ.'));
  } finally {
    await dom?.dispose();
  }
});

test('ui: kanban questions tab shows load error when /api/questions fails', async () => {
  const { base } = useBank();
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    const origFetch = dom.fetch;
    dom.fetch = /** @type {typeof origFetch} */ ((p, o) => {
      if (p === '/api/questions') {
        return Promise.resolve(/** @type {Awaited<ReturnType<typeof origFetch>>} */ (/** @type {unknown} */ ({ ok: false, status: 500, json: async () => ({ error: 'boom' }) })));
      }
      return origFetch(p, o);
    });
    await dom.run();
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();
    /** @type {DomNode} */ (dom.byId.get('rail-btn-questions')).click();
    await dom.settled();
    const panel = /** @type {DomNode} */ (dom.byId.get('sb-panel-questions'));
    assert.ok(panel.textAll().includes('Failed to load questions.'));
  } finally {
    await dom?.dispose();
  }
});

test('ui: focus reload invalidates questions cache and updates panel and badges', async () => {
  const { bank, base } = useBank();
  const dNew = today(new Date(Date.now() - 86400000));
  put(bank, 'work/alpha/backlog/a-one.md', `---\ncreated: ${dNew}\nstatus: running\nkey: ALP-1\n---\n# Alpha One\n\n## Questions\n- #1 | ${dNew} 12:00 | rec:A | session:- | Pending Q\n  - A: Rec 1\n  - B: No\n`);
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    dom.location.hash = '#kanban';
    await dom.settled();

    /** @type {DomNode} */ (dom.byId.get('rail-btn-questions')).click();
    await dom.settled();

    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-q-count')).textContent, '1');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('sb-q-count')).textContent, '1');
    assert.ok(/** @type {DomNode} */ (dom.byId.get('sb-panel-questions')).textAll().includes('Pending Q'));

    put(bank, 'work/alpha/backlog/a-one.md', `---\ncreated: ${dNew}\nstatus: running\nkey: ALP-1\n---\n# Alpha One\n`);
    dom.win.dispatchEvent(new dom.Event('focus'));
    await dom.settled();

    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-q-count')).textContent, '0');
    assert.equal(/** @type {DomNode} */ (dom.byId.get('rail-q-count')).classList.contains('empty'), true);
    assert.equal(/** @type {DomNode} */ (dom.byId.get('sb-q-count')).textContent, '0');
    const panel = /** @type {DomNode} */ (dom.byId.get('sb-panel-questions'));
    assert.equal(panel.textAll().includes('Pending Q'), false);
    assert.ok(panel.textAll().includes('Không có câu hỏi nào đang chờ.'));
  } finally {
    await dom?.dispose();
  }
});

test('ui: V3 kanban card layout, flat waits-on/blocked lines, board gh-warn header, and absent legacy fields', async () => {
  const { bank, base } = useBank();
  const repo = mkrepo('repo', 'main');
  const common = g(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim();
  const oldDate = today(new Date(Date.now() - 20 * 864e5));

  put(bank, 'work/p/backlog/rich-card.md', [
    '---',
    'key: LBF-90',
    `created: ${oldDate}`,
    'kind: feat',
    'status: review',
    'assignee: claude-lead',
    'waits-on: waiting on upstream review from team',
    '---',
    '# Rich Card Title',
    'Intent: ship V3 card',
    'Parent: epic-root',
    'Todo:',
    '- [x] first step',
    '- [ ] second step',
  ].join('\n'));
  put(bank, 'work/p/backlog/rich-card.claim', `feat/rich-card\ncheckout: ${common}\nlinked: 2026-11-20T00:00:00.000Z\n`);
  put(bank, 'work/p/backlog/blk-card.md', [
    '---',
    'key: LBF-91',
    `created: ${today()}`,
    'kind: fix',
    'status: blocked',
    '---',
    '# Blocked Card',
    '## Comments',
    '- 2026-12-05 05:00 bank ui: waiting for API key',
  ].join('\n'));
  put(bank, 'work/p/backlog/epic-root.md', '---\nkey: LBF-10\nkind: feat\nstatus: ready\n---\n# Epic Root\n');
  put(bank, 'work/p/knowledge/ref-note.md', '# Ref Note\nSee work/p/backlog/rich-card.md\n');
  put(bank, '.cache/backlog-sync.json', JSON.stringify({
    'p/rich-card': { pr: 888, prState: 'CLOSED', ghOk: false, at: new Date(Date.now() - 2 * 3600 * 1000).toISOString() },
  }));

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const ghWarns = r.querySelectorAll('.gh-warn');
    assert.equal(ghWarns.length, 1, 'board header shows gh-warn once');
    assert.match(ghWarns[0].textAll(), /⚠ PR status 2h\d* old \(GitHub sync failed\)/);
    assert.ok(ghWarns[0].querySelector('.pop')?.textAll().includes('GitHub sync'));

    const card = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/rich-card.md'));
    assert.ok(card, 'rich card rendered');
    assert.ok(card.querySelector('.d-body'), 'has V2-D body');
    assert.ok(card.querySelector('.d-foot'), 'has V2-D hairline footer');
    assert.equal(card.querySelector('.card-key')?.textContent, 'LBF-90');
    assert.equal(card.querySelector('.kcard-title')?.textContent, 'Rich Card Title');

    const prChip = card.querySelector('.chip-pr-drift');
    assert.ok(prChip, 'PR + drift chip in top right');
    assert.match(prChip.textAll(), /PR 888/);
    assert.match(prChip.textAll(), /⚠/);
    assert.match(prChip.querySelector('.pop')?.textAll() || '', /closed PR/);

    const todoMini = card.querySelector('.todo-mini');
    assert.ok(todoMini, 'todo bar rendered');
    assert.match(todoMini.textAll(), /todo 1\/2/);

    const waitsFlat = card.querySelector('.waits-flat');
    assert.ok(waitsFlat, 'flat waits-on line rendered');
    assert.match(waitsFlat.textAll(), /⏸ waiting on upstream review/);
    assert.match(waitsFlat.querySelector('.pop')?.textAll() || '', /waiting on upstream review from team/);

    const foot = /** @type {DomNode} */ (card.querySelector('.d-foot'));
    assert.ok(foot.querySelector('.kind-feat'), 'kind colour tag in footer');
    assert.ok(foot.querySelector('.chip-assignee'), 'assignee chip kept in footer');
    assert.ok(foot.querySelector('.chip-idle-orange'), 'idle tier chip in footer');
    assert.equal(foot.querySelector('.d-scope-line')?.textContent, 'p', 'scope on own muted line');

    assert.equal(card.querySelector('.par'), null, '↳ parent omitted when grouping is on');
    assert.equal(card.querySelector('.kcard-sum'), null, 'summary dropped');
    assert.equal(card.querySelector('.kcard-meta'), null, 'legacy meta/date row dropped');
    assert.equal(card.querySelector('.f-date'), null, 'date dropped');
    assert.equal(card.querySelector('.ref-badge'), null, 'ref badge dropped');
    assert.equal(card.querySelector('.chip-waits-on'), null, 'waits-on chip dropped');
    assert.equal(card.querySelector('.chip-drift'), null, 'per-card drift chip dropped');
    assert.equal(card.querySelector('.chip-gh-stale'), null, 'per-card gh-stale chip dropped');
    assert.equal(card.textAll().includes('gh as of'), false, 'no per-card gh as of text');

    const blkCard = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/blk-card.md'));
    const blkFlat = blkCard.querySelector('.blocked-flat');
    assert.ok(blkFlat, 'flat blocked reason rendered from comment');
    assert.match(blkFlat.textAll(), /⛔ waiting for API key/);
    assert.match(blkFlat.querySelector('.pop')?.textAll() || '', /waiting for API key/);
    assert.equal(blkCard.querySelector('.why'), null, 'old .why box replaced by .blocked-flat');

    const seg = (/** @type {string} */ v) => /** @type {DomNode} */ (r.querySelectorAll('.kb-seg').flatMap(g => g.querySelectorAll('button')).find(b => b.getAttribute('data-value') === v));
    /** @type {() => void} */ (seg('swimlane').onclick)();
    /** @type {() => void} */ (seg('tag').onclick)();
    const cardUngrouped = /** @type {DomNode} */ (r.querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/rich-card.md'));
    assert.equal(cardUngrouped.querySelector('.par')?.textContent, '↳ epic-root', '↳ parent shown in a swimlane by tag');
  } finally {
    await dom?.dispose();
  }
});

test('ui: dragging card to Blocked opens optional Why blocked prompt (Save sends comment, Skip omits comment)', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/drag-one.md', '---\nkey: LBF-92\ncreated: 2026-12-05\nkind: feat\nstatus: ready\n---\n# Drag One\nIntent: ship one\n');
  put(bank, 'work/p/backlog/drag-two.md', '---\nkey: LBF-93\ncreated: 2026-12-05\nkind: fix\nstatus: ready\n---\n# Drag Two\nIntent: fix two\n');

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const blkCol = () => /** @type {DomNode} */ (r.querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === 'blocked'));
    /** @param {string} p */
    const dropPath = p => {
      const col = blkCol();
      col.ondrop?.({
        preventDefault() {},
        dataTransfer: { getData: () => p },
      });
    };

    dom.requests.length = 0;
    dropPath('work/p/backlog/drag-one.md');
    assert.equal(dom.requests.length, 0, 'dropping onto blocked does not POST until Save or Skip');
    const prompt1 = blkCol().querySelector('.drag-prompt');
    assert.ok(prompt1, 'drag-prompt rendered in blocked column');
    const input1 = /** @type {DomNode} */ (prompt1.querySelector('input'));
    input1.value = 'waiting on design signoff';
    /** @type {DomNode} */ (prompt1.querySelector('.drag-save')).click();
    await dom.settled();

    assert.ok(dom.requests.some(u => u.includes('/api/backlog-status?') && u.includes('status=blocked') && u.includes('comment=waiting%20on%20design%20signoff')), 'Save sends comment query param');
    assert.equal(blkCol().querySelector('.drag-prompt'), null, 'prompt closes after Save');
    const moved1 = /** @type {DomNode} */ (blkCol().querySelectorAll('.kcard').find(c => c.title === 'work/p/backlog/drag-one.md'));
    assert.match(moved1?.querySelector('.blocked-flat')?.textAll() || '', /waiting on design signoff/);

    dom.requests.length = 0;
    dropPath('work/p/backlog/drag-two.md');
    const prompt2 = blkCol().querySelector('.drag-prompt');
    assert.ok(prompt2, 'second drag-prompt rendered');
    /** @type {DomNode} */ (prompt2.querySelector('.drag-skip')).click();
    await dom.settled();

    const post2 = dom.requests.find(u => u.includes('/api/backlog-status?') && u.includes('drag-two'));
    assert.ok(post2, 'Skip posts status=blocked');
    assert.equal(post2.includes('comment='), false, 'Skip omits comment param');
  } finally {
    await dom?.dispose();
  }
});

test('ui: dragging card onto empty Blocked column un-rails it so prompt is visible', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/drag-empty.md', '---\nkey: LBF-94\ncreated: 2026-12-05\nkind: feat\nstatus: ready\n---\n# Drag Empty\nIntent: unblock\n');

  let dom;
  try {
    const st = await stateOf(base);
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();
    dom.location.hash = '#kanban';
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const blkCol = () => /** @type {DomNode} */ (r.querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === 'blocked'));
    assert.equal(blkCol().classList.contains('rail'), true, 'empty blocked column starts railed when cols.blocked is unset');

    blkCol().ondrop?.({
      preventDefault() {},
      dataTransfer: { getData: () => 'work/p/backlog/drag-empty.md' },
    });

    assert.equal(blkCol().classList.contains('rail'), false, 'dropping onto empty blocked column un-rails it');
    assert.ok(blkCol().querySelector('.drag-prompt'), 'Why blocked prompt is rendered inside un-railed column');
    const saved = JSON.parse(/** @type {string} */ (dom.localStorage.getItem('bank-ui-kanban:' + st.bank)));
    assert.equal(saved.cols.blocked, false, 'cols.blocked persisted as false');
  } finally {
    await dom?.dispose();
  }
});

test('ui: Done column mirrors groupDoneItems ordering/grouping, shows parent open, finish local MM-DD HH:MM and muted PR', async () => {
  const { bank, base } = useBank();
  const dToday = today();
  const dYest = today(new Date(Date.now() - 864e5));
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const tOpenChild = new Date(midnight.getTime() + 1000).toISOString();
  const tSolo = midnight.toISOString();
  const tOld = new Date(Date.now() - 2 * 864e5).toISOString();
  put(bank, 'work/p/backlog/open-parent.md', '---\nkey: P-1\nkind: feat\nstatus: ready\n---\n# Open Parent\n');
  put(bank, `work/p/backlog/done/child-open-par-${dToday}.md`, `---\nkey: C-1\nkind: feat\ntouched: ${tOpenChild}\n---\n# Child Of Open\nParent: open-parent\nDone: PR 501 merged\n`);
  put(bank, `work/p/backlog/done/solo-recent-${dToday}.md`, `---\nkey: S-1\nkind: fix\ntouched: ${tSolo}\n---\n# Solo Recent\nDone: closed by hand\n`);
  put(bank, `work/p/backlog/done/solo-dateonly-${dYest}.md`, `---\nkey: S-2\nkind: chore\ntouched: ${tOld}\n---\n# Solo Date Only\nDone: PR 400 merged\n`);

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await columnsView(dom, base);
    await dom.run();
    await dom.settled();

    const fn = uiKanbanCore.groupDoneItems;
    assert.equal(typeof fn, 'function', 'groupDoneItems extracted as callable function');
    const grouped = fn([
      { id: 'c1', parent: 'p-open', finishedAt: '2026-12-05T04:00:00.000Z', finishedDateOnly: false },
      { id: 'c2', parent: 'p-open', finishedAt: '2026-12-05T06:00:00.000Z', finishedDateOnly: false },
      { id: 'solo', parent: '', finishedAt: '2026-12-05T05:00:00.000Z', finishedDateOnly: false },
      { id: 'c3', parent: 'p-closed', finishedAt: '2026-12-04T10:00:00.000Z', finishedDateOnly: false },
      { id: 'p-closed', parent: '', finishedAt: '2026-12-05T07:00:00.000Z', finishedDateOnly: false },
    ], new Set(['p-open']));
    assert.deepEqual(
      JSON.parse(JSON.stringify(grouped.map(g => ({ key: g.key, parentOpen: g.parentOpen, ids: g.items.map(x => x.id) })))),
      [
        { key: 'p-closed', parentOpen: false, ids: ['p-closed'] },
        { key: 'p-closed', parentOpen: false, ids: ['c3'] },
        { key: 'p-open', parentOpen: true, ids: ['c2', 'c1'] },
        { key: 'solo', parentOpen: false, ids: ['solo'] },
      ],
    );

    dom.location.hash = '#kanban';
    await dom.settled();
    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const doneCol = /** @type {DomNode} */ (r.querySelectorAll('.kanban-col').find(c => c.getAttribute('data-state') === 'done'));
    const hdrs = doneCol.querySelectorAll('.done-grp-hdr');
    assert.equal(hdrs.length, 3, '3 done groups (open-parent, solo-recent, solo-dateonly)');
    assert.match(hdrs[0].textAll(), /open-parent/);
    assert.match(hdrs[0].textAll(), /parent open/);

    const cards = doneCol.querySelectorAll('.kcard');
    assert.deepEqual(cards.map(c => c.title), [
      `work/p/backlog/done/child-open-par-${dToday}.md`,
      `work/p/backlog/done/solo-recent-${dToday}.md`,
      `work/p/backlog/done/solo-dateonly-${dYest}.md`,
    ]);
    assert.equal(cards[0].querySelector('.done-pr-muted')?.textContent, 'PR 501');
    assert.match(cards[0].querySelector('.done-time')?.textContent || '', /^\d{2}-\d{2} \d{2}:\d{2}$/);
    assert.equal(cards[1].querySelector('.done-pr-muted'), null);
    assert.match(cards[2].querySelector('.done-time')?.textContent || '', /^\d{2}-\d{2}$/, 'dateOnly omits HH:MM');
    assert.equal(cards[2].querySelector('.done-pr-muted')?.textContent, 'PR 400');
  } finally {
    await dom?.dispose();
  }
});

test('serve: / and every module import in ui/index.html resolve with 200 and text/javascript', async () => {
  const { base } = useBank();
  const rootRes = await fetch(`${base}/`);
  assert.equal(rootRes.status, 200);
  const html = await rootRes.text();
  const modMatch = html.match(/<script\s+type=module\s+src="([^"]+)"/);
  assert.ok(modMatch, 'ui/index.html has <script type=module src>');
  const entryUrl = new URL(modMatch[1], `${base}/`).pathname;
  const entryRes = await fetch(`${base}${entryUrl}`);
  assert.equal(entryRes.status, 200, `${entryUrl} returns 200`);
  assert.match(entryRes.headers.get('content-type') || '', /^text\/javascript\b/, `${entryUrl} has text/javascript MIME type`);
  const seen = new Set([entryUrl]);
  /** @param {string} src @param {string} fromUrl */
  const collect = async (src, fromUrl) => {
    const imports = [...src.matchAll(/^\s*import\s+[^;]*?\s+from\s+['"]([^'"]+)['"]\s*;/gm)].map(m => m[1]);
    for (const spec of imports) {
      const url = new URL(spec, fromUrl).pathname;
      if (seen.has(url)) continue;
      seen.add(url);
      const res = await fetch(`${base}${url}`);
      assert.equal(res.status, 200, `${url} returns 200`);
      assert.match(res.headers.get('content-type') || '', /^text\/javascript\b/, `${url} has text/javascript MIME type`);
      await collect(await res.text(), `${base}${url}`);
    }
  };
  await collect(await entryRes.text(), `${base}${entryUrl}`);
  assert.ok(seen.size >= 4, 'at least 4 core modules imported');
});

test('serve: /entity/period.mjs and /entity/audit-combine.mjs are the owner sources and no other entity module is served', async () => {
  const { base } = useBank();
  for (const name of ['period', 'audit-combine']) {
    const res = await fetch(`${base}/entity/${name}.mjs`);
    assert.equal(res.status, 200, name);
    assert.match(res.headers.get('content-type') || '', /^text\/javascript\b/);
    assert.equal(await res.text(), readFileSync(new URL(`../../entity/${name}.mjs`, import.meta.url), 'utf8'));
  }
  for (const other of ['/entity/audit-history.mjs', '/entity/', '/entity/../bank.mjs']) assert.notEqual((await fetch(`${base}${other}`)).status, 200, other);
});

test('ui: clicking header h1 returns from kanban to dashboard', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/item.md', '---\nkey: LBF-84\ncreated: 2026-12-05\nkind: feat\nstatus: ready\n---\n# Item\nIntent: test\n');

  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    assert.ok(r.querySelector('.dash'), 'initial dashboard rendered');

    dom.location.hash = '#kanban';
    await dom.settled();
    assert.ok(r.querySelector('.kanban'), 'navigated to kanban view');
    assert.equal(r.querySelector('.dash'), null, 'dashboard hidden on kanban');

    const h1 = /** @type {DomNode} */ (dom.byId.get('hdr')?.querySelector('h1'));
    assert.ok(h1, 'header h1 exists');
    h1.click();
    await dom.settled();

    assert.equal(dom.location.hash, '', 'clicking header h1 clears hash');
    assert.ok(r.querySelector('.dash'), 'clicking header h1 returns to dashboard');
  } finally {
    await dom?.dispose();
  }
});

test('serve: served ui/index.html markup has no inline on<event>= attributes', async () => {
  const { base } = useBank();
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  const servedHtml = await res.text();
  const markup = servedHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.equal(/ on[a-z]+=/i.test(markup), false, 'served ui/index.html markup has no inline on<event>= attributes');
});

test('ui: kanban sidebar poll timer is cleared on DOM cleanup', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/item.md', '---\nkey: LBF-116\ncreated: 2026-12-05\nkind: fix\nstatus: ready\n---\n# Item\nIntent: test\n');

  const active = new Set();
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;
  let dom;
  try {
    dom = createDom(INDEX_HTML, base);
    await dom.run();
    await dom.settled();

    /** @type {any} */ (globalThis).setInterval = () => {
      const handle = { unref() {} };
      active.add(handle);
      return handle;
    };
    /** @type {any} */ (globalThis).clearInterval = (/** @type {unknown} */ handle) => {
      active.delete(handle);
    };

    dom.location.hash = '#kanban';
    await dom.settled();
    assert.equal(active.size, 1, 'kanban sidebar schedules a poll interval');

    await dom.dispose();
    dom = undefined;
    assert.equal(active.size, 0, 'DOM cleanup clears the kanban sidebar poll interval');
  } finally {
    globalThis.setInterval = origSetInterval;
    globalThis.clearInterval = origClearInterval;
    await dom?.dispose();
  }
});

test('serve: GET /api/live-cost returns live per-session cost JSON for today and 7d windows', async () => {
  const bank = tmp('srv-livecost-');
  const srv = await startSrv(bank, {
    BANK_TRASH: join(tmp(), 'trash'),
    CLAUDE_CONFIG_DIR: join(tmp('no-claude-'), 'claude'),
    BANK_OPENCODE_DB: join(tmp('no-oc-'), 'opencode.db'),
    BANK_AGY_DIR: join(tmp('no-agy-'), 'agy'),
  });
  try {
    const rToday = await fetch(`${srv.base}/api/live-cost?win=today`);
    assert.equal(rToday.status, 200);
    const dToday = await rToday.json();
    assert.equal(dToday.win, 'today');
    assert.ok(Array.isArray(dToday.rows));
    assert.ok(Array.isArray(dToday.missing));
    assert.equal(typeof dToday.now, 'number');

    const r7d = await fetch(`${srv.base}/api/live-cost?win=7d`);
    assert.equal(r7d.status, 200);
    const d7d = await r7d.json();
    assert.equal(d7d.win, '7d');

    const r2w = await fetch(`${srv.base}/api/live-cost?win=2w`);
    assert.equal(r2w.status, 200);
    const d2w = await r2w.json();
    assert.equal(d2w.win, '2w');

    const r1m = await fetch(`${srv.base}/api/live-cost?win=1m`);
    assert.equal(r1m.status, 200);
    const d1m = await r1m.json();
    assert.equal(d1m.win, '1m');
  } finally {
    srv.srv.kill();
  }
});

test('api & ui: freshness chip, Needs-you card, and POST /api/run-bg', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/p/note.md', '---\nsummary: s\n---\nbody\n');
  const oldSnapAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
  put(bank, 'audit/history.jsonl', JSON.stringify({ v: 1, kind: 'snapshot', key: '2026-W48|2026-11-26', week: '2026-W48', at: oldSnapAt }) + '\n');
  put(bank, '.cache/curate/runs.jsonl', JSON.stringify({ run: '20261120-000000-p', state: 'reviewed', at: Date.now() - 10 * 86_400_000 }) + '\n');

  const stateRes = await fetch(`${base}/api/state`);
  assert.equal(stateRes.status, 200);
  const state = await stateRes.json();
  assert.equal(state.freshness.snapshot.lastAt, Date.parse(oldSnapAt));
  assert.equal(typeof state.freshness.curate.lastAt, 'number');
  assert.ok(state.freshness.snapshot.periodMs > 0);
  assert.ok(state.freshness.curate.periodMs > 0);

  const noHdr = await fetch(`${base}/api/run-bg?kind=snapshot`, { method: 'POST' });
  assert.equal(noHdr.status, 403);
  const badKind = await fetch(`${base}/api/run-bg?kind=nope`, { method: 'POST', headers: { 'x-bank': '1' } });
  assert.equal(badKind.status, 400);

  const dom = createDom(INDEX_HTML, base);
  try {
    await dom.run();
    await dom.settled();
    assert.equal(dom.document.getElementById('audit-btn'), null);
    assert.equal(dom.document.getElementById('freshness-chip'), null);

    const chip = dom.document.getElementById('status-chip');
    const chipTxt = dom.document.getElementById('status-text');
    assert.ok(chip);
    assert.ok(chipTxt);
    assert.ok(chip.classList.contains('stale'));
    assert.match(chipTxt.textContent, /snap 3d ago/);
    assert.match(chipTxt.textContent, /curate 10d ago/);

    const grid = dom.document.getElementById('r')?.querySelector('.mon-grid');
    assert.ok(grid, 'Dashboard grid rendered');
    assert.match(grid.innerHTML, /id="p-ov-needs"/);
    assert.match(grid.innerHTML, /Audit snapshot is \d+d old/);
    assert.match(grid.innerHTML, /Background curate is \d+d old/);
    assert.match(grid.innerHTML, /bank audit snapshot --due/);
    assert.match(grid.innerHTML, /data-run-kind="snapshot"/);
    assert.match(grid.innerHTML, /data-run-kind="curate"/);

    const runRes = await fetch(`${base}/api/run-bg?kind=curate`, { method: 'POST', headers: { 'x-bank': '1' } });
    assert.equal(runRes.status, 409);
    const body = await runRes.json();
    assert.equal(body.ok, false);
    assert.equal(body.kind, 'curate');
    assert.equal(body.started, false);
    assert.equal(body.skipped, true);
    assert.ok(typeof body.reason === 'string' && body.reason.length > 0);
    assert.ok(typeof body.message === 'string' && body.message.length > 0);
  } finally {
    await dom.dispose();
  }
});

test('api: orphaned locks and stale running records do not suppress Needs-you or freshness', async () => {
  const { bank, base } = useBank();
  const now = Date.now();
  const oldSnapAt = new Date(now - 3 * 86_400_000).toISOString();
  const oldCurateAt = now - 10 * 86_400_000;
  const staleRunAt = now - 4 * 3_600_000;
  const deadPid = spawnSync(process.execPath, ['-e', ''], { stdio: 'ignore' }).pid;

  put(bank, 'audit/history.jsonl', JSON.stringify({ v: 1, kind: 'snapshot', key: '2026-W48|2026-11-26', week: '2026-W48', at: oldSnapAt }) + '\n');
  put(bank, '.cache/audit/bg.lock/owner', 'dead-snap');
  put(bank, '.cache/audit/bg.lock/pid', String(deadPid));
  put(bank, '.cache/curate/runs.jsonl', JSON.stringify({ run: '20261120-000000-p', state: 'reviewed', at: oldCurateAt }) + '\n');
  put(bank, '.cache/curate/bg.lock/owner', 'dead-curate');
  put(bank, '.cache/curate/bg.lock/pid', String(deadPid));
  put(bank, '.cache/curate/20261125-000000-p/status.json', JSON.stringify({ state: 'running', project: 'p', at: staleRunAt }));
  put(bank, '.cache/curate/20261125-000000-p/units.json', JSON.stringify({ project: 'p', units: [] }));

  const state = await (await fetch(`${base}/api/state`)).json();
  assert.equal(state.freshness.snapshot.running, false);
  assert.equal(state.freshness.curate.running, false);
  assert.equal(state.freshness.curate.lastAt, oldCurateAt);

  put(bank, '.cache/curate/20261125-000000-p/status.json', JSON.stringify({ state: 'running', project: 'p', at: now - 60_000 }));
  const deadRecentState = await (await fetch(`${base}/api/state`)).json();
  assert.equal(deadRecentState.freshness.curate.running, false);

  rmSync(join(bank, '.cache/curate/bg.lock'), { recursive: true, force: true });
  const noLockState = await (await fetch(`${base}/api/state`)).json();
  assert.equal(noLockState.freshness.curate.running, false);

  put(bank, '.cache/audit/bg.lock/pid', String(process.pid));
  put(bank, '.cache/curate/bg.lock/owner', 'live-curate');
  put(bank, '.cache/curate/bg.lock/pid', String(process.pid));
  const liveState = await (await fetch(`${base}/api/state`)).json();
  assert.equal(liveState.freshness.snapshot.running, true);
  assert.equal(liveState.freshness.curate.running, true);

  const lockedSnap = await fetch(`${base}/api/run-bg?kind=snapshot`, { method: 'POST', headers: { 'x-bank': '1' } });
  assert.equal(lockedSnap.status, 409);
  const lockedBody = await lockedSnap.json();
  assert.equal(lockedBody.started, false);
  assert.equal(lockedBody.reason, 'locked');
});

test('serve: GET /api/orca-errors returns { rows, byClass, total } sorted newest first', async () => {
  const bank = tmp('srv-orca-err-');
  const binDir = tmp('srv-orca-err-bin-');
  symlinkSync(process.execPath, join(binDir, 'node'));
  put(bank, 'work/p/ledger/2026-12.jsonl', [
    JSON.stringify({ t: '2026-12-01T10:00:00.000Z', cli: 'claude', role: 'implementer', item: 'LBF-1', action: 'dispatch', detail: 'old', meta: { dispatch_id: 'ctx_old' } }),
    JSON.stringify({ t: '2026-12-02T10:00:00.000Z', cli: 'agy', role: 'reviewer', item: 'LBF-2', action: 'dispatch', detail: 'new', meta: { dispatch_id: 'ctx_new' } }),
  ].join('\n') + '\n');
  put(bank, '.cache/orca-dispatch-errors.json', JSON.stringify({
    ctx_old: { state: 'failed', stage: 'terminal_create', lastError: 'boom old' },
    ctx_new: { state: 'abandoned', stage: 'running', lastError: 'boom new' },
  }));
  const srv = await startSrv(bank, { PATH: binDir });
  try {
    const res = await fetch(`${srv.base}/api/orca-errors`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 2);
    assert.deepEqual(body.byClass, { abandoned: 1, terminal_create: 1 });
    assert.deepEqual(body.rows.map((/** @type {{ dispatch: string }} */ r) => r.dispatch), ['ctx_new', 'ctx_old']);
  } finally {
    srv.srv.kill();
  }
});

test('serve: GET /api/hook-latency returns { win, rows } sorted by cli then event', async () => {
  const bank = tmp('srv-hook-lat-');
  const claudeDir = tmp('srv-hook-lat-claude-');
  const sigDir = join(bank, '.cache', 'guards', 'global');
  mkdirSync(sigDir, { recursive: true });
  const rec = (/** @type {string} */ cli, /** @type {number} */ ms) => JSON.stringify({ ts: new Date().toISOString(), guard: '-', kind: 'latency', cli, event: 'PostToolUse', ms });
  writeFileSync(join(sigDir, '2026-12-07-ses_abc.jsonl'), [rec('agy', 20), rec('opencode', 10), rec('opencode', 30)].join('\n') + '\n');
  mkdirSync(join(claudeDir, 'projects', 'p'), { recursive: true });
  writeFileSync(join(claudeDir, 'projects', 'p', 'c1.jsonl'), JSON.stringify({ sessionId: 'c1', cwd: '/x', type: 'attachment', timestamp: new Date().toISOString(), attachment: { type: 'hook_success', hookEvent: 'Stop', command: 'node bin/bank.mjs x', durationMs: 120 } }) + '\n');
  const srv = await startSrv(bank, { CLAUDE_CONFIG_DIR: claudeDir });
  try {
    const body = await (await fetch(`${srv.base}/api/hook-latency?win=7d`)).json();
    assert.deepEqual(body, { win: '7d', rows: [
      { cli: 'claude', event: 'Stop', p50: 120, p95: 120, n: 1 },
      { cli: 'opencode', event: 'PostToolUse', p50: 20, p95: 30, n: 2 },
      { cli: 'agy', event: 'PostToolUse', p50: 20, p95: 20, n: 1 },
    ] });
    assert.equal((await (await fetch(`${srv.base}/api/hook-latency`)).json()).win, 'today');
  } finally {
    srv.srv.kill();
  }
});

test('serve: GET /api/error-kinds returns { win, tool, adapter } for the requested window', async () => {
  const bank = tmp('srv-err-kinds-');
  const teDir = join(bank, '.cache', 'tool-events', 'global');
  const sigDir = join(bank, '.cache', 'guards', 'global');
  mkdirSync(teDir, { recursive: true });
  mkdirSync(sigDir, { recursive: true });
  const nowIso = new Date().toISOString();
  writeFileSync(join(teDir, 'ev.jsonl'), JSON.stringify({ ts: nowIso, sid: 's1', cli: 'claude', tool: 'Bash', ok: false, exit: 1, error: 'fail', project: 'global' }) + '\n');
  writeFileSync(join(sigDir, 'sig.jsonl'), JSON.stringify({ ts: nowIso, guard: '-', version: '1', kind: 'error', cli: 'opencode', event: 'PostToolUse', detail: 'bad' }) + '\n');
  const srv = await startSrv(bank);
  try {
    const body = await (await fetch(`${srv.base}/api/error-kinds?win=7d`)).json();
    assert.equal(body.win, '7d');
    assert.equal(body.tool.total, 1);
    assert.equal(body.tool.byCli.claude, 1);
    assert.equal(body.adapter.total, 1);
    assert.equal(body.adapter.byCli.opencode, 1);
    assert.equal((await (await fetch(`${srv.base}/api/error-kinds`)).json()).win, 'today');
  } finally {
    srv.srv.kill();
  }
});

test('serve: GET /api/audit-measure returns measure results and rejects unknown or missing id', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/ledger/2026-11.jsonl', [
    JSON.stringify({ project: 'p', t: '2026-11-25T09:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', item: 'a', meta: { target_cli: 'claude' } }),
    JSON.stringify({ project: 'p', t: '2026-11-25T10:00:00.000Z', action: 'review', item: 'a', meta: { verdict: 'CHANGES', findings_by_kind: { bug: 2, other: 1 } } }),
  ].join('\n') + '\n');

  const ok = await fetch(`${base}/api/audit-measure?id=reviewer-findings-by-kind`);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.ok(Array.isArray(body.results));
  assert.ok(body.results.some((/** @type {any} */ r) => r.id === 'reviewer-findings-by-kind.bug' && r.period === '2026-11-25' && r.value === 2));
  assert.ok(body.results.some((/** @type {any} */ r) => r.id === 'reviewer-findings-by-kind.cli.claude.other' && r.period === '2026-11-25' && r.value === 1));

  const bad = await fetch(`${base}/api/audit-measure?id=not-a-measure`);
  assert.equal(bad.status, 400);

  const missing = await fetch(`${base}/api/audit-measure`);
  assert.equal(missing.status, 400);
});

test('serve: GET /api/state attaches ci from backlog-sync cache for OPEN PR items', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/backlog/ci-item.md', '---\nkey: LBF-139\ncreated: 2026-12-07\nkind: feat\nstatus: review\n---\n# CI Item\nIntent: test\n');
  put(bank, 'work/p/backlog/ci-item.claim', 'lbf-139\ncheckout: /tmp/nonexistent\nlinked: 2026-12-07T09:00:00Z\n');
  put(bank, 'work/p/backlog/stale-item.md', '---\nkey: LBF-140\ncreated: 2026-12-07\nkind: feat\nstatus: open\n---\n# Stale Item\nIntent: test\n');
  const ci = { state: 'green', pushAt: '2026-12-07T10:00:00Z', greenAt: '2026-12-07T10:04:00Z', at: '2026-12-07T10:04:05Z' };
  put(bank, '.cache/backlog-sync.json', JSON.stringify({
    'p/ci-item': { pr: 915, prState: 'OPEN', base: 'main', at: '2026-12-07T10:04:05Z', ghOk: true, ci },
    'p/stale-item': { pr: 916, prState: 'OPEN', base: 'main', at: '2026-12-07T10:04:05Z', ghOk: true, ci },
  }));

  const res = await fetch(`${base}/api/state`);
  assert.equal(res.status, 200);
  const state = unpackState(await res.json());
  const item = state.files.find(f => f.p === 'work/p/backlog/ci-item.md');
  assert.ok(item, 'item present in /api/state');
  assert.equal(item.pr, 915);
  assert.deepEqual(item.ci, ci);
  const stale = state.files.find(f => f.p === 'work/p/backlog/stale-item.md');
  assert.ok(stale, 'stale item present in /api/state');
  assert.equal(stale.pr, null);
  assert.equal(stale.ci, undefined);
});

test('serve: GET /api/audit-measures returns kept measure results, excludes dropped measures, and includes cached PRs', async () => {
  const { bank, base } = useBank();
  put(bank, 'work/p/ledger/2026-11.jsonl', [
    JSON.stringify({ project: 'p', t: '2026-11-25T09:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', item: 'a', meta: { target_cli: 'claude' } }),
    JSON.stringify({ project: 'p', t: '2026-11-25T10:00:00.000Z', action: 'review', item: 'a', meta: { verdict: 'CHANGES', findings_by_kind: { bug: 2 } } }),
  ].join('\n') + '\n');
  put(bank, '.cache/audit/gh-merged-prs.json', JSON.stringify({
    repo: repoRoot(ROOT),
    at: Date.now(),
    prs: [
      { number: 101, title: 'prompts(protocol): tighten rule', mergedAt: '2026-11-25T12:00:00Z', files: [{ path: 'prompts/protocol/lead.md' }] },
      { number: 102, title: 'fix(guards): block empty', mergedAt: '2026-11-26T12:00:00Z', files: [{ path: 'guards/global/git-guard/guard.mjs' }] },
      { number: 103, title: 'feat(ui): unrelated', mergedAt: '2026-11-27T12:00:00Z', files: [{ path: 'bin/feature/ui/main.mjs' }] },
    ],
  }));

  const res = await fetch(`${base}/api/audit-measures`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.results));
  assert.ok(body.results.some((/** @type {any} */ r) => r.id === 'reviewer-findings-by-kind.bug' && r.period === '2026-11-25' && r.value === 2));
  const dropped = new Set([
    'tokens-by-role-week', 'knowledge-summary-defects-share',
    'curate-finding-share-by-kind', 'guard-pass-fail-and-top-5', 'recorded-mistakes', 'corrects-lines-per-month',
  ]);
  for (const r of body.results) {
    assert.ok(!dropped.has(String(r.id).split('.')[0]), `unexpected dropped measure: ${r.id}`);
  }
  assert.ok(Array.isArray(body.prs));
  assert.deepEqual(body.prs.map((/** @type {any} */ p) => [p.number, p.kind]), [[101, 'prompt'], [102, 'guard']]);
});

test('serve: GET /api/live-curate returns live curate JSON for today and 7d windows', async () => {
  const { bank, base } = useBank();
  const now = Date.now();
  put(bank, '.cache/curate/runs.jsonl', JSON.stringify({ run: '20261208-100000-proj', state: 'ready', costUsd: 0.4, durationMs: 120_000, at: now - 60_000 }) + '\n');
  put(bank, '.cache/curate/20261208-100000-proj/apply/apply.json', JSON.stringify({ applied: [{ target: 'rules/a.md' }], declined: [], vetoed: [] }));

  const rToday = await fetch(`${base}/api/live-curate?win=today`);
  assert.equal(rToday.status, 200);
  const dToday = await rToday.json();
  assert.equal(dToday.win, 'today');
  assert.equal(dToday.summary.runs, 1);
  assert.equal(dToday.summary.accepted, 1);

  const r7d = await fetch(`${base}/api/live-curate?win=7d`);
  assert.equal(r7d.status, 200);
  const d7d = await r7d.json();
  assert.equal(d7d.win, '7d');
});

test('serve: GET /api/live-tasks, live-workers, live-overview, live-rules and live-bank return JSON for the requested window; tasks clamp to today|7d, an unknown win is today', async () => {
  const { base } = useBank();
  /** @param {string} path */
  const get = async path => {
    const r = await fetch(`${base}${path}`);
    assert.equal(r.status, 200, path);
    assert.match(r.headers.get('content-type') ?? '', /application\/json/, path);
    return r.json();
  };
  const tasks = await get('/api/live-tasks?win=7d');
  assert.equal(tasks.win, '7d');
  assert.ok(Array.isArray(tasks.merges), 'live-tasks merges');
  assert.equal((await get('/api/live-tasks?win=2w')).win, 'today');
  for (const name of ['live-workers', 'live-overview', 'live-rules', 'live-bank']) {
    for (const win of ['7d', '2w', '1m']) {
      const d = await get(`/api/${name}?win=${win}`);
      assert.equal(d.win, win, `${name} win=${win}`);
      assert.equal(typeof d.now, 'number', name);
    }
    assert.equal((await get(`/api/${name}?win=bogus`)).win, 'today', `${name} win=bogus`);
  }
  const bank = await get('/api/live-bank?win=today');
  assert.ok('sync' in bank && 'leftovers' in bank && 'stubs' in bank);
  const workers = await get('/api/live-workers?win=today');
  assert.ok(Array.isArray(workers.dispatches));
});

test('serve: GET /api/adapters returns the CLI x hook-event matrix with error counts', async () => {
  const { base } = useBank();
  const r = await fetch(`${base}/api/adapters`);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.ok(d.clis.includes('claude') && d.clis.length > 1, 'clis');
  assert.ok(Array.isArray(d.events) && d.events.length > 0, 'events');
  assert.equal(typeof d.matrix, 'object');
  assert.equal(typeof d.errors.total, 'number');
  assert.ok(!Number.isNaN(Date.parse(d.updatedAt)));
});

test('ui: header #pj filters views, #l auto-collapses on dash/config, and #config toggles context', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/alpha/a.md', '---\nsummary: Alpha note\ncreated: 2026-12-01\n---\n# Alpha\n');
  put(bank, 'knowledge/beta/b.md', '---\nsummary: Beta note\ncreated: 2026-12-01\n---\n# Beta\n');
  put(bank, 'work/alpha/backlog/lbf-1.md', '---\nkey: LBF-1\nstatus: todo\n---\n# LBF-1\n');
  put(bank, 'work/beta/backlog/lbf-2.md', '---\nkey: LBF-2\nstatus: todo\n---\n# LBF-2\n');

  const dom = createDom(INDEX_HTML, base);
  try {
    await dom.run();
    await dom.settled();

    const hdr = dom.document.getElementById('hdr');
    const pj = dom.document.getElementById('pj');
    assert.ok(hdr && pj);
    assert.match(INDEX_HTML, /<header id=hdr>[\s\S]*<select id=pj[\s\S]*<\/header>/);
    assert.equal(dom.document.getElementById('bar-filters')?.querySelectorAll('select').length, 1);

    const side = dom.document.getElementById('l');
    assert.ok(side?.classList.contains('collapsed'), '#l collapsed on Dashboard');

    pj.value = 'alpha';
    pj.oninput?.();
    await dom.settled();
    const saved = dom.localStorage.getItem('bank-ui-filters:' + bank);
    assert.ok(saved && JSON.parse(saved).pj === 'alpha');

    dom.location.hash = '#files';
    await dom.settled();
    assert.equal(side?.classList.contains('collapsed'), false);
    const treeTxt = dom.document.getElementById('t')?.textAll() || '';
    assert.match(treeTxt, /Alpha note/);
    assert.doesNotMatch(treeTxt, /Beta note/);

    dom.location.hash = '#kanban';
    await dom.settled();
    const kbTxt = dom.document.getElementById('r')?.textAll() || '';
    assert.match(kbTxt, /LBF-1/);
    assert.doesNotMatch(kbTxt, /LBF-2/);

    const cfgBtn = dom.document.getElementById('views')?.querySelector('button[data-view="config"]');
    assert.ok(cfgBtn);
    cfgBtn.onclick?.(/** @type {any} */ ({}));
    await dom.settled();
    assert.equal(dom.location.hash, '#config');
    assert.ok(side?.classList.contains('collapsed'), '#l collapsed on Config');

    const cards = dom.document.getElementById('r')?.querySelectorAll('.dash-card') || [];
    assert.equal(cards.length, 2);
    const sw = dom.document.getElementById('r')?.querySelector('button[role="switch"]');
    assert.ok(sw);
    await sw.onclick?.(/** @type {any} */ ({}));
    await dom.settled();
    const ctxAfter = await (await fetch(`${base}/api/context`)).json();
    assert.ok(ctxAfter.off.includes('rules'));
  } finally {
    await dom.dispose();
  }
});

test('serve: gzip compresses compressible responses >= 1KB when accepted and leaves small or identity requests uncompressed', async () => {
  const { bank, port } = useBank();
  for (let i = 0; i < 80; i++) {
    put(bank, `knowledge/p/note-${String(i).padStart(2, '0')}.md`, `---\nsummary: note ${i}\n---\nbody ${i}\n`);
  }
  /** @param {string} path @param {Record<string, string>} [headers] */
  const rawGet = (path, headers = {}) => /** @type {Promise<{ status: number | undefined, headers: import('node:http').IncomingHttpHeaders, body: Buffer }>} */ (new Promise((ok, no) => {
    request({ host: '127.0.0.1', port, path, headers }, r => {
      /** @type {Buffer[]} */
      const chunks = [];
      r.on('data', chunk => chunks.push(chunk));
      r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) }));
      r.on('error', no);
    }).on('error', no).end();
  }));

  const plainState = await rawGet('/api/state');
  assert.equal(plainState.status, 200);
  assert.ok(plainState.body.length >= 1024);
  assert.equal(plainState.headers['content-encoding'], undefined);
  assert.equal(plainState.headers['vary'], 'accept-encoding');
  assert.equal(plainState.headers['x-frame-options'], 'DENY');

  const gzipState = await rawGet('/api/state', { 'accept-encoding': 'gzip' });
  assert.equal(gzipState.status, 200);
  assert.equal(gzipState.headers['content-encoding'], 'gzip');
  assert.equal(gzipState.headers['vary'], 'accept-encoding');
  assert.equal(gzipState.headers['x-frame-options'], 'DENY');
  assert.deepEqual(gunzipSync(gzipState.body), plainState.body);

  const stamp = await rawGet('/api/stamp', { 'accept-encoding': 'gzip' });
  assert.equal(stamp.status, 200);
  assert.ok(stamp.body.length < 1024);
  assert.equal(stamp.headers['content-encoding'], undefined);
  assert.equal(stamp.headers['vary'], 'accept-encoding');

  const mainJs = await rawGet('/ui/main.mjs', { 'accept-encoding': 'gzip' });
  assert.equal(mainJs.status, 200);
  assert.equal(mainJs.headers['content-encoding'], 'gzip');
  assert.equal(mainJs.headers['vary'], 'accept-encoding');
  assert.equal(gunzipSync(mainJs.body).toString('utf8'), MAIN_SRC());
});

test('ui: dashboard first paint does not wait for /api/tab or fetch /api/refs; refs fetch once per state on files/kanban/doc and again on reload', async () => {
  const { bank, base } = useBank();
  put(bank, 'knowledge/p/alpha.md', '---\nsummary: Alpha summary\n---\n# Alpha\nBody\n');
  put(bank, 'rules/global/r1.md', 'refs p/alpha\n');
  put(bank, 'work/p/backlog/item.md', '---\ncreated: 2026-11-20\nstatus: todo\n---\n# Item\n');

  let dom;
  let releaseTab = /** @type {(() => void) | null} */ (null);
  try {
    dom = createDom(INDEX_HTML, base);
    dom.location._h = '#live/overview';
    const origFetch = dom.fetch;
    const tabGate = new Promise((resolve) => { releaseTab = () => resolve(undefined); });
    let holdTab = true;
    dom.fetch = (p, o) => {
      if (holdTab && typeof p === 'string' && p.startsWith('/api/tab')) {
        return tabGate.then(() => origFetch(p, o));
      }
      return origFetch(p, o);
    };

    await dom.run();
    await dom.settled();

    const r = /** @type {DomNode} */ (dom.byId.get('r'));
    const t = /** @type {DomNode} */ (dom.byId.get('t'));
    assert.ok(r.querySelector('.dash'), 'dashboard rendered before /api/tab resolved');
    assert.equal(dom.requests.filter(u => u === '/api/refs').length, 0, 'no /api/refs on #live/overview load');
    assert.doesNotMatch(t.textAll(), /Alpha summary/, 'file list summary not filled before /api/tab resolves');

    holdTab = false;
    releaseTab?.();
    await dom.settled();
    assert.match(t.textAll(), /Alpha summary/, 'file list filled after /api/tab resolves');
    assert.equal(dom.requests.filter(u => u === '/api/refs').length, 0, 'still no /api/refs after /api/tab resolves');

    for (const h of ['#guards', '#trash', '#config']) {
      dom.location.hash = h;
      await dom.settled();
    }
    assert.equal(dom.requests.filter(u => u === '/api/refs').length, 0, 'guards, trash and config do not fetch /api/refs');

    dom.location.hash = '#files';
    await dom.settled();
    assert.equal(dom.requests.filter(u => u === '/api/refs').length, 1, '#files fetches /api/refs once');

    dom.location.hash = '#kanban';
    await dom.settled();
    dom.location.hash = '#knowledge/p/alpha.md';
    await dom.settled();
    dom.location.hash = '#files';
    await dom.settled();
    assert.equal(dom.requests.filter(u => u === '/api/refs').length, 1, 'switching between #files, #kanban, and a file does not re-fetch /api/refs');

    dom.location.hash = '#kanban';
    await dom.settled();
    put(bank, 'knowledge/p/extra.md', 'extra\n');
    dom.requests.length = 0;
    dom.win.dispatchEvent(new dom.Event('focus'));
    await dom.settled();
    assert.equal(dom.requests.filter(u => u === '/api/state').length, 1, 'reload on focus fetches /api/state');
    assert.equal(dom.requests.filter(u => u === '/api/refs').length, 1, 'reload on #kanban fetches /api/refs once more');

    dom.location.hash = '#knowledge/p/alpha.md';
    await dom.settled();
    put(bank, 'knowledge/p/extra2.md', 'extra2\n');
    dom.requests.length = 0;
    dom.win.dispatchEvent(new dom.Event('focus'));
    await dom.settled();
    assert.equal(dom.requests.filter(u => u === '/api/state').length, 1, 'reload on open file fetches /api/state');
    assert.equal(dom.requests.filter(u => u === '/api/refs').length, 1, 'reload on open file fetches /api/refs once more');
  } finally {
    releaseTab?.();
    await dom?.dispose();
  }
});
