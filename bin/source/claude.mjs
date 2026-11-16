// Claude Code session source for the log stub: transcript JSONL, subagent transcripts, command markup. Used by: bin/feature/log-stub.mjs, bin/feature/log-sweep.mjs
import { readFileSync, readdirSync, existsSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { cfg } from '../infra/config.mjs';

const load2 = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const jsonl = f => load2(f).split('\n').flatMap((l, i) => { try { return [{ ...JSON.parse(l), _l: i + 1 }]; } catch { return []; } });

// Claude Code keeps subagent (Agent/Task) transcripts beside the main one at <stem>/subagents/agent-*.jsonl: their Write/Bash calls are this
// session's writes (a subagent-written log must not become a false "left no log" stub); their prompts are not user turns, their noise not signals.
// Paths of the subagent transcripts of one main transcript, sorted; [] when it has none.
export function subagentTranscripts(path) {
  const subDir = join(dirname(path), basename(path).replace(/\.jsonl$/, ''), 'subagents');
  return existsSync(subDir) ? readdirSync(subDir).filter(f => f.endsWith('.jsonl')).sort().map(f => join(subDir, f)) : [];
}
function subRecords(h) {
  if (!h.transcript_path) return [];
  return subagentTranscripts(h.transcript_path).flatMap(f => jsonl(f).map(o => ({ ...o, _sub: true })));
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
  return { records, id8: idOf(sid), pointer: h.transcript_path, signalEveryRun: false, gitBranch };
}

// Tool calls of the main transcript in order as { name, input, ts, line }; a user-typed `/<name>` command is a `Skill` call with input { skill: name },
// since the harness loads that skill without a tool_use. Lines with neither are skipped unparsed. Never throws.
export function toolCalls(path) {
  const out = [];
  load2(path).split('\n').forEach((l, i) => {
    const tool = l.includes('"tool_use"'), slash = l.includes('<command-name>');
    if (!tool && !slash) return;
    let o; try { o = JSON.parse(l); } catch { return; }
    const ts = typeof o?.timestamp === 'string' ? o.timestamp : '', c = o?.message?.content;
    if (slash && o.type === 'user') {
      const name = cmdText(typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x?.text ?? '').join('\n') : '')?.match(/^\/(\S+)/)?.[1];
      if (name) out.push({ name: 'Skill', input: { skill: name }, ts, line: i + 1 });
    }
    if (tool && Array.isArray(c)) for (const x of c) if (x?.type === 'tool_use') out.push({ name: x.name, input: x.input || {}, ts, line: i + 1 });
  });
  return out;
}

export const SWEEP_EVENT = 'sweep'; // hook_event_name the sweep replays through the log stub writer
export const idOf = sid => sid.slice(0, 8); // stub filename id of a session

const CHUNK = 64 * 1024;
// Up to CHUNK bytes of f from `from` (clamped to 0) as parsed JSON lines; a line cut by the chunk edge fails to parse and is skipped.
function chunkLines(f, from, size) {
  let fd;
  try {
    fd = openSync(f, 'r');
    const start = Math.max(0, from), buf = Buffer.alloc(Math.min(CHUNK, size - start));
    const n = readSync(fd, buf, 0, buf.length, start);
    return buf.toString('utf8', 0, n).split('\n').flatMap(l => { try { const o = JSON.parse(l); return o && typeof o === 'object' ? [o] : []; } catch { return []; } });
  } catch { return []; } finally { if (fd !== undefined) try { closeSync(fd); } catch { /* ignore */ } }
}

// Recent top-level transcripts under root (subagents/ skipped), newest first. Reads only the first and last 64 KB of each file; lastRecordTs = ms of the last line
// carrying a string timestamp (real transcripts end with timestamp-less lines such as cost-state, so mtime is later). Root: $CLAUDE_CONFIG_DIR/projects when set. Never throws.
export function list(sinceMs, root = join(cfg('paths.claude_config_dir') || join(homedir(), '.claude'), 'projects')) {
  const out = [];
  try {
    for (const dir of readdirSync(root)) {
      let files;
      try { files = readdirSync(join(root, dir)).filter(f => f.endsWith('.jsonl')); } catch { continue; }
      for (const f of files) {
        try {
          const p = join(root, dir, f), st = statSync(p);
          if (!st.isFile() || st.mtimeMs < sinceMs) continue;
          const head = chunkLines(p, 0, st.size);
          const sid = head.find(o => typeof o.sessionId === 'string')?.sessionId;
          const cwd = head.find(o => typeof o.cwd === 'string')?.cwd;
          const last = chunkLines(p, st.size - CHUNK, st.size).findLast(o => typeof o.timestamp === 'string');
          out.push({ session_id: sid ?? f.replace(/\.jsonl$/, ''), transcript_path: p, cwd: cwd ?? '', mtimeMs: st.mtimeMs, lastRecordTs: last ? (Date.parse(last.timestamp) || 0) : 0 });
        } catch { /* skip unreadable file */ }
      }
    }
  } catch { return []; }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}
