// Question entity: the one owner of Questions/Skipped/Settled storage, numbering, chat answer parsing, and session close. Used by: bin/feature/work/question.mjs, bin/feature/session/dispatcher.mjs, bin/feature/live/serve.mjs.
/**
 * Storage format:
 * - Sections in backlog items (`work/<proj>/backlog/<id>.md`) and `work/<proj>/questions.md`:
 *   `## Questions` (open), `## Skipped` (deferred), `## Settled` (closed).
 * - Open / Skipped line:
 *   `- #<n> | <YYYY-MM-DD HH:MM> | rec:<LETTER> | session:<sid|-> | <text>`
 *   followed by `  - <LETTER>: <label>` option lines.
 * - Settled line:
 *   `- #<n> | <YYYY-MM-DD HH:MM> | settled:<YYYY-MM-DD HH:MM> | source:<source> | rec:<LETTER> | session:<sid|-> | <text>`
 *   followed by option lines and optional `  - answer: <answer>`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { cfg } from '../infra/config.mjs';
import { isDir, load } from '../infra/fs.mjs';
import { FM_RE } from '../infra/frontmatter.mjs';
import { withLock } from '../infra/lock.mjs';
import { orcaSend } from '../infra/orca.mjs';
import { clock, today } from '../infra/time.mjs';
import { appendComment, bdir, formatComment, mutateItem, resolveItemId, sectionBounds, writeAtomic } from './backlog.mjs';
import { cacheRoot, initCacheDir } from './cache.mjs';
import { projectList } from './project.mjs';
import { readDispatcherRole } from './role-map.mjs';

const SECTION_OPEN = 'Questions';
const SECTION_SKIPPED = 'Skipped';
const SECTION_SETTLED = 'Settled';
const QUESTION_SECTIONS = [SECTION_OPEN, SECTION_SKIPPED, SECTION_SETTLED];

const OPEN_LINE_RE = /^- #(\d+) \| (\d{4}-\d\d-\d\d \d\d:\d\d) \| rec:([A-Z]) \| session:(\S+) \| (.*)$/;
const SETTLED_LINE_RE = /^- #(\d+) \| (\d{4}-\d\d-\d\d \d\d:\d\d) \| settled:(\d{4}-\d\d-\d\d \d\d:\d\d) \| source:([^|]+) \| rec:([A-Z]) \| session:(\S+) \| (.*)$/;
const OPT_LINE_RE = /^[ \t]+-\s+([A-Z]):\s*(.+)$/;
const ANS_LINE_RE = /^[ \t]+-\s+answer:\s*(.*)$/;
const ANY_NUM_RE = /^- #(\d+)\s+\|/m;
const CHAT_LETTER_RE = /^(\d+)\s*([A-Za-z])$/;
const CHAT_TEXT_RE = /^(\d+):\s+(\S.*)$/;

/**
 * @typedef {{ key: string, text: string }} QuestionOption
 * @typedef {{ n: number, at: string, rec: string, session: string, text: string, options: QuestionOption[], status: 'open' | 'skipped' | 'settled', settledAt?: string, source?: string, answer?: string }} StoredQuestion
 * @typedef {{ proj: string, item: string, key: string, title: string, n: number, at: string, rec: string, session: string, text: string, options: QuestionOption[], status: 'open' | 'skipped' | 'settled', settledAt?: string, source?: string, answer?: string }} QuestionRecord
 * @typedef {{ proj: string, item: string, key: string, title: string, n: number, at: string, text: string, opts: QuestionOption[], rec: string }} ListedQuestion
 * @typedef {{ item: string, key: string, title: string, text: string, options: QuestionOption[], rec: string }} ValidatedAskInput
 * @typedef {{ ok: true, data: ValidatedAskInput } | { ok: false, error: string }} ValidateAskResult
 * @typedef {{ ok: true, questions: QuestionRecord[] } | { ok: false, error: string, item?: string, key?: string, skipped?: StoredQuestion[] }} AskResult
 * @typedef {{ ok: true, status: 'skipped' | 'settled', answer: string, source: 'ui' | 'chat', comment?: string } | { ok: false, error: string }} AnswerTransformResult
 * @typedef {{ ok: true, status: 'skipped' | 'settled', answer: string, source: 'ui' | 'chat', comment?: string, item: string, key: string, title: string, text: string } | { ok: false, error: string }} AnswerResult
 * @typedef {{ ok: true, status: 'skipped' | 'settled', answer: string, source: 'ui' | 'chat', comment?: string, item: string, key: string, title: string, text: string, sent: boolean, to: string, sendReason?: string } | { ok: false, error: string }} AnswerQuestionResult
 * @typedef {{ ok: true, status: 'settled', source: string, comment?: string } | { ok: false, error: string }} WithdrawTransformResult
 * @typedef {{ ok: true, status: 'settled', source: string, comment?: string, item: string, key: string, title: string, text: string } | { ok: false, error: string }} WithdrawResult
 * @typedef {{ ok: true, item: string, key: string, reopened: StoredQuestion[] } | { ok: false, error: string }} UnskipResult
 */

