// PreToolUse Bash guard: blocks `orca orchestration worker-start` when its resolved spec carries no `prompts/agents/<role>.md` line whose role exists in `prompts/agents/*.md` (or `/lead <item-id>` / `prompts/commands/lead/SKILL.md`), and a lead start without `--agent claude`, the lead row claude model of `prompts/pstack/models.md`, or with `--effort`. Used by: guard dispatcher.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const DOUBLE_QUOTE_ESCAPES = new Set(['"', '\\', '$', '`', '\n', '\r']);
const HEREDOC_RE = /^(-?)[ \t]*(?:'([^']+)'|"([^"]+)"|\\([^\s;&|<>]+)|([A-Za-z_][A-Za-z0-9_-]*))/;
const HEREDOC_TOKEN_RE = /^__HEREDOC_(\d+)__$/;
const ROLE_LINE_RE = /prompts\/agents\/([a-z0-9-]+)\.md/gi;
const LEAD_CMD_RE = /prompts\/commands\/lead\/SKILL\.md/i;
const LEAD_SLASH_RE = /^[ \t]*\/lead[ \t]+[a-z0-9][a-z0-9_-]*/im;
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SHELL_KEYWORDS = new Set([
  'do', 'then', 'else', 'elif',
  '{', '(', 'if', 'while', 'until',
]);
const WORKTREE_SCOPED_ROLES = new Set(['implementer', 'reviewer']);
const PROBE_TIMEOUT_MS = 5000;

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
  const segments = [{ tokens: [], op: '', openSubshells: 0, closeSubshells: 0 }];
  let cur = '';
  let quote = '';
  let esc = false;
  const parenStack = [];

  const pushToken = () => {
    if (cur) { segments[segments.length - 1].tokens.push(cur); cur = ''; }
  };
  const startNext = op => {
    pushToken();
    const last = segments[segments.length - 1];
    if (last.tokens.length || last.closeSubshells > 0) {
      segments.push({ tokens: [], op, openSubshells: 0, closeSubshells: 0 });
    } else {
      last.op = op;
    }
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
    if (ch === '(') {
      if (cur === '') {
        parenStack.push('subshell');
        segments[segments.length - 1].openSubshells++;
      } else {
        parenStack.push('other');
        cur += ch;
      }
      continue;
    }
    if (ch === ')') {
      if (parenStack.pop() === 'subshell') {
        pushToken();
        segments[segments.length - 1].closeSubshells++;
      } else {
        cur += ch;
      }
      continue;
    }
    if (/\s/.test(ch)) { pushToken(); continue; }
    cur += ch;
  }
  pushToken();

  return segments
    .filter(s => s.tokens.length > 0 || s.openSubshells > 0 || s.closeSubshells > 0)
    .map(s => {
      let heredocIdx = -1;
      const filtered = [];
      for (const t of s.tokens) {
        const m = t.match(HEREDOC_TOKEN_RE);
        if (m) heredocIdx = Number(m[1]);
        else filtered.push(t);
      }
      let k = 0;
      while (k < filtered.length && ENV_ASSIGN_RE.test(filtered[k])) k++;
      return {
        tokens: filtered.slice(k),
        op: s.op,
        heredocIdx,
        openSubshells: s.openSubshells,
        closeSubshells: s.closeSubshells,
      };
    })
    .filter(s => s.tokens.length > 0 || s.openSubshells > 0 || s.closeSubshells > 0);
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

