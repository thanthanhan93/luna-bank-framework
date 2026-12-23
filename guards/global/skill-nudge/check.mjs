// Self-contained check for skill-nudge: tracks loaded skills per session in ctx.state.dir and nudges when a Bash command matches an unloaded in-scope skill's match-command. Imports node: builtins only.
import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const unq = x => x.trim().replace(/^(["'])(.*)\1$/, '$2');

function parseFm(raw) {
  const m = raw.match(FM_RE);
  if (!m) return null;
  const fm = {};
  const ls = m[1].split(/\r?\n/);
  for (let i = 0; i < ls.length; i++) {
    const k = ls[i].match(/^([\w-]+):\s*(.*)$/);
    if (!k) continue;
    let v = k[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(unq).filter(Boolean);
    else if (v === '') {
      const items = [];
      while (i + 1 < ls.length && /^\s*-\s+/.test(ls[i + 1])) items.push(unq(ls[++i].replace(/^\s*-\s+/, '')));
      if (items.length) v = items;
    } else v = unq(v);
    fm[k[1]] = v;
  }
  return fm;
}

const commandText = cmd => cmd
  .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s*$)/gm, '<<$2')
  .replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');

const matchCommand = fm => (typeof fm?.['match-command'] === 'string' && fm['match-command'] ? new RegExp(fm['match-command'], 'm') : null);
const runsCommand = (re, cmd) => re.test(commandText(cmd));

function bankRoot() {
  if (process.env.MEMORY_BANK) return resolve(process.env.MEMORY_BANK);
  try { return realpathSync(join(homedir(), '.config', 'luna-bank', 'bank')); } catch {}
  return join(homedir(), 'bank');
}

function groupMemoryOn() {
  try {
    const f = join(homedir(), '.config', 'luna-bank', 'group-memory', 'state.json');
    return JSON.parse(readFileSync(f, 'utf8'))?.on === true;
  } catch { return false; }
}

function projectFromCwd(cwd) {
  if (typeof cwd !== 'string' || !cwd) return '';
  let d = resolve(cwd);
  for (let prev = ''; d !== prev; prev = d, d = dirname(d)) {
    const g = join(d, '.git');
    if (!existsSync(g)) continue;
    let common = '';
    try {
      const st = statSync(g);
      if (st.isDirectory()) {
        common = g;
      } else if (st.isFile()) {
        const line = readFileSync(g, 'utf8').trim();
        const m = line.match(/^gitdir:\s*(.+)$/);
        if (!m) return '';
        const gitDir = resolve(d, m[1].trim());
        const cdFile = join(gitDir, 'commondir');
        common = existsSync(cdFile) ? resolve(gitDir, readFileSync(cdFile, 'utf8').trim()) : gitDir;
      }
    } catch { return ''; }
    if (!common) return '';
    if (common.includes('/.git/modules/')) return basename(common);
    return basename(common) === '.git' ? basename(dirname(common)) : basename(common).replace(/\.git$/, '');
  }
  return '';
}

function loadedInEvent(event) {
  const name = event?.tool_name;
  const input = event?.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {};
  if (name === 'Skill') {
    const s = String(input.skill ?? input.name ?? input.id ?? '').replace(/^.*:/, '').trim();
    return s ? [s] : [];
  }
  if (name === 'Read') {
    const fp = typeof input.file_path === 'string' ? input.file_path : (typeof input.path === 'string' ? input.path : '');
    if (fp && basename(fp) === 'SKILL.md') {
      const s = basename(dirname(fp));
      return s ? [s] : [];
    }
    return [];
  }
  if (name === 'Bash' && typeof input.command === 'string') {
    return [...commandText(input.command).matchAll(/([\w.-]+)\/SKILL\.md\b/g)].map(m => m[1]).filter(Boolean);
  }
  return [];
}

const safe = s => String(s || '').replace(/[^A-Za-z0-9_-]/g, '');

function sessionKey(event) {
  const sid = safe(event?.session_id);
  const aid = safe(event?.agent_id);
  if (!sid && !aid) return '';
  return aid && aid !== sid ? `${sid}__${aid}` : (aid || sid);
}

function readLoaded(dir, key) {
  const out = new Set();
  if (!dir || !key) return out;
  try {
    for (const line of readFileSync(join(dir, 'loaded-' + key), 'utf8').split('\n')) {
      const s = line.trim();
      if (s) out.add(s);
    }
  } catch {}
  return out;
}

function recordLoaded(dir, key, names) {
  if (!dir || !key || !names.length) return;
  const existing = readLoaded(dir, key);
  const fresh = [...new Set(names)].filter(n => !existing.has(n));
  if (!fresh.length) return;
  try { appendFileSync(join(dir, 'loaded-' + key), fresh.join('\n') + '\n'); } catch {}
}

function subdirs(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
  } catch { return []; }
}

function inScopeSkills(bank, proj) {
  const scopes = proj && proj !== 'global' ? ['global', proj] : ['global'];
  const out = [];
  for (const scope of scopes) {
    const sdir = join(bank, 'skills', scope);
    for (const name of subdirs(sdir)) {
      const file = join(sdir, name, 'SKILL.md');
      if (!existsSync(file)) continue;
      let raw;
      try { raw = readFileSync(file, 'utf8'); } catch { continue; }
      const fm = parseFm(raw);
      if (!fm) continue;
      let re;
      try { re = matchCommand(fm); } catch { continue; }
      if (re) out.push({ scope, name, re });
    }
  }
  return out;
}

export default (event, ctx) => {
  try {
    if (!event || typeof event !== 'object') return { fire: false };
    if (groupMemoryOn()) return { fire: false };
    const dir = ctx?.state?.dir || '';
    const key = sessionKey(event);
    const newlyLoaded = loadedInEvent(event);
    if (newlyLoaded.length) recordLoaded(dir, key, newlyLoaded);
    if (event.tool_name !== 'Bash') return { fire: false };
    const cmd = event.tool_input?.command;
    if (typeof cmd !== 'string' || !cmd) return { fire: false };

    const loaded = readLoaded(dir, key);
    for (const n of newlyLoaded) loaded.add(n);
    const proj = projectFromCwd(event.cwd);
    const seen = new Set();
    const matched = [];
    for (const sk of inScopeSkills(bankRoot(), proj)) {
      if (loaded.has(sk.name) || seen.has(sk.name)) continue;
      if (runsCommand(sk.re, cmd)) {
        seen.add(sk.name);
        matched.push(sk);
      }
    }
    if (!matched.length) return { fire: false };
    return {
      fire: true,
      detail: 'Load ' + matched.map(s => `${s.name} (skills/${s.scope}/${s.name}/SKILL.md)`).join(', '),
    };
  } catch {
    return { fire: false };
  }
};