/** @param {string} s */
const sanitizeLine = s => String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
/** @param {string} s */
const sanitizeHeader = s => sanitizeLine(s).replace(/\|/g, ' / ');
/** @param {number | Date} [now] */
const formatAt = (now = Date.now()) => {
  const d = now instanceof Date ? now : new Date(now);
  return `${today(d)} ${clock(d)}`;
};

/** @param {string} proj @param {string} [bank] */
export const questionsPath = (proj, bank = BANK) => join(bank, 'work', proj, 'questions.md');

/** @template T @param {string} proj @param {string} bank @param {() => T} fn @returns {T} */
function withQuestionsLock(proj, bank, fn) {
  const dir = join(cacheRoot(bank), 'questions', proj);
  initCacheDir(bank);
  mkdirSync(dir, { recursive: true });
  return withLock(dir, fn, {
    waitMs: cfg('timeouts.lock_wait_ms'),
    staleMs: cfg('timeouts.lock_stale_ms'),
    pollMs: cfg('timeouts.lock_poll_ms'),
    label: `work/${proj}/questions`,
  });
}

/** @param {string} proj @param {string} bank */
function openItemFiles(proj, bank) {
  const d = bdir(proj, bank);
  if (!existsSync(d)) return [];
  return readdirSync(d).sort().filter(f => f.endsWith('.md') && f !== 'README.md' && !isDir(join(d, f)));
}

/** @param {string} proj @param {string} bank */
function doneItemFiles(proj, bank) {
  const d = join(bdir(proj, bank), 'done');
  if (!existsSync(d)) return [];
  return readdirSync(d).sort().filter(f => f.endsWith('.md') && !isDir(join(d, f)));
}

/** @param {string[]} lines @param {'open' | 'skipped' | 'settled'} status @returns {StoredQuestion[]} */
function parseSectionEntries(lines, status) {
  /** @type {StoredQuestion[]} */
  const out = [];
  /** @type {StoredQuestion | null} */
  let cur = null;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (status === 'settled') {
      const m = trimmed.match(SETTLED_LINE_RE);
      if (m) {
        cur = {
          n: Number(m[1]),
          at: m[2],
          settledAt: m[3],
          source: m[4].trim(),
          rec: m[5],
          session: m[6] === '-' ? '' : m[6],
          text: m[7].trim(),
          options: [],
          status: 'settled',
          answer: '',
        };
        out.push(cur);
        continue;
      }
    } else {
      const m = trimmed.match(OPEN_LINE_RE);
      if (m) {
        cur = {
          n: Number(m[1]),
          at: m[2],
          rec: m[3],
          session: m[4] === '-' ? '' : m[4],
          text: m[5].trim(),
          options: [],
          status,
        };
        out.push(cur);
        continue;
      }
    }
    if (!cur) continue;
    const ansM = raw.match(ANS_LINE_RE);
    if (ansM && status === 'settled') {
      cur.answer = ansM[1].trim();
      continue;
    }
    const optM = raw.match(OPT_LINE_RE);
    if (optM) cur.options.push({ key: optM[1], text: optM[2].trim() });
  }
  return out;
}

/** @param {string} body */
function parseBodySections(body) {
  const ls = String(body || '').split(/\r?\n/);
  /** @param {string} name @param {'open' | 'skipped' | 'settled'} status */
  const read = (name, status) => {
    const b = sectionBounds(ls, name);
    return b ? parseSectionEntries(ls.slice(b.start + 1, b.end), status) : [];
  };
  return {
    open: read(SECTION_OPEN, 'open'),
    skipped: read(SECTION_SKIPPED, 'skipped'),
    settled: read(SECTION_SETTLED, 'settled'),
  };
}

