// Stub entity: the one owner of the log stub file format - name, session id, marker, sections and signals. A stub is the pointer to a transcript that `log-stub` writes when a session left no log.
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

// Lines of a stub section (`user:`, `denied:`, `bank writes:`, `assistant final:`): the `- ` items right after the header.
export function stubSection(content, name) {
  const m = content.match(new RegExp(`^${name}:\\s*$`, 'm'));
  if (!m) return [];
  const out = [];
  for (const l of content.slice(m.index + m[0].length).split('\n').slice(1)) { if (!l.startsWith('- ')) break; out.push(l); }
  return out;
}

// Stub with nothing to curate (a stub whose log covers the session counts only by its signals).
export function stubNoise(content) {
  const header = (parse(content).body.split('\n').find(l => l.trim())) || '';
  if (extractSignals(content)) return false;
  if (header.includes('transcript for signals only') || header.includes('session wrote a log')) return true;
  const turns = content.match(/^user turns:\s*(\d+)/m), tools = +(content.match(/^tool uses:\s*(\d+)/m)?.[1] ?? 1);
  return !!turns && !(+turns[1] > 1 || tools > 0 || stubSection(content, 'bank writes').length);
}

export const USER_MAX = 8, ASSISTANT_MAX = 10; // stub bounds: user lines kept, assistant excerpt lines

// Rendering: a section is `<name>:` plus its lines, empty when there are none.
export const stubSec = (n, l) => l.length ? `${n}:\n${l.join('\n')}\n` : '';
export const stubBody = S => `user turns: ${S.turns}\ntool uses: ${S.toolUses}\n${stubSec('user', S.userLines)}${stubSec('denied', S.denied)}${stubSec('bank writes', S.bankWrites.map(w => `- ${w}`))}${stubSec('assistant final', S.asstLines)}`;
// Whole stub text: header line, pointer fields, body, signals block, curator hint. h = {event, wrote, sid, transcript, cwd, branch}; body and sig are pre-rendered.
export const stubText = ({ event, wrote, sid, transcript, cwd, branch, body, sig }) => {
  const cur = wrote ? 'Curator: the log covers this session; read only the signals. /curate marks this stub `curated:`; nothing deletes it.' : 'Curator: triage from user/assistant/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.';
  return `# Log stub (${event}): ${wrote ? 'session wrote a log; transcript for signals only' : 'session left no log'}\n\nsession: ${sid}\ntranscript: ${transcript}\ncwd: ${cwd}\nbranch: ${branch}\n${body}${sig}\n${cur}\n`;
};
// Turn and tool counters of a stub: with extractSignals, what decides whether a rewrite keeps the `curated:` marker.
export const stubCounts = t => `${t.match(/^user turns:.*$/m)?.[0]}|${t.match(/^tool uses:.*$/m)?.[0]}`;
