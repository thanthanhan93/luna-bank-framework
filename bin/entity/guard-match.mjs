// Guard match prefilter: owns the `match-*` field names and the prefilter semantics. Used by: bin/feature/guard-check.mjs, guard dispatcher and add/remove commands.
// Keys are flat (frontmatter has no nested map): a key is AND with the others, a list inside a key is any-of. An empty key is absent; no key at all matches any object event.
// Inline lists split on every comma, so a regex holding a comma must use a block list (`- ^a{1,2}$`).
// Path globs (`**` included) go through `node:path` matchesGlob, against the path as given and its cwd-relative form. Regexes carry no flags: `^` anchors the whole string, a multi-line command needs `(^|\n)`.
import { relative, matchesGlob } from 'node:path';
import { MATCH_KEYS } from './guard.mjs';
export { MATCH_KEYS } from './guard.mjs';

const vals = (fm, k) => [].concat(fm?.[k] ?? []).filter(v => typeof v === 'string' && v !== '');
const str = v => (typeof v === 'string' ? v : undefined);
const input = event => (event.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {});

const pathOf = event => {
  const i = input(event);
  return [i.file_path, i.path, i.notebook_path].find(v => typeof v === 'string');
};
const texts = event => {
  const i = input(event);
  const edits = Array.isArray(i.edits) ? i.edits.map(e => e?.new_string) : [];
  return [i.content, i.new_string, ...edits, event.prompt].filter(v => typeof v === 'string');
};

const test = {
  'match-tool': (event, vs) => typeof event.tool_name === 'string' && vs.includes(event.tool_name),
  'match-path': (event, vs) => {
    const p = pathOf(event);
    if (p === undefined) return false;
    const forms = [p];
    if (typeof event.cwd === 'string') forms.push(relative(event.cwd, p));
    return vs.some(g => forms.some(f => matchesGlob(f, g)));
  },
  'match-command': (event, vs) => {
    const c = str(input(event).command);
    return c !== undefined && vs.some(r => new RegExp(r).test(c));
  },
  'match-content': (event, vs) => {
    const ts = texts(event);
    return vs.some(r => { const re = new RegExp(r); return ts.some(t => re.test(t)); });
  },
};

export const hasMatch = fm => MATCH_KEYS.some(k => vals(fm, k).length > 0);

export function matchGuard(fm, event) {
  if (!event || typeof event !== 'object') return false;
  return MATCH_KEYS.every(k => {
    const vs = vals(fm, k);
    if (!vs.length) return true;
    try { return test[k](event, vs); } catch { return false; }
  });
}

export const matchError = fm => {
  for (const k of ['match-command', 'match-content']) {
    for (const v of vals(fm, k)) {
      try { new RegExp(v); } catch { return `bad-regex:${k}`; }
    }
  }
  return '';
};
