import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, rmSync, statSync, realpathSync, openSync, closeSync } from 'node:fs';
import { join, basename, dirname, resolve, sep } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { BANK, project, mds, isDir, load2, clip } from './paths.mjs';
import { parse, setFm } from './frontmatter.mjs';
import { branch } from './backlog.mjs';
import { isStub, extractSignals, closeLogFile, setClosedFrontmatter } from './logs.mjs';

const REPEAT_AT = 3, INTERRUPT_AT = 3, WAIT_AT = 120, ERROR_AT = 3; // log-stub signal thresholds (counts; wait in seconds)
const USER_MAX = 8, ASSISTANT_MAX = 10; // stub bounds: user lines kept, assistant excerpt lines

// ponytail: known token shapes + `key: <long value>`; misses free-form secrets. Upgrade: gitleaks in a pre-push hook.
export const SECRETS = [
  ['aws key', /\bAKIA[0-9A-Z]{16}\b/], ['github token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{20,})/],
  ['api key sk-', /\bsk-[A-Za-z0-9_-]{20,}/], ['slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ['jwt', /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
  ['gcp api key', /\bAIza[\w-]{35}/], ['stripe key', /\b[sr]k_live_[A-Za-z0-9]{20,}/], ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['url credentials', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:\/@<>${}]*:[^\s@\/<>${}]{3,}@/i], ['bearer token', /\bBearer\s+[A-Za-z0-9._~+\/=-]{20,}/],
  // value must look literal: not $VAR, ${..}, process.env, <placeholder>
  ['assignment', /\b(api[_-]?key|secret|password|passwd|token)\b["']?\s*[:=]\s*["']?(?![$<{]|process\.env)[^\s"'<>]{12,}/i],
];

// SessionEnd / PreCompact hook (Claude Code JSON on stdin): when the session wrote no log, leave a pointer to its transcript plus what the curator needs to triage
// (user text, denied commands, bank writes, a bounded final-assistant-message excerpt). No LLM, never fails. A stub from PreCompact is removed if a log appears later, unless SessionEnd signals keep it.
export function logStub(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!isDir(BANK)) return; // never create a bank at a mistyped path
  if (h.cwd && isDir(h.cwd)) process.chdir(h.cwd);
  const proj = project();
  if (!proj) return;
  // Test/eval sessions run in temp dirs: no stub, unless the bank is a temp one too (tests; K4 exception).
  try { const c = realpathSync(process.cwd()), b = realpathSync(BANK), under = (p, ts) => ts.some(t => p === t || p.startsWith(t + sep)), ts = [realpathSync(tmpdir()), realpathSync('/tmp')]; if (under(c, ts) && !under(b, ts)) return; } catch {}
  stubRun(h, proj);
}

export const secretIn = text => { for (const l of text.split('\n')) for (const [name, re] of SECRETS) if (re.test(l)) return name; }; // first pattern name hit, never the match
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), one = v => String(v).replace(/[\x00-\x1f]/g, ' ');
const redact = t => SECRETS.reduce((x, [, re]) => x.replace(new RegExp(re.source, re.flags.replace('g', '') + 'g'), '[redacted]'), t);
const snip = (t, n) => clip(redact(one(t)), n); // clip() collapses whitespace

