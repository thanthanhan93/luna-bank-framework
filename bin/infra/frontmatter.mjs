// Frontmatter parse/set and curated-state helpers shared by all bank readers. Used by: bin/infra/fs.mjs, logs, recent, search, stub, check, serve, curate, curate-* scripts.
import { createHash } from 'node:crypto';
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

// Skill description as a frontmatter value, always quoted: `parse` strips one outer quote pair without unescaping,
// so a description with `"` or `\` is single-quoted verbatim (an inner `'` would need doubling). Quotable unless it needs single quotes (holds `"` or `\`) and also holds `'`.
export const canQuoteDesc = x => !(/["\\]/.test(x) && x.includes("'"));
export const quoteDesc = x => (/["\\]/.test(x) ? `'${x}'` : JSON.stringify(x));

// Content hash of the body only (frontmatter excluded: machine-written `curated:`, `closed:`, `session:`, `cwd:` change after curation).
export const unitHash = t => {
  const norm = t.replace(/\r\n/g, '\n'), m = norm.match(/^---\n([\s\S]*?\n)?---\n?/);
  return createHash('sha1').update(m ? norm.slice(m[0].length) : norm).digest('hex');
};
// `curated: <run-id> [<12hex>]`. Hash token (logs) must match current content; no hash (stubs, legacy stamps) = curated.
export const curatedTokens = fm => String(fm?.curated || '').split(/\s+/).filter(Boolean);
export const isCuratedText = t => {
  const [run, h] = curatedTokens(parse(t).fm);
  return !!run && (!h || h === unitHash(t).slice(0, 12));
};

// Set/replace flat frontmatter keys (creates the block when missing).
export function setFm(content, kv) {
  const m = content.match(FM_RE);
  let fm = m ? m[1] : '';
  for (const [k, v] of Object.entries(kv)) {
    const re = new RegExp(`^${k}:[^\\r\\n]*`, 'm');
    fm = re.test(fm) ? fm.replace(re, () => `${k}: ${v}`) : (fm.trimEnd() ? `${fm.trimEnd()}\n${k}: ${v}` : `${k}: ${v}`);
  }
  return `---\n${fm.trimEnd()}\n---\n${m ? content.slice(m[0].length) : content}`;
}
