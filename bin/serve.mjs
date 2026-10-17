#!/usr/bin/env node
// Bank browser: `node bin/serve.mjs [port]` → http://127.0.0.1:4777. List, read, delete .md under rules/ knowledge/ work/. Localhost only.
import { createServer } from 'node:http';
import { readFileSync, readdirSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname, sep } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';

const BANK = realpathSync(process.env.MEMORY_BANK || join(homedir(), 'bank'));
const KINDS = ['rules', 'knowledge', 'work'];

const tracked = () => { try { return new Set(execFileSync('git', ['-C', BANK, 'ls-files'], { encoding: 'utf8' }).split('\n')); } catch { return new Set(); } };
const field = (t, k) => ((t.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '').match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1] || '').trim().replace(/^(["'])(.*)\1$/, '$2');
const firstLine = t => t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').split('\n').find(l => l.trim())?.trim() || '';

function list() {
  const git = tracked(), out = [];
  for (const k of KINDS) {
    let fs = []; try { fs = readdirSync(join(BANK, k), { recursive: true }); } catch {}
    for (const f of fs.filter(f => f.endsWith('.md')).sort()) {
      const p = join(k, f); let t = ''; try { t = readFileSync(join(BANK, p), 'utf8'); } catch { continue; }
      out.push({ p, dir: dirname(p), summary: field(t, 'summary') || firstLine(t).slice(0, 120), created: field(t, 'created'), lines: t.split('\n').length, tracked: git.has(p) });
    }
  }
  return out;
}

// rel path → absolute file inside BANK/<kind>/, .md only; symlinks resolved so nothing outside the bank is read or deleted.
const safe = rel => {
  try {
    const f = realpathSync(join(BANK, rel || ''));
    return f.endsWith('.md') && KINDS.some(k => f.startsWith(join(BANK, k) + sep)) ? f : null;
  } catch { return null; }
};

const server = createServer((req, res) => {
  const { port } = server.address(), u = new URL(req.url, 'http://x');
  const send = (code, body = '', type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type }); res.end(body); };
  // DNS rebinding guard; DELETE is non-simple so cross-origin pages get a preflight we never answer.
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(403, 'bad host');
  if (u.pathname === '/' && req.method === 'GET') return send(200, PAGE, 'text/html; charset=utf-8');
  if (u.pathname === '/api/list' && req.method === 'GET') return send(200, JSON.stringify(list()), 'application/json');
  if (u.pathname === '/api/file') {
    const f = safe(u.searchParams.get('p')); if (!f) return send(404, 'not found');
    if (req.method === 'GET') return send(200, readFileSync(f, 'utf8'));
    if (req.method === 'DELETE') { rmSync(f); console.log(`deleted ${f}`); return send(204); }
  }
  send(404, 'not found');
});
server.listen(+(process.argv[2] ?? 4777), '127.0.0.1', () => console.log(`bank ui: http://127.0.0.1:${server.address().port} (bank ${BANK})`));

// ponytail: raw text view, no markdown render, no edit. Upgrade: render/edit when reading raw gets painful.
const PAGE = `<!doctype html><meta charset=utf-8><title>bank</title>
<style>
body{margin:0;display:flex;height:100vh;font:13px system-ui}
#l{width:45%;overflow:auto;border-right:1px solid #ccc;padding:8px}
#r{flex:1;overflow:auto;padding:8px}
input{width:100%;padding:6px;box-sizing:border-box}
summary{font-weight:600;cursor:pointer;margin-top:6px}
.f{display:flex;gap:6px;padding:2px 4px;cursor:pointer}.f:hover,.f.on{background:#eef}
.n{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.m{color:#888}
pre{white-space:pre-wrap}button{cursor:pointer}
</style>
<div id=l><input id=q placeholder="filter path/summary" autofocus><div id=t></div></div>
<div id=r><p class=m>Select a file.</p></div>
<script>
let all = [], cur = null;
const el = (tag, txt, cls) => { const e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
async function load() { all = await (await fetch('/api/list')).json(); draw(); }
function draw() {
  const q = document.getElementById('q').value.toLowerCase(), t = document.getElementById('t'), groups = {};
  t.replaceChildren();
  for (const f of all) if ((f.p + ' ' + f.summary).toLowerCase().includes(q)) (groups[f.dir] ||= []).push(f);
  for (const [dir, fs] of Object.entries(groups)) {
    const d = el('details'); d.open = true; d.append(el('summary', dir + ' (' + fs.length + ')'));
    for (const f of fs) {
      const r = el('div', null, 'f' + (f.p === cur ? ' on' : '')); r.title = f.p;
      r.append(el('span', f.p.split('/').pop().replace(/\\.md$/, ''), ''), el('span', f.summary, 'n m'), el('span', f.created, 'm'));
      r.onclick = () => show(f); d.append(r);
    }
    t.append(d);
  }
}
async function show(f) {
  cur = f.p; draw();
  const r = document.getElementById('r'), del = el('button', 'Delete');
  del.onclick = async () => {
    if (!confirm('Delete ' + f.p + '?' + (f.tracked ? '\\n(git-tracked: restore with git restore)' : '\\n(NOT tracked by git: gone for good)'))) return;
    const res = await fetch('/api/file?p=' + encodeURIComponent(f.p), { method: 'DELETE' });
    if (!res.ok) return alert('delete failed: ' + res.status);
    cur = null; r.replaceChildren(el('p', 'Deleted ' + f.p + '. Run: node bin/bank.mjs check', 'm')); load();
  };
  r.replaceChildren(el('h3', f.p), el('p', f.lines + ' lines, ' + (f.tracked ? 'tracked' : 'untracked'), 'm'), del,
    el('pre', await (await fetch('/api/file?p=' + encodeURIComponent(f.p))).text()));
}
document.getElementById('q').oninput = draw;
load();
</script>`;