/** @param {StoredQuestion} q */
function formatEntryLines(q) {
  const sid = sanitizeLine(q.session).replace(/\s+/g, '_') || '-';
  const text = sanitizeHeader(q.text);
  const head = q.status === 'settled'
    ? `- #${q.n} | ${q.at} | settled:${q.settledAt || q.at} | source:${sanitizeHeader(q.source || 'chat')} | rec:${q.rec} | session:${sid} | ${text}`
    : `- #${q.n} | ${q.at} | rec:${q.rec} | session:${sid} | ${text}`;
  const lines = [head, ...q.options.map(o => `  - ${o.key}: ${sanitizeLine(o.text)}`)];
  if (q.status === 'settled' && q.answer) lines.push(`  - answer: ${sanitizeLine(q.answer)}`);
  return lines;
}

/** @param {string} content @param {{ open: StoredQuestion[], skipped: StoredQuestion[], settled: StoredQuestion[] }} sections @param {{ isItem: boolean }} opts */
function setQuestionSections(content, sections, { isItem }) {
  const open = [...sections.open].sort((a, b) => a.n - b.n);
  const skipped = [...sections.skipped].sort((a, b) => a.n - b.n);
  const settled = [...sections.settled].sort((a, b) => a.n - b.n);

  /** @type {string[]} */
  const blocks = [];
  if (open.length) blocks.push(`## ${SECTION_OPEN}`, ...open.flatMap(formatEntryLines));
  if (skipped.length) {
    if (blocks.length) blocks.push('');
    blocks.push(`## ${SECTION_SKIPPED}`, ...skipped.flatMap(formatEntryLines));
  }
  if (settled.length) {
    if (blocks.length) blocks.push('');
    blocks.push(`## ${SECTION_SETTLED}`, ...settled.flatMap(formatEntryLines));
  }

  if (!isItem) {
    return blocks.length ? `# Questions\n\n${blocks.join('\n')}\n` : '# Questions\n';
  }

  const m = content.match(FM_RE);
  const head = m ? m[0] : '';
  const body = m ? content.slice(head.length) : content;
  const ls = body.split(/\r?\n/);

  const bounds = QUESTION_SECTIONS
    .map(name => sectionBounds(ls, name))
    .filter(/** @returns {b is { start: number, end: number }} */ b => Boolean(b))
    .sort((a, b) => b.start - a.start);
  for (const b of bounds) {
    let end = b.end;
    if (end < ls.length && !ls[end].trim()) end++;
    ls.splice(b.start, end - b.start);
  }

  if (blocks.length) {
    const cb = sectionBounds(ls, 'Comments');
    if (cb) {
      const insert = [...blocks, ''];
      if (cb.start > 0 && ls[cb.start - 1].trim()) insert.unshift('');
      ls.splice(cb.start, 0, ...insert);
    } else {
      while (ls.length && !ls.at(-1)?.trim()) ls.pop();
      if (ls.length) ls.push('');
      ls.push(...blocks);
    }
  }
  return `${head}${ls.join('\n').replace(/\n*$/, '\n')}`;
}

/** @param {string} proj @param {string} bank */
function nextQuestionNum(proj, bank) {
  let max = 0;
  /** @param {string} body */
  const scan = body => {
    const secs = parseBodySections(body);
    for (const q of [...secs.open, ...secs.skipped, ...secs.settled]) {
      if (q.n > max) max = q.n;
    }
    for (const l of String(body || '').split(/\r?\n/)) {
      const m = l.match(ANY_NUM_RE);
      if (m) max = Math.max(max, Number(m[1]));
    }
  };
  for (const f of openItemFiles(proj, bank)) scan(load(join(bdir(proj, bank), f))?.body || '');
  for (const f of doneItemFiles(proj, bank)) scan(load(join(bdir(proj, bank), 'done', f))?.body || '');
  const qFile = questionsPath(proj, bank);
  if (existsSync(qFile)) scan(readFileSync(qFile, 'utf8'));
  return max + 1;
}

