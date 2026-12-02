// Question entity: the one owner of the Questions format, parsing dispatcher reply blocks and syncing open questions into backlog items and work/<project>/questions.md. Used by: bin/feature/questions-hook.mjs, bin/feature/serve.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { isDir, load } from '../infra/fs.mjs';
import { FM_RE } from '../infra/frontmatter.mjs';
import { clock, today } from '../infra/time.mjs';
import { bdir, mutateItem, resolveItemId, sectionBounds, writeAtomic } from './backlog.mjs';

const HEADER_RE = /^Cần anh quyết:?$/;
const NUMBERED_RE = /^(\d+)\.\s+(.*)$/;
const REF_RE = /^\[([^\]]+)\]\s*(.*)$/;
const INDENTED_RE = /^[ \t]+(\S.*)$/;
const REC_PREFIX = 'Đề xuất:';
const STORED_RE = /^- (\d{4}-\d\d-\d\d \d\d:\d\d) \| (.*?) \| Đề xuất:\s*(.*)$/;

/**
 * @typedef {{ ref: string, text: string, rec: string }} ParsedQuestion
 * @typedef {{ proj: string, item: string, key: string, title: string, at: string, text: string, rec: string }} ListedQuestion
 */

/** @param {string} s */
const sanitize = s => String(s || '').replace(/[\r\n]+/g, ' ').replace(/\|/g, ' / ').replace(/\s+/g, ' ').trim();

/** @param {string} s */
const normalize = s => sanitize(s).toLowerCase();

/** @param {string} text @returns {ParsedQuestion[]} */
export function parseBlock(text) {
  if (typeof text !== 'string' || !text) return [];
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(l => HEADER_RE.test(l.trim()));
  if (start < 0) return [];
  /** @type {ParsedQuestion[]} */
  const items = [];
  let inRec = false;
  for (let i = start + 1; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;
    const num = raw.match(NUMBERED_RE);
    if (num) {
      let ref = '';
      let body = num[2].trim();
      const rm = body.match(REF_RE);
      if (rm) {
        ref = rm[1].trim();
        body = rm[2].trim();
      }
      items.push({ ref, text: body, rec: '' });
      inRec = false;
      continue;
    }
    const ind = raw.match(INDENTED_RE);
    if (ind) {
      const cur = items.at(-1);
      if (!cur) break;
      const t = ind[1].trim();
      if (t.startsWith(REC_PREFIX)) {
        cur.rec = t.slice(REC_PREFIX.length).trim();
        inRec = true;
      } else if (inRec) {
        cur.rec = cur.rec ? `${cur.rec} ${t}` : t;
      } else {
        cur.text = cur.text ? `${cur.text} ${t}` : t;
      }
      continue;
    }
    break;
  }
  return items;
}

/** @param {string} proj @param {string} [bank] */
export const questionsPath = (proj, bank = BANK) => join(bank, 'work', proj, 'questions.md');

/** @param {string[]} lines */
function parseStoredLines(lines) {
  /** @type {{ at: string, text: string, rec: string }[]} */
  const out = [];
  for (const l of lines) {
    const m = l.trim().match(STORED_RE);
    if (m) out.push({ at: m[1], text: m[2].trim(), rec: m[3].trim() });
  }
  return out;
}

/** @param {string} content @param {string[]} lines */
function setQuestionsSection(content, lines) {
  const m = content.match(FM_RE);
  const head = m ? m[0] : '';
  const body = m ? content.slice(head.length) : content;
  const ls = body.split(/\r?\n/);
  const qb = sectionBounds(ls, 'Questions');
  if (!lines.length) {
    if (!qb) return content;
    ls.splice(qb.start, qb.end - qb.start);
    return `${head}${ls.join('\n').replace(/\n*$/, '\n')}`;
  }
  const block = ['## Questions', ...lines];
  if (qb) {
    const hasNext = qb.end < ls.length;
    ls.splice(qb.start, qb.end - qb.start, ...block, ...(hasNext ? [''] : []));
  } else {
    const cb = sectionBounds(ls, 'Comments');
    if (cb) {
      ls.splice(cb.start, 0, ...block, '');
    } else {
      while (ls.length && !ls.at(-1)?.trim()) ls.pop();
      ls.push(...block);
    }
  }
  return `${head}${ls.join('\n').replace(/\n*$/, '\n')}`;
}

/** @param {{ at: string, text: string, rec: string }} q */
const formatQuestionLine = q => `- ${q.at} | ${q.text} | ${REC_PREFIX} ${q.rec}`;