// Reads the session records once: what it wrote (logs, bank files), user text, denials, mechanical friction. Pure: no bank writes; cwd-independent.
function scanSession(h, proj, dir) {
  const sid = String(h.session_id || '');
  const logPath = `${esc(dir + '/')}(?!\\d{4}-\\d\\d-\\d\\d-\\d{4}-stub-)[^\\s'"]*\\.md`;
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
  const logRel = `work/${proj}/log/`, isLogRel = r => r.startsWith(logRel) && r.endsWith('.md') && !/^\d{4}-\d\d-\d\d-\d{4}-stub-/.test(r.slice(logRel.length));
  const logRe = new RegExp(`^${logPath}$`);
  const oc = !h.transcript_path && sid.startsWith('ses_') ? opencodeRecords(sid) : null, inputs = [];
  const jsonl = f => load2(f).split('\n').flatMap((l, i) => { try { return [{ ...JSON.parse(l), _l: i + 1 }]; } catch { return []; } });
  const records = oc ? oc.map((o, i) => ({ ...o, _l: i + 1 })) : (h.transcript_path ? jsonl(h.transcript_path) : []);
  // Claude Code keeps subagent (Agent/Task) transcripts beside the main one at <stem>/subagents/agent-*.jsonl: their Write/Bash calls are this
  // session's writes (a subagent-written log must not become a false "left no log" stub); their prompts are not user turns, their noise not signals.
  const subDir = h.transcript_path ? join(dirname(h.transcript_path), basename(h.transcript_path).replace(/\.jsonl$/, ''), 'subagents') : '';
  const subs = subDir && existsSync(subDir) ? readdirSync(subDir).filter(f => f.endsWith('.jsonl')).sort().flatMap(f => jsonl(join(subDir, f)).map(o => ({ ...o, _sub: true }))) : [];
  const runs = {}, ts = {}, tools = {}, tin = {}; let wrote = false, user = false, start = Infinity, deny = 0, intr = 0, wait = 0, outage = 0, errCount = 0, turns = 0, afterIntr = 0, toolUses = 0, dateWrote = false, lastAsst = null, lastAsstL = 0; const errLines = [];
  const writtenLogs = new Set(); // paths of Write/Edit tool calls only: the sole proof this session wrote that log (parallel sessions share the dir)
  const bashLogs = new Set(), userLines = [], denied = [], bankWrites = new Set();
  for (const o of records.concat(subs)) {
    const c = o.message?.content, t = Date.parse(o.timestamp);
    if (t < start) start = t;
    for (const x of typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []) {
      if (!o._sub && o.type === 'user' && x.type === 'text') {
        user = true; const tx = String(x.text), isIntr = tx.startsWith('[Request interrupted');
        if (isIntr) { intr++; afterIntr = 2; }
        else if (!o.isMeta) {
          const cm = tx.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/), ca = tx.match(/<command-args>([\s\S]*?)<\/command-args>/);
          const cmdTxt = cm ? `${cm[1]} ${ca ? ca[1].trim() : ''}`.trim() : '';
          const control = /^\/(clear|compact|resume|fork|exit|model|config|cost|status|help)\b|^\/goal\s+clear$/.test(cmdTxt); // session control: no task content
          const txt = cm ? (control ? '' : cmdTxt) : (!tx.trimStart().startsWith('<') && tx.trim() ? tx : '');
          if (txt) {
            turns++;
            if (turns === 1) userLines.push(`- L${o._l}: ${snip(txt, 160)}`);
            else if (afterIntr > 0) userLines.push(`- L${o._l} after interrupt: ${snip(txt, 160)}`);
            else userLines.push(`- L${o._l} mid: ${snip(txt, 160)}`); // mid-session turn: a decision there dies with the stub otherwise
            if (afterIntr > 0) afterIntr--;
          }
        }
      }
      if (o.type === 'assistant' && !o.isSidechain && x.type === 'text' && String(x.text).trim()) { lastAsst = String(x.text); lastAsstL = o._l; } // final-message excerpt: last assistant text wins
      if (x.type === 'tool_use') {
        const i = x.input || {}; toolUses++; tools[x.id] = x.name; tin[x.id] = i; if (x.name === 'Bash') ts[x.id] = t; // Bash only: a long subagent call is not friction
        if (/^(Write|Edit)$/.test(x.name) && typeof i.file_path === 'string') {
          if (logRe.test(i.file_path)) { wrote = true; writtenLogs.add(i.file_path); }
          if (i.file_path.startsWith(BANK + '/')) bankWrites.add(i.file_path.slice(BANK.length + 1));
        }
        if (x.name === 'Write' && typeof i.content === 'string') inputs.push(i.content);
        if (/^(?:Agent|Task)$/.test(x.name) && typeof i.prompt === 'string') inputs.push(i.prompt); // a subagent told the log content: the heading fallback can match what it was told to write
        if (x.name === 'Bash' && typeof i.command === 'string') {
          if (!o._sub) runs[i.command] = (runs[i.command] || 0) + 1; inputs.push(i.command);
          for (const r of bashPaths(i.command)) { bankWrites.add(r); if (isLogRel(r)) { wrote = true; if (r.includes('$(')) dateWrote = true; else bashLogs.add(join(BANK, r)); } }
          for (const m of i.command.matchAll(/\bbank(?:\.mjs)?\s+backlog\s+(add|drop|done|release|claim)\s+(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/g)) bankWrites.add(`backlog ${m[1]} ${snip(m[2] ?? m[3] ?? m[4], 60)}`);
        }
      }
      if (!o._sub && x.type === 'tool_result') {
        if (x.tool_use_id in ts) wait = Math.max(wait, Math.round((t - ts[x.tool_use_id]) / 1000) || 0);
        if (x.is_error) {
          const raw = typeof x.content === 'string' ? x.content : (Array.isArray(x.content) ? x.content.map(b => b?.text || '').join('\n') : JSON.stringify(x.content || ''));
          if (/temporarily unavailable, so auto mode cannot determine the safety of/.test(raw)) outage++;
          else if (/denied by .*classifier|permission\.rejected|tool use was rejected|hook (?:error|block)|\bdenied\b.*safety check/i.test(raw)) {
            deny++; const i = tin[x.tool_use_id] || {}, what = i.command ?? i.file_path;
            if (what && denied.length < 10) denied.push(`- ${tools[x.tool_use_id]}: ${snip(what, 100)}`);
          }
          else if (raw === 'aborted') { intr++; afterIntr = 2; }
          else if (tools[x.tool_use_id] === 'Bash' && /^Exit code 1\b/.test(raw)) { /* skip */ }
          else {
            errCount++;
            const ls = raw.split('\n').map(s => s.trim()).filter(Boolean);
            const line = redact(one(/^Exit code \d+/.test(ls[0]) && ls[1] ? `${ls[0]} | ${ls[1]}` : (ls[0] || raw))).slice(0, 100);
            if (line && !errLines.includes(line) && errLines.length < 3) errLines.push(line);
          }
        }
      }
    }
  }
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
  return { oc, records, runs, wrote, user, intr, deny, wait, outage, errCount, errLines, writtenLogs, stampLogs: new Set([...bashLogs, ...headLogs]), turns, toolUses, userLines, denied, bankWrites: [...bankWrites], asstLines };
}

