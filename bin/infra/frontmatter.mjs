// Frontmatter parse/set shared by all bank readers. Used by: bin/infra/fs.mjs, bin/entity/log.mjs and the entity and feature modules that read bank files.
export const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
/** @param {string} t */
export const bodyOf = t => t.replace(FM_RE, '');
/** @param {string} t */
export function parse(t) {
  /** @type {Record<string, any>} */
  const fm = {};
  const m = t.match(FM_RE);
  if (!m) return { fm: null, body: t, raw: t };
  /** @param {string} x */
  const unq = x => x.trim().replace(/^(["'])(.*)\1$/, '$2');
  const ls = m[1].split(/\r?\n/);
  for (let i = 0; i < ls.length; i++) {
    const k = ls[i].match(/^([\w-]+):\s*(.*)$/); if (!k) continue;
    /** @type {string | string[]} */
    let v = k[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(unq).filter(Boolean);
    else if (v === '') {
      const items = [];
      while (i + 1 < ls.length && /^\s*-\s+/.test(ls[i + 1])) items.push(unq(ls[++i].replace(/^\s*-\s+/, '')));
      if (items.length) v = items;
    } else v = unq(v);
    fm[k[1]] = v;
  }
  return { fm, body: t.slice(m[0].length), raw: t };
}

const DOUBLE_QUOTED_RE = /^"(?:[^"\\]|\\[0abtnvfre "/\\N_LPxuU])*"/;
const SINGLE_QUOTED_RE = /^'(?:[^']|'')*'/;
const VALUE_END_RE = /^(?:\s+#.*|\s*)$/;
const BLOCK_SCALAR_RE = /^[|>][-+\d]{0,2}(?:\s+#.*)?$/;
const MAPPING_RE = /^(?:\w(?:(?!\s#).)*?|"[^"]*"|'[^']*'):(?:\s+(.*))?$/;
const SEQUENCE_RE = /^-(?:\s+(.*))?$/;

/** @param {string} s */
const quotedPrefix = s => s.match(s[0] === '"' ? DOUBLE_QUOTED_RE : SINGLE_QUOTED_RE)?.[0] ?? '';
/** @param {string} line */
const indentOf = line => line.length - line.replace(/^ +/, '').length;

/** @param {string} s */
function isClosedFlow(s) {
  const closers = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/["']/.test(c) && /[[{,:]\s*$/.test(s.slice(0, i))) {
      const quoted = quotedPrefix(s.slice(i));
      if (!quoted) return false;
      i += quoted.length - 1;
    } else if (c === '[' || c === '{') closers.push(c === '[' ? ']' : '}');
    else if (c === ']' || c === '}') {
      if (closers.pop() !== c) return false;
      if (!closers.length) return VALUE_END_RE.test(s.slice(i + 1));
    }
  }
  return false;
}

/** @param {string} s */
function scalarError(s) {
  if (/^[[{]/.test(s)) return isClosedFlow(s) ? '' : `unclosed or malformed collection: ${s}`;
  if (/^["']/.test(s)) {
    const quoted = quotedPrefix(s);
    return quoted && VALUE_END_RE.test(s.slice(quoted.length)) ? '' : `unbalanced or malformed quotes: ${s}`;
  }
  if (/^(?:[\]},%@`*&!|>]|[-?:](?:\s|$))/.test(s)) return `value starts with a reserved character: ${s}`;
  return /:(?:\s|$)/.test(s.replace(/\s#.*$/, '')) ? `unquoted value contains a colon: ${s}` : '';
}

/** @param {string[]} rawLines */
function multilineScalarError(rawLines) {
  const lines = rawLines.map(l => l.trim()).filter(Boolean);
  const commented = /^[[{"']/.test(lines[0]) ? -1 : lines.findIndex(l => /(?:^|\s)#/.test(l));
  if (commented >= 0 && lines.slice(commented + 1).some(l => !l.startsWith('#'))) return `text after a comment: ${lines[commented + 1]}`;
  return scalarError(lines.join(' '));
}

/** @param {string[]} children */
function blockScalarError(children) {
  const content = children.filter(l => l.trim());
  const outdented = content.find(l => indentOf(l) < indentOf(content[0]) && !l.trim().startsWith('#'));
  return outdented ? `outdented block text: ${outdented.trim()}` : '';
}

/** @param {string} value @param {string[]} children */
function valueError(value, children) {
  if (BLOCK_SCALAR_RE.test(value)) return /\d/.test(value) ? '' : blockScalarError(children);
  if (!value || value.startsWith('#')) return blockError(children);
  return multilineScalarError([value, ...children]);
}

/** @param {string[]} lines @returns {string} */
function blockError(lines) {
  const content = lines.filter(l => !/^\s*(?:#.*)?$/.test(l));
  if (!content.length) return '';
  const indent = indentOf(content[0]);
  const kind = [SEQUENCE_RE, MAPPING_RE].find(re => re.test(content[0].slice(indent).trimEnd()));
  if (!kind) return multilineScalarError(content);
  for (let i = 0; i < lines.length;) {
    const line = lines[i++].trimEnd();
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    const entry = line.slice(indent).match(kind);
    if (indentOf(line) !== indent || !entry) return `unexpected line: ${line.trim()}`;
    const value = entry[1] ?? '';
    const ownsSameIndentList = kind === MAPPING_RE && !value;
    const start = i;
    while (i < lines.length && (!lines[i].trim() || indentOf(lines[i]) > indent
      || (ownsSameIndentList && indentOf(lines[i]) === indent && SEQUENCE_RE.test(lines[i].trim())))) i++;
    const children = lines.slice(start, i);
    const error = kind === SEQUENCE_RE && MAPPING_RE.test(value)
      ? blockError([' '.repeat(line.length - value.length) + value, ...children])
      : valueError(value, children);
    if (error) return error;
  }
  return '';
}

/** @param {string} t */
export function frontmatterYamlError(t) {
  const m = t.match(FM_RE);
  return m ? blockError(m[1].split(/\r?\n/)) : '';
}

/** @param {string} x */
export const canQuoteDesc = x => !/["\\\r\n]/.test(x);
/** @param {string} x */
export const quoteDesc = x => `"${x}"`;
/** @param {string} line */
export const isQuotedDescLine = line => { const m = line.match(/^description: "(.*)"\s*$/); return !!m && canQuoteDesc(m[1]); };

/** @param {string} content @param {Record<string, any>} kv */
export function setFm(content, kv) {
  const m = content.match(FM_RE);
  const lines = m ? m[1].split(/\r?\n/) : [];
  for (const [k, v] of Object.entries(kv)) {
    const idx = lines.findIndex(l => l.startsWith(`${k}:`));
    if (idx >= 0) {
      let end = idx + 1;
      if (/^[\w-]+:\s*$/.test(lines[idx])) while (end < lines.length && /^\s*-\s+/.test(lines[end])) end++;
      if (v === null) lines.splice(idx, end - idx);
      else lines.splice(idx, end - idx, `${k}: ${v}`);
    } else if (v !== null) {
      lines.push(`${k}: ${v}`);
    }
  }
  const body = m ? content.slice(m[0].length) : content;
  const fmText = lines.filter((l, i) => l !== '' || i < lines.length - 1).join('\n').trimEnd();
  return fmText ? `---\n${fmText}\n---\n${body}` : body;
}
