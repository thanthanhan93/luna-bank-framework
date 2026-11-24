// backlogCmd: the `backlog list|show|add|status|assign|comment|todo|claim|release|drop|done` flows (`sync` is routed in backlogMain). Layout, ids and claim keys live in bin/entity/backlog.mjs.
import { existsSync, mkdirSync, writeFileSync, rmSync, linkSync, unlinkSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { clip } from '../infra/fs.mjs';
import { git, project } from '../infra/git.mjs';
import { parse, setFm } from '../infra/frontmatter.mjs';
import { today } from '../infra/time.mjs';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { isProjectName } from '../entity/project.mjs';
import { spawnBankBg } from '../infra/bg.mjs';
import { claimKey, linkText, ownerOf, bdir, itemPath, claimPath, items, doneItems, doneParents, byTaken, itemLine, isOpen, doneChecker, slug, okId, okNewId, ID_MAX, KINDS, STATUSES, DISPATCHER_LANES, deriveLane, intentOf, commentsOf, formatComment, appendComment, setIntent, updateTodos, formatShow, withItemLock, mutateItem, closeItem } from '../entity/backlog.mjs';

const ADD_USAGE = `usage: bank backlog add "<title> (<=5 words)" --kind <${KINDS.join('|')}> [--parent <id>] [--id <id>] [--source <s>] [--intent "<finish line>"] [--assignee <agent>] [--waits-on <item|condition>]`;
const DONE_REMINDER = 'reminder: update the session log in place; run log-close <logfile> if the user says the session is finished';
const VERBS = ['list', 'show', 'add', 'status', 'assign', 'comment', 'todo', 'claim', 'done', 'release', 'drop', 'sync'];

const TODO_USAGE = 'usage: bank backlog todo <id> (--add "<text>" | --done <n> | --replace <n> "<text>")';
const TODO_FLAGS = new Set(['--done', '--add', '--replace']);
const VALUE_FLAGS = ['--id', '--source', '--intent', '--kind', '--parent', '--evidence', '--assignee', '--waits-on', '--dispatch', '--comment', '--reason', '--by', '--done', '--add', '--branch', '--checkout'];
const TWO_VALUE_FLAGS = ['--replace'];
const badFlagVal = v => v === undefined || v.startsWith('--') || !String(v).trim();
const oneLine = s => String(s || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim();
const badToken = s => badFlagVal(s) || /[\x00-\x20\x7f]/.test(s);
const isListWaitsOn = v => /^\[.*\]$/.test(String(v || '').trim());

function parseVerbArgs(args) {
  const positional = [], seen = new Set(), single = new Map(), pairs = new Map();
  for (let i = 0; i < args.length; i++) {
    const k = args[i];
    if (!k.startsWith('--')) { positional.push(k); continue; }
    seen.add(k);
    if (TWO_VALUE_FLAGS.includes(k)) {
      const a = args[i + 1], b = a !== undefined && !a.startsWith('--') ? args[i + 2] : undefined;
      if (!pairs.has(k)) pairs.set(k, []);
      pairs.get(k).push([a, b]);
      if (a !== undefined && !a.startsWith('--')) {
        i++;
        if (b !== undefined && !b.startsWith('--')) i++;
      }
    } else if (VALUE_FLAGS.includes(k)) {
      const v = args[i + 1];
      if (!single.has(k)) single.set(k, []);
      single.get(k).push(v);
      if (v !== undefined && !v.startsWith('--')) i++;
    }
  }
  const hasFlag = k => seen.has(k);
  const flag = k => (single.has(k) ? single.get(k)[0] : '');
  const flags = k => single.get(k) ?? [];
  const pairFlags = k => pairs.get(k) ?? [];
  return { hasFlag, flag, flags, pairFlags, seen, positional };
}

const DONE_DAYS = 2, TODO_MAX = 5; // days a done item's open Todos show, open Todos shown per done item

function listCleanupLines(proj, all) {
  const out = all.filter(x => x.state === 'idle').map(x => `idle link: ${x.id} [${x.reason}] ${x.owner} (backlog release ${x.id})`);
  for (const id of doneParents(proj)) out.push(`${id}: all children done`);
  for (const d of doneItems(proj, DONE_DAYS)) {
    for (const t of d.openTodos.slice(0, TODO_MAX)) out.push(`done ${d.id} (${d.date}) has open Todo: ${clip(t, 100)}`);
    if (d.openTodos.length > TODO_MAX) out.push(`…${d.openTodos.length - TODO_MAX} more in done/${d.id}-${d.date}.md`);
  }
  return out;
}

function listVerb(X) {
  const all = items(X.proj);
  all.sort(byTaken);
  const openIds = new Set(all.map(x => x.id));
  for (const x of all) {
    console.log(itemLine(x));
    if (x.parent) console.log(`    parent: ${x.parent} (${openIds.has(x.parent) ? 'open' : 'closed'})`);
    if (x.status === 'blocked') {
      const last = commentsOf(x.body).at(-1);
      if (last) console.log(`    blocked: ${clip(last.replace(/^-\s*/, ''), 100)}`);
    }
  }
  let cl = [];
  try { cl = listCleanupLines(X.proj, all); } catch {}
  if (cl.length) {
    if (all.length) console.log('');
    console.log('Cleanup (commands in the protocol):');
    for (const l of cl) console.log(l);
  }
  return 0;
}

function showVerb(X, a) {
  process.stdout.write(formatShow(readFileSync(X.p(a), 'utf8'), a));
  return 0;
}

function addVerb(X) {
  const { proj, d, p, c, hasFlag, flag, positional } = X;
  const kind = flag('--kind');
  if (!KINDS.includes(kind)) { console.error(`${ADD_USAGE}`); return 2; }
  const title = positional.join(' ').replace(/\s+/g, ' ').trim(); // one line: a newline must not inject Todo lines
  if (!title) { console.error('bank: backlog add: missing <title> (an argument starting with -- is read as a flag)'); return 2; }
  if (slug(title).split('-').filter(Boolean).length > 5) { console.error('title too long: <=5 words; put the sentence in --intent'); return 2; }
  const id = flag('--id') || slug(title, ID_MAX);
  if (!okNewId(id)) { console.error(`bank: backlog: bad id '${id}' (give --id <a-z0-9->)`); return 2; }
  const parent = flag('--parent');
  if (parent && !(okId(parent) && (isOpen(proj, parent) || doneChecker(proj)(parent)))) { console.error(`bank: backlog add: unknown --parent ${parent}; run backlog list`); return 2; }
  if (hasFlag('--intent') && badFlagVal(flag('--intent'))) { console.error('bank: backlog add: --intent needs a non-empty finish line'); return 2; }
  if (hasFlag('--assignee') && badToken(flag('--assignee'))) { console.error('bank: backlog add: --assignee needs a non-empty agent id'); return 2; }
  if (hasFlag('--waits-on') && (badFlagVal(flag('--waits-on')) || isListWaitsOn(flag('--waits-on')))) { console.error('bank: backlog add: --waits-on needs a single item id or condition'); return 2; }
  const source = oneLine(flag('--source'));
  const intent = oneLine(flag('--intent'));
  const assignee = hasFlag('--assignee') ? flag('--assignee').trim() : '';
  const waitsOn = hasFlag('--waits-on') ? oneLine(flag('--waits-on')) : '';
  if (waitsOn && !intent) { console.error('bank: backlog add: --waits-on requires --intent'); return 2; }
  if (waitsOn && okId(waitsOn) && (waitsOn === id || (!isOpen(proj, waitsOn) && doneChecker(proj)(waitsOn)))) {
    console.error(`bank: backlog add: waits-on '${waitsOn}' is invalid or already done`); return 2;
  }
  const status = deriveLane(proj, { intent, waitsOn });
  const fmLines = [
    `created: ${today()}`,
    `kind: ${kind}`,
    `status: ${status}`,
    ...(assignee ? [`assignee: ${assignee}`] : []),
    ...(waitsOn ? [`waits-on: ${waitsOn}`] : []),
    ...(source ? [`source: ${source}`] : []),
  ];
  const body = `# ${title}\n${intent ? `Intent: ${intent}\n` : ''}${parent ? `Parent: ${parent}\n` : ''}Todo:\n`;
  const rc = withItemLock(proj, id, () => {
    if (existsSync(p(id))) { console.error(`${id} exists; pick another --id`); return 2; }
    mkdirSync(d, { recursive: true }); rmSync(c(id), { force: true }); // leftover claim of a finished item
    try {
      writeFileSync(p(id), `---\n${fmLines.join('\n')}\n---\n${body}`, { flag: 'wx' });
    } catch (e) {
      if (e.code === 'EEXIST') { console.error(`${id} exists; pick another --id`); return 2; }
      throw e;
    }
    return 0;
  });
  if (rc !== 0) return rc;
  console.log(id); return 0;
}

function statusVerb(X, a) {
  const { proj, hasFlag, flag, positional } = X;
  const nextArg = positional[1];
  const isEditOnly = !nextArg && (hasFlag('--intent') || hasFlag('--waits-on'));
  if (!isEditOnly) {
    if (!nextArg || !STATUSES.includes(nextArg)) { console.error(`bank: backlog status: <status> must be one of ${STATUSES.join('|')}`); return 2; }
    if (nextArg === 'done') { console.error(`bank: backlog status: use backlog done ${a} to mark an item done`); return 2; }
  }

  const res = applyStatus(X, a, { isEditOnly, nextArg });
  if (!res.ok) { console.error(res.error); return res.code || 2; }
  console.log(`${a}: ${res.cur || 'unset'} -> ${res.next}`);
  return 0;
}

// Flag-value formats for the flags applyStatus consumes: validated in the core, so the CLI verbs and `bank ui` (POST /api/backlog-status, POST /api/backlog-edit) reject the same values with the same messages. Returns the error result or ''.
function statusFlagError(hasFlag, flag) {
  if (hasFlag('--intent') && badFlagVal(flag('--intent'))) return { ok: false, code: 2, error: 'bank: backlog status: --intent needs a non-empty finish line' };
  if (hasFlag('--waits-on') && (badFlagVal(flag('--waits-on')) || isListWaitsOn(flag('--waits-on')))) return { ok: false, code: 2, error: 'bank: backlog status: --waits-on needs a single item id or condition' };
  if (hasFlag('--assignee') && badToken(flag('--assignee'))) return { ok: false, code: 2, error: 'bank: backlog status: --assignee needs a non-empty agent id' };
  if (hasFlag('--comment') && badFlagVal(flag('--comment'))) return { ok: false, code: 2, error: 'bank: backlog status: --comment needs non-empty text' };
  if (hasFlag('--dispatch') && badToken(flag('--dispatch'))) return { ok: false, code: 2, error: 'bank: backlog status: --dispatch needs a non-empty dispatch id' };
  if (hasFlag('--by') && badToken(flag('--by'))) return { ok: false, code: 2, error: 'bank: backlog status: --by needs a non-empty author' };
  return '';
}

// Core of `backlog status`, also called by `bank ui` (POST /api/backlog-status, POST /api/backlog-edit): X = { proj, hasFlag, flag }. Accepts --assignee to assign in the same mutation as the move (atomic: a refused move writes nothing). Returns the mutateItem result ({ ok, cur, next } or { ok: false, code, error }).
export function applyStatus(X, a, { isEditOnly, nextArg }) {
  const { proj, hasFlag, flag } = X;
  const flagErr = statusFlagError(hasFlag, flag);
  if (flagErr) return flagErr;
  if (!isEditOnly && hasFlag('--waits-on') && nextArg !== 'todo') return { ok: false, code: 2, error: 'bank: backlog status: --waits-on is only valid for todo' };
  if (hasFlag('--dispatch') && (isEditOnly || nextArg !== 'running')) return { ok: false, code: 2, error: 'bank: backlog status: --dispatch is only valid for running' };
  const newIntent = hasFlag('--intent') ? oneLine(flag('--intent')) : '';
  const commentText = hasFlag('--comment') ? flag('--comment').trim() : '';
  if (!isEditOnly && nextArg === 'blocked' && !commentText) return { ok: false, code: 2, error: `bank: backlog status: ${a}: blocked requires --comment "<what owner must do>"` };
  const author = hasFlag('--by') ? flag('--by').trim() : 'dispatcher';
  const dispatchId = hasFlag('--dispatch') ? flag('--dispatch').trim() : '';
  const newAssignee = hasFlag('--assignee') ? flag('--assignee').trim() : '';

  return mutateItem(proj, a, content => {
    const { fm, body } = parse(content);
    const cur = STATUSES.includes(fm?.status) ? fm.status : '';
    if (fm && Object.hasOwn(fm, 'waits-on') && typeof fm['waits-on'] !== 'string' && !(hasFlag('--waits-on') && (isEditOnly || nextArg === 'todo'))) {
      return { ok: false, code: 2, error: `bank: backlog status: ${a}: malformed waits-on (expected string, not a list)` };
    }
    if (isEditOnly && hasFlag('--waits-on') && DISPATCHER_LANES.has(cur)) {
      return { ok: false, code: 2, error: `bank: backlog status: ${a}: --waits-on is only valid for todo` };
    }
    const intent = newIntent || intentOf(body);
    if (!isEditOnly && nextArg !== 'triage' && !intent) return { ok: false, code: 2, error: `bank: backlog status: ${a}: cannot leave triage without an Intent` };
    if (isEditOnly && hasFlag('--waits-on') && !intent) return { ok: false, code: 2, error: `bank: backlog status: ${a}: --waits-on requires an Intent` };

    const assignee = typeof fm?.assignee === 'string' ? fm.assignee.trim() : '';
    if (!isEditOnly && nextArg === 'running' && !assignee && !newAssignee) return { ok: false, code: 2, error: `bank: backlog status: ${a}: running requires an assignee` };

    const existingWait = typeof fm?.['waits-on'] === 'string' ? fm['waits-on'].trim() : '';
    const newWait = hasFlag('--waits-on') ? oneLine(flag('--waits-on')) : '';
    const waitsOn = hasFlag('--waits-on') ? newWait : (isEditOnly || nextArg === 'todo' || nextArg === 'triage' ? existingWait : '');
    if ((!isEditOnly && nextArg === 'todo') || (isEditOnly && hasFlag('--waits-on'))) {
      if (!waitsOn) return { ok: false, code: 2, error: `bank: backlog status: ${a}: todo requires --waits-on <item|condition>` };
      if (okId(waitsOn) && (waitsOn === a || (!isOpen(proj, waitsOn) && doneChecker(proj)(waitsOn)))) {
        return { ok: false, code: 2, error: `bank: backlog status: ${a}: waits-on '${waitsOn}' is invalid or already done` };
      }
    }
    if (!isEditOnly && (nextArg === 'ready' || nextArg === 'running') && existingWait && okId(existingWait) && isOpen(proj, existingWait)) {
      return { ok: false, code: 2, error: `bank: backlog status: ${a}: waits-on open item '${existingWait}'` };
    }

    const next = isEditOnly
      ? deriveLane(proj, { status: cur, intent, waitsOn })
      : (DISPATCHER_LANES.has(nextArg) || (!hasFlag('--intent') && !hasFlag('--waits-on') && nextArg === 'triage'))
        ? nextArg
        : deriveLane(proj, { status: '', intent, waitsOn });

    let nextContent = newIntent ? setIntent(content, newIntent) : content;
    const kv = { status: next, 'waits-on': next === 'todo' ? waitsOn : null };
    if (next === 'running' && dispatchId) kv.dispatch = dispatchId;
    nextContent = setFm(nextContent, kv);
    if (newAssignee && newAssignee !== assignee) {
      nextContent = setFm(nextContent, { assignee: newAssignee });
      nextContent = appendComment(nextContent, formatComment(author, `assignee ${assignee ? `${assignee} -> ` : ''}${newAssignee}`));
    }
    if (commentText) nextContent = appendComment(nextContent, formatComment(author, commentText));
    return { ok: true, content: nextContent, cur, next };
  });
}

// Core of `backlog assign`, also called by `bank ui` (POST /api/backlog-edit): sets fm assignee and logs one comment. The agent id format is validated here, so the CLI verb and the API reject the same values. Returns the mutateItem result ({ ok, msg } | { ok: false, code, error }).
export function applyAssign(proj, a, agent, { reason = '', author = 'dispatcher' } = {}) {
  if (badToken(agent)) return { ok: false, code: 2, error: 'bank: backlog assign: missing or invalid <agent>' };
  const why = String(reason || '').replace(/[\r\n]+/g, ' ').trim();
  return mutateItem(proj, a, content => {
    const { fm } = parse(content);
    const prev = typeof fm?.assignee === 'string' ? fm.assignee.trim() : '';
    if (prev === agent && !why) return { ok: true, content, noop: true };
    const msg = prev && prev !== agent ? `assignee ${prev} -> ${agent}${why ? `: ${why}` : ''}` : `assignee ${agent}${why ? `: ${why}` : ''}`;
    let nextContent = setFm(content, { assignee: agent });
    nextContent = appendComment(nextContent, formatComment(author, msg));
    return { ok: true, content: nextContent, msg };
  });
}

function assignVerb(X, a) {
  const { proj, hasFlag, flag, positional } = X;
  const agent = positional[1];
  if (hasFlag('--reason') && badFlagVal(flag('--reason'))) { console.error('bank: backlog assign: --reason needs non-empty text'); return 2; }
  if (hasFlag('--comment') && badFlagVal(flag('--comment'))) { console.error('bank: backlog assign: --comment needs non-empty text'); return 2; }
  if (hasFlag('--by') && badToken(flag('--by'))) { console.error('bank: backlog assign: --by needs a non-empty author'); return 2; }
  const reason = hasFlag('--reason') ? flag('--reason') : hasFlag('--comment') ? flag('--comment') : '';
  const author = hasFlag('--by') ? flag('--by').trim() : 'dispatcher';
  const res = applyAssign(proj, a, agent, { reason, author });
  if (!res.ok) { console.error(res.error); return res.code || 2; }
  if (res.noop) { console.log(`${a}: already assigned to ${agent}`); return 0; }
  console.log(`${a}: ${res.msg}`);
  return 0;
}

// Core of `backlog comment`, also called by `bank ui` (POST /api/backlog-edit): appends one comment line. `by` wins; else the item's assignee, else `fallback`. Returns the mutateItem result ({ ok, entry } | { ok: false, code, error }).
export function applyComment(proj, a, text, { by = '', fallback = 'dispatcher' } = {}) {
  const clean = String(text || '').replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return { ok: false, code: 2, error: 'bank: backlog comment: missing "<text>"' };
  return mutateItem(proj, a, content => {
    const { fm } = parse(content);
    const author = by || (typeof fm?.assignee === 'string' && fm.assignee.trim()) || fallback;
    const entry = formatComment(author, clean);
    return { ok: true, content: appendComment(content, entry), entry };
  });
}

function commentVerb(X, a) {
  const { proj, hasFlag, flag, positional } = X;
  const text = positional.slice(1).join(' ').replace(/[\r\n]+/g, ' ').trim();
  if (!text) { console.error('bank: backlog comment: missing "<text>"'); return 2; }
  if (hasFlag('--by') && badToken(flag('--by'))) { console.error('bank: backlog comment: --by needs a non-empty author'); return 2; }
  const res = applyComment(proj, a, text, { by: hasFlag('--by') ? flag('--by').trim() : '' });
  if (!res.ok) { console.error(res.error); return res.code || 2; }
  console.log(res.entry);
  return 0;
}

function parseTodoDone(doneRaw) {
  const done = [];
  for (const v of doneRaw) {
    if (badFlagVal(v)) return { ok: false, error: 'bank: backlog todo: --done needs a 1-based open todo index' };
    for (const s of v.split(',').map(x => x.trim())) {
      if (!/^\d+$/.test(s)) return { ok: false, error: 'bank: backlog todo: --done needs a 1-based open todo index' };
      done.push(Number(s));
    }
  }
  return { ok: true, done };
}

function parseTodoReplace(replaceRaw) {
  const replace = [];
  for (const [idxRaw, textRaw] of replaceRaw) {
    if (badFlagVal(idxRaw) || !/^\d+$/.test(idxRaw.trim())) {
      return { ok: false, error: 'bank: backlog todo: --replace needs a 1-based open todo index' };
    }
    if (badFlagVal(textRaw)) {
      return { ok: false, error: 'bank: backlog todo: --replace needs non-empty replacement text' };
    }
    const text = textRaw.replace(/[\r\n]+/g, ' ').trim();
    if (!text) return { ok: false, error: 'bank: backlog todo: --replace needs non-empty replacement text' };
    replace.push({ index: Number(idxRaw.trim()), text });
  }
  return { ok: true, replace };
}

function todoVerb(X, a) {
  const { proj, flags, pairFlags, seen, positional } = X;
  for (const f of seen) if (!TODO_FLAGS.has(f)) { console.error(`bank: backlog todo: unknown flag ${f}`); return 2; }
  if (positional.length > 1) { console.error(TODO_USAGE); return 2; }
  const doneRaw = flags('--done'), addRaw = flags('--add'), replaceRaw = pairFlags('--replace');
  if (!doneRaw.length && !addRaw.length && !replaceRaw.length) { console.error(TODO_USAGE); return 2; }
  const parsedDone = parseTodoDone(doneRaw);
  if (!parsedDone.ok) { console.error(parsedDone.error); return 2; }
  for (const v of addRaw) if (badFlagVal(v)) { console.error('bank: backlog todo: --add needs non-empty text'); return 2; }
  const add = addRaw.map(v => v.replace(/[\r\n]+/g, ' ').trim());
  const parsedReplace = parseTodoReplace(replaceRaw);
  if (!parsedReplace.ok) { console.error(parsedReplace.error); return 2; }
  const res = mutateItem(proj, a, content => updateTodos(content, { done: parsedDone.done, add, replace: parsedReplace.replace }));
  if (!res.ok) { console.error(`bank: backlog todo: ${a}: ${res.error}`); return res.code || 2; }
  console.log(`updated todo: ${a}`);
  return 0;
}

function resolveClaimTarget(X, a) {
  const { hasFlag, flag } = X;
  const hasB = hasFlag('--branch'), hasC = hasFlag('--checkout');
  if (hasB !== hasC) { console.error('bank: backlog claim: --branch and --checkout must be used together'); return { code: 2 }; }
  if (hasB) {
    const me = flag('--branch'), dir = flag('--checkout');
    if (badToken(me) || me === '?' || me === 'HEAD' || me.split('/').includes('..')) {
      console.error(`bank: backlog claim: ${a}: invalid --branch '${me || ''}'`); return { code: 2 };
    }
    if (badFlagVal(dir) || !existsSync(dir)) {
      console.error(`bank: backlog claim: ${a}: --checkout directory does not exist`); return { code: 2 };
    }
    const cd = git('rev-parse', '--path-format=absolute', '--git-common-dir', { cwd: dir });
    if (!cd) { console.error(`bank: backlog claim: ${a}: --checkout '${dir}' is not a git checkout`); return { code: 2 }; }
    return { me, cd };
  }
  const [gd, cd] = git('rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir').split('\n'); // ponytail: fails open (git error/timeout, non-git cwd, `worktree add -f` same branch,
  // two sessions in the same linked worktree); upgrade: per-session key
  if (gd && gd === cd) { console.error(`bank: backlog: ${a}: main checkout refused; git -C ${git('rev-parse', '--show-toplevel') || '.'} worktree add .worktrees/<branch> -b <branch>, then claim ${a} from there`); return { code: 1 }; }
  const me = claimKey();
  if (!me) { console.error(`bank: backlog: ${a}: no branch (detached HEAD or not a git checkout); create a branch, then claim ${a}`); return { code: 1 }; }
  return { me, cd };
}

function claimVerb(X, a) {
  const { proj, d, p, c } = X;
  const target = resolveClaimTarget(X, a);
  if (target.code) return target.code;
  const { me, cd } = target;
  const t = join(d, `.tmp-${process.pid}-${randomUUID()}`);
  writeFileSync(t, linkText(me, cd));
  try {
    return withItemLock(proj, a, () => {
      try {
        linkSync(t, c(a));
        if (!existsSync(p(a))) { unlinkSync(c(a)); console.error(`bank: backlog: ${a} was just done`); return 2; }
        console.log(`claimed ${a} by ${me}`);
        return 0;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const owner = ownerOf(proj, a);
        if (owner === me) { console.log(`claimed ${a} by ${me}`); return 0; }
        console.log(`${a} taken by ${owner}`);
        return 1;
      }
    });
  } finally {
    try { unlinkSync(t); } catch {}
  }
}

function releaseVerb(X, a) {
  const { proj, c, args } = X;
  return withItemLock(proj, a, () => {
    const prev = ownerOf(proj, a);
    if (prev && prev !== claimKey() && !args.includes('--force')) { console.log(`${a} taken by ${prev}; --force only if that branch is gone`); return 1; }
    rmSync(c(a), { force: true });
    console.log(`released ${a}${prev ? ` (${prev})` : ''}`);
    return 0;
  });
}

function dropVerb(X, a) {
  const { proj, p, c, args } = X;
  return withItemLock(proj, a, () => {
    if (!existsSync(p(a))) { console.error(`unknown item ${a}; run backlog list`); return 2; }
    const prev = ownerOf(proj, a);
    if (prev && prev !== claimKey() && !args.includes('--force')) { console.log(`${a} taken by ${prev}; --force only if that branch is gone`); return 1; }
    rmSync(p(a), { force: true });
    rmSync(c(a), { force: true });
    console.log(`dropped ${a}${prev ? ` (${prev})` : ''}`);
    return 0;
  });
}

function doneVerb(X, a) {
  const { proj, d, args, flag } = X;
  const ev = flag('--evidence'); // first --evidence wins; a value starting with -- is a flag, not a path
  if (args.includes('--evidence') && (!ev || ev.startsWith('--'))) { console.error('bank: backlog done: --evidence needs a path'); return 2; }
  const res = closeItem(proj, a, {
    date: today(),
    evidence: ev || 'closed by hand',
    checkOwner: args.includes('--force') ? null : cur => (cur && cur !== claimKey() ? `${a} taken by ${cur}; --force only if that branch is gone` : ''),
  });
  if (!res.ok) {
    if (res.reason === 'taken') { console.log(res.message); return 1; }
    if (res.reason === 'exists') { console.error(`${a} already marked done`); return 2; }
    console.error(`unknown item ${a}; run backlog list`);
    return 2;
  }
  console.log(`done ${a} -> ${relative(d, res.dest)}`);
  if (res.warn) console.error(res.warn);
  console.log(DONE_REMINDER);
  return 0;
}

const TAKEN_VERBS = { release: releaseVerb, drop: dropVerb, done: doneVerb };

function backlogCmd(proj, [verb, ...args]) {
  if (!proj || !isProjectName(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); return 2; }
  const X = { proj, d: bdir(proj), p: id => itemPath(proj, id), c: id => claimPath(proj, id), args, ...parseVerbArgs(args) };
  const a = X.positional[0];
  if (verb === 'list') return listVerb(X);
  if (!a) { console.error(`bank: backlog ${verb}: missing <id|title> (an argument starting with -- is read as a flag)`); return 2; }
  if (verb === 'add') return addVerb(X);
  if (!okId(a) || !existsSync(X.p(a))) { console.error(`unknown item ${a}; run backlog list`); return 2; }
  if (verb === 'show') return showVerb(X, a);
  if (verb === 'status') return statusVerb(X, a);
  if (verb === 'assign') return assignVerb(X, a);
  if (verb === 'comment') return commentVerb(X, a);
  if (verb === 'todo') return todoVerb(X, a);
  if (verb === 'claim') return claimVerb(X, a);
  return Object.hasOwn(TAKEN_VERBS, verb) ? TAKEN_VERBS[verb](X, a) : 2;
}

// `bank backlog <verb> [--project p]`: project and verb check, error mapping. Returns the exit code.
export async function backlogMain(args = []) {
  const allRest = args.filter(x => x !== undefined && x !== null);
  // No bank: the hook-spawned `sync --bg` fails open (exit 0, silent, like the sibling SessionStart hooks); every other verb exits 2 with NO_BANK.
  if (!existsSync(BANK)) {
    if (allRest[0] === 'sync' && allRest.includes('--bg')) return 0;
    console.error(NO_BANK);
    return 2;
  }
  const i = allRest.indexOf('--project'), proj = i >= 0 ? allRest.splice(i, 2)[1] : project();
  const verb = allRest[0];
  if (!verb || !VERBS.includes(verb)) {
    console.error(`usage: bank backlog <${VERBS.join('|')}> [args]; add: bank backlog add "<title>" --kind <fix|feat|chore|decision> [--parent <id>]; sync [--bg]`);
    return 2;
  }
  if (verb === 'sync') return await syncVerb(proj, allRest.includes('--bg'));
  try { return backlogCmd(proj, allRest); } catch (e) { console.error(`bank: backlog: ${e.message}`); return 2; }
}

// `backlog sync [--bg]`: exit 0 always. The cold sync module loads only in the foreground branch.
async function syncVerb(proj, bg) {
  if (!proj || !isProjectName(proj)) { console.error('bank: backlog sync: no project'); return 0; }
  if (bg) {
    await spawnBankBg(['backlog', 'sync', '--project', proj], { label: 'bank: backlog sync --bg', wait: true });
    return 0;
  }
  try {
    const { syncBacklog } = await import('./backlog-sync.mjs');
    for (const l of syncBacklog(proj).lines) console.log(l);
  } catch (e) { console.error(`bank: backlog sync: ${e.message}`); }
  return 0;
}
