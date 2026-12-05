// Bank UI backlog item markdown parser. Used by: bin/feature/ui/core/kanban.mjs, bin/feature/ui/views/kanban/drawer.mjs.

/** @typedef {{ main: string, short: string, hasMore: boolean, tests: string }} ParsedTodo */
/** @typedef {{ idx: number, date: string, time: string, author: string, role: string, text: string, isOrder: boolean, isEvent: boolean, isResult: boolean }} ParsedComment */
/** @typedef {{ done: boolean, text: string }} ItemTodo */
/** @typedef {{ fm: Record<string, string>, title: string, intent: string, parent: string, todos: ItemTodo[], notes: string[], comments: string[] }} ParsedItemMarkdown */

/**
 * @param {string} text
 * @returns {string}
 */
export function firstSentence(text) {
  if (!text) return '';
  const m = text.match(/^(.+?[.!?])(?:\s|$)/);
  if (m && m[1].length >= 24) return m[1];
  const semi = text.indexOf('; ');
  if (semi > 24 && semi < 140) return text.slice(0, semi);
  return text.length > 130 ? text.slice(0, 127) + '…' : text;
}

/**
 * @param {string} rawText
 * @returns {ParsedTodo}
 */
export function parseTodo(rawText) {
  const m = rawText.match(/^(.*?)(?:;\s*|\s+)(Tests:\s*.+|result:\s*.+)$/i);
  const main = m ? m[1].trim() : rawText;
  const tests = m ? m[2].trim() : '';
  const short = firstSentence(main);
  return { main, short, hasMore: short.length < main.length, tests };
}

/**
 * @param {string} rawLine
 * @param {number} idx
 * @returns {ParsedComment}
 */
export function parseComment(rawLine, idx) {
  const s = rawLine.replace(/^-\s*/, '').trim();
  let date = 'undated';
  let time = '';
  let author = 'note';
  let text = s;
  let m = s.match(/^([0-9]{4}-[0-9]{2}-[0-9]{2})\s+(\d{2}:\d{2})\s+([^:]+):\s*(.*)$/);
  if (m) {
    date = m[1]; time = m[2]; author = m[3].trim(); text = m[4].trim();
  } else {
    m = s.match(/^([A-Za-z0-9_-]+)\s+([0-9]{4}-[0-9]{2}-[0-9]{2}):\s*(.*)$/);
    if (m) {
      author = m[1].trim().toLowerCase(); date = m[2]; text = m[3].trim();
    }
  }
  const role = author.toLowerCase().replace(/\s+/g, '-');
  const isOrder = role === 'owner' || role === 'user' || /^owner order/i.test(text);
  const isEvent = !isOrder && (
    /^assignee\s+/i.test(text) ||
    /^lead (re-)?dispatched/i.test(text) ||
    /^lead dispatch starting/i.test(text) ||
    /^moved to /i.test(text)
  );
  const isResult = !isOrder && !isEvent && /\b(PR\s*#?\d+\s+open(ed)?|APPROVE|tests?\s+green|full suite (passed|green))\b/i.test(text);
  return { idx, date, time, author, role, text, isOrder, isEvent, isResult };
}

/**
 * @param {string} text
 * @returns {ParsedItemMarkdown}
 */
export function parseItemMarkdown(text) {
  /** @type {Record<string, string>} */
  const fm = {};
  let body = text;
  const fmMatch = text.match(/^---(?:\r\n|\n)([\s\S]*?)(?:\r\n|\n)---(?:\r\n|\n)?/);
  if (fmMatch) {
    for (const l of fmMatch[1].split(/\r?\n/)) {
      const kv = l.match(/^([\w-]+):\s*(.*)$/);
      if (kv) fm[kv[1]] = kv[2].trim();
    }
    body = text.slice(fmMatch[0].length);
  }
  let title = '';
  let intent = '';
  let parent = '';
  let sec = 'head';
  let inTodo = false;
  /** @type {ItemTodo[]} */
  const todos = [];
  /** @type {string[]} */
  const notes = [];
  /** @type {string[]} */
  const comments = [];
  for (const line of body.split(/\r?\n/)) {
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      const name = h2[1].trim().toLowerCase();
      sec = name === 'notes' ? 'notes' : name === 'comments' ? 'comments' : 'other';
      inTodo = false;
      continue;
    }
    if (sec === 'head') {
      if (!title) {
        const h1 = line.match(/^#\s+(.+)$/);
        if (h1) { title = h1[1].trim(); continue; }
      }
      if (/^Todo:[ \t]*$/i.test(line.trim())) { inTodo = true; continue; }
      if (inTodo) {
        const tm = line.match(/^\s*(?:[-*]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/);
        if (tm) { todos.push({ done: tm[1].toLowerCase() === 'x', text: tm[2].trim() }); continue; }
        if (line.trim()) inTodo = false;
      }
      const im = line.match(/^Intent:\s*(.+)$/i);
      if (im) { intent = im[1].trim(); continue; }
      const pm = line.match(/^Parent:\s*(.+)$/i);
      if (pm) { parent = pm[1].trim(); continue; }
    } else if (sec === 'notes') {
      const tr = line.trim();
      if (!tr) continue;
      notes.push(tr.startsWith('### ') ? tr : tr.replace(/^[-*]\s+/, ''));
    } else if (sec === 'comments') {
      const tr = line.trim();
      if (tr) comments.push(tr);
    }
  }
  return { fm, title, intent, parent, todos, notes, comments };
}
