// Question CLI feature (`bank question ask|answer|withdraw|unskip|list`) and hook handlers (`question-close`, `question-chat`). Used by: bin/cmd/question.mjs, bin/cmd/question-close.mjs, bin/cmd/question-chat.mjs.
import { existsSync } from 'node:fs';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { orcaSend } from '../infra/orca.mjs';
import { isProjectName, projectList } from '../entity/project.mjs';
import { sessionProjects, defaultProject } from '../entity/session-projects.mjs';
import { readDispatcherRole, readDispatcherSession, sessionIdFromEnv } from '../entity/role-map.mjs';
import {
  answer,
  ask,
  closeSessionFromHook,
  formatCompactQuestion,
  list,
  parseChatAnswers,
  unskip,
  withdraw,
} from '../entity/question.mjs';

const VERBS = ['ask', 'answer', 'withdraw', 'unskip', 'list'];
export const QUESTION_USAGE = [
  'usage: bank question <ask|answer|withdraw|unskip|list> [args]',
  '  ask [--item <id|key>] [--session <id>] --q "<text>" --opt "A:<label>" --opt "B:<label>" --rec A',
  '  answer <n> <A|B|C|X|"text"> [--source ui|chat] [--no-send] [--by <author>]',
  '  withdraw <n>',
  '  unskip <id|key> [--session <id>]',
  '  list [--status open|skipped|settled|all] [--json]',
].join('\n');

/** @param {string[]} args @param {number} i @param {string} flag @param {{ allowEmpty?: boolean }} [opts] @returns {{ ok: true, val: string } | { ok: false, error: string }} */
function takeVal(args, i, flag, { allowEmpty = false } = {}) {
  const v = args[i + 1];
  if (v === undefined || v.startsWith('--') || (!allowEmpty && !v.trim())) {
    return { ok: false, error: `bank: question: ${flag} requires a value` };
  }
  return { ok: true, val: v };
}

/** @param {string[]} args @returns {{ ok: true, groups: Array<{ item: string, text: string, options: string[], rec: string }>, session: string } | { ok: false, error: string }} */
function parseAskArgs(args) {
  let defaultItem = '';
  let session = '';
  /** @type {Array<{ item: string, text: string, options: string[], rec: string }>} */
  const groups = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--item') {
      const v = takeVal(args, i, a, { allowEmpty: true });
      if (v.ok === false) return v;
      const cur = groups.at(-1);
      if (!cur || (cur.options.length >= 2 && cur.rec)) defaultItem = String(v.val).trim();
      else cur.item = String(v.val).trim();
      i++;
    } else if (a === '--session') {
      const v = takeVal(args, i, a);
      if (v.ok === false) return v;
      session = String(v.val).trim();
      i++;
    } else if (a === '--q') {
      const v = takeVal(args, i, a);
      if (v.ok === false) return v;
      groups.push({ item: defaultItem, text: String(v.val), options: [], rec: '' });
      i++;
    } else if (a === '--opt') {
      const v = takeVal(args, i, a);
      if (v.ok === false) return v;
      if (!groups.length) return { ok: false, error: 'bank: question ask: --opt must follow --q' };
      /** @type {{ options: string[] }} */ (groups.at(-1)).options.push(String(v.val));
      i++;
    } else if (a === '--rec') {
      const v = takeVal(args, i, a);
      if (v.ok === false) return v;
      if (!groups.length) return { ok: false, error: 'bank: question ask: --rec must follow --q' };
      /** @type {{ rec: string }} */ (groups.at(-1)).rec = String(v.val);
      i++;
    } else {
      return { ok: false, error: `bank: question ask: unexpected argument ${a}` };
    }
  }
  if (!groups.length) return { ok: false, error: 'bank: question ask: --q is required' };
  return { ok: true, groups, session };
}

