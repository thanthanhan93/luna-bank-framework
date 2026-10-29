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

// Command markup `<command-name>X</command-name><command-args>Y</command-args>` becomes plain `X Y` text; session-control commands are dropped
// (no task content). Non-user records and non-string content keep their markup: the writer's `<` guard owns it.
const controlRe = /^\/(clear|compact|resume|fork|exit|model|config|cost|status|help)\b|^\/goal\s+clear$/; // session control: no task content
function parseCommand(o) {
  if (o.type !== 'user' || typeof o.message?.content !== 'string') return [o];
  const tx = o.message.content, cm = tx.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/);
  if (!cm) return [o];
  const ca = tx.match(/<command-args>([\s\S]*?)<\/command-args>/);
  const cmdTxt = `${cm[1]} ${ca ? ca[1].trim() : ''}`.trim();
  return controlRe.test(cmdTxt) ? [] : [{ ...o, message: { ...o.message, content: cmdTxt } }];
}

// Reads the session's records: the main transcript JSONL (each line `_l`-tagged), command markup parsed, subagent records appended.
function claudeRecords(h) {
  return jsonl(h.transcript_path).flatMap(parseCommand).concat(subRecords(h));
}

export function applies(h, sid) { return !!h.transcript_path; }

export function read(h, sid) {
  return { records: claudeRecords(h), id8: sid.slice(0, 8), pointer: h.transcript_path, signalEveryRun: false };
}