/** @param {any} opt @returns {{ ok: true, opt: QuestionOption } | { ok: false, error: string }} */
function parseOptionInput(opt) {
  if (opt && typeof opt === 'object' && typeof opt.key === 'string' && typeof opt.text === 'string') {
    const key = opt.key.trim().toUpperCase();
    const text = sanitizeLine(opt.text);
    if (!/^[A-Z]$/.test(key) || !text) return { ok: false, error: 'option needs single letter key and non-empty text' };
    return { ok: true, opt: { key, text } };
  }
  if (typeof opt === 'string') {
    const m = opt.trim().match(/^([A-Za-z]):\s*(.+)$/);
    if (!m) return { ok: false, error: `invalid option '${opt}'; expected <A|B|...>:<text>` };
    const text = sanitizeLine(m[2]);
    if (!text) return { ok: false, error: `option '${m[1].toUpperCase()}' needs non-empty text` };
    return { ok: true, opt: { key: m[1].toUpperCase(), text } };
  }
  return { ok: false, error: 'invalid option' };
}

/** @param {any} raw @param {string} proj @param {string} bank @returns {ValidateAskResult} */
function validateAskInput(raw, proj, bank) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'question payload required' };
  const text = sanitizeHeader(raw.text || raw.q);
  if (!text) return { ok: false, error: 'question text required (--q)' };
  const rawOpts = Array.isArray(raw.options) ? raw.options : [];
  if (rawOpts.length < 2) return { ok: false, error: `question "${text}" requires at least 2 options (--opt)` };
  /** @type {QuestionOption[]} */
  const options = [];
  const seenKeys = new Set();
  for (const o of rawOpts) {
    const parsed = parseOptionInput(o);
    if (parsed.ok === false) return { ok: false, error: parsed.error };
    if (seenKeys.has(parsed.opt.key)) return { ok: false, error: `duplicate option '${parsed.opt.key}'` };
    seenKeys.add(parsed.opt.key);
    options.push(parsed.opt);
  }
  const rec = String(raw.rec || '').trim().toUpperCase();
  if (!rec) return { ok: false, error: `question "${text}" requires --rec <letter>` };
  if (!seenKeys.has(rec)) return { ok: false, error: `--rec '${rec}' must match one of the provided options (${[...seenKeys].join(', ')})` };

  const rawItem = typeof raw.item === 'string' ? raw.item.trim() : '';
  let item = '';
  let key = '';
  let title = '';
  if (rawItem) {
    const resolved = resolveItemId(proj, rawItem, bank);
    if (!resolved) return { ok: false, error: `unknown open item '${rawItem}'` };
    item = resolved;
    const p = load(join(bdir(proj, bank), `${item}.md`));
    key = typeof p?.fm?.key === 'string' ? p.fm.key.trim() : '';
    title = (p?.body || '').match(/^#\s+(.+)$/m)?.[1]?.trim() || item;
  }
  return { ok: true, data: { item, key, title, text, options, rec } };
}

/** @param {string} text */
const optionLabel = text => {
  const idx = text.indexOf(' — ');
  return (idx >= 0 ? text.slice(0, idx) : text).trim();
};

/** @param {{ n: number, item?: string, key?: string, text: string, options: QuestionOption[], rec: string }} q */
export function formatCompactQuestion(q) {
  const ref = q.item ? ` [${q.key || q.item}]` : '';
  const opts = q.options.map(o => `${o.key}. ${optionLabel(o.text)}${o.key === q.rec ? ' ★' : ''}`).join(' / ');
  return `#${q.n}${ref} ${q.text} — ${opts}`;
}

