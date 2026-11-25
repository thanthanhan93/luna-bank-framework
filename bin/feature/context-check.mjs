// Context-size check run as a hook (UserPromptSubmit, Stop, PreCompact). Used by: bin/cmd/context-check.mjs (registry command `context-check`, hooks/hooks.json).
import { rmSync, existsSync, writeFileSync, openSync, fstatSync, readSync, closeSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { say } from '../infra/hook.mjs';
import { isStub } from '../entity/stub.mjs';
import { orcaTerminalHandle, readRoleEntry } from '../entity/role-map.mjs';
import { cfg } from '../infra/config.mjs';
const CTX_TAIL = 1 << 20;
const TURN_EVENTS = new Set(['UserPromptSubmit', 'opencode']); // one call per user turn on each CLI (Claude hook, opencode turn end)
const COMPACT_NOTE = 'Leave out of the summary any context size or token count and any advice to run /handoff or /clear taken from a "Context <N>k tokens" warning: it measured the context before this compaction.\n';
// Warn at context.warn_tokens; on Stop, only warn inside /goal loop.
// Every context.turn_nudge_turns user turns: if the bank has no work log newer than the counter's birth (session start), nudge.
function turnNudge(h, san, out) {
  const f = join(tmpdir(), `bank-turns-${san}`);
  let n = 0, born = Date.now();
  const prev = existsSync(f) ? readFileSync(f, 'utf8').trim().split(/\s+/) : [];
  if (prev.length === 2 && /^\d+$/.test(prev[0]) && /^\d+$/.test(prev[1])) { n = +prev[0]; born = +prev[1]; }
  writeFileSync(f, `${n + 1} ${born}`); // birth kept in content: birthtimeMs is unreliable on some filesystems
  const every = cfg('context.turn_nudge_turns');
  if ((n + 1) % every !== 0) return;
  const proj = project(h.cwd);
  if (!proj) return;
  const d = join(BANK, 'work', proj, 'log');
  let ents; try { ents = readdirSync(d); } catch { ents = []; }
  const logged = ents.filter(x => !isStub(x)).some(x => { try { return statSync(join(d, x)).mtimeMs > born; } catch { return false; } });
  if (!logged) out.push(`bank: ${every} user turns this session, no bank log written yet. If a decision was settled or a piece of work finished, write the log now and update the claimed backlog item's Todo (protocol ## Write).`);
}
// One invocation prints at most one envelope: the nudge and the token warning are joined in one additionalContext.
function contextCheck(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  const out = [];
  try { collect(h, out); } finally { if (out.length) say(h.hook_event_name, out.join('\n')); }
}
function collect(h, out) {
  const san = String(h.session_id || '').replace(/\W/g, '');
  const stop = h.hook_event_name === 'Stop', mark = join(tmpdir(), `bank-ctx-guard-${san}`);
  // PreCompact stamps the compact start: an assistant message older than the stamp is pre-compact usage, stale until the boundary or a newer message lands.
  const stamp = join(tmpdir(), `bank-ctx-compact-${san}`);
  // PreCompact stdout (exit 0) is the summary instruction (Claude Code hooks doc, "PreCompact output"): the warning below sizes the pre-compact context, stale after it.
  if (h.hook_event_name === 'PreCompact') { if (h.session_id) { rmSync(mark, { force: true }); writeFileSync(stamp, String(Date.now())); } process.stdout.write(COMPACT_NOTE); return; }
  if (readRoleEntry(orcaTerminalHandle(), BANK)?.mode === 'worker') return;
  if (TURN_EVENTS.has(h.hook_event_name) && san) turnNudge(h, san, out);
  const hasTok = typeof h.tokens === 'number';
  if ((!hasTok && (!h.transcript_path || !h.session_id)) || (stop && (!h.stop_hook_active || !h.session_id || existsSync(mark)))) return;
  const warn = t => {
    if (t < cfg('context.warn_tokens')) return;
    if (stop) writeFileSync(mark, '');
    const k = Math.round(t / 1000);
    const msg = (h.hook_event_name === 'opencode' ? 'context-check: ' : '') + `Context ${k}k tokens. Write bank log, then ask user to run /handoff and /clear.`;
    out.push(msg);
  };
  if (hasTok) return warn(h.tokens);
  if (!existsSync(h.transcript_path)) return; // Claude Code writes the transcript after turn 1's UserPromptSubmit: no usage to read yet
  const fd = openSync(h.transcript_path, 'r'), size = fstatSync(fd).size, n = Math.min(size, CTX_TAIL), buf = Buffer.alloc(n);
  try { readSync(fd, buf, 0, n, size - n); } finally { closeSync(fd); }
  let cutoff = 0; try { cutoff = Number(readFileSync(stamp, 'utf8')) || 0; } catch {}
  for (const l of buf.toString('utf8').split('\n').reverse()) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o?.subtype === 'compact_boundary') return warn(o.compactMetadata?.postTokens || 0);
    const u = o.type === 'assistant' && !o.isSidechain && o.message?.usage;
    const t = u ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) : 0;
    if (!t) continue; // zero usage: synthetic message (interrupt, error), not a real request
    if (Date.parse(o.timestamp) < cutoff) return; // sent before the last compact began: its count is gone after compaction
    return warn(t);
  }
}

export { contextCheck };