/** @param {string} proj @param {string} bank */
function openItemFiles(proj, bank) {
  const d = bdir(proj, bank);
  if (!existsSync(d)) return [];
  return readdirSync(d).sort().filter(f => f.endsWith('.md') && f !== 'README.md' && !isDir(join(d, f)));
}

/** @param {string} proj @param {ParsedQuestion[]} parsed @param {{ bank?: string, now?: number | Date }} [opts] */
export function syncQuestions(proj, parsed, { bank = BANK, now = Date.now() } = {}) {
  if (!proj || !Array.isArray(parsed) || parsed.length === 0) return { added: 0, updated: 0, removed: 0 };
  const d = now instanceof Date ? now : new Date(now);
  const nowAt = `${today(d)} ${clock(d)}`;
  /** @type {Map<string, string>} */
  const existingTimes = new Map();
  /** @type {Set<string>} */
  const itemsWithQuestions = new Set();

  for (const f of openItemFiles(proj, bank)) {
    const id = f.slice(0, -3);
    const parsedItem = load(join(bdir(proj, bank), f));
    const ls = (parsedItem?.body || '').split(/\r?\n/);
    const qb = sectionBounds(ls, 'Questions');
    if (!qb) continue;
    itemsWithQuestions.add(id);
    for (const q of parseStoredLines(ls.slice(qb.start + 1, qb.end))) {
      const k = normalize(q.text);
      if (!existingTimes.has(k)) existingTimes.set(k, q.at);
    }
  }

  const qFile = questionsPath(proj, bank);
  const hadQFile = existsSync(qFile);
  if (hadQFile) {
    for (const q of parseStoredLines(readFileSync(qFile, 'utf8').split(/\r?\n/))) {
      const k = normalize(q.text);
      if (!existingTimes.has(k)) existingTimes.set(k, q.at);
    }
  }

  /** @type {Map<string, string[]>} */
  const byItem = new Map();
  /** @type {string[]} */
  const unattached = [];
  let added = 0;
  let updated = 0;

  for (const q of parsed) {
    const text = sanitize(q.text);
    if (!text) continue;
    const rec = sanitize(q.rec);
    const prevAt = existingTimes.get(normalize(text));
    if (prevAt) updated++;
    else added++;
    const line = formatQuestionLine({ at: prevAt || nowAt, text, rec });
    const itemId = resolveItemId(proj, q.ref, bank);
    if (itemId) {
      const list = byItem.get(itemId) || [];
      list.push(line);
      byItem.set(itemId, list);
    } else {
      unattached.push(line);
    }
  }

  const targetIds = new Set([...itemsWithQuestions, ...byItem.keys()]);
  for (const id of targetIds) {
    const lines = byItem.get(id) || [];
    mutateItem(proj, id, content => ({ ok: true, content: setQuestionsSection(content, lines) }), { bank });
  }

  if (unattached.length) {
    writeAtomic(qFile, `# Questions\n\n${unattached.join('\n')}\n`);
  } else if (hadQFile) {
    writeAtomic(qFile, '# Questions\n');
  }

  return { added, updated, removed: Math.max(0, existingTimes.size - updated) };
}

/** @param {string} proj @param {{ bank?: string }} [opts] @returns {ListedQuestion[]} */
export function listQuestions(proj, { bank = BANK } = {}) {
  if (!proj) return [];
  /** @type {ListedQuestion[]} */
  const out = [];
  for (const f of openItemFiles(proj, bank)) {
    const id = f.slice(0, -3);
    const p = load(join(bdir(proj, bank), f));
    const body = p?.body || '';
    const ls = body.split(/\r?\n/);
    const qb = sectionBounds(ls, 'Questions');
    if (!qb) continue;
    const key = typeof p?.fm?.key === 'string' ? p.fm.key.trim() : '';
    const title = body.match(/^#\s+(.+)$/m)?.[1]?.trim() || id;
    for (const q of parseStoredLines(ls.slice(qb.start + 1, qb.end))) {
      out.push({ proj, item: id, key, title, at: q.at, text: q.text, rec: q.rec });
    }
  }
  const qFile = questionsPath(proj, bank);
  if (existsSync(qFile)) {
    for (const q of parseStoredLines(readFileSync(qFile, 'utf8').split(/\r?\n/))) {
      out.push({ proj, item: '', key: '', title: '', at: q.at, text: q.text, rec: q.rec });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