/** @param {string} proj @param {any} input @param {{ bank?: string, session?: string, now?: number | Date }} [opts] @returns {AskResult} */
export function ask(proj, input, { bank = BANK, session = '', now = Date.now() } = {}) {
  if (!proj) return { ok: false, error: 'project required' };
  const listIn = Array.isArray(input) ? input : [input];
  if (!listIn.length) return { ok: false, error: 'at least one question is required' };
  /** @type {ValidatedAskInput[]} */
  const validated = [];
  for (const item of listIn) {
    const v = validateAskInput(item, proj, bank);
    if (v.ok === false) return { ok: false, error: v.error };
    validated.push(v.data);
  }

  return withQuestionsLock(proj, bank, /** @returns {AskResult} */ () => {
    for (const q of validated) {
      if (!q.item) continue;
      const p = load(join(bdir(proj, bank), `${q.item}.md`));
      const skipped = parseBodySections(p?.body || '').skipped;
      if (skipped.length) {
        return {
          ok: false,
          error: `item ${q.key || q.item} has ${skipped.length} skipped question(s); run unskip first`,
          item: q.item,
          key: q.key,
          skipped,
        };
      }
    }

    let nextN = nextQuestionNum(proj, bank);
    const at = formatAt(now);
    const cleanSid = sanitizeLine(session).replace(/\s+/g, '_');
    /** @type {QuestionRecord[]} */
    const created = [];
    /** @type {Map<string, StoredQuestion[]>} */
    const byItem = new Map();
    /** @type {StoredQuestion[]} */
    const unattached = [];

    for (const q of validated) {
      /** @type {StoredQuestion} */
      const entry = { n: nextN++, at, rec: q.rec, session: cleanSid, text: q.text, options: q.options, status: 'open' };
      created.push({ proj, item: q.item, key: q.key, title: q.title, ...entry });
      if (q.item) {
        const arr = byItem.get(q.item) || [];
        arr.push(entry);
        byItem.set(q.item, arr);
      } else {
        unattached.push(entry);
      }
    }

    for (const [itemId, additions] of byItem.entries()) {
      const mRes = mutateItem(proj, itemId, content => {
        const secs = parseBodySections(content.replace(FM_RE, ''));
        secs.open.push(...additions);
        return { ok: true, content: setQuestionSections(content, secs, { isItem: true }) };
      }, { bank });
      if (!mRes.ok) return { ok: false, error: mRes.error || `failed to write ${itemId}` };
    }

    if (unattached.length) {
      const qFile = questionsPath(proj, bank);
      const raw = existsSync(qFile) ? readFileSync(qFile, 'utf8') : '';
      const secs = parseBodySections(raw);
      secs.open.push(...unattached);
      writeAtomic(qFile, setQuestionSections(raw, secs, { isItem: false }));
    }

    return { ok: true, questions: created };
  });
}

