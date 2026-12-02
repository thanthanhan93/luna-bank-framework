// Questions hook (Claude Stop, opencode turn end): parses dispatcher reply questions into bank items. Used by: bin/cmd/questions-hook.mjs.
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { cacheRoot } from '../entity/cache.mjs';
import { orcaTerminalHandle } from '../entity/role-map.mjs';
import { parseBlock, syncQuestions } from '../entity/question.mjs';
import { read as readOpencode } from '../source/opencode.mjs';

const TAIL_BYTES = 1 << 20;

/** @param {any} record */
function extractAssistantText(record) {
  if (!record || record.type !== 'assistant' || record.isSidechain) return '';
  const c = record.message?.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
}

/** @param {string} path */
function lastAssistantFromTranscript(path) {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    if (!size) return '';
    const n = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(n);
    readSync(fd, buf, 0, n, size - n);
    for (const l of buf.toString('utf8').split('\n').reverse()) {
      if (!l.trim()) continue;
      let o;
      try { o = JSON.parse(l); } catch { continue; }
      const text = extractAssistantText(o);
      if (text) return text;
    }
    return '';
  } finally {
    closeSync(fd);
  }
}

/** @param {Record<string, any>} h */
function resolveLastReply(h) {
  if (typeof h.last_assistant_message === 'string' && h.last_assistant_message) return h.last_assistant_message;
  if (typeof h.transcript_path === 'string' && h.transcript_path && existsSync(h.transcript_path)) {
    return lastAssistantFromTranscript(h.transcript_path);
  }
  const sid = typeof h.session_id === 'string' ? h.session_id : '';
  if (sid.startsWith('ses_') && !h.transcript_path) {
    const { records } = readOpencode(h, sid);
    if (Array.isArray(records)) {
      for (let i = records.length - 1; i >= 0; i--) {
        const text = extractAssistantText(records[i]);
        if (text) return text;
      }
    }
  }
  return '';
}

/** @param {string} rawStdin */
export function questionsHook(rawStdin) {
  try {
    if (!String(rawStdin || '').trim()) return;
    const h = JSON.parse(rawStdin);
    if (!h || typeof h !== 'object' || Array.isArray(h)) return;
    const handle = orcaTerminalHandle();
    if (!handle) return;
    const cwd = typeof h.cwd === 'string' ? h.cwd : '';
    const proj = cwd ? project(cwd) : '';
    if (!proj) return;
    const roleFile = join(cacheRoot(BANK), 'roles', proj, 'dispatcher');
    if (!existsSync(roleFile)) return;
    const firstLine = readFileSync(roleFile, 'utf8').split(/\r?\n/)[0].trim();
    if (firstLine !== handle) return;
    const reply = resolveLastReply(h);
    if (!reply) return;
    const parsed = parseBlock(reply);
    if (!parsed.length) return;
    syncQuestions(proj, parsed, { bank: BANK });
  } catch (e) {
    console.error(`bank: questions-hook: ${e instanceof Error ? e.message : String(e)}`);
  }
}
