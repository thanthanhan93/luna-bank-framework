// PreToolUse file-edit guard: blocks edits outside the session's registered projects, exempting bank and ~/.orca/bots. Used by: guard dispatcher.
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const VALID_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

function sessionKey(env = process.env) {
  const raw = String(env.ORCA_TERMINAL_HANDLE || '').trim() || String(env.ORCA_AGENT_SESSION_ID || '').trim();
  return VALID_KEY_RE.test(raw) ? raw : '';
}

function canon(p) {
  let cur = resolve(p);
  const tail = [];
  while (true) {
    try {
      const real = realpathSync(cur);
      return tail.length ? join(real, ...tail) : real;
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return resolve(p);
      tail.unshift(basename(cur));
      cur = parent;
    }
  }
}

function isUnder(target, base) {
  const rel = relative(base, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export default function check(event) {
  const key = sessionKey();
  if (!key) return false;
  const bankDir = canon(process.env.MEMORY_BANK || join(homedir(), 'bank'));
  const file = join(bankDir, '.cache', 'session-projects', `${key}.json`);
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
  const projects = Array.isArray(data?.projects)
    ? data.projects.filter(p => p && typeof p.path === 'string' && p.path).map(p => p.path)
    : [];
  if (!projects.length) return false;

  const input = event?.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {};
  const rawPath = [input.file_path, input.notebook_path, input.path].find(v => typeof v === 'string' && v);
  if (!rawPath) return false;

  const cwd = typeof event?.cwd === 'string' && event.cwd ? event.cwd : process.cwd();
  const target = canon(resolve(cwd, rawPath));
  const allowed = [bankDir, canon(join(homedir(), '.orca', 'bots')), ...projects.map(canon)];
  if (allowed.some(base => isUnder(target, base))) return false;
  return { fire: true, detail: `${rawPath} is outside registered session projects` };
}
