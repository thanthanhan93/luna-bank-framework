// Self-contained check for graphify-search-nudge: blocks once per name per session when rg, grep or Grep searches a code identifier that is a node of graphify-out/graph.json in code paths. A graphify affected/explain/path run for the name lifts the block. Imports node: builtins only.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

const RG_VAL_FLAGS = new Set([
  '-A', '-B', '-C', '-M', '-T', '-d', '-e', '-f', '-g', '-j', '-m', '-r', '-t',
  '--after-context', '--before-context', '--color', '--colors', '--context', '--encoding',
  '--engine', '--file', '--glob', '--iglob', '--max-columns', '--max-count', '--max-depth',
  '--max-filesize', '--path-separator', '--pre', '--pre-glob', '--regexp', '--replace',
  '--sort', '--sortr', '--threads', '--type', '--type-add', '--type-not',
]);

const GREP_VAL_FLAGS = new Set([
  '-A', '-B', '-C', '-e', '-f', '-m',
  '--after-context', '--before-context', '--binary-files', '--color', '--context',
  '--devices', '--directories', '--exclude', '--exclude-dir', '--exclude-from',
  '--file', '--include', '--label', '--max-count', '--regexp',
]);

function splitSegments(cmd) {
  const segs = [];
  let cur = '', quote = '', esc = false, piped = false;
  const push = nextPiped => {
    if (cur.trim()) segs.push({ text: cur.trim(), piped });
    cur = '';
    piped = nextPiped;
  };
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (esc) { cur += ch; esc = false; continue; }
    if (quote === "'") { cur += ch; if (ch === "'") quote = ''; continue; }
    if (quote === '"') { if (ch === '\\') esc = true; cur += ch; if (ch === '"') quote = ''; continue; }
    if (ch === '\\') { esc = true; cur += ch; continue; }
    if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
    if (ch === ';' || ch === '\n') { push(false); continue; }
    if (ch === '&' && cmd[i + 1] === '&') { push(false); i++; continue; }
    if (ch === '|' && cmd[i + 1] === '|') { push(false); i++; continue; }
    if (ch === '|') { push(true); continue; }
    cur += ch;
  }
  push(false);
  return segs;
}

function tokenize(text) {
  const out = [];
  let cur = '', quote = '', esc = false, inTok = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (esc) { cur += ch; esc = false; inTok = true; continue; }
    if (quote === "'") { if (ch === "'") quote = ''; else cur += ch; continue; }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < text.length && '"\\$`'.includes(text[i + 1])) { cur += text[++i]; continue; }
      if (ch === '"') quote = ''; else cur += ch;
      continue;
    }
    if (ch === '\\') { esc = true; inTok = true; continue; }
    if (ch === "'" || ch === '"') { quote = ch; inTok = true; continue; }
    if (/\s/.test(ch)) { if (inTok) { out.push(cur); cur = ''; inTok = false; } continue; }
    cur += ch; inTok = true;
  }
  if (inTok) out.push(cur);
  return out;
}

function parseSearchSegment(tokens, piped) {
  let i = 0;
  while (i < tokens.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i]) || tokens[i] === 'command' || tokens[i] === 'env')) i++;
  if (i >= tokens.length) return null;
  const cmd = basename(tokens[i]);
  if (cmd === 'cd') return { cd: tokens[i + 1] || '' };
  if (!['rg', 'grep', 'egrep', 'fgrep'].includes(cmd)) return null;

  const isRg = cmd === 'rg';
  const valFlags = isRg ? RG_VAL_FLAGS : GREP_VAL_FLAGS;
  const patterns = [], paths = [];
  let recursive = isRg, endFlags = false, hasPatternFlag = false;

  for (let j = i + 1; j < tokens.length; j++) {
    const tok = tokens[j];
    if (!endFlags && tok === '--') { endFlags = true; continue; }
    if (!endFlags && tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      const name = eq >= 0 ? tok.slice(0, eq) : tok;
      if (!isRg && (name === '--recursive' || name === '--dereference-recursive')) recursive = true;
      if (name === '--regexp') {
        hasPatternFlag = true;
        patterns.push(eq >= 0 ? tok.slice(eq + 1) : (tokens[++j] ?? ''));
      } else if (name === '--file') {
        hasPatternFlag = true;
        if (eq < 0) j++;
      } else if (eq < 0 && valFlags.has(name)) {
        j++;
      }
      continue;
    }
    if (!endFlags && tok.startsWith('-') && tok.length > 1) {
      if (valFlags.has(tok)) {
        if (tok === '-e') { hasPatternFlag = true; patterns.push(tokens[++j] ?? ''); }
        else if (tok === '-f') { hasPatternFlag = true; j++; }
        else j++;
        continue;
      }
      const short = tok.slice(1);
      if (short.startsWith('e') && short.length > 1) { hasPatternFlag = true; patterns.push(short.slice(1)); continue; }
      if (short.startsWith('f') && short.length > 1) { hasPatternFlag = true; continue; }
      if (!isRg && /[rR]/.test(short)) recursive = true;
      if (short.endsWith('e')) { hasPatternFlag = true; patterns.push(tokens[++j] ?? ''); }
      else if (short.endsWith('f')) { hasPatternFlag = true; j++; }
      continue;
    }
    if (!hasPatternFlag && !patterns.length) patterns.push(tok);
    else paths.push(tok);
  }

  if (!patterns.length) return null;
  if (piped && !paths.length) return null;
  if (!isRg && !recursive && !paths.length) return null;
  return { patterns, paths };
}