/** @param {string} proj @param {string} bank */
function loadProjectTargets(proj, bank) {
  /** @type {{ item: string, key: string, title: string, path: string }[]} */
  const targets = [];
  for (const f of openItemFiles(proj, bank)) {
    const id = f.slice(0, -3);
    const path = join(bdir(proj, bank), f);
    const p = load(path);
    const key = typeof p?.fm?.key === 'string' ? p.fm.key.trim() : '';
    const title = (p?.body || '').match(/^#\s+(.+)$/m)?.[1]?.trim() || id;
    targets.push({ item: id, key, title, path });
  }
  targets.push({ item: '', key: '', title: '', path: questionsPath(proj, bank) });
  return targets;
}

/** @param {string} proj @param {number} n @param {string} bank */
function locateQuestion(proj, n, bank) {
  for (const t of loadProjectTargets(proj, bank)) {
    if (!existsSync(t.path)) continue;
    const raw = readFileSync(t.path, 'utf8');
    const body = t.item ? raw.replace(FM_RE, '') : raw;
    const secs = parseBodySections(body);
    for (const status of /** @type {const} */ (['open', 'skipped', 'settled'])) {
      const idx = secs[status].findIndex(q => q.n === n);
      if (idx >= 0) return { ...t, status, entry: secs[status][idx] };
    }
  }
  return null;
}

/**
 * @template {{ comment?: string }} T
 * @param {string} proj
 * @param {number} n
 * @param {(secs: { open: StoredQuestion[], skipped: StoredQuestion[], settled: StoredQuestion[] }, entry: StoredQuestion, content: string) => ({ ok: true } & T) | { ok: false, error: string }} transform
 * @param {{ bank?: string, now?: number | Date, by?: string }} [opts]
 * @returns {({ ok: true } & T & { item: string, key: string, title: string, text: string }) | { ok: false, error: string }}
 */
function moveOpenQuestion(proj, n, transform, { bank = BANK, now = Date.now(), by = 'user' } = {}) {
  if (!proj) return { ok: false, error: 'project required' };
  const num = Number(n);
  if (!Number.isInteger(num) || num <= 0) return { ok: false, error: `invalid question number '${n}'` };
  const author = sanitizeLine(by) || 'user';

  return withQuestionsLock(proj, bank, () => {
    const found = locateQuestion(proj, num, bank);
    if (!found) return { ok: false, error: `unknown question #${num}` };
    if (found.status !== 'open') return { ok: false, error: `question #${num} is already ${found.status}` };

    if (found.item) {
      /** @type {{ result: ({ ok: true } & T) | null }} */
      const box = { result: null };
      const mRes = mutateItem(proj, found.item, content => {
        const secs = parseBodySections(content.replace(FM_RE, ''));
        const idx = secs.open.findIndex(q => q.n === num);
        if (idx < 0) return { ok: false, error: `question #${num} not open in ${found.item}` };
        const [entry] = secs.open.splice(idx, 1);
        const tr = transform(secs, entry, content);
        if (tr.ok === false) return tr;
        let next = setQuestionSections(content, secs, { isItem: true });
        if (tr.comment) {
          const d = now instanceof Date ? now : new Date(now);
          next = appendComment(next, formatComment(author, tr.comment, d));
        }
        box.result = tr;
        return { ok: true, content: next };
      }, { bank });
      if (!mRes.ok || !box.result) return { ok: false, error: mRes.error || 'failed to update item' };
      return { ...box.result, item: found.item, key: found.key, title: found.title, text: found.entry.text };
    }

    const raw = readFileSync(found.path, 'utf8');
    const secs = parseBodySections(raw);
    const idx = secs.open.findIndex(q => q.n === num);
    if (idx < 0) return { ok: false, error: `question #${num} not open` };
    const [entry] = secs.open.splice(idx, 1);
    const tr = transform(secs, entry, raw);
    if (tr.ok === false) return { ok: false, error: tr.error };
    writeAtomic(found.path, setQuestionSections(raw, secs, { isItem: false }));
    return { ...tr, item: '', key: '', title: '', text: found.entry.text };
  });
}

/** @param {string} proj @param {number} n @param {string} rawAnswer @param {{ bank?: string, source?: string, by?: string, now?: number | Date }} [opts] @returns {AnswerResult} */
export function answer(proj, n, rawAnswer, { bank = BANK, source = 'chat', by = 'user', now = Date.now() } = {}) {
  const ans = sanitizeLine(rawAnswer);
  if (!ans) return { ok: false, error: 'answer required' };
  const cleanSource = source === 'ui' || source === 'chat' ? source : '';
  if (!cleanSource) return { ok: false, error: `invalid --source '${source}'; use ui or chat` };
  const at = formatAt(now);

  return moveOpenQuestion(proj, n, /** @returns {AnswerTransformResult} */ (secs, entry) => {
    if (ans.toUpperCase() === 'X') {
      secs.skipped.push({ ...entry, status: 'skipped' });
      return {
        ok: true,
        status: 'skipped',
        answer: 'X',
        source: cleanSource,
        comment: `skipped #${entry.n}: ${entry.text}`,
      };
    }
    let normalized = ans;
    let optLabel = '';
    if (/^[A-Za-z]$/.test(ans)) {
      const upper = ans.toUpperCase();
      const matched = entry.options.find(o => o.key === upper);
      if (!matched && entry.options.length) {
        return { ok: false, error: `invalid option '${upper}' for #${entry.n} (valid: ${entry.options.map(o => o.key).join(', ')})` };
      }
      normalized = upper;
      optLabel = matched ? matched.text : '';
    }
    secs.settled.push({
      ...entry,
      status: 'settled',
      settledAt: at,
      source: cleanSource,
      answer: normalized,
    });
    const detail = optLabel ? `${normalized} · ${optLabel}` : normalized;
    return {
      ok: true,
      status: 'settled',
      answer: normalized,
      source: cleanSource,
      comment: `#${entry.n} (${detail}): ${entry.text}`,
    };
  }, { bank, now, by });
}

/** @param {string} proj @param {number} n @param {string} rawAnswer @param {{ source?: string, send?: boolean, by?: string, bank?: string, now?: number | Date, sendFn?: (msg: { to: string, subject: string, body: string }) => any }} [opts] @returns {AnswerQuestionResult} */
export function answerQuestion(proj, n, rawAnswer, { source = 'chat', send = false, by = 'user', bank = BANK, now = Date.now(), sendFn = orcaSend } = {}) {
  const res = answer(proj, n, rawAnswer, { bank, source, by, now });
  if (res.ok === false) return res;
  let sent = false;
  let to = '';
  let sendReason = '';
  if (source === 'ui' && send) {
    const addr = readDispatcherRole(proj, bank);
    if (!addr) {
      sendReason = 'no dispatcher role file';
    } else {
      to = addr;
      const ref = res.key || res.item ? ` [${res.key || res.item}]` : '';
      const subject = res.status === 'skipped' ? `Skip #${n}${ref}` : `Answer #${n}${ref}`;
      const body = `${n}${res.answer === 'X' ? 'X' : `: ${res.answer}`}\n${res.text}`;
      try {
        const out = sendFn({ to: addr, subject, body });
        if (out && out.ok === false) sendReason = out.error || 'send failed';
        else sent = true;
      } catch (e) {
        sendReason = e instanceof Error ? e.message : String(e);
      }
    }
  } else if (source === 'ui' && !send) {
    sendReason = '--no-send';
  }
  return { ...res, sent, to, ...(sendReason ? { sendReason } : {}) };
}

export { ask as askQuestions, withdraw as withdrawQuestion, unskip as unskipItem };

/** @param {string} proj @param {number} n @param {{ bank?: string, now?: number | Date }} [opts] @returns {WithdrawResult} */
export function withdraw(proj, n, { bank = BANK, now = Date.now() } = {}) {
  const at = formatAt(now);
  return moveOpenQuestion(proj, n, /** @returns {WithdrawTransformResult} */ (secs, entry) => {
    secs.settled.push({
      ...entry,
      status: 'settled',
      settledAt: at,
      source: 'dispatcher bỏ',
      answer: '',
    });
    return { ok: true, status: 'settled', source: 'dispatcher bỏ' };
  }, { bank, now });
}

/** @param {string} proj @param {string} itemRef @param {{ bank?: string, session?: string }} [opts] @returns {UnskipResult} */
export function unskip(proj, itemRef, { bank = BANK, session = '' } = {}) {
  if (!proj) return { ok: false, error: 'project required' };
  const itemId = resolveItemId(proj, itemRef, bank);
  if (!itemId) return { ok: false, error: `unknown open item '${itemRef}'` };
  const cleanSid = sanitizeLine(session).replace(/\s+/g, '_');

  return withQuestionsLock(proj, bank, /** @returns {UnskipResult} */ () => {
    /** @type {StoredQuestion[]} */
    let reopened = [];
    const mRes = mutateItem(proj, itemId, content => {
      const secs = parseBodySections(content.replace(FM_RE, ''));
      if (!secs.skipped.length) return { ok: true, content };
      reopened = secs.skipped.map(q => ({ ...q, status: /** @type {const} */ ('open'), session: cleanSid || q.session }));
      secs.open.push(...reopened);
      secs.skipped = [];
      return { ok: true, content: setQuestionSections(content, secs, { isItem: true }) };
    }, { bank });
    if (!mRes.ok) return { ok: false, error: mRes.error || `failed to unskip ${itemId}` };
    const p = load(join(bdir(proj, bank), `${itemId}.md`));
    const key = typeof p?.fm?.key === 'string' ? p.fm.key.trim() : '';
    return { ok: true, item: itemId, key, reopened };
  });
}

/** @param {string} proj @param {{ bank?: string, status?: 'open' | 'skipped' | 'settled' | 'all', includeDone?: boolean }} [opts] @returns {QuestionRecord[]} */
export function list(proj, { bank = BANK, status = 'open', includeDone = false } = {}) {
  if (!proj) return [];
  /** @type {QuestionRecord[]} */
  const out = [];
  /** @param {{ item: string, key: string, title: string }} meta @param {string} body */
  const collect = (meta, body) => {
    const secs = parseBodySections(body);
    const picked = status === 'all' ? [...secs.open, ...secs.skipped, ...secs.settled] : secs[status] || [];
    for (const q of picked) out.push({ proj, ...meta, ...q });
  };
  for (const t of loadProjectTargets(proj, bank)) {
    if (!existsSync(t.path)) continue;
    const raw = readFileSync(t.path, 'utf8');
    collect(t, t.item ? raw.replace(FM_RE, '') : raw);
  }
  if (includeDone) {
    for (const f of doneItemFiles(proj, bank)) {
      const id = f.replace(/-\d{4}-\d\d-\d\d\.md$/, '');
      const p = load(join(bdir(proj, bank), 'done', f));
      const body = p?.body || '';
      const key = typeof p?.fm?.key === 'string' ? p.fm.key.trim() : '';
      const title = body.match(/^#\s+(.+)$/m)?.[1]?.trim() || id;
      collect({ item: id, key, title }, body);
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.n - b.n);
}

/** @param {string} proj @param {{ bank?: string }} [opts] @returns {ListedQuestion[]} */
export function listQuestions(proj, { bank = BANK } = {}) {
  if (!proj) return [];
  return list(proj, { bank, status: 'open' }).map(q => ({
    proj,
    item: q.item,
    key: q.key,
    title: q.title,
    n: q.n,
    at: q.at,
    text: q.text,
    opts: q.options,
    rec: q.rec,
  }));
}

/** @param {string} projOrSid @param {string | { bank?: string, proj?: string, now?: number | Date }} [sidOrOpts] @param {{ bank?: string, proj?: string, now?: number | Date }} [maybeOpts] */
export function closeSession(projOrSid, sidOrOpts = {}, maybeOpts = {}) {
  const twoPos = typeof sidOrOpts === 'string';
  const opts = twoPos ? maybeOpts : sidOrOpts;
  const sessionId = twoPos ? sidOrOpts : projOrSid;
  const proj = twoPos ? projOrSid : (opts.proj || '');
  const { bank = BANK, now = Date.now() } = opts;
  const sid = sanitizeLine(sessionId).replace(/\s+/g, '_');
  if (!sid || !isDir(bank)) return { closed: 0, items: [] };
  const projects = proj ? [proj] : projectList(bank);
  const at = formatAt(now);
  let closed = 0;
  /** @type {{ proj: string, item: string, n: number }[]} */
  const closedItems = [];

  for (const p of projects) {
    withQuestionsLock(p, bank, () => {
      for (const f of openItemFiles(p, bank)) {
        const id = f.slice(0, -3);
        const path = join(bdir(p, bank), f);
        const parsed = load(path);
        const secs = parseBodySections(parsed?.body || '');
        if (!secs.open.some(q => q.session === sid)) continue;
        mutateItem(p, id, content => {
          const cur = parseBodySections(content.replace(FM_RE, ''));
          /** @type {StoredQuestion[]} */
          const kept = [];
          for (const q of cur.open) {
            if (q.session === sid) {
              cur.settled.push({ ...q, status: 'settled', settledAt: at, source: 'session đóng', answer: '' });
              closed++;
              closedItems.push({ proj: p, item: id, n: q.n });
            } else {
              kept.push(q);
            }
          }
          cur.open = kept;
          return { ok: true, content: setQuestionSections(content, cur, { isItem: true }) };
        }, { bank });
      }

      const qFile = questionsPath(p, bank);
      if (existsSync(qFile)) {
        const raw = readFileSync(qFile, 'utf8');
        const cur = parseBodySections(raw);
        if (cur.open.some(q => q.session === sid)) {
          /** @type {StoredQuestion[]} */
          const kept = [];
          for (const q of cur.open) {
            if (q.session === sid) {
              cur.settled.push({ ...q, status: 'settled', settledAt: at, source: 'session đóng', answer: '' });
              closed++;
              closedItems.push({ proj: p, item: '', n: q.n });
            } else {
              kept.push(q);
            }
          }
          cur.open = kept;
          writeAtomic(qFile, setQuestionSections(raw, cur, { isItem: false }));
        }
      }
    });
  }

  return { closed, items: closedItems };
}

/** @param {string} rawStdin @param {{ bank?: string, now?: number | Date }} [opts] */
export function closeSessionFromHook(rawStdin, { bank = BANK, now = Date.now() } = {}) {
  let res = { closed: 0, items: /** @type {{ proj: string, item: string, n: number }[]} */ ([]) };
  try {
    const raw = String(rawStdin || '').trim();
    if (!raw) return res;
    const h = JSON.parse(raw);
    if (!h || typeof h !== 'object' || Array.isArray(h)) return res;
    const sid = typeof h.session_id === 'string' ? h.session_id.trim() : '';
    if (!sid) return res;
    res = closeSession(sid, { bank, now });
  } catch (e) {
    console.error(`bank: question close-session: ${e instanceof Error ? e.message : String(e)}`);
  }
  return res;
}

/** @param {string} text @returns {{ n: number, answer: string }[]} */
export function parseChatAnswers(text) {
  if (typeof text !== 'string' || !text) return [];
  /** @type {{ n: number, answer: string }[]} */
  const out = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const lm = line.match(CHAT_LETTER_RE);
    if (lm) {
      const n = Number(lm[1]);
      if (n > 0) out.push({ n, answer: lm[2].toUpperCase() });
      continue;
    }
    const tm = line.match(CHAT_TEXT_RE);
    if (tm) {
      const n = Number(tm[1]);
      if (n > 0) out.push({ n, answer: tm[2].trim() });
    }
  }
  return out;
}