// Writes/updates/removes the stub for one session.
function stubRun(h, proj) {
  const sid = String(h.session_id || '');
  if (!/^[\w-]{8,}$/.test(sid)) return;
  const dir = join(BANK, 'work', proj, 'log'), id = sid.startsWith('ses_') ? sid.slice(-8) : sid.slice(0, 8), stub = mds(dir).find(f => f.endsWith(`-stub-${id}.md`));
  const S = scanSession(h, proj, dir), { oc, wrote, runs, intr, wait, outage, deny, errCount, errLines } = S;
  // Session with no user text (missing transcript, empty, /clear right away): nothing to curate, no stub. Failed opencode export: pointer stub as before.
  if (!(h.transcript_path || oc) ? !sid.startsWith('ses_') : !S.user) return;
  const isSessionEnd = h.hook_event_name === 'SessionEnd';
  const iso = new Date().toISOString(), cwd = one(process.cwd());
  if (isSessionEnd) {
    for (const f of S.writtenLogs) { try { if (existsSync(f)) closeLogFile(f, iso, { session: sid, cwd }); } catch {} }
    for (const f of S.stampLogs) { try { if (existsSync(f)) writeFileSync(f, setFm(readFileSync(f, 'utf8'), { session: sid, cwd })); } catch {} } // stamped, not closed
  }
  if (isSessionEnd && !wrote && stub) {
    try { closeLogFile(join(dir, stub), iso); } catch {}
  }
  // Signals (SessionEnd, or every opencode turn end: it has no session end): mechanical friction the agent rarely logs itself; ADR 0033.
  const reps = Object.entries(runs).filter(([, n]) => n >= REPEAT_AT).sort((a, b) => b[1] - a[1]);
  const sig = (isSessionEnd || oc) && (reps.length || intr >= INTERRUPT_AT || wait >= WAIT_AT || outage + deny + errCount >= ERROR_AT)
    ? `\nsignals:\n${reps.slice(0, 5).map(([c, n]) => `- repeated ${n}x: \`${one(c).slice(0, 100)}\`\n`).join('')}- classifier outage: ${outage}\n- denials: ${deny}\n- tool errors: ${errCount}\n${errLines.map(l => `  - ${l}\n`).join('')}- interrupts: ${intr}\n- longest tool wait: ${wait}s\n` : '';
  if (!sig) { if (wrote && stub) rmSync(join(dir, stub), { force: true }); if (wrote || stub) return; }
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = stub || `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}-stub-${id}.md`;
  mkdirSync(dir, { recursive: true });
  const tr = h.transcript_path ? one(h.transcript_path) : (sid.startsWith('ses_') ? `opencode session export ${sid}` : '?');
  const sec = (n, l) => l.length ? `${n}:\n${l.join('\n')}\n` : '';
  const body = `user turns: ${S.turns}\ntool uses: ${S.toolUses}\n${sec('user', S.userLines)}${sec('denied', S.denied)}${sec('bank writes', S.bankWrites.map(w => `- ${w}`))}${sec('assistant final', S.asstLines)}`;
  const cur = wrote ? 'Curator: the log covers this session; read only the signals. /curate marks this stub `curated:`; nothing deletes it.' : 'Curator: triage from user/assistant/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.';
  const stubContent = `# Log stub (${one(h.hook_event_name || 'hook')}): ${wrote ? 'session wrote a log; transcript for signals only' : 'session left no log'}\n\nsession: ${sid}\ntranscript: ${tr}\ncwd: ${cwd}\nbranch: ${one(branch() || '?')}\n${body}${sig}\n${cur}\n`;
  const prevText = stub ? readFileSync(join(dir, stub), 'utf8') : '', cnt = t => `${t.match(/^user turns:.*$/m)?.[0]}|${t.match(/^tool uses:.*$/m)?.[0]}`, prevCurated = stub && extractSignals(prevText) === extractSignals(stubContent) && cnt(prevText) === cnt(stubContent) ? parse(prevText).fm?.curated : ''; // keep the curate marker only while signals and turn/tool counts are unchanged
  const out = isSessionEnd ? setClosedFrontmatter(stubContent, iso) : stubContent;
  writeFileSync(join(dir, name), prevCurated ? setFm(out, { curated: prevCurated }) : out);
}