/** @param {string} raw */
function parseNum(raw) {
  const clean = String(raw || '').trim().replace(/^#/, '');
  if (!/^\d+$/.test(clean) || Number(clean) <= 0) return null;
  return Number(clean);
}

/** @param {string} proj @param {string} explicit @param {string} bank @param {NodeJS.ProcessEnv} env */
function resolveAskSession(proj, explicit, bank, env) {
  if (explicit) return explicit;
  const recorded = readDispatcherSession(proj, bank)?.sessionId;
  if (recorded) return recorded;
  return sessionIdFromEnv(env);
}

/** @param {string} proj @param {string[]} args @param {{ bank: string, env: NodeJS.ProcessEnv, now: number | Date }} opts */
function askVerb(proj, args, { bank, env, now }) {
  const parsed = parseAskArgs(args);
  if (parsed.ok === false) { console.error(parsed.error); return 2; }
  const session = resolveAskSession(proj, parsed.session, bank, env);
  const res = ask(proj, parsed.groups, { bank, session, now });
  if (res.ok === false) {
    if (Array.isArray(res.skipped) && res.skipped.length) {
      for (const s of res.skipped) console.error(formatCompactQuestion({ ...s, item: res.item, key: res.key }));
      console.error(`bank: question ask: ${res.error} (run: bank question unskip ${res.item})`);
    } else {
      console.error(`bank: question ask: ${res.error}`);
    }
    return 2;
  }
  for (const q of res.questions) console.log(formatCompactQuestion(q));
  return 0;
}

/** @param {string} proj @param {string[]} args @param {{ bank: string, send: typeof orcaSend, now: number | Date }} opts */
function answerVerb(proj, args, { bank, send, now }) {
  let source = /** @type {'ui' | 'chat'} */ ('chat');
  let noSend = false;
  let by = 'user';
  /** @type {string[]} */
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--source') {
      const v = takeVal(args, i, a);
      if (v.ok === false) { console.error(v.error); return 2; }
      if (v.val !== 'ui' && v.val !== 'chat') { console.error(`bank: question answer: invalid --source ${v.val}`); return 2; }
      source = v.val;
      i++;
    } else if (a === '--no-send') {
      noSend = true;
    } else if (a === '--by') {
      const v = takeVal(args, i, a);
      if (v.ok === false) { console.error(v.error); return 2; }
      by = String(v.val);
      i++;
    } else if (a.startsWith('--')) {
      console.error(`bank: question answer: unknown flag ${a}`);
      return 2;
    } else {
      pos.push(a);
    }
  }
  const n = parseNum(pos[0]);
  const rawAns = pos.slice(1).join(' ').trim();
  if (!n || !rawAns) {
    console.error('usage: bank question answer <n> <A|B|C|X|"text"> [--source ui|chat] [--no-send]');
    return 2;
  }
  const res = answer(proj, n, rawAns, { bank, source, by, now });
  if (res.ok === false) { console.error(`bank: question answer: ${res.error}`); return 2; }

  let sendNote = '';
  if (source === 'ui' && !noSend) {
    const addr = readDispatcherRole(proj, bank);
    if (!addr) {
      sendNote = '; not sent (no dispatcher role file)';
    } else {
      const ref = res.key || res.item ? ` [${res.key || res.item}]` : '';
      const subject = res.status === 'skipped' ? `Skip #${n}${ref}` : `Answer #${n}${ref}`;
      const body = `${n}${res.answer === 'X' ? 'X' : `: ${res.answer}`}\n${res.text}`;
      const out = send({ to: addr, subject, body });
      sendNote = out && out.ok === false ? `; not sent (${out.error || 'send failed'})` : `; sent to ${addr}`;
    }
  }
  console.log(`${res.status} #${n} -> ${res.answer} (${source})${sendNote}`);
  return 0;
}

/** @param {string} proj @param {string[]} args @param {{ bank: string, now: number | Date }} opts */
function withdrawVerb(proj, args, { bank, now }) {
  const n = parseNum(args[0]);
  if (!n || args.length !== 1) { console.error('usage: bank question withdraw <n>'); return 2; }
  const res = withdraw(proj, n, { bank, now });
  if (res.ok === false) { console.error(`bank: question withdraw: ${res.error}`); return 2; }
  console.log(`withdrew #${n} (dispatcher bỏ)`);
  return 0;
}

/** @param {string} proj @param {string[]} args @param {{ bank: string, env: NodeJS.ProcessEnv }} opts */
function unskipVerb(proj, args, { bank, env }) {
  let session = '';
  /** @type {string[]} */
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--session') {
      const v = takeVal(args, i, a);
      if (v.ok === false) { console.error(v.error); return 2; }
      session = String(v.val).trim();
      i++;
    } else if (a.startsWith('--')) {
      console.error(`bank: question unskip: unknown flag ${a}`);
      return 2;
    } else {
      pos.push(a);
    }
  }
  const ref = String(pos[0] || '').trim();
  if (!ref || pos.length !== 1) { console.error('usage: bank question unskip <id|key> [--session <id>]'); return 2; }
  const res = unskip(proj, ref, { bank, session: resolveAskSession(proj, session, bank, env) });
  if (res.ok === false) { console.error(`bank: question unskip: ${res.error}`); return 2; }
  if (!res.reopened.length) console.log(`no skipped questions on ${res.item}`);
  else for (const q of res.reopened) console.log(formatCompactQuestion({ ...q, item: res.item, key: res.key }));
  return 0;
}

