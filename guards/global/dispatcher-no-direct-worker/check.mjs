// PreToolUse Bash guard: blocks a registered dispatcher from starting implementer workers directly via orca orchestration worker-start. Used by: guard dispatcher.
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const DOUBLE_QUOTE_ESCAPES = new Set(['"', '\\', '$', '`', '\n', '\r']);
const HEREDOC_RE = /^(-?)[ \t]*(?:'([^']+)'|"([^"]+)"|\\([^\s;&|<>]+)|([A-Za-z_][A-Za-z0-9_-]*))/;
const HEREDOC_TOKEN_RE = /^__HEREDOC_(\d+)__$/;
const DIRECT_WORKER_ROLE_RE = /prompts\/agents\/implementer\.md/i;
const LEAD_CMD_RE = /prompts\/commands\/lead\/SKILL\.md/i;
const LEAD_SLASH_RE = /^[ \t]*\/lead[ \t]+[a-z0-9][a-z0-9_-]*/im;
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SHELL_CLAUSE_PREFIXES = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '{']);

function extractHeredocs(cmd) {
  const lines = String(cmd ?? '').split(/\r?\n/);
  const out = [];
  const heredocs = [];
  const pending = [];
  let quote = '';
  let esc = false;

  for (const line of lines) {
    if (pending.length > 0) {
      const target = pending[0];
      const normalized = target.stripTabs ? line.replace(/^\t+/, '') : line;
      if (normalized === target.delim) {
        heredocs[target.idx] = target.lines.join('\n');
        pending.shift();
      } else {
        target.lines.push(normalized);
      }
      continue;
    }

    let cleaned = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (esc) { cleaned += ch; esc = false; continue; }
      if (ch === '\\' && quote !== "'") { cleaned += ch; esc = true; continue; }
      if (quote) {
        cleaned += ch;
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { cleaned += ch; quote = ch; continue; }
      if (ch === '<' && line[i + 1] === '<' && line[i + 2] !== '<') {
        const m = line.slice(i + 2).match(HEREDOC_RE);
        if (m) {
          const idx = heredocs.length;
          heredocs.push('');
          pending.push({
            idx,
            delim: m[2] ?? m[3] ?? m[4] ?? m[5],
            stripTabs: m[1] === '-',
            lines: [],
          });
          cleaned += ` __HEREDOC_${idx}__ `;
          i += 1 + m[0].length;
          continue;
        }
      }
      cleaned += ch;
    }
    esc = false;
    out.push(cleaned);
  }
  for (const target of pending) heredocs[target.idx] = target.lines.join('\n');
  return { text: out.join('\n'), heredocs };
}

function tokenizeSegments(text) {
  const segments = [{ tokens: [], op: '' }];
  let cur = '';
  let quote = '';
  let esc = false;

  const pushToken = () => {
    if (cur) { segments[segments.length - 1].tokens.push(cur); cur = ''; }
  };
  const startNext = op => {
    pushToken();
    if (segments[segments.length - 1].tokens.length) segments.push({ tokens: [], op });
    else segments[segments.length - 1].op = op;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (esc) {
      if (quote === "$'") {
        if (ch === 'n') cur += '\n';
        else if (ch === 'r') cur += '\r';
        else if (ch === 't') cur += '\t';
        else cur += ch;
      } else if (quote === '"') {
        if (ch !== '\n' && ch !== '\r') cur += DOUBLE_QUOTE_ESCAPES.has(ch) ? ch : `\\${ch}`;
      } else if (ch !== '\n' && ch !== '\r') {
        cur += ch;
      }
      esc = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") { esc = true; continue; }
    if (quote) {
      if (ch === (quote === "$'" ? "'" : quote)) quote = '';
      else cur += ch;
      continue;
    }
    if (ch === '$' && text[i + 1] === "'") { quote = "$'"; i++; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === ';' || ch === '\n' || ch === '\r') { startNext(ch); continue; }
    if (ch === '|') {
      if (text[i + 1] === '|') { i++; startNext('||'); } else startNext('|');
      continue;
    }
    if (ch === '&' && text[i + 1] === '&') { i++; startNext('&&'); continue; }
    if (ch === '(' && cur === '') continue;
    if (ch === ')') { pushToken(); continue; }
    if (/\s/.test(ch)) { pushToken(); continue; }
    cur += ch;
  }
  pushToken();

  return segments
    .filter(s => s.tokens.length > 0)
    .map(s => {
      let heredocIdx = -1;
      const filtered = [];
      for (const t of s.tokens) {
        const m = t.match(HEREDOC_TOKEN_RE);
        if (m) heredocIdx = Number(m[1]);
        else filtered.push(t);
      }
      let k = 0;
      while (k < filtered.length && SHELL_CLAUSE_PREFIXES.has(filtered[k])) k++;
      while (k < filtered.length && ENV_ASSIGN_RE.test(filtered[k])) k++;
      return { tokens: filtered.slice(k), op: s.op, heredocIdx };
    })
    .filter(s => s.tokens.length > 0);
}

function readFlag(tokens, name) {
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === name && i + 1 < tokens.length) return tokens[i + 1];
    if (tokens[i].startsWith(`${name}=`)) return tokens[i].slice(name.length + 1);
  }
  return '';
}

