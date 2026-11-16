// SessionEnd/PreCompact log-stub hook: writes a transcript pointer for every session with user text (also when it wrote a log). Used by: bank.mjs (log-stub), hooks/hooks.json
import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync, statSync, realpathSync, utimesSync } from 'node:fs';
import { join, resolve, sep, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { BANK } from '../infra/roots.mjs';
import { branch, project } from '../infra/git.mjs';
import { mds, isDir, load2, clip } from '../infra/fs.mjs';
import { parse, setFm } from '../infra/frontmatter.mjs';
import { redact } from '../infra/secrets.mjs';
import { setClosedFrontmatter, closeLogFile } from '../entity/log.mjs';
import { isStub, STUB_PREFIX, STUB_PREFIX_RE, stubId, stubName, stubBody, stubText, backlogLine, USER_MAX, renderFiles, renderItems } from '../entity/stub.mjs';
import { claimedItem } from '../entity/backlog.mjs';
import { ruleItems } from '../entity/rule.mjs';
import { learnedSkillItem } from '../entity/skill.mjs';
import { bankItemOf, itemOfRel } from '../entity/layers.mjs';
import * as piSource from '../source/pi.mjs';
import * as claudeSource from '../source/claude.mjs';
import * as opencodeSource from '../source/opencode.mjs';

// Normalized-record contract: each session source (SOURCES below) hands the writer an array of records
// { type: 'user'|'assistant', timestamp: <ISO>, message: { content: string | Array<item> }, isMeta?, isSidechain?, _l? };
// item is { type: 'text', text } or { type: 'tool_use', id, name, input } or { type: 'tool_result', tool_use_id, is_error, content }.
// _l is the 1-based index behind L<n> pointers; _sub: true marks subagent records; _noise: true marks user records that carry no user text (the claude source flags /clear markup), so they do not make the session count as user activity (spec adapters.md log-stub). Reserved strings and text rules the writer itself knows:
// - tool_result content 'aborted' - interrupt; arms the after-interrupt window.
// - user text starting '[Request interrupted' - interrupt; arms the after-interrupt window, never a turn.
// - user text starting '<' - markup, never a turn (covers <system-reminder>).
// - tool_result content matching the outage regex (below) or the denial regex (below, includes permission.rejected) - not counted as tool errors; denial records a `denied:` line.
// Claude-only command markup (<command-name>, <command-args>): the claude source rewrites non-control commands to plain "name args" text; control commands keep their markup so the < guard treats them as never-a-turn. The writer parses neither.
const SOURCES = [piSource, claudeSource, opencodeSource];
// End events: the hook events that close a session. A source's SWEEP_EVENT (the sweep replays an idle session as one) counts as an end.
const END_EVENTS = new Set(['SessionEnd', 'pi SessionEnd', 'opencode SessionEnd', ...SOURCES.map(s => s.SWEEP_EVENT).filter(Boolean)]);

const ERROR_AT = 1; // tool errors that write `signals:` (outage, denial, interrupt, Bash exit 1 do not count)

// SessionEnd / PreCompact hook (Claude Code JSON on stdin): leave a pointer to the session's transcript plus what the curator needs to triage
// (user text, denied commands, bank writes, tool error text). No LLM, never fails. Returns true when it wrote a stub, false on every skip. The stub is always kept and rewritten on every run (a log-covered one is classed noise by stubNoise).
export function logStub(input) {
  let h; try { h = JSON.parse(input); } catch { return false; }
  if (!isDir(BANK)) return false; // never create a bank at a mistyped path
  if (h.cwd && isDir(h.cwd)) process.chdir(h.cwd); // only for the sources' relative tool paths (opencode adapter spawns without cwd); project/branch/stamp use `dir`
  const dir = resolveDir(h.cwd), proj = dir && project(dir);
  if (!proj) return false;
  // Test/eval sessions run in temp dirs: no stub, unless the bank is a temp one too (tests; K4 exception).
  try { const c = realpathSync(dir), b = realpathSync(BANK), under = (p, ts) => ts.some(t => p === t || p.startsWith(t + sep)), ts = [realpathSync(tmpdir()), realpathSync('/tmp')]; if (under(c, ts) && !under(b, ts)) return false; } catch {}
  return stubRun(h, proj, dir);
}

// cwd itself when it is a directory, else the nearest existing ancestor inside a git repo (a removed worktree resolves to its parent repo), else ''.
function resolveDir(cwd) {
  if (typeof cwd !== 'string' || !cwd) return '';
  if (isDir(cwd)) return cwd;
  for (let d = dirname(cwd), p = ''; d !== p; p = d, d = dirname(d)) if (isDir(d) && project(d) !== '') return d;
  return '';
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), one = v => String(v).replace(/[\x00-\x1f]/g, ' ');
const snip = (t, n) => clip(redact(one(t)), n); // clip() collapses whitespace

// Paths a Bash command stages with `git add`: [absolute path] (a relative one stays relative when no base is known). Pure string work, no fs. Tracks `cd X` and `git -C X`
// across `;` `&` `|` newline segments, starting from cwd. Forms that stage "whatever changed" (-A/--all, -u/--update, -p/--patch, -i, -e, `.`) and dry runs (-n, --dry-run) resolve to nothing for that segment.
// A path token the shell would expand (contains `$`, a backtick, `*`, `?`, `[`, or starts with `~`) is skipped, the segment's other paths are kept. The tokenizer strips quotes, so a
// single-quoted literal like 'a$b.txt' is skipped too: accepted loss.
function gitAddPaths(command, cwd) {
  const segs = [[]], docs = []; let tok = null, q = ''; // docs: pending heredoc delimiters, their bodies start after the next newline
  const end = () => { if (tok !== null) segs.at(-1).push(tok); tok = null; };
  for (let k = 0; k < command.length; k++) {
    const ch = command[k];
    if (q) { if (ch === q) q = ''; else if (ch === '\\' && q === '"' && k + 1 < command.length) tok += command[++k]; else tok += ch; }
    else if (ch === '"' || ch === "'") { q = ch; tok ??= ''; }
    else if (ch === '\\' && k + 1 < command.length) tok = (tok ?? '') + command[++k];
    else if (ch === '<' && command[k + 1] === '<' && command[k + 2] !== '<' && command[k + 2] !== undefined) {
      const m = /^<<(-?)\s*(?:'([^']*)'|"([^"]*)"|\\?([^\s;&|<>]+))/.exec(command.slice(k));
      if (m) { end(); docs.push({ tabs: !!m[1], word: m[2] ?? m[3] ?? m[4] }); k += m[0].length - 1; } else tok = (tok ?? '') + ch;
    }
    else if (ch === '\n' && docs.length) { // skip each pending heredoc body up to its delimiter line
      end(); segs.push([]);
      for (const d of docs.splice(0)) {
        for (;;) {
          const e = command.indexOf('\n', k + 1), line = command.slice(k + 1, e < 0 ? command.length : e);
          k = e < 0 ? command.length : e;
          if ((d.tabs ? line.replace(/^\t+/, '') : line) === d.word || e < 0) break;
        }
      }
    }
    else if (/[;&|\n]/.test(ch)) { end(); segs.push([]); }
    else if (/\s/.test(ch)) end();
    else tok = (tok ?? '') + ch;
  }
  end();
  const at = (base, p) => p.startsWith('/') ? p : base && base.startsWith('/') ? resolve(base, p) : base ? join(base, p) : p;
  const out = []; let base = cwd || '';
  for (const t of segs) {
    if (t[0] === 'cd' && t[1] && !t[1].startsWith('-')) { base = at(base, t[1]); continue; }
    if (t[0] !== 'git') continue;
    let i = 1, gb = base;
    for (; i < t.length && t[i] !== 'add'; i++) {
      if (t[i] === '-C' && t[i + 1]) gb = at(gb, t[++i]);
      else if (t[i] === '-c' || t[i] === '--git-dir' || t[i] === '--work-tree') i++;
      else if (!t[i].startsWith('-')) { i = t.length; break; } // another subcommand
    }
    if (t[i] !== 'add') continue;
    const paths = []; let bail = false, dd = false;
    for (const a of t.slice(i + 1)) {
      if (/^\d*[<>]/.test(a)) break; // redirection: the rest is not an argument
      if (!dd && a === '--') dd = true;
      else if (!dd && a.startsWith('--')) { if (/^--(all|update|patch|interactive|edit|dry-run)$/.test(a)) bail = true; }
      else if (!dd && /^-[a-zA-Z]+$/.test(a)) { if (/[Auipen]/.test(a)) bail = true; }
      else if (a === '.') bail = true;
      else if (!/[$`*?[]/.test(a) && !a.startsWith('~')) paths.push(a);
    }
    if (!bail) out.push(...paths.map(p => at(gb, p)));
  }
  return out;
}

const catPaths = (cmd, root) => cmd.split(/[;&|\n]/).flatMap(seg => {
  const t = seg.trim().split(/\s+/);
  return /^(?:cat|head|tail|bat)$/.test(t[0]) ? t.slice(1).map(a => a.replace(/^['"]|['"]$/g, '')).filter(a => new RegExp(`^${root}/`).test(a)).map(a => a.replace(new RegExp(`^${root}`), BANK)) : [];
});
const SEARCH_RE = /\bbank(?:\.mjs)?"?\s+search\b/;
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => b?.text || '').join('\n') : '';

// Matchers for Bash writes into the bank and for this project's log files.
function writeMatchers(proj, dir) {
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
  return { root, bashPaths, isLogRel, logRe: new RegExp(`^${logPath}$`) };
}

const newScan = () => ({
  inputs: [], tools: {}, tin: {}, firstT: null, lastT: null, wrote: false, user: false, start: Infinity, errCount: 0, turns: 0, afterIntr: 0, toolUses: 0, dateWrote: false, errLines: [],
  writtenLogs: new Set(), // paths of Write/Edit tool calls only: the sole proof this session wrote that log (parallel sessions share the dir)
  used: new Map(), bashLogs: new Set(), userLines: [], denied: [], bankWrites: new Set(), modified: [], readSet: new Set(),
});

const useItem = (S, item, how) => { if (item) (S.used.get(item) ?? S.used.set(item, new Set()).get(item)).add(how); };

function noteTime(S, t) {
  if (t < S.start) S.start = t;
  if (t > 0) { if (S.firstT === null || t < S.firstT) S.firstT = t; if (S.lastT === null || t > S.lastT) S.lastT = t; } // epoch 0 / invalid timestamps (opencode without time) are ignored
}

function noteUserText(S, o, x) {
  const tx = String(x.text);
  if (!o._noise) S.user = true;
  if (tx.startsWith('[Request interrupted')) { S.afterIntr = 2; return; }
  if (o.isMeta) return;
  const txt = !tx.trimStart().startsWith('<') && tx.trim() ? tx : '';
  if (!txt) return;
  S.turns++;
  if (S.turns === 1) S.userLines.push(`- L${o._l}: ${snip(txt, 160)}`);
  else if (S.afterIntr > 0) S.userLines.push(`- L${o._l} after interrupt: ${snip(txt, 160)}`);
  else S.userLines.push(`- L${o._l} mid: ${snip(txt, 160)}`); // mid-session turn: a decision there dies with the stub otherwise
  if (S.afterIntr > 0) S.afterIntr--;
}

function noteBash(S, M, o, command) {
  S.inputs.push(command);
  for (const p of catPaths(command, M.root)) useItem(S, bankItemOf(p), 'read');
  for (const p of gitAddPaths(command, o.cwd)) S.modified.push(o._sub ? { path: p, t: null, L: null, sub: true } : { path: p, t: S.turns, L: o._l, sub: false });
  for (const r of M.bashPaths(command)) { S.bankWrites.add(r); if (M.isLogRel(r)) { S.wrote = true; if (r.includes('$(')) S.dateWrote = true; else S.bashLogs.add(join(BANK, r)); } }
  for (const m of command.matchAll(/\bbank(?:\.mjs)?\s+backlog\s+(add(?:\s+(?:fix|feat|discuss|spec|chore))?|drop|done|release|claim)\s+(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/g)) S.bankWrites.add(`backlog ${m[1]} ${snip(m[2] ?? m[3] ?? m[4], 60)}`);
}

function noteToolUse(S, M, o, x) {
  const i = x.input || {}; S.toolUses++; S.tools[x.id] = x.name; S.tin[x.id] = i;
  if (/^(Write|Edit)$/.test(x.name) && typeof i.file_path === 'string') {
    if (M.logRe.test(i.file_path)) { S.wrote = true; S.writtenLogs.add(i.file_path); }
    if (i.file_path.startsWith(BANK + '/')) S.bankWrites.add(i.file_path.slice(BANK.length + 1));
  }
  if (/^(Write|Edit)$/.test(x.name) && typeof i.file_path === 'string') S.modified.push(o._sub ? { path: i.file_path, t: null, L: null, sub: true } : { path: i.file_path, t: S.turns, L: o._l, sub: false });
  if (x.name === 'Read' && typeof i.file_path === 'string') { S.readSet.add(i.file_path); useItem(S, bankItemOf(i.file_path), 'read'); }
  if (x.name === 'Skill') useItem(S, learnedSkillItem(i.skill ?? i.name), 'skill');
  if (x.name === 'Write' && typeof i.content === 'string') S.inputs.push(i.content);
  if (/^(?:Agent|Task)$/.test(x.name) && typeof i.prompt === 'string') S.inputs.push(i.prompt); // a subagent told the log content: the heading fallback can match what it was told to write
  if (x.name === 'Bash' && typeof i.command === 'string') noteBash(S, M, o, i.command);
}

// A tool error: an outage, a denial, an abort and a plain `Exit code 1` are not errors; the first 3 distinct lines of the rest are kept.
function noteToolError(S, x) {
  const raw = typeof x.content === 'string' ? x.content : (Array.isArray(x.content) ? x.content.map(b => b?.text || '').join('\n') : JSON.stringify(x.content || ''));
  if (/temporarily unavailable, so auto mode cannot determine the safety of/.test(raw)) return;
  if (/denied by .*classifier|permission\.rejected|tool use was rejected|hook (?:error|block)|\bdenied\b.*safety check/i.test(raw)) {
    const i = S.tin[x.tool_use_id] || {}, what = i.command ?? i.file_path;
    if (what && S.denied.length < 10) S.denied.push(`- ${S.tools[x.tool_use_id]}: ${snip(what, 100)}`);
    return;
  }
  if (raw === 'aborted') { S.afterIntr = 2; return; }
  if (S.tools[x.tool_use_id] === 'Bash' && /^Exit code 1\b/.test(raw)) return;
  S.errCount++;
  const ls = raw.split('\n').map(s => s.trim()).filter(Boolean);
  const line = redact(one(/^Exit code \d+/.test(ls[0]) && ls[1] ? `${ls[0]} | ${ls[1]}` : (ls[0] || raw))).slice(0, 160);
  if (line && !S.errLines.includes(line) && S.errLines.length < 3) S.errLines.push(line);
}

function noteToolResult(S, o, x) {
  if (S.tools[x.tool_use_id] === 'Bash' && SEARCH_RE.test(S.tin[x.tool_use_id]?.command ?? '')) {
    for (const l of textOf(x.content).split('\n')) if (l.includes('\t')) useItem(S, itemOfRel(l.split('\t')[0]), 'search');
  }
  if (!o._sub && x.is_error) noteToolError(S, x);
}

// wrote a log = Write/Edit on a file in this log dir, a Bash redirect (`>`/tee) to one, or a log in it changed since the session started whose heading line is in
// this session's Write content or Bash command (heredoc with `$B/log/$(date)` etc.); inputs only, so reading another log is not a write.
// Returns the logs matched by heading (suppresses the stub only; never closes: heading match is not proof).
function matchHeadLogs(S, dir) {
  const headLogs = new Set();
  if (!((!S.wrote || S.dateWrote) && S.inputs.length)) return headLogs;
  for (const f of mds(dir).filter(f => !isStub(f))) {
    try { if (statSync(join(dir, f)).mtimeMs < (S.start === Infinity ? 0 : S.start)) continue; } catch { continue; }
    // heading = first non-empty line past YAML frontmatter: a `---` block heads half the bank's logs and is 3 chars < 8
    const ls = load2(join(dir, f)).split('\n');
    let li = ls.findIndex(s => s.trim());
    if (li >= 0 && ls[li].trim() === '---') { const close = ls.findIndex((s, j) => j > li && s.trim() === '---'); li = close >= 0 ? ls.findIndex((s, j) => j > close && s.trim()) : -1; }
    const head = li >= 0 ? ls[li].trim() : '';
    if (head && head.length >= 8 && S.inputs.some(s => s.includes(head))) { S.wrote = true; headLogs.add(join(dir, f)); break; }
  }
  return headLogs;
}

// Reads the session records once: what it wrote (logs, bank files), user text, denials, tool errors. Pure: no bank writes; cwd-independent.
function scanSession(read, proj, dir) {
  const M = writeMatchers(proj, dir), S = newScan();
  for (const o of read.records ?? []) {
    const c = o.message?.content;
    noteTime(S, Date.parse(o.timestamp));
    for (const x of typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []) {
      if (!o._sub && o.type === 'user' && x.type === 'text') noteUserText(S, o, x);
      if (x.type === 'tool_use') noteToolUse(S, M, o, x);
      if (x.type === 'tool_result') noteToolResult(S, o, x);
    }
  }
  for (const r of ruleItems('global').concat(ruleItems(proj))) useItem(S, r, 'injected');
  const headLogs = matchHeadLogs(S, dir);
  // Bound (audit 2026-10-22 §5.5): user lines capped (turn 1 + the latest); secrets redacted by snip().
  const userLines = S.userLines;
  if (userLines.length > USER_MAX) { const k = userLines.length - USER_MAX; userLines.splice(1, k, `- (+${k} omitted)`); }
  return { wrote: S.wrote, user: S.user, errCount: S.errCount, errLines: S.errLines, writtenLogs: S.writtenLogs, stampLogs: S.bashLogs, headLogs, turns: S.turns, toolUses: S.toolUses, userLines, denied: S.denied, bankWrites: [...S.bankWrites], filesText: renderFiles(S.modified, [...S.readSet], snip), itemsText: renderItems(S.used), firstTs: S.firstT === null ? null : new Date(S.firstT).toISOString(), lastTs: S.lastT === null ? null : new Date(S.lastT).toISOString() };
}

// Writes (or rewrites) the stub for one session; true when written.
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
  const isSessionEnd = END_EVENTS.has(h.hook_event_name);
  const iso = new Date().toISOString(), endIso = S.lastTs || iso, cwd = one(cwdDir); // closed: = last record timestamp, never now
  // Every run stamps session:/cwd: on the logs this session wrote (opencode has no end event, its turn end is the only run); only an end event closes.
  // An unchanged file is not rewritten: its mtime feeds freshness.
  // A heading match is not proof of authorship: it stamps only at the end event (as before), never at a turn end.
  const stamp = [...S.writtenLogs, ...S.stampLogs, ...(isSessionEnd ? S.headLogs : [])];
  for (const f of stamp) {
    try {
      if (!existsSync(f)) continue;
      if (isSessionEnd && S.writtenLogs.has(f)) { closeLogFile(f, endIso, { session: sid, cwd }); continue; }
      const t = readFileSync(f, 'utf8'), next = setFm(t, { session: sid, cwd });
      if (next === t) continue;
      const st = statSync(f);
      writeFileSync(f, next);
      if (/^closed:/m.test(t.split('\n---')[0])) utimesSync(f, st.atime, st.mtime); // a closed log keeps its mtime: closed means mtime <= closed+5s
    } catch {}
  }
  // Signals (SessionEnd, or every turn end when the source signals every run and its read succeeded): tool error text the agent rarely logs itself; ADR 0033, 0035.
  const sig = (isSessionEnd || (read.signalEveryRun && read.records !== null)) && errCount >= ERROR_AT ? `\nsignals:\n- tool errors: ${errCount}\n${errLines.map(l => `  - ${l}\n`).join('')}` : '';
  const name = stub || stubName(S.firstTs ? new Date(S.firstTs) : new Date(), id);
  mkdirSync(dir, { recursive: true });
  const tr = one(read.pointer);
  const br = one((isDir(h.cwd) ? branch(cwdDir) : read.gitBranch) || '?');
  const stubContent = stubText({ event: one(h.hook_event_name || 'hook'), wrote, sid, transcript: tr, cwd: one(h.cwd), branch: br, backlog: backlogLine(claimedItem(proj, br)), body: stubBody(S), sig });
  const prev = stub ? parse(readFileSync(join(dir, stub), 'utf8')) : null;
  // closed: an end event stamps the last record ts; a non-end run keeps the previous one only while the transcript has no newer record (a resumed session reopens).
  const prevClosed = prev?.fm?.closed, lastMs = Date.parse(S.lastTs);
  const keepClosed = prevClosed && (!(lastMs > 0) || lastMs <= Date.parse(prevClosed)) ? prevClosed : '';
  const closed = isSessionEnd ? setClosedFrontmatter(stubContent, endIso) : keepClosed ? setClosedFrontmatter(stubContent, keepClosed) : stubContent;
  const withStart = S.firstTs ? setFm(closed, { started: S.firstTs }) : closed; // started: after closed: so closed: stays the first key
  // temp file + rename: SessionEnd, PreCompact and a sweep may write the same stub; a reader never sees half a file. The dot-name is not a `.md` file, so a leftover is never listed.
  const tmp = join(dir, `.${name}.${process.pid}.tmp`);
  writeFileSync(tmp, withStart); renameSync(tmp, join(dir, name));
  return true;
}
