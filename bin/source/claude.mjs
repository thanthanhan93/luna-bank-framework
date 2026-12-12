// Claude Code session source for the log stub: transcript JSONL, subagent transcripts, command markup. Used by: bin/feature/session/log-stub.mjs, bin/feature/session/log-sweep.mjs
import { readFileSync, readdirSync, existsSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { cfg } from '../infra/config.mjs';
import { memoByStat } from '../infra/fs.mjs';

const load2 = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const jsonl = f => load2(f).split('\n').flatMap((l, i) => { try { return [{ ...JSON.parse(l), _l: i + 1 }]; } catch { return []; } });

export function subagentTranscripts(path) {
  const subDir = join(dirname(path), basename(path).replace(/\.jsonl$/, ''), 'subagents');
  return existsSync(subDir) ? readdirSync(subDir).filter(f => f.endsWith('.jsonl')).sort().map(f => join(subDir, f)) : [];
}
function subRecords(h) {
  if (!h.transcript_path) return [];
  return subagentTranscripts(h.transcript_path).flatMap(f => jsonl(f).map(o => ({ ...o, _sub: true })));
}

const controlRe = /^\/(clear|compact|resume|fork|exit|model|config|cost|status|help)\b|^\/goal\s+clear$/;
const cmdText = tx => {
  const cm = tx.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/);
  if (!cm) return null;
  const ca = tx.match(/<command-args>([\s\S]*?)<\/command-args>/);
  return `${cm[1]} ${ca ? ca[1].trim() : ''}`.trim();
};
const taskCommandText = tx => {
  const cmdTxt = cmdText(tx);
  return cmdTxt === null || controlRe.test(cmdTxt) ? null : cmdTxt;
};
const isNoiseText = tx => {
  if (/^\s*<local-command-(?:caveat|stdout)>/.test(tx)) return true;
  const cmdTxt = cmdText(tx);
  return cmdTxt !== null && controlRe.exec(cmdTxt)?.[1] === 'clear';
};
const isNoiseContent = c => typeof c === 'string' ? isNoiseText(c) : Array.isArray(c) && c.length > 0 && c.every(x => x?.type === 'text' && typeof x.text === 'string' && isNoiseText(x.text));
function recordToUserTurns(o) {
  if (o.type !== 'user') return [o];
  const c = o.message?.content;
  if (isNoiseContent(c)) return [{ ...o, _noise: true }];
  if (typeof c === 'string') {
    const t = taskCommandText(c);
    if (t === null) return [o];
    return t === '' ? [] : [{ ...o, message: { ...o.message, content: t } }];
  }
  if (!Array.isArray(c)) return [o];
  const items = c.flatMap(x => {
    if (x?.type !== 'text' || typeof x.text !== 'string') return [x];
    const t = taskCommandText(x.text);
    if (t === null) return [x];
    return t === '' ? [] : [{ ...x, text: t }];
  });
  return items.length ? [{ ...o, message: { ...o.message, content: items } }] : [];
}

function claudeRecords(h) {
  return jsonl(h.transcript_path).flatMap(recordToUserTurns).concat(subRecords(h));
}

export function applies(h) { return !!h.transcript_path; }

export function read(h, sid) {
  const records = claudeRecords(h), main = records.filter(o => !o._sub);
  const gitBranch = main.map(o => o.gitBranch).reverse().find(b => b && b !== 'HEAD') || '';
  return { records, id8: idOf(sid), pointer: h.transcript_path, signalEveryRun: false, gitBranch };
}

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

export const SWEEP_EVENT = 'sweep';
export const idOf = sid => sid.slice(0, 8);

/**
 * Derive numeric exit code from a Claude `tool_result` block and its parent record.
 *
 * @param {{ is_error?: boolean, content?: unknown }} block
 * @param {{ toolUseResult?: unknown }} [record]
 * @returns {number}
 */