// opencode export → Claude JSONL records for logStub (shell→Bash; write/edit/apply_patch→Write/Edit, path resolved from cwd; permission.rejected→denial, aborted→interrupt).
// Export goes to a file: piped, it is cut at ~300-450KB. null when opencode is missing or the export fails.
// ponytail: whole export in memory; stream it if one session nears ~100MB.
function opencodeRecords(sid) {
  const tmp = join(tmpdir(), `bank-export-${process.pid}-${sid}.json`), out = [];
  let j; try {
    const fd = openSync(tmp, 'w');
    try { execFileSync('opencode', ['session', 'export', sid], { stdio: ['ignore', fd, 'ignore'], timeout: 10000 }); } finally { closeSync(fd); }
    j = JSON.parse(readFileSync(tmp, 'utf8'));
  } catch { return null; } finally { rmSync(tmp, { force: true }); }
  const rec = (type, t, x) => out.push({ type, timestamp: new Date(t || 0).toJSON(), message: { content: [x] } });
  for (const m of Array.isArray(j?.messages) ? j.messages : []) {
    if (m.type === 'user' && m.text) rec('user', m.time?.created, { type: 'text', text: String(m.text) });
    if (m.type === 'assistant' && m.text) rec('assistant', m.time?.created, { type: 'text', text: String(m.text) }); // final-message excerpt (absent in exports that carry text only on user messages)
    for (const c of Array.isArray(m.content) ? m.content : []) {
      if (c?.type !== 'tool') continue;
      const i = c.state?.input || {}, n = String(c.name).toLowerCase(), use = (name, input) => rec('assistant', c.time?.created, { type: 'tool_use', id: c.id, name, input });
      if (n === 'shell' || n === 'bash') use('Bash', { command: i.command });
      else if (n === 'write' || n === 'edit') use(n === 'write' ? 'Write' : 'Edit', { file_path: resolve(String(i.path || i.filePath || '')), content: i.content });
      else if (n === 'apply_patch' || n === 'patch') for (const [, f] of String(i.patchText || '').matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) use('Write', { file_path: resolve(f.trim()), content: i.patchText });
      const err = c.state?.error, errText = typeof err === 'string' ? err : (/^(permission\.rejected|aborted)$/.test(err?.type) ? err.type : (err?.message || err?.type || c.state?.output || ''));
      rec('assistant', c.time?.completed, { type: 'tool_result', tool_use_id: c.id, is_error: c.state?.status === 'error', content: errText });
    }
  }
  return out;
}