function extractIdentifier(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim();
  s = s.replace(/^(?:\\b|\\<|\^)+/, '').replace(/(?:\\b|\\>|\$)+$/, '');
  if (!s || s.length > 62) return '';
  const callMatch = s.match(/^([a-zA-Z_$][a-zA-Z0-9_$]*)\\?\($/);
  if (callMatch) return callMatch[1].length >= 2 && callMatch[1].length <= 60 ? callMatch[1] : '';
  if (s.length > 60) return '';
  if (/^[a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*$/.test(s)) return s;
  if (/^[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*$/.test(s)) return s;
  if (/^[a-zA-Z][a-zA-Z0-9]*(?:_[a-zA-Z0-9]+)+$/.test(s)) return s;
  return '';
}

function findGraph(cwd) {
  if (process.env.BANK_GRAPHIFY_GRAPH_FILE) {
    const file = resolve(process.env.BANK_GRAPHIFY_GRAPH_FILE);
    return existsSync(file) ? { root: resolve(cwd), file } : null;
  }
  if (typeof cwd !== 'string' || !cwd) return null;
  let d = resolve(cwd);
  for (let prev = ''; d !== prev; prev = d, d = dirname(d)) {
    const file = join(d, 'graphify-out', 'graph.json');
    if (existsSync(file)) return { root: d, file };
    if (existsSync(join(d, '.git'))) return null;
  }
  return null;
}

const bareName = label => String(label ?? '').trim().replace(/\(\)$/, '').replace(/^\./, '');

function loadGraph(file) {
  const files = new Set(), names = new Set();
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); }
  catch { return { files, names }; }
  for (const n of Array.isArray(data?.nodes) ? data.nodes : []) {
    if (n?.file_type !== 'code' || n._origin === 'semantic') continue;
    if (typeof n.source_file !== 'string' || !n.source_file) continue;
    const norm = n.source_file.replaceAll('\\', '/').replace(/^\.\//, '');
    if (!norm || norm.startsWith('..') || norm.startsWith('/') || /\.(md|mdx|txt|rst)$/i.test(norm)) continue;
    files.add(norm);
    const name = bareName(n.label);
    if (name) names.add(name);
  }
  return { files, names };
}

function pathInCodeGraph(target, cwd, root, codeFiles) {
  if (!codeFiles.size) return false;
  const abs = resolve(cwd, target);
  const rel = relative(root, abs).replaceAll('\\', '/').replace(/\/+$/, '');
  if (rel === '..' || rel.startsWith('../')) return false;
  if (rel === '' || rel === '.') return true;
  if (codeFiles.has(rel)) return true;
  const prefix = rel + '/';
  for (const f of codeFiles) if (f.startsWith(prefix)) return true;
  return false;
}

function candidatesFromEvent(event, baseCwd) {
  const name = event?.tool_name;
  const input = event?.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {};
  if (name === 'Grep') {
    if (typeof input.pattern !== 'string' || !input.pattern) return [];
    const paths = typeof input.path === 'string' && input.path ? [input.path] : [];
    return [{ patterns: [input.pattern], paths, cwd: baseCwd }];
  }
  if (name === 'Bash' && typeof input.command === 'string' && input.command) {
    const out = [];
    let curCwd = baseCwd;
    for (const seg of splitSegments(input.command)) {
      const parsed = parseSearchSegment(tokenize(seg.text), seg.piped);
      if (!parsed) continue;
      if (parsed.cd !== undefined) {
        if (parsed.cd) curCwd = resolve(curCwd, parsed.cd);
        continue;
      }
      out.push({ ...parsed, cwd: curCwd });
    }
    return out;
  }
  return [];
}

const stateFile = (event, dir) => dir ? join(dir, 'seen-' + String(event.session_id || 'unknown').replace(/[^A-Za-z0-9_-]/g, '')) : '';

function readSeen(file) {
  try { return new Set(readFileSync(file, 'utf8').split('\n').filter(Boolean)); }
  catch { return new Set(); }
}

const REDIRECT_RE = /^(?:\d+|&)?[<>]/;
const BARE_REDIRECT_RE = /^(?:\d+|&)?[<>]+$/;

export function graphifyNames(command) {
  const out = [];
  for (const seg of splitSegments(command)) {
    const t = tokenize(seg.text);
    let i = 0;
    while (i < t.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[i]) || t[i] === 'command' || t[i] === 'env')) i++;
    if (basename(t[i] || '') !== 'graphify' || !['affected', 'explain', 'path'].includes(t[i + 1])) continue;
    const args = t.slice(i + 2);
    for (let j = 0; j < args.length; j++) {
      const arg = args[j];
      if (REDIRECT_RE.test(arg)) {
        if (BARE_REDIRECT_RE.test(arg)) j++;
        continue;
      }
      if (arg.startsWith('-')) continue;
      const name = bareName(arg.includes('::') ? arg.slice(arg.lastIndexOf('::') + 2) : arg);
      if (name) out.push(name);
    }
  }
  return out;
}

