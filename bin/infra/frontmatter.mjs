// Frontmatter parse/set shared by all bank readers. Used by: bin/infra/fs.mjs, bin/entity/log.mjs and the entity and feature modules that read bank files.
// Frontmatter block at the start of a text: group 1 = its lines; the match includes the closing `---` and one line break.
export const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
export const bodyOf = t => t.replace(FM_RE, '');
// ponytail: flat `key: value`, inline `[a, b]` and block `- x` lists only; no nested YAML/multiline. Files read whole (no size cap; huge files ceiling). Upgrade: real parser if notes need it.
export function parse(t) {
  const fm = {};
  const m = t.match(FM_RE);
  if (!m) return { fm: null, body: t, raw: t };
  const unq = x => x.trim().replace(/^(["'])(.*)\1$/, '$2');
  const ls = m[1].split(/\r?\n/);
  for (let i = 0; i < ls.length; i++) {
    const k = ls[i].match(/^([\w-]+):\s*(.*)$/); if (!k) continue;
    let v = k[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(unq).filter(Boolean);
    else if (v === '') { // block list
      const items = [];
      while (i + 1 < ls.length && /^\s*-\s+/.test(ls[i + 1])) items.push(unq(ls[++i].replace(/^\s*-\s+/, '')));
      if (items.length) v = items;
    } else v = unq(v);
    fm[k[1]] = v;
  }
  return { fm, body: t.slice(m[0].length), raw: t };
}

// Skill description as a frontmatter value: one line in double quotes (a bare `: ` breaks YAML parsers), no `"` or `\` inside,
// since `parse` strips the outer quotes without unescaping. Owner of the format protocol/rule-skill.md "Description" states.
export const canQuoteDesc = x => !/["\\\r\n]/.test(x);
export const quoteDesc = x => `"${x}"`;
// True when a raw `description:` frontmatter line holds a quotable description in double quotes.
export const isQuotedDescLine = line => { const m = line.match(/^description: "(.*)"\s*$/); return !!m && canQuoteDesc(m[1]); };

// Set, replace or remove (`null`) flat frontmatter keys (creates the block when missing).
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
