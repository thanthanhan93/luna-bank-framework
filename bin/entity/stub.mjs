// Stub entity: the one owner of the log stub file format - name, session id, marker, sections and signals. A stub is the pointer to a transcript that `log-stub` writes when a session left no log.
import { join } from 'node:path';
import { HOME } from '../infra/roots.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { LOG_NAME_HEAD } from './log.mjs';

export const STUB_MARK = '-stub-'; // the marker inside a stub name; a plain substring test on it also matches a log whose slug holds `-stub-`, use isStub for the anchored test
// Stubs counted apart: curate waits 1h on them (live transcript), so they never trigger the y/n prompt.
export const STUB_PREFIX = LOG_NAME_HEAD + 'stub-'; // regex source of the stub-name head; the log name head is owned by bin/entity/log.mjs
export const STUB_PREFIX_RE = new RegExp('^' + STUB_PREFIX); // true when a filename starts like a stub
export const stubName = (d, id) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}-stub-${id}.md`; };
export const stubId = f => f.match(/-stub-([^.]+)\.md$/)?.[1] || '';
export const isStub = f => new RegExp(`^${STUB_PREFIX}[\\w-]+\\.md$`).test(f);

export function extractSignals(content) {
  const m = content.match(/^\s*signals:\s*$/m);
  if (!m) return '';
  const lines = content.slice(m.index + m[0].length).split('\n');
  const sigs = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (sigs.length > 0) break;
      continue;
    }
    if (trimmed.startsWith('-')) {
      sigs.push(trimmed.replace(/^-\s*/, ''));
    } else {
      break;
    }
  }
  return sigs.join('; ');
}

// Lines of a stub section (`user:`, `denied:`, `bank writes:`, `files read:`, `bank items used:`): the `- ` items right after the header.
export function stubSection(content, name) {
  const m = content.match(new RegExp(`^${name}:\\s*$`, 'm'));
  if (!m) return [];
  const out = [];
  for (const l of content.slice(m.index + m[0].length).split('\n').slice(1)) { if (!l.startsWith('- ')) break; out.push(l); }
  return out;
}

// Readers: mirror what renderFiles, backlogLine and stubText write; this module is their only parser.
const OMITTED_RE = /^- \(\+(\d+) omitted\)$/;
// `files modified:` / `files read:` sections -> { modified: [{ path, t, L, sub }], read: [path], omitted } (omitted = sum of the `(+k omitted)` lines of both sections, not entries).
export function stubFiles(content) {
  let omitted = 0;
  const entries = name => stubSection(content, name).filter(l => { const o = l.match(OMITTED_RE); if (o) omitted += +o[1]; return !o; }).map(l => l.slice(2));
  const modified = entries('files modified').map(e => {
    const p = e.match(/^(.*) t(\d+) L(\d+)$/);
    if (p) return { path: p[1], t: +p[2], L: +p[3], sub: false };
    return { path: e.replace(/ \(sub\)$/, ''), t: null, L: null, sub: / \(sub\)$/.test(e) };
  });
  return { modified, read: entries('files read'), omitted };
}
export const stubBranch = content => content.match(/^branch:[ \t]*(.*)$/m)?.[1].trim() ?? '';
// `item: <id>` -> id; '' without the line.
// `transcript:` line of a stub: {value, path}; value is the trimmed text ('' when absent), path expands a leading `~`.
export const stubTranscript = content => {
  const value = content?.match(/^transcript:[ \t]*(.*)$/m)?.[1]?.trim() || '';
  return { value, path: value.startsWith('~') ? join(HOME, value.slice(1)) : value };
};

export const stubItem = content => content.match(/^item:[ \t]*(\S+)/m)?.[1] ?? '';
// First real `user:` turn without its `L<n>[ tag]: ` prefix; '' when none.
export const stubFirstUser = content => {
  const l = stubSection(content, 'user').find(x => !OMITTED_RE.test(x));
  return l ? l.replace(/^- L\d+( \w+)?: /, '') : '';
};

// Stub with nothing to curate (a stub whose log covers the session counts only by its signals).
export function stubNoise(content) {
  const header = (parse(content).body.split('\n').find(l => l.trim())) || '';
  if (extractSignals(content)) return false;
  if (header.includes('transcript for signals only') || header.includes('session wrote a log')) return true;
  const turns = content.match(/^user turns:\s*(\d+)/m), tools = +(content.match(/^tool uses:\s*(\d+)/m)?.[1] ?? 1);
  return !!turns && !(+turns[1] > 1 || tools > 0 || stubSection(content, 'bank writes').length);
}

export const USER_MAX = 8; // stub bound: user lines kept

export const FILES_CAP = 4096, READ_MAX = 15; // files sections: total bytes of both (modified entries take it first), `files read:` entry limit
const lineBytes = l => Buffer.byteLength(l) + 1;
// Keeps the first and last entries, then alternately the next from the front and the back, while at most maxKeep stay and the section (heading + lines) fits budget bytes;
// the dropped middle becomes one `- (+k omitted)` line. '' when not even the marker fits.
function fitSection(name, lines, budget, maxKeep = Infinity) {
  const head = `${name}:\n`, room = budget - Buffer.byteLength(head), total = lines.reduce((n, l) => n + lineBytes(l), 0);
  if (lines.length <= maxKeep && total <= room) return head + lines.map(l => l + '\n').join('');
  const marker = k => `- (+${k} omitted)`;
  let h = 0, t = 0, used = lineBytes(marker(lines.length));
  for (let front = true; h + t < lines.length && h + t < maxKeep; front = !front) {
    const l = front ? lines[h] : lines[lines.length - 1 - t];
    if (used + lineBytes(l) > room) break;
    used += lineBytes(l); front ? h++ : t++;
  }
  if (used > room) return '';
  const k = lines.length - h - t;
  return head + [...lines.slice(0, h), ...(k ? [marker(k)] : []), ...lines.slice(lines.length - t)].map(l => l + '\n').join('');
}
// files modified: / files read: sections. modified = [{ path, t, L, sub }] (t = user-turn index, L = transcript line, both null for a `_sub` write); read = paths. snip(text, n) clips and redacts.
export function renderFiles(modified, read, snip) {
  const byPath = new Map(); // one entry per path, first-occurrence order; the first main-session entry replaces a (sub) one
  for (const m of modified) { const k = snip(m.path, 200), cur = byPath.get(k); if (!cur || (cur.sub && !m.sub)) byPath.set(k, m); }
  const mod = fitSection('files modified', [...byPath].map(([p, m]) => m.sub ? `- ${p} (sub)` : `- ${p} t${m.t} L${m.L}`), FILES_CAP);
  const rd = fitSection('files read', [...new Set(read.map(p => snip(p, 200)))].map(p => `- ${p}`), FILES_CAP - Buffer.byteLength(mod), READ_MAX);
  return (modified.length ? mod : '') + (read.length ? rd : '');
}

export const ITEMS_CAP = 4096; // `bank items used:` section bytes; own budget, apart from FILES_CAP
export const ITEM_USES = ['injected', 'read', 'skill', 'search']; // how an item was used, in render order
// `bank items used:` section. items = Map<item, Set<use>>, item = `<layer>/<scope>/<name>`; one line `- <item>: <use>, <use>`. Items with a use beyond `injected` come first, so a cap that drops the middle keeps the items the session reached for. '' without items.
export function renderItems(items) {
  const line = ([i, u]) => `- ${i}: ${ITEM_USES.filter(x => u.has(x)).join(', ')}`;
  const all = [...items], used = all.filter(([, u]) => [...u].some(x => x !== 'injected')), idle = all.filter(([, u]) => ![...u].some(x => x !== 'injected'));
  return all.length ? fitSection('bank items used', [...used, ...idle].map(line), ITEMS_CAP) : '';
}
// `bank items used:` section -> [{ item, uses: [use] }] (reader of renderItems; an `(+k omitted)` line is skipped).
export const stubItems = content => stubSection(content, 'bank items used').filter(l => !OMITTED_RE.test(l)).map(l => { const m = l.match(/^- (\S+): (.*)$/); return m && { item: m[1], uses: m[2].split(', ') }; }).filter(Boolean);

// Rendering: a section is `<name>:` plus its lines, empty when there are none.
export const stubSec = (n, l) => l.length ? `${n}:\n${l.join('\n')}\n` : '';
export const stubBody = S => `user turns: ${S.turns}\ntool uses: ${S.toolUses}\n${stubSec('user', S.userLines)}${stubSec('denied', S.denied)}${stubSec('bank writes', S.bankWrites.map(w => `- ${w}`))}${S.filesText ?? ''}${S.itemsText ?? ''}`;
// `item: <id>` line for the item a session's branch claims ({ id } or null); the id is a validated slug. '' without an item.
export const backlogLine = item => item ? `item: ${item.id}\n` : '';
// Whole stub text: header line, pointer fields, body, signals block, curator hint. h = {event, wrote, sid, transcript, cwd, branch, backlog}; backlog = a pre-rendered backlogLine() or ''; body and sig are pre-rendered.
export const stubText = ({ event, wrote, sid, transcript, cwd, branch, backlog = '', body, sig }) => {
  const cur = wrote ? 'Curator: the log covers this session; read only the signals. /curate moves resolved source files to archive; nothing deletes them.' : 'Curator: triage from user/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.';
  return `# Log stub (${event}): ${wrote ? 'session wrote a log; transcript for signals only' : 'session left no log'}\n\nsession: ${sid}\ntranscript: ${transcript}\ncwd: ${cwd}\nbranch: ${branch}\n${backlog}${body}${sig}\n${cur}\n`;
};
