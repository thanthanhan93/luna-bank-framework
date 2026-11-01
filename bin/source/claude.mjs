// Claude Code session source for the log stub: transcript JSONL, subagent transcripts, command markup. Used by: bin/feature/log-stub.mjs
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
const cmdText = tx => {
  const cm = tx.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/);
  if (!cm) return null;
  const ca = tx.match(/<command-args>([\s\S]*?)<\/command-args>/);
  return `${cm[1]} ${ca ? ca[1].trim() : ''}`.trim();
};
const cmdParse = tx => {
  const cmdTxt = cmdText(tx);
  return cmdTxt === null || controlRe.test(cmdTxt) ? null : cmdTxt; // null: keep the record as-is (no markup, or control markup the writer's `<` guard owns)
};
// /clear noise: the /clear command markup and its companion records (local-command caveat, stdout) carry no user text. Records made only of these get
// `_noise: true`, so the writer does not count them as user activity (a session of only /clear writes no stub).
const noiseTx = tx => {
  if (/^\s*<local-command-(?:caveat|stdout)>/.test(tx)) return true;
  const cmdTxt = cmdText(tx);
  return cmdTxt !== null && controlRe.exec(cmdTxt)?.[1] === 'clear';
};
const isNoise = c => typeof c === 'string' ? noiseTx(c) : Array.isArray(c) && c.length > 0 && c.every(x => x?.type === 'text' && typeof x.text === 'string' && noiseTx(x.text));
function parseCommand(o) {
  if (o.type !== 'user') return [o];
  const c = o.message?.content;
  if (isNoise(c)) return [{ ...o, _noise: true }];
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

export function applies(h, sid) { return !!h.transcript_path; }

// gitBranch: last non-empty, non-HEAD value among main transcript lines (the stub falls back to it when the cwd is gone).
export function read(h, sid) {
  const records = claudeRecords(h), main = records.filter(o => !o._sub);
  const gitBranch = main.map(o => o.gitBranch).reverse().find(b => b && b !== 'HEAD') || '';
  return { records, id8: sid.slice(0, 8), pointer: h.transcript_path, signalEveryRun: false, gitBranch };
}
