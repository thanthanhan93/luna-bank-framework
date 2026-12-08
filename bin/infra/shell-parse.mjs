// Shell command, heredoc, and flag parser for ledger-hook. Used by: bin/feature/work/ledger-hook.mjs.
const DOUBLE_QUOTE_ESCAPES = new Set(['"', '\\', '$', '`', '\n', '\r']);
const HEREDOC_RE = /^(-?)[ \t]*(?:'([^']+)'|"([^"]+)"|\\([^\s;&|<>]+)|([A-Za-z_][A-Za-z0-9_-]*))/;
const HEREDOC_TOKEN_RE = /^__HEREDOC_(\d+)__$/;

/** @param {string} s */
function extractHeredocs(s) {
  const lines = String(s ?? '').split(/\r?\n/);
  const out = [];
  /** @type {string[]} */
  const heredocs = [];
  /** @type {{ idx: number, delim?: string, stripTabs: boolean, lines: string[] }[]} */
  const pending = [];
  let quote = '', esc = false;
  for (const line of lines) {
    if (pending.length > 0) {
      const target = pending[0];
      const check = target.stripTabs ? line.replace(/^\t+/, '') : line;
      if (check === target.delim) {
        heredocs[target.idx] = target.lines.join('\n');
        pending.shift();
      } else {
        target.lines.push(check);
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
        if (ch === (quote === "$'" ? "'" : quote)) quote = '';
        continue;
      }
      if (ch === '$' && (line[i + 1] === "'" || line[i + 1] === '"')) {
        quote = line[i + 1] === "'" ? "$'" : '"';
        cleaned += ch + line[i + 1];
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") { cleaned += ch; quote = ch; continue; }
      if (ch === '<' && line[i + 1] === '<' && line[i + 2] !== '<') {
        const m = line.slice(i + 2).match(HEREDOC_RE);
        if (m) {
          const idx = heredocs.length;
          heredocs.push('');
          pending.push({ idx, delim: m[2] ?? m[3] ?? m[4] ?? m[5], stripTabs: m[1] === '-', lines: [] });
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

/** @param {string} cmd */
export function splitCommandSegments(cmd) {
  const { text: s, heredocs } = extractHeredocs(cmd);
  /** @type {{ tokens: string[], op: string }[]} */
  const segments = [{ tokens: [], op: '' }];
  let cur = '', quote = '', esc = false;
  const pushToken = () => {
    if (cur) { segments[segments.length - 1].tokens.push(cur); cur = ''; }
  };
  /** @param {string} op */
  const startNext = op => {
    pushToken();
    if (segments[segments.length - 1].tokens.length) segments.push({ tokens: [], op });
    else segments[segments.length - 1].op = op;
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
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
    if (ch === '$' && s[i + 1] === "'") { quote = "$'"; i++; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === ';' || ch === '\n' || ch === '\r') { startNext(ch); continue; }
    if (ch === '|') {
      if (s[i + 1] === '|') { i++; startNext('||'); } else startNext('|');
      continue;
    }
    if (ch === '&' && s[i + 1] === '&') { i++; startNext('&&'); continue; }
    if (/\s/.test(ch)) { pushToken(); continue; }
    cur += ch;
  }
  pushToken();
  const parsed = segments
    .filter(seg => seg.tokens.length > 0)
    .map(seg => {
      let heredocIdx = -1;
      /** @type {string[]} */
      const filtered = [];
      for (const t of seg.tokens) {
        const m = t.match(HEREDOC_TOKEN_RE);
        if (m) heredocIdx = Number(m[1]);
        else filtered.push(t);
      }
      let k = 0;
      while (k < filtered.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(filtered[k])) k++;
      return { tokens: filtered.slice(k), op: seg.op, heredocIdx };
    })
    .filter(seg => seg.tokens.length > 0);
  return { segments: parsed, heredocs };
}

/** @param {string[]} tokens @param {string} name */
export function readFlag(tokens, name) {
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === name && i + 1 < tokens.length) return tokens[i + 1];
    if (tokens[i].startsWith(`${name}=`)) return tokens[i].slice(name.length + 1);
  }
  return '';
}

/** @param {string[]} tokens @param {string} name */
export function hasFlag(tokens, name) {
  return tokens.some(t => t === name || t.startsWith(`${name}=`));
}