/** @param {string} proj @param {string[]} args @param {{ bank: string }} opts */
function listVerb(proj, args, { bank }) {
  let asJson = false;
  let status = 'open';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') {
      asJson = true;
    } else if (a === '--status') {
      const v = takeVal(args, i, a);
      if (v.ok === false) { console.error(v.error); return 2; }
      status = String(v.val);
      i++;
    } else {
      console.error('usage: bank question list [--status open|skipped|settled|all] [--json]');
      return 2;
    }
  }
  if (!['open', 'skipped', 'settled', 'all'].includes(status)) {
    console.error(`bank: question list: invalid --status ${status}`);
    return 2;
  }
  const rows = list(proj, { bank, status: /** @type {'open' | 'skipped' | 'settled' | 'all'} */ (status) });
  if (asJson) { console.log(JSON.stringify({ rows }, null, 2)); return 0; }
  if (!rows.length) { console.log(`(no ${status} questions)`); return 0; }
  for (const q of rows) {
    const tag = q.status === 'open' ? '' : ` [${q.status}${q.source ? `: ${q.source}` : ''}${q.answer ? ` -> ${q.answer}` : ''}]`;
    console.log(`${formatCompactQuestion(q)}${tag}`);
  }
  return 0;
}

/**
 * Entry point for `bank question`.
 * @param {(string | null | undefined)[]} [args]
 * @param {{ bank?: string, env?: NodeJS.ProcessEnv, cwd?: string, send?: typeof orcaSend, now?: number | Date }} [opts]
 */
export function questionMain(args = [], { bank = BANK, env = process.env, cwd = process.cwd(), send = orcaSend, now = Date.now() } = {}) {
  const rest = /** @type {string[]} */ (args.filter(x => x !== undefined && x !== null));
  if (!existsSync(bank)) { console.error(NO_BANK); return 2; }
  const pi = rest.indexOf('--project');
  let proj = '';
  if (pi >= 0) {
    const val = rest[pi + 1];
    if (val === undefined || val.startsWith('--') || !val.trim()) {
      console.error('bank: question: --project requires a value');
      return 2;
    }
    proj = rest.splice(pi, 2)[1];
  } else {
    proj = defaultProject(cwd, { bank, env });
  }
  const verb = rest[0];
  if (!verb || !VERBS.includes(verb)) { console.error(QUESTION_USAGE); return 2; }
  if (!proj || !isProjectName(proj)) { console.error('bank: question needs a project (git repo or --project <name>)'); return 2; }
  const tail = rest.slice(1);
  if (verb === 'ask') return askVerb(proj, tail, { bank, env, now });
  if (verb === 'answer') return answerVerb(proj, tail, { bank, send, now });
  if (verb === 'withdraw') return withdrawVerb(proj, tail, { bank, now });
  if (verb === 'unskip') return unskipVerb(proj, tail, { bank, env });
  return listVerb(proj, tail, { bank });
}

/**
 * SessionEnd hook entry point for closing open questions owned by the ended session.
 * @param {string} rawStdin
 * @param {{ bank?: string, now?: number | Date }} [opts]
 */
export function closeSessionHook(rawStdin, { bank = BANK, now = Date.now() } = {}) {
  return closeSessionFromHook(rawStdin, { bank, now });
}

/**
 * UserPromptSubmit hook entry point for recording chat-syntax question answers (`12A`, `12: text`, `12X`).
 * @param {string} rawStdin
 * @param {{ bank?: string, env?: NodeJS.ProcessEnv, cwd?: string, now?: number | Date }} [opts]
 */
export function chatAnswerHook(rawStdin, { bank = BANK, env = process.env, cwd = process.cwd(), now = Date.now() } = {}) {
  /** @type {{ answered: Array<Record<string, unknown>> }} */
  const out = { answered: [] };
  try {
    const raw = String(rawStdin || '').trim();
    if (!raw) return out;
    const h = JSON.parse(raw);
    if (!h || typeof h !== 'object' || Array.isArray(h)) return out;
    const prompt = typeof h.prompt === 'string' ? h.prompt : '';
    const parsed = parseChatAnswers(prompt);
    if (!parsed.length || !existsSync(bank)) return out;

    const hookCwd = typeof h.cwd === 'string' && h.cwd.trim() ? h.cwd.trim() : cwd;
    const sid = typeof h.session_id === 'string' ? h.session_id.trim() : '';
    /** @type {string[]} */
    const candidates = [];
    /** @param {string} p */
    const pushProj = p => { if (p && isProjectName(p) && !candidates.includes(p)) candidates.push(p); };
    pushProj(project(hookCwd));
    for (const p of sessionProjects({ bank, env, fallback: () => '' })) pushProj(p);
    if (!candidates.length && sid) {
      for (const p of projectList(bank)) {
        if (readDispatcherSession(p, bank)?.sessionId === sid) pushProj(p);
      }
    }
    if (!candidates.length) return out;

    for (const { n, answer: rawAns } of parsed) {
      for (const proj of candidates) {
        const res = answer(proj, n, rawAns, { bank, source: 'chat', by: 'user', now });
        if (res.ok) {
          out.answered.push({ proj, n, ...res });
          break;
        }
      }
    }
  } catch (e) {
    console.error(`bank: question-chat: ${e instanceof Error ? e.message : String(e)}`);
  }
  return out;
}
