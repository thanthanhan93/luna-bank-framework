// opencode session source for the log stub: ses_ ids, 'opencode session export', export -> normalized records. Used by: bin/feature/log-stub.mjs
import { readFileSync, rmSync, openSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { envMs } from '../infra/env.mjs';

// opencode export → Claude JSONL records for logStub (shell→Bash; read→Read, write/edit/apply_patch→Write/Edit, path resolved from cwd; permission.rejected→denial, aborted→interrupt).
// Export goes to a file: piped, it is cut at ~300-450KB. null when opencode is missing or the export fails.
// ponytail: whole export in memory; stream it if one session nears ~100MB.
function opencodeRecords(sid) {
  const tmp = join(tmpdir(), `bank-export-${process.pid}-${sid}.json`), out = [];
  let j; try {
    const fd = openSync(tmp, 'w');
    try { execFileSync('opencode', ['session', 'export', sid], { stdio: ['ignore', fd, 'ignore'], timeout: envMs('BANK_OPENCODE_TIMEOUT_MS', 10000) }); } finally { closeSync(fd); }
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
      else if (n === 'read') { if (i.path || i.filePath) use('Read', { file_path: resolve(String(i.path || i.filePath)) }); }
      else if (n === 'apply_patch' || n === 'patch') for (const [, f] of String(i.patchText || '').matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) use('Write', { file_path: resolve(f.trim()), content: i.patchText });
      const err = c.state?.error, errText = typeof err === 'string' ? err : (/^(permission\.rejected|aborted)$/.test(err?.type) ? err.type : (err?.message || err?.type || c.state?.output || ''));
      rec('assistant', c.time?.completed, { type: 'tool_result', tool_use_id: c.id, is_error: c.state?.status === 'error', content: errText });
    }
  }
  return out;
}

export function applies(h, sid) { return !h.transcript_path && String(sid).startsWith('ses_'); }

export function read(h, sid) {
  return { records: opencodeRecords(sid)?.map((o, i) => ({ ...o, _l: i + 1 })) ?? null, id8: sid.slice(-8), pointer: `opencode session export ${sid}`, signalEveryRun: true };
}