export function toolExit(block, record) {
  const raw = typeof block?.content === 'string'
    ? block.content
    : (Array.isArray(block?.content) ? block.content.map(b => b?.text ?? '').join('\n') : '');
  const extra = typeof record?.toolUseResult === 'string' ? record.toolUseResult : '';
  const m = /\bExit code (\d+)\b/.exec(`${raw}\n${extra}`);
  if (m) return Number(m[1]);
  return block?.is_error ? 1 : 0;
}

const CHUNK = 64 * 1024;
function chunkLines(f, from, size) {
  let fd;
  try {
    fd = openSync(f, 'r');
    const start = Math.max(0, from), buf = Buffer.alloc(Math.min(CHUNK, size - start));
    const n = readSync(fd, buf, 0, buf.length, start);
    return buf.toString('utf8', 0, n).split('\n').flatMap(l => { try { const o = JSON.parse(l); return o && typeof o === 'object' ? [o] : []; } catch { return []; } });
  } catch { return []; } finally { if (fd !== undefined) try { closeSync(fd); } catch {} }
}

export const claudeProjectsDir = () => join(cfg('paths.claude_config_dir') || join(homedir(), '.claude'), 'projects');

/** @type {Map<string, { key: string, value: { sid: string | undefined, cwd: string | undefined, lastRecordTs: number } }>} */
const transcriptInfoCache = new Map();

/** @param {string} p @param {number} size */
function transcriptInfo(p, size) {
  const head = chunkLines(p, 0, size);
  const sid = head.find(o => typeof o.sessionId === 'string')?.sessionId;
  const cwd = head.find(o => typeof o.cwd === 'string')?.cwd;
  const last = (/** @type {Array<{ timestamp?: string, [k: string]: unknown }> & { findLast(pred: (o: { timestamp?: string, [k: string]: unknown }) => boolean): { timestamp?: string, [k: string]: unknown } | undefined }} */ (chunkLines(p, size - CHUNK, size))).findLast(o => typeof o.timestamp === 'string');
  return { sid, cwd, lastRecordTs: last ? (Date.parse(last.timestamp) || 0) : 0 };
}

export function recentTranscripts(sinceMs, root = claudeProjectsDir()) {
  const out = [];
  try {
    for (const dir of readdirSync(root)) {
      let files;
      try { files = readdirSync(join(root, dir)).filter(f => f.endsWith('.jsonl')); } catch { continue; }
      for (const f of files) {
        try {
          const p = join(root, dir, f), st = statSync(p);
          if (!st.isFile() || st.mtimeMs < sinceMs) continue;
          const { sid, cwd, lastRecordTs } = memoByStat(transcriptInfoCache, p, [p], () => transcriptInfo(p, st.size), { max: cfg('serve.stat_memo_small_max_count') });
          out.push({ session_id: sid ?? f.replace(/\.jsonl$/, ''), transcript_path: p, cwd: cwd ?? '', mtimeMs: st.mtimeMs, lastRecordTs });
        } catch {}
      }
    }
  } catch { return []; }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

/** @param {string} root @returns {Array<[string, string]>} */
function subagentTranscriptPaths(root) {
  const out = [];
  const list = dir => { try { return readdirSync(dir); } catch { return []; } };
  for (const proj of list(root)) {
    for (const session of list(join(root, proj))) {
      const subDir = join(root, proj, session, 'subagents');
      for (const f of list(subDir)) {
        const m = /^agent-(.+)\.jsonl$/.exec(f);
        if (m) out.push([m[1], join(subDir, f)]);
      }
    }
  }
  return out;
}

/** @param {string} [root] */
export function claudeTranscriptIndex(root = claudeProjectsDir()) {
  const byId = new Map();
  const rows = recentTranscripts(0, root);
  for (const t of rows) {
    const fileId = basename(t.transcript_path, '.jsonl');
    if (fileId && !byId.has(fileId)) byId.set(fileId, t.transcript_path);
  }
  for (const t of rows) {
    if (t.session_id) byId.set(t.session_id, t.transcript_path);
  }
  for (const [agentId, path] of subagentTranscriptPaths(root)) {
    if (!byId.has(agentId)) byId.set(agentId, path);
  }
  return byId;
}
