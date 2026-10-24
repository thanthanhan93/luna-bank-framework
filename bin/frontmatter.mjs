import { createHash } from 'node:crypto';
// ponytail: flat `key: value`, inline `[a, b]` and block `- x` lists only; no nested YAML/multiline. Files read whole (no size cap; huge files ceiling). Upgrade: real parser if notes need it.
export function parse(t) {
  const fm = {};
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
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

// Content hash ignoring the `curated:` frontmatter line (the only edit `curate commit` makes).
export const unitHash = t => {
  const norm = t.replace(/\r\n/g, '\n'), m = norm.match(/^---\n([\s\S]*?\n)?---\n?/);
  if (!m) return createHash('sha1').update(norm).digest('hex');
  const rest = m[1] ? m[1].replace(/^curated:[^\n]*\n?/m, '') : '';
  const out = rest ? `---\n${rest}---\n` + norm.slice(m[0].length) : norm.slice(m[0].length);
  return createHash('sha1').update(out).digest('hex');
};
// `curated: <run-id> [<12hex>]`. Hash token (logs) must match current content; no hash (stubs, legacy stamps) = curated.
export const curatedTokens = fm => String(fm?.curated || '').split(/\s+/).filter(Boolean);
export const isCuratedText = t => {
  const [run, h] = curatedTokens(parse(t).fm);
  return !!run && (!h || h === unitHash(t).slice(0, 12));
};
