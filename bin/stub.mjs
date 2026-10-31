// SessionEnd/PreCompact log-stub hook: writes a transcript pointer when a session left no log. Used by: bank.mjs (log-stub), hooks/hooks.json
import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync, realpathSync } from 'node:fs';
import { join, sep, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { BANK, branch, project, mds, isDir, load2, clip } from './paths.mjs';
import { parse, setFm } from './frontmatter.mjs';
import { SECRETS } from './secrets.mjs';
import { renderFiles } from './stub-files.mjs';
import { isStub, extractSignals, closeLogFile, setClosedFrontmatter, closedMs, STUB_PREFIX, STUB_PREFIX_RE, stubId, stubName } from './logs.mjs';
import * as piSource from './stub-pi.mjs';
import * as claudeSource from './stub-claude.mjs';
import * as opencodeSource from './stub-opencode.mjs';

// Normalized-record contract: each session source (SOURCES below) hands the writer an array of records
// { type: 'user'|'assistant', timestamp: <ISO>, message: { content: string | Array<item> }, isMeta?, isSidechain?, _l? };
// item is { type: 'text', text } or { type: 'tool_use', id, name, input } or { type: 'tool_result', tool_use_id, is_error, content }.
// _l is the 1-based index behind L<n> pointers; _sub: true marks subagent records. Reserved strings and text rules the writer itself knows:
// - tool_result content 'aborted' - interrupt; arms the after-interrupt window.
// - user text starting '[Request interrupted' - interrupt; arms the after-interrupt window, never a turn.
// - user text starting '<' - markup, never a turn (covers <system-reminder>).
// - tool_result content matching the outage regex (below) or the denial regex (below, includes permission.rejected) - not counted as tool errors; denial records a `denied:` line.
// Claude-only command markup (<command-name>, <command-args>): the claude source rewrites non-control commands to plain "name args" text; control commands keep their markup so the < guard treats them as never-a-turn. The writer parses neither.
const SOURCES = [piSource, claudeSource, opencodeSource];

const ERROR_AT = 1; // tool errors that write `signals:` (outage, denial, interrupt, Bash exit 1 do not count)
const USER_MAX = 8, ASSISTANT_MAX = 10; // stub bounds: user lines kept, assistant excerpt lines

// SessionEnd / PreCompact hook (Claude Code JSON on stdin): when the session wrote no log, leave a pointer to its transcript plus what the curator needs to triage
// (user text, denied commands, bank writes, a bounded final-assistant-message excerpt, tool error text). No LLM, never fails. A stub from PreCompact is removed if a log appears later, unless SessionEnd signals keep it.
export function logStub(input) {
  let h; try { h = JSON.parse(input); } catch { return 'skip'; }
  if (!isDir(BANK)) return 'skip'; // never create a bank at a mistyped path
  if (h.cwd && isDir(h.cwd)) process.chdir(h.cwd); // only for the sources' relative tool paths (opencode adapter spawns without cwd); project/branch/stamp use `dir`
  const dir = resolveDir(h.cwd);
  const proj = dir && project(dir);
  if (!proj) return 'skip';
  // Test/eval sessions run in temp dirs: no stub, unless the bank is a temp one too (tests; K4 exception).
  try { const c = realpathSync(dir), b = realpathSync(BANK), under = (p, ts) => ts.some(t => p === t || p.startsWith(t + sep)), ts = [realpathSync(tmpdir()), realpathSync('/tmp')]; if (under(c, ts) && !under(b, ts)) return 'skip'; } catch {}
  return stubRun(h, proj, dir) ? 'wrote' : 'skip';
}

// cwd itself when it is a directory, else the nearest existing ancestor inside a git repo (a removed worktree resolves to its parent repo), else ''.
function resolveDir(cwd) {
  if (typeof cwd !== 'string' || !cwd) return '';
  if (isDir(cwd)) return cwd;
  for (let d = dirname(cwd), p = ''; d !== p; p = d, d = dirname(d)) if (isDir(d) && project(d) !== '') return d;
  return '';
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), one = v => String(v).replace(/[\x00-\x1f]/g, ' ');
const redact = t => SECRETS.reduce((x, [, re]) => x.replace(new RegExp(re.source, re.flags.replace('g', '') + 'g'), '[redacted]'), t);
const snip = (t, n) => clip(redact(one(t)), n); // clip() collapses whitespace

// Reads the session records once: what it wrote (logs, bank files), user text, denials, tool errors. Pure: no bank writes; cwd-independent.
export function scanSession(read, proj, dir) {
  const logPath = `${esc(dir + '/')}(?!${STUB_PREFIX})[^\\s'"]*\\.md`;
  // Bash `>`/tee into the bank: bank dir spelled as its path, `~`/`$HOME` + its home-relative path, or `$MEMORY_BANK`; or `$VAR/...` with `VAR=<bank path>` in the same
  // command (each Bash call is a fresh shell). Filename may hold `$(date ...)`. Anything else counts as no write: a false match loses the session.
  const rel = BANK.startsWith(homedir() + '/') ? `|(?:~|\\$\\{?HOME\\}?)${esc(BANK.slice(homedir().length))}` : '';
  const root = `(?:${esc(BANK)}${rel}|\\$\\{?MEMORY_BANK(?::-[^}\\s]*)?\\}?)`;
  const bashRe = new RegExp(`(?:[^\\d&]>>?|\\btee(?:\\s+-a)?)\\s*['"]?(?:${root}/|\\$\\{?(\\w+)\\}?/)((?:\\$\\([^)]*\\)|[^\\s'"])*)`, 'g');
  const bashPaths = cmd => [...cmd.matchAll(bashRe)].flatMap(m => {
    if (!m[1]) return [m[2]];
    const a = cmd.match(new RegExp(`\\b${m[1]}=['"]?${root}(/[^\\s'";&|]*?)?/?['"]?(?:[\\s;&|]|$)`));
    return a ? [join(a[1] || '/', m[2]).slice(1)] : [];
  }).filter(r => r && !r.startsWith('..'));
  const logRel = `work/${proj}/log/`, isLogRel = r => r.startsWith(logRel) && r.endsWith('.md') && !STUB_PREFIX_RE.test(r.slice(logRel.length));
  const logRe = new RegExp(`^${logPath}$`);
  const inputs = [];
  const tools = {}, tin = {}; let wrote = false, user = false, start = Infinity, errCount = 0, turns = 0, afterIntr = 0, toolUses = 0, dateWrote = false, lastAsst = null, lastAsstL = 0; const errLines = [];
  const writtenLogs = new Set(); // paths of Write/Edit tool calls only: the sole proof this session wrote that log (parallel sessions share the dir)
  let firstT = null, lastT = null;
  const bashLogs = new Set(), userLines = [], denied = [], bankWrites = new Set();
  const modified = [], readFiles = new Set(); // ModEntry[] (bin/stub-files.mjs shape + msgId) and unique Read paths, first-seen order
  const textById = new Map(), fallbacks = new Map(); let lastTurnText = ''; // intent sources: first text line per message.id; nearest preceding assistant text line in the current user turn
  const firstLine = t => String(t).split('\n').map(s => s.trim()).find(Boolean) ?? '';
  for (const o of read.records ?? []) {
    const c = o.message?.content, t = Date.parse(o.timestamp);
    if (t < start) start = t;
    if (t > 0) { if (firstT === null || t < firstT) firstT = t; if (lastT === null || t > lastT) lastT = t; } // epoch 0 (opencode missing time) and NaN ignored
    for (const x of typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []) {
      if (!o._sub && o.type === 'user' && x.type === 'text') {
        user = true; const tx = String(x.text), isIntr = tx.startsWith('[Request interrupted');
        if (isIntr) afterIntr = 2;
        else if (!o.isMeta) {
          const txt = !tx.trimStart().startsWith('<') && tx.trim() ? tx : '';
          if (txt) {
            turns++; lastTurnText = '';
            if (turns === 1) userLines.push(`- L${o._l}: ${snip(txt, 160)}`);
            else if (afterIntr > 0) userLines.push(`- L${o._l} after interrupt: ${snip(txt, 160)}`);
            else userLines.push(`- L${o._l} mid: ${snip(txt, 160)}`); // mid-session turn: a decision there dies with the stub otherwise
            if (afterIntr > 0) afterIntr--;
          }
        }
      }
      if (o.type === 'assistant' && !o.isSidechain && x.type === 'text' && String(x.text).trim()) { lastAsst = String(x.text); lastAsstL = o._l; } // final-message excerpt: last assistant text wins
      if (o.type === 'assistant' && !o.isSidechain && !o._sub && x.type === 'text' && firstLine(x.text)) {
        lastTurnText = firstLine(x.text);
        if (o.message?.id && !textById.has(o.message.id)) textById.set(o.message.id, lastTurnText);
      }
      if (x.type === 'tool_use') {
        const i = x.input || {}; toolUses++; tools[x.id] = x.name; tin[x.id] = i;
        if (x.name === 'Read' && typeof i.file_path === 'string') readFiles.add(i.file_path);
        if (/^(Write|Edit)$/.test(x.name) && typeof i.file_path === 'string') {
          const e = o._sub ? { path: i.file_path, t: null, L: null, sub: true, msgId: undefined } : { path: i.file_path, t: turns, L: o._l, sub: false, msgId: o.message?.id };
          modified.push(e); if (!o._sub && lastTurnText) fallbacks.set(e, lastTurnText);
          if (logRe.test(i.file_path)) { wrote = true; writtenLogs.add(i.file_path); }
          if (i.file_path.startsWith(BANK + '/')) bankWrites.add(i.file_path.slice(BANK.length + 1));
        }
        if (x.name === 'Write' && typeof i.content === 'string') inputs.push(i.content);
        if (/^(?:Agent|Task)$/.test(x.name) && typeof i.prompt === 'string') inputs.push(i.prompt); // a subagent told the log content: the heading fallback can match what it was told to write
        if (x.name === 'Bash' && typeof i.command === 'string') {
          inputs.push(i.command);
          for (const r of bashPaths(i.command)) { bankWrites.add(r); if (isLogRel(r)) { wrote = true; if (r.includes('$(')) dateWrote = true; else bashLogs.add(join(BANK, r)); } }
          for (const m of i.command.matchAll(/\bbank(?:\.mjs)?\s+backlog\s+(add|drop|done|release|claim)\s+(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/g)) bankWrites.add(`backlog ${m[1]} ${snip(m[2] ?? m[3] ?? m[4], 60)}`);
        }
      }
      if (!o._sub && x.type === 'tool_result') {
        if (x.is_error) {
          const raw = typeof x.content === 'string' ? x.content : (Array.isArray(x.content) ? x.content.map(b => b?.text || '').join('\n') : JSON.stringify(x.content || ''));
          if (/temporarily unavailable, so auto mode cannot determine the safety of/.test(raw)) { /* skip: outage */ }
          else if (/denied by .*classifier|permission\.rejected|tool use was rejected|hook (?:error|block)|\bdenied\b.*safety check/i.test(raw)) {
            const i = tin[x.tool_use_id] || {}, what = i.command ?? i.file_path;
            if (what && denied.length < 10) denied.push(`- ${tools[x.tool_use_id]}: ${snip(what, 100)}`);
          }
          else if (raw === 'aborted') afterIntr = 2;
          else if (tools[x.tool_use_id] === 'Bash' && /^Exit code 1\b/.test(raw)) { /* skip */ }
          else {
            errCount++;
            const ls = raw.split('\n').map(s => s.trim()).filter(Boolean);
            const line = redact(one(/^Exit code \d+/.test(ls[0]) && ls[1] ? `${ls[0]} | ${ls[1]}` : (ls[0] || raw))).slice(0, 160);
            if (line && !errLines.includes(line) && errLines.length < 3) errLines.push(line);
          }
        }
      }
    }
  }
  for (const e of modified) { if (e.sub || !e.msgId) continue; const intent = textById.get(e.msgId) ?? fallbacks.get(e); if (intent) e.intent = intent; } // R12: pi/opencode (no msgId) and subagent writes get none
  // wrote a log = Write/Edit on a file in this log dir, a Bash redirect (`>`/tee) to one, or a log in it changed since the session started whose heading line is in
  // this session's Write content or Bash command (heredoc with `$B/log/$(date)` etc.); inputs only, so reading another log is not a write.
  const headLogs = new Set();
  if ((!wrote || dateWrote) && inputs.length) for (const f of mds(dir).filter(f => !isStub(f))) { // suppresses the stub only; never closes (heading match is not proof)
    try { if (statSync(join(dir, f)).mtimeMs < (start === Infinity ? 0 : start)) continue; } catch { continue; }
    // heading = first non-empty line past YAML frontmatter: a `---` block heads half the bank's logs and is 3 chars < 8
    const ls = load2(join(dir, f)).split('\n');
    let li = ls.findIndex(s => s.trim());
    if (li >= 0 && ls[li].trim() === '---') { const close = ls.findIndex((s, j) => j > li && s.trim() === '---'); li = close >= 0 ? ls.findIndex((s, j) => j > close && s.trim()) : -1; }
    const head = li >= 0 ? ls[li].trim() : '';
    if (head && head.length >= 8 && inputs.some(s => s.includes(head))) { wrote = true; headLogs.add(join(dir, f)); break; }
  }
  // Bounds (audit 2026-10-22 §5.5): user lines capped (turn 1 + the latest), assistant excerpt = last ASSISTANT_MAX non-empty
  // lines (verdicts live at the tail) of the final assistant message, 160 chars each - no full dumps, secrets redacted by snip().
  if (userLines.length > USER_MAX) { const k = userLines.length - USER_MAX; userLines.splice(1, k, `- (+${k} omitted)`); }
  const asstLines = lastAsst ? lastAsst.split('\n').map(s => s.trim()).filter(Boolean).slice(-ASSISTANT_MAX).map(s => `- L${lastAsstL}: ${snip(s, 160)}`) : [];
  return { wrote, user, errCount, errLines, writtenLogs, stampLogs: new Set([...bashLogs, ...headLogs]), turns, toolUses, userLines, denied, bankWrites: [...bankWrites], asstLines, files: { modified, read: [...readFiles] }, firstTs: firstT === null ? null : new Date(firstT).toISOString(), lastTs: lastT === null ? null : new Date(lastT).toISOString() };
}

const END_EVENTS = ['SessionEnd', 'pi SessionEnd', claudeSource.SWEEP_EVENT, piSource.SWEEP_EVENT]; // events that close a session; closed: = last record ts

// Writes/updates/removes the stub for one session; true only when the stub file was written.
function stubRun(h, proj, cwdDir) {
  const sid = String(h.session_id || '');
  if (!/^[\w-]{8,}$/.test(sid)) return false;
  const src = SOURCES.find(s => s.applies(h, sid));
  if (!src) return false;
  const read = src.read(h, sid);
  const dir = join(BANK, 'work', proj, 'log'), id = read.id8, stub = mds(dir).find(f => stubId(f) === id);
  const S = scanSession(read, proj, dir), { wrote, errCount, errLines } = S;
  // Read failed (records null): pointer stub as before. Read ok but no user text (missing transcript, empty, /clear right away): nothing to curate, no stub.
  if (read.records !== null && !S.user) return false;
  const isSessionEnd = END_EVENTS.includes(h.hook_event_name);
  const iso = new Date().toISOString(), endIso = S.lastTs || iso, cwd = one(cwdDir);
  if (isSessionEnd) {
    for (const f of S.writtenLogs) { try { if (existsSync(f)) closeLogFile(f, endIso, { session: sid, cwd }); } catch {} }
    for (const f of S.stampLogs) { try { if (existsSync(f)) writeFileSync(f, setFm(readFileSync(f, 'utf8'), { session: sid, cwd })); } catch {} } // stamped, not closed
  }
  if (isSessionEnd && !wrote && stub) {
    try { closeLogFile(join(dir, stub), endIso); } catch {}
  }
  // Signals (SessionEnd, or every turn end when the source signals every run and its read succeeded): tool error text the agent rarely logs itself; ADR 0033, 0035.
  const sig = (isSessionEnd || (read.signalEveryRun && read.records !== null)) && errCount >= ERROR_AT ? `\nsignals:\n- tool errors: ${errCount}\n${errLines.map(l => `  - ${l}\n`).join('')}` : '';
  const name = stub || stubName(S.firstTs ? new Date(S.firstTs) : new Date(), id);
  mkdirSync(dir, { recursive: true });
  const tr = one(read.pointer);
  const sec = (n, l) => l.length ? `${n}:\n${l.join('\n')}\n` : '';
  const body = `user turns: ${S.turns}\ntool uses: ${S.toolUses}\n${sec('user', S.userLines)}${sec('denied', S.denied)}${sec('bank writes', S.bankWrites.map(w => `- ${w}`))}${renderFiles(S.files.modified, S.files.read, snip)}${sec('assistant final', S.asstLines)}`;
  const cur = wrote ? 'Curator: the log covers this session; read only the signals. /curate marks this stub `curated:`; nothing deletes it.' : 'Curator: triage from user/assistant/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.';
  const stubContent = `# Log stub (${one(h.hook_event_name || 'hook')}): ${wrote ? 'session wrote a log; transcript for signals only' : 'session left no log'}\n\nsession: ${sid}\ntranscript: ${tr}\ncwd: ${one(h.cwd)}\nbranch: ${one((isDir(h.cwd) ? branch(cwdDir) : read.gitBranch) || '?')}\n${body}${sig}\n${cur}\n`;
  const prevText = stub ? readFileSync(join(dir, stub), 'utf8') : '', cnt = t => `${t.match(/^user turns:.*$/m)?.[0]}|${t.match(/^tool uses:.*$/m)?.[0]}`, prevCurated = stub && extractSignals(prevText) === extractSignals(stubContent) && cnt(prevText) === cnt(stubContent) ? parse(prevText).fm?.curated : ''; // keep the curate marker only while signals and turn/tool counts are unchanged
  const prevClosed = stub ? parse(prevText).fm?.closed : '', keepClosed = !isSessionEnd && prevClosed && !(S.lastTs && Date.parse(S.lastTs) > closedMs(prevText)); // a newer transcript than closed: reopens the stub
  const closed = isSessionEnd ? setClosedFrontmatter(stubContent, endIso) : keepClosed ? setClosedFrontmatter(stubContent, String(prevClosed)) : stubContent, out = S.firstTs ? setFm(closed, { started: S.firstTs }) : closed; // started: after closed: existing tests pin closed: as the first key
  writeFileSync(join(dir, name), prevCurated ? setFm(out, { curated: prevCurated }) : out);
  return true;
}