function readRolesAt(startDir) {
  if (!startDir) return null;
  let dir = resolve(startDir);
  while (true) {
    try {
      const entries = readdirSync(join(dir, 'prompts', 'agents'));
      const roles = new Set();
      for (const name of entries) {
        if (name.endsWith('.md')) roles.add(name.slice(0, -3).toLowerCase());
      }
      if (roles.size > 0) return roles;
    } catch {}
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function parseRow(line) {
  const t = line.trim();
  if (!t.startsWith('|')) return null;
  return t.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
}

function readLeadModelAt(startDir) {
  if (!startDir) return null;
  let dir = resolve(startDir);
  while (true) {
    try {
      const rows = readFileSync(join(dir, 'prompts', 'pstack', 'models.md'), 'utf8').split(/\r?\n/).map(parseRow).filter(Boolean);
      const col = rows.map(r => r.indexOf('claude')).find(i => i > 0);
      const lead = rows.find(r => r[0] === 'lead');
      const cell = col !== undefined && lead ? lead[col] : '';
      if (cell && cell !== '-') return cell;
    } catch {}
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function evaluateLeadFlags(tokens, expectedModel) {
  const agent = readFlag(tokens, '--agent');
  if (agent !== 'claude') {
    return { fire: true, detail: `lead must start with --agent claude (got ${agent || 'none'})` };
  }
  if (expectedModel) {
    const model = readFlag(tokens, '--model');
    if (model !== expectedModel) {
      return { fire: true, detail: `lead must start with --model ${expectedModel} (the lead row claude cell of prompts/pstack/models.md; got ${model || 'none'})` };
    }
  }
  if (!hasFlag(tokens, '--effort')) {
    return { fire: true, detail: 'lead must start with --effort <level> (every dispatch passes its effort)' };
  }
  return { fire: false };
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

function evaluateSpec(specText, roles) {
  const text = String(specText ?? '');
  const matches = [...text.matchAll(ROLE_LINE_RE)];
  const valid = matches.map(m => m[1].toLowerCase()).filter(r => roles.has(r));
  if (valid.length > 0) return { fire: false, scoped: valid.some(r => WORKTREE_SCOPED_ROLES.has(r)) };
  if (LEAD_CMD_RE.test(text) || LEAD_SLASH_RE.test(text)) return { fire: false, scoped: false, lead: true };
  if (matches.length === 0) {
    return { fire: true, detail: 'missing prompts/agents/<role>.md reference in worker-start spec' };
  }
  return { fire: true, detail: 'unlisted role in worker-start spec (not in prompts/agents/*.md)' };
}

function normalizePath(p) {
  const abs = resolve(p);
  try { return realpathSync(abs); } catch { return abs; }
}

function defaultGitTopLevel(cwd) {
  try {
    const out = execFileSync('git', ['-C', cwd || '.', 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      timeout: PROBE_TIMEOUT_MS,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out ? normalizePath(out) : '';
  } catch {
    return '';
  }
}

function defaultLookupWorktree(absPath) {
  let raw = '';
  try {
    raw = execFileSync('orca', ['worktree', 'show', '--worktree', `path:${absPath}`, '--json'], {
      encoding: 'utf8',
      timeout: PROBE_TIMEOUT_MS,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.killed) return null;
    raw = typeof err?.stdout === 'string' ? err.stdout : '';
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.ok && parsed?.result?.worktree) return parsed.result.worktree;
    if (parsed && parsed.ok === false) return { notFound: true };
    return null;
  } catch {
    return null;
  }
}

function evaluateWorktree(rawWt, cwd, deps) {
  if (rawWt === 'current') return { fire: false };
  if (!rawWt || !rawWt.startsWith('path:') || !rawWt.slice(5)) {
    return {
      fire: true,
      detail: 'implementer/reviewer requires --worktree current or --worktree path:<p> (caller or Orca child)',
    };
  }
  const rawPath = rawWt.slice(5);
  const wtDir = normalizePath(resolve(cwd || '.', rawPath));
  const gitTop = typeof deps?.gitTopLevel === 'function' ? deps.gitTopLevel : defaultGitTopLevel;
  const callerDir = gitTop(cwd || '.');
  if (!callerDir) return { fire: false };
  if (wtDir === normalizePath(callerDir)) return { fire: false };
  const lookup = typeof deps?.lookupWorktree === 'function' ? deps.lookupWorktree : defaultLookupWorktree;
  const callerWt = lookup(normalizePath(callerDir));
  if (!callerWt || callerWt.notFound) return { fire: false };
  const targetWt = lookup(wtDir);
  if (!targetWt) return { fire: false };
  if (targetWt.notFound || !targetWt.parentWorktreeId || targetWt.parentWorktreeId !== callerWt.id) {
    return {
      fire: true,
      detail: 'worktree is not caller or its Orca child; use --worktree current or run: orca worktree set --worktree path:<p> --parent-worktree current',
    };
  }
  return { fire: false };
}

export default function check(event, deps = {}) {
  const e = event && typeof event === 'object' ? event : null;
  if (!e || e.tool_name !== 'Bash') return { fire: false };
  const cmd = typeof e.tool_input?.command === 'string' ? e.tool_input.command : '';
  if (!cmd) return { fire: false };

  const { text, heredocs } = extractHeredocs(cmd);
  const segments = tokenizeSegments(text);
  let cwd = typeof e.cwd === 'string' && e.cwd ? e.cwd : '';
  const cwdStack = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    for (let k = 0; k < seg.openSubshells; k++) cwdStack.push(cwd);

    try {
      const { tokens } = seg;
      let start = 0;
      while (start < tokens.length && (SHELL_KEYWORDS.has(tokens[start]) || ENV_ASSIGN_RE.test(tokens[start]))) {
        start++;
      }
      const cmdTokens = start > 0 ? tokens.slice(start) : tokens;
      if (cmdTokens[0] === 'cd' && cmdTokens[1] && !cmdTokens[1].startsWith('-')) {
        cwd = cwd ? resolve(cwd, cmdTokens[1]) : cmdTokens[1];
        continue;
      }
      if (cmdTokens[0] !== 'orca' || cmdTokens[1] !== 'orchestration' || cmdTokens[2] !== 'worker-start') continue;
      if (hasFlag(cmdTokens, '--task') || hasFlag(cmdTokens, '--retry-of') || hasFlag(cmdTokens, '--help') || hasFlag(cmdTokens, '-h')) continue;

      const rawWt = readFlag(cmdTokens, '--worktree');
      const wtDir = rawWt && rawWt.startsWith('path:') ? resolve(cwd || '.', rawWt.slice(5)) : '';
      const frameworkDir = process.env.BANK_FRAMEWORK || join(homedir(), '.config', 'luna-bank', 'framework');
      const roles = readRolesAt(cwd) || readRolesAt(wtDir) || readRolesAt(frameworkDir);
      if (!roles) continue;

      const spec = resolveSpec({ ...seg, tokens: cmdTokens }, i > 0 ? segments[i - 1] : null, heredocs, cwd);
      if (!spec.readable) {
        return {
          fire: true,
          detail: 'unreadable --spec-file; write the spec file in a prior command, no shell variables in the path',
        };
      }

      const verdict = evaluateSpec(spec.text, roles);
      if (verdict.fire) return verdict;
      if (verdict.lead) {
        const leadVerdict = evaluateLeadFlags(cmdTokens, readLeadModelAt(cwd) || readLeadModelAt(wtDir) || readLeadModelAt(frameworkDir));
        if (leadVerdict.fire) return leadVerdict;
      }
      if (verdict.scoped) {
        const wtVerdict = evaluateWorktree(rawWt, cwd, deps);
        if (wtVerdict.fire) return wtVerdict;
      }
    } finally {
      for (let k = 0; k < seg.closeSubshells; k++) {
        if (cwdStack.length > 0) cwd = cwdStack.pop();
      }
    }
  }

  return { fire: false };
}