function hasFlag(tokens, name) {
  return tokens.some(t => t === name || t.startsWith(`${name}=`));
}

function resolveSpec(seg, prevSeg, heredocs, cwd) {
  const inline = readFlag(seg.tokens, '--spec');
  if (inline || hasFlag(seg.tokens, '--spec')) return { readable: true, text: inline };

  const specFile = readFlag(seg.tokens, '--spec-file');
  if (!specFile) return { readable: true, text: '' };
  if (specFile === '-') {
    const idx = seg.heredocIdx >= 0 ? seg.heredocIdx : (seg.op === '|' && prevSeg && prevSeg.heredocIdx >= 0 ? prevSeg.heredocIdx : -1);
    return { readable: true, text: idx >= 0 ? heredocs[idx] : '' };
  }
  try {
    return { readable: true, text: readFileSync(resolve(cwd || '.', specFile), 'utf8') };
  } catch {
    return { readable: false, text: '' };
  }
}

function registeredSessionId(projectRolesDir) {
  let sessionId = '';
  try {
    const rec = JSON.parse(readFileSync(join(projectRolesDir, 'dispatcher-session.json'), 'utf8'));
    if (typeof rec?.sessionId === 'string') sessionId = rec.sessionId.trim();
  } catch {}
  return sessionId;
}

function registeredHandle(projectRolesDir) {
  let handle = '';
  try { handle = readFileSync(join(projectRolesDir, 'dispatcher'), 'utf8').trim(); } catch {}
  return handle;
}

function isDispatcherSession(sessionId) {
  const handle = String(process.env.ORCA_TERMINAL_HANDLE || '').trim();
  const sid = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!handle && !sid) return false;
  const bankDir = resolve(process.env.MEMORY_BANK || join(homedir(), 'bank'));
  const rolesDir = join(bankDir, '.cache', 'roles');
  let entries = [];
  try { entries = readdirSync(rolesDir, { withFileTypes: true }); } catch {}
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const dir = join(rolesDir, entry.name);
    if (sid && registeredSessionId(dir) === sid) return true;
    if (handle && registeredHandle(dir) === handle) return true;
  }
  return false;
}

function isDirectWorkerSpec(specText) {
  const text = String(specText ?? '');
  if (LEAD_CMD_RE.test(text) || LEAD_SLASH_RE.test(text)) return false;
  return DIRECT_WORKER_ROLE_RE.test(text);
}

export default function check(event) {
  const e = event && typeof event === 'object' ? event : null;
  if (!e || e.tool_name !== 'Bash') return { fire: false };
  const cmd = typeof e.tool_input?.command === 'string' ? e.tool_input.command : '';
  if (!cmd) return { fire: false };
  if (!isDispatcherSession(e.session_id)) return { fire: false };

  const { text, heredocs } = extractHeredocs(cmd);
  const segments = tokenizeSegments(text);
  let cwd = typeof e.cwd === 'string' && e.cwd ? e.cwd : '';

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const { tokens } = seg;
    if (tokens[0] === 'cd' && tokens[1] && !tokens[1].startsWith('-')) {
      cwd = cwd ? resolve(cwd, tokens[1]) : tokens[1];
      continue;
    }
    if (tokens[0] !== 'orca' || tokens[1] !== 'orchestration' || tokens[2] !== 'worker-start') continue;
    if (hasFlag(tokens, '--task') || hasFlag(tokens, '--retry-of') || hasFlag(tokens, '--help') || hasFlag(tokens, '-h')) continue;

    const spec = resolveSpec(seg, i > 0 ? segments[i - 1] : null, heredocs, cwd);
    if (!spec.readable) continue;

    if (isDirectWorkerSpec(spec.text)) {
      return { fire: true, detail: 'dispatcher cannot start implementer workers directly' };
    }
  }

  return { fire: false };
}
