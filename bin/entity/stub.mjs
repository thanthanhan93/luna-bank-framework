// Stub entity: the one owner of the log stub file format - name, session id, marker, sections and signals. A stub is the pointer to a transcript that `log-stub` writes when a session left no log.
import { join } from 'node:path';
import { HOME } from '../infra/roots.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { LOG_NAME_HEAD } from './log.mjs';
import { cfg } from '../infra/config.mjs';

export const STUB_MARK = '-stub-';
export const STUB_PREFIX = LOG_NAME_HEAD + 'stub-';
export const STUB_PREFIX_RE = new RegExp('^' + STUB_PREFIX);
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

export function stubToolErrors(content) {
  const m = content.match(/^\s*signals:\s*$/m);
  if (!m) return { count: 0, lines: [] };
  let count = 0, seen = false;
  const lines = [];
  for (const l of content.slice(m.index + m[0].length).split('\n')) {
    const t = l.trim();
    if (!t) { if (seen) break; continue; }
    const cm = l.match(/^- tool errors:\s*(\d+)/);
    if (cm) { count += Number(cm[1]); seen = true; continue; }
    const sm = l.match(/^\s{2,}-\s+(.*)$/);
    if (sm) { lines.push(sm[1]); seen = true; continue; }
    if (!t.startsWith('-')) break;
    seen = true;
  }
  return { count, lines };
}

export function stubSection(content, name) {
  const m = content.match(new RegExp(`^${name}:\\s*$`, 'm'));
  if (!m) return [];
  const out = [];
  for (const l of content.slice(m.index + m[0].length).split('\n').slice(1)) { if (!l.startsWith('- ')) break; out.push(l); }
  return out;
}

export const stubLogWrites = content => stubSection(content, 'bank writes').map(l => l.slice(2).trim().match(/work\/[^/]+\/log\/(?:archive\/)?([^/]+\.md)$/)?.[1]).filter(Boolean);

const OMITTED_RE = /^- \(\+(\d+) omitted\)$/;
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
export const stubTranscript = content => {
  const value = content?.match(/^transcript:[ \t]*(.*)$/m)?.[1]?.trim() || '';
  return { value, path: value.startsWith('~') ? join(HOME, value.slice(1)) : value };
};

export const stubItem = content => content.match(/^item:[ \t]*(\S+)/m)?.[1] ?? '';
export const stubFirstUser = content => {
  const l = stubSection(content, 'user').find(x => !OMITTED_RE.test(x));
  return l ? l.replace(/^- L\d+( \w+)?: /, '') : '';
};

export function stubNoise(content) {
  const header = (parse(content).body.split('\n').find(l => l.trim())) || '';
  if (extractSignals(content)) return false;
  if (header.includes('transcript for signals only') || header.includes('session wrote a log')) return true;
  const turns = content.match(/^user turns:\s*(\d+)/m), tools = +(content.match(/^tool uses:\s*(\d+)/m)?.[1] ?? 1);
  return !!turns && !(+turns[1] > 1 || tools > 0 || stubSection(content, 'bank writes').length);
}

const lineBytes = l => Buffer.byteLength(l) + 1;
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
export function renderFiles(modified, read, snip) {
  const filesCap = cfg('stub.files_max_bytes'), readMax = cfg('stub.read_max_files');
  const byPath = new Map();
  for (const m of modified) { const k = snip(m.path, 200), cur = byPath.get(k); if (!cur || (cur.sub && !m.sub)) byPath.set(k, m); }
  const mod = fitSection('files modified', [...byPath].map(([p, m]) => m.sub ? `- ${p} (sub)` : `- ${p} t${m.t} L${m.L}`), filesCap);
  const rd = fitSection('files read', [...new Set(read.map(p => snip(p, 200)))].map(p => `- ${p}`), filesCap - Buffer.byteLength(mod), readMax);
  return (modified.length ? mod : '') + (read.length ? rd : '');
}

const ITEM_USES = ['injected', 'read', 'skill', 'search'];
export function renderItems(items) {
  const line = ([i, u]) => `- ${i}: ${ITEM_USES.filter(x => u.has(x)).join(', ')}`;
  const reached = ([, u]) => [...u].some(x => x !== 'injected');
  const all = [...items], ordered = [...all.filter(reached), ...all.filter(e => !reached(e))];
  return all.length ? fitSection('bank items used', ordered.map(line), cfg('stub.items_max_bytes')) : '';
}
export const stubItems = content => stubSection(content, 'bank items used').filter(l => !OMITTED_RE.test(l)).map(l => { const m = l.match(/^- (\S+): (.*)$/); return m && { item: m[1], uses: m[2].split(', ') }; }).filter(Boolean);
export const stubLoadedSkills = content => [...new Set(
  stubItems(content)
    .filter(x => x.item.startsWith('skills/') && x.uses.some(u => u === 'skill' || u === 'read'))
    .map(x => `${x.item}/SKILL.md`)
)].sort();

export const stubSec = (n, l) => l.length ? `${n}:\n${l.join('\n')}\n` : '';
export const stubBody = S => `user turns: ${S.turns}\ntool uses: ${S.toolUses}\n${stubSec('user', S.userLines)}${stubSec('denied', S.denied)}${stubSec('bank writes', S.bankWrites.map(w => `- ${w}`))}${S.filesText ?? ''}${S.itemsText ?? ''}`;
export const backlogLine = item => item ? `item: ${item.id}\n` : '';
export const stubText = ({ event, wrote, sid, transcript, cwd, branch, backlog = '', body, sig }) => {
  const cur = wrote ? 'Curator: the log covers this session; read only the signals. /curate moves resolved source files to archive; nothing deletes them.' : 'Curator: triage from user/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.';
  return `# Log stub (${event}): ${wrote ? 'session wrote a log; transcript for signals only' : 'session left no log'}\n\nsession: ${sid}\ntranscript: ${transcript}\ncwd: ${cwd}\nbranch: ${branch}\n${backlog}${body}${sig}\n${cur}\n`;
};