/**
 * Return graph-node identifier names matched by a Bash search segment or Grep tool call.
 *
 * @param {any} event
 * @param {Map<string, { files: Set<string>, names: Set<string> }>} [graphCache]
 * @returns {string[]}
 */
export function graphNodeSearches(event, graphCache = new Map()) {
  if (!event || typeof event !== 'object') return [];
  const baseCwd = typeof event.cwd === 'string' && event.cwd ? resolve(event.cwd) : '';
  if (!baseCwd) return [];
  const matching = [];
  for (const c of candidatesFromEvent(event, baseCwd)) {
    const id = c.patterns.map(extractIdentifier).find(Boolean);
    if (id) matching.push({ ...c, id });
  }
  if (!matching.length) return [];
  const hits = [];
  for (const c of matching) {
    const g = findGraph(c.cwd);
    if (!g) continue;
    if (!graphCache.has(g.file)) graphCache.set(g.file, loadGraph(g.file));
    const { files, names } = /** @type {{ files: Set<string>, names: Set<string> }} */ (graphCache.get(g.file));
    if (!names.has(c.id)) continue;
    const targets = c.paths.length ? c.paths : ['.'];
    if (targets.some(t => pathInCodeGraph(t, c.cwd, g.root, files))) hits.push(c.id);
  }
  return hits;
}

export default (event, ctx) => {
  try {
    if (!event || typeof event !== 'object') return { fire: false };
    const baseCwd = typeof event.cwd === 'string' && event.cwd ? resolve(event.cwd) : '';
    if (!baseCwd) return { fire: false };
    const file = stateFile(event, ctx?.state?.dir);
    if (!file) return { fire: false };

    if (event.tool_name === 'Bash' && typeof event.tool_input?.command === 'string') {
      const ran = graphifyNames(event.tool_input.command);
      if (ran.length) appendFileSync(file, ran.join('\n') + '\n');
    }

    const hits = graphNodeSearches(event);
    if (!hits.length) return { fire: false };
    const seen = readSeen(file);
    for (const id of hits) {
      if (seen.has(id)) continue;
      appendFileSync(file, id + '\n');
      return { fire: true, detail: `Blocked once: "${id}" is a graph node. Run graphify affected "${id}" (or explain/path), then search again (docs/policies/graphify.md)` };
    }
    return { fire: false };
  } catch {
    return { fire: false };
  }
};
