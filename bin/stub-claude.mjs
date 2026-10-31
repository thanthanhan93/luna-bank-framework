// Claude Code session source for the log stub: transcript JSONL, subagent transcripts, command markup. Used by: bin/stub.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';

const load2 = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const jsonl = f => load2(f).split('\n').flatMap((l, i) => { try { return [{ ...JSON.parse(l), _l: i + 1 }]; } catch { return []; } });

// Claude Code keeps subagent (Agent/Task) transcripts beside the main one at <stem>/subagents/agent-*.jsonl: their Write/Bash calls are this
// session's writes (a subagent-written log must not become a false "left no log" stub); their prompts are not user turns, their noise not signals.
function subRecords(h) {
  if (!h.transcript_path) return [];
  const subDir = join(dirname(h.transcript_path), basename(h.transcript_path).replace(/\.jsonl$/, ''), 'subagents');
  return existsSync(subDir) ? readdirSync(subDir).filter(f => f.endsWith('.jsonl')).sort().flatMap(f => jsonl(join(subDir, f)).map(o => ({ ...o, _sub: true }))) : [];
}

// Command markup `<command-name>X</command-name><command-args>Y</command-args>` becomes plain `X Y` text (string content
// or text items inside array content). Control commands (/clear etc.) keep their original markup: the writer's `<`
// guard makes them never-a-turn while the record still counts the session as having user activity. Non-text items
// and markup without a command-name tag keep their shape: the writer's `<` guard owns it.
const controlRe = /^\/(clear|compact|resume|fork|exit|model|config|cost|status|help)\b|^\/goal\s+clear$/; // session control: no task content
const cmdParse = tx => {
  const cm = tx.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/);
  if (!cm) return null;
  const ca = tx.match(/<command-args>([\s\S]*?)<\/command-args>/);
  const cmdTxt = `${cm[1]} ${ca ? ca[1].trim() : ''}`.trim();
  return controlRe.test(cmdTxt) ? null : cmdTxt; // null: keep the record as-is (no markup, or control markup the writer's `<` guard owns)
};
function parseCommand(o) {
  if (o.type !== 'user') return [o];
  const c = o.message?.content;
  if (typeof c === 'string') {
    const t = cmdParse(c);
    if (t === null) return [o];
    return t === '' ? [] : [{ ...o, message: { ...o.message, content: t } }];
  }
  if (!Array.isArray(c)) return [o];
  const items = c.flatMap(x => {
    if (x?.type !== 'text' || typeof x.text !== 'string') return [x];
    const t = cmdParse(x.text);
    if (t === null) return [x];
    return t === '' ? [] : [{ ...x, text: t }];
  });
  return items.length ? [{ ...o, message: { ...o.message, content: items } }] : [];
}

// Reads the session's records: the main transcript JSONL (each line `_l`-tagged), command markup parsed, subagent records appended.
function claudeRecords(h) {
  return jsonl(h.transcript_path).flatMap(parseCommand).concat(subRecords(h));
}

export function applies(h, _sid) { return !!h.transcript_path; }

export function read(h, sid) {
  const records = claudeRecords(h);
  // gitBranch: last non-empty value other than 'HEAD' on main (non-subagent) lines, scanning from the end
  let gitBranch = '';
  for (let i = records.length - 1; i >= 0; i--) {
    const o = records[i], b = o._sub ? '' : o.gitBranch;
    if (typeof b === 'string' && b && b !== 'HEAD') { gitBranch = b; break; }
  }
  return { records, id8: sid.slice(0, 8), pointer: h.transcript_path, signalEveryRun: false, gitBranch };
}
