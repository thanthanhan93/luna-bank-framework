// backlogCmd: the `backlog list|add|claim|release|rename|drop|done` flows (`sync` is routed in backlogMain) (a feature after migration step 4). Layout, ids and claim keys live in bin/entity/backlog.mjs.
import { existsSync, mkdirSync, writeFileSync, appendFileSync, renameSync, rmSync, linkSync, unlinkSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { join, relative } from 'node:path';
import { mds, mdsDeep } from '../infra/fs.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { git, project } from '../infra/git.mjs';
import { today } from '../infra/time.mjs';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { isProjectName } from '../entity/project.mjs';
import { cfg } from '../infra/config.mjs';
import { claimKey, linkText, doneLine, donePath, ownerOf, bdir, itemPath, claimPath, items, byTaken, itemLine, isOpen, causeWarning, doneChecker, slug, okId, okNewId, ID_MAX, KINDS } from '../entity/backlog.mjs';

const ADD_USAGE = `usage: bank backlog add "<title> (<=5 words)" --kind <${KINDS.join('|')}> [--parent <id>] [--id <id>] [--source <s>] --intent "<finish line>"`;
const DONE_REMINDER = 'reminder: update the session log in place; run log-close <logfile> if the user says the session is finished';

// Rewrites what points at item `from` after a rename: the `Parent:` header line of open and done items, and `(backlog <from>)` tags plus stub `item: <from>` lines in the project's logs, archive/ included (a log keeps its mtime, so a closed one stays closed).
function renameRefs(proj, from, to) {
  const rewrite = (f, re, sub) => {
    try {
      const t = readFileSync(f, 'utf8'), next = t.replace(re, sub);
      if (next === t) return;
      const st = statSync(f);
      writeFileSync(f, next);
      utimesSync(f, st.atime, st.mtime);
    } catch { /* an unreadable file keeps its old reference */ }
  };
  const parentRe = new RegExp(`^(Parent:[ \\t]*)${from}(?=[ \\t]*$)`, 'm'), tagRe = new RegExp(`\\(backlog ${from}\\)`, 'g'), itemRe = new RegExp(`^(item:[ \\t]*)${from}(?=[ \\t]*$)`, 'm');
  for (const dir of [bdir(proj), join(bdir(proj), 'done')]) for (const f of mds(dir)) rewrite(join(dir, f), parentRe, `$1${to}`);
  const logs = join(BANK, 'work', proj, 'log');
  for (const f of mdsDeep(logs, { soft: true })) { rewrite(join(logs, f), tagRe, `(backlog ${to})`); rewrite(join(logs, f), itemRe, `$1${to}`); }
}

const VALUE_FLAGS = ['--id', '--source', '--intent', '--kind', '--parent', '--evidence'];

function parseVerbArgs(args) {
  const flag = k => { const i = args.indexOf(k); return i < 0 ? '' : args[i + 1]; };
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { if (VALUE_FLAGS.includes(args[i])) i++; continue; }
    positional.push(args[i]);
  }
  return { flag, positional };
}

function listVerb(X) {
  const all = items(X.proj);
  all.sort(byTaken);
  const openIds = new Set(all.map(x => x.id));
  for (const x of all) {
    console.log(itemLine(x));
    if (x.parent) console.log(`    parent: ${x.parent} (${openIds.has(x.parent) ? 'open' : 'closed'})`);
    const why = x.blocked && x.todos[0].match(/\(blocked:\s*([^)]*)\)/)?.[1].trim();
    if (why) console.log(`    blocked by: ${why}`);
  }
  return 0;
}

function addVerb(X) {
  const { proj, d, p, c, flag, positional } = X;
  const kind = flag('--kind');
  if (!KINDS.includes(kind)) { console.error(`${ADD_USAGE}`); return 2; }
  const title = positional.join(' ').replace(/\s+/g, ' ').trim(); // one line: a newline must not inject Todo lines
  if (!title) { console.error('bank: backlog add: missing <title> (an argument starting with -- is read as a flag)'); return 2; }
  if (slug(title).split('-').filter(Boolean).length > 5) { console.error('title too long: <=5 words; put the sentence in --intent'); return 2; }
  const id = flag('--id') || slug(title, ID_MAX);
  if (!okNewId(id)) { console.error(`bank: backlog: bad id '${id}' (give --id <a-z0-9->)`); return 2; }
  const parent = flag('--parent');
  if (parent && !(okId(parent) && (isOpen(proj, parent) || doneChecker(proj)(parent)))) { console.error(`bank: backlog add: unknown --parent ${parent}; run backlog list`); return 2; }
  const source = (flag('--source') || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim();
  const intent = (flag('--intent') || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim();
  if (!intent) { console.error('bank: backlog add: missing --intent "<finish line>" (the Intent states a checkable finish line)'); return 2; }
  if (existsSync(p(id))) { console.error(`${id} exists; pick another --id`); return 2; }
  mkdirSync(d, { recursive: true }); rmSync(c(id), { force: true }); // leftover claim of a finished item
  try {
    writeFileSync(p(id), `---\ncreated: ${today()}\nkind: ${kind}\n${source ? `source: ${source}\n` : ''}---\n# ${title}\nIntent: ${intent}\n${parent ? `Parent: ${parent}\n` : ''}Todo:\n`, { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') { console.error(`${id} exists; pick another --id`); return 2; }
    throw e;
  }
  console.log(id); return 0;
}

function claimVerb(X, a) {
  const { proj, d, p, c } = X;
  const [gd, cd] = git('rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir').split('\n'); // ponytail: fails open (git error/timeout, non-git cwd, `worktree add -f` same branch,
  // two sessions in the same linked worktree); upgrade: per-session key
  if (gd && gd === cd) { console.error(`bank: backlog: ${a}: main checkout refused; git -C ${git('rev-parse', '--show-toplevel') || '.'} worktree add .worktrees/<branch> -b <branch>, then claim ${a} from there`); return 1; }
  const me = claimKey();
  if (!me) { console.error(`bank: backlog: ${a}: no branch (detached HEAD or not a git checkout); create a branch, then claim ${a}`); return 1; }
  const t = join(d, `.tmp-${process.pid}-${Date.now()}`);
  writeFileSync(t, linkText(me, cd));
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
  } finally {
    try { unlinkSync(t); } catch {}
  }
}

function renameVerb(X, a) {
  const { proj, p, c, args, positional } = X;
  const b = positional[1];
  if (!b || !okNewId(b)) { console.error(`bank: backlog rename: <new-id> must use a-z0-9- (<=${ID_MAX} chars)`); return 2; }
  if (existsSync(p(b))) { console.error(`${b} exists; pick another <new-id>`); return 2; }
  const owner = ownerOf(proj, a); // the link file holds the branch, not the id: it moves with the item
  if (owner && owner !== claimKey() && !args.includes('--force')) { console.log(`${a} taken by ${owner}; --force only if that session has no use of the old id`); return 1; }
  rmSync(c(b), { force: true }); // leftover claim of a finished item
  renameSync(p(a), p(b));
  if (owner) renameSync(c(a), c(b));
  renameRefs(proj, a, b);
  console.log(`renamed ${a} -> ${b}${owner ? ` (${owner})` : ''}`);
  return 0;
}

function releaseVerb(X, a, prev) {
  rmSync(X.c(a), { force: true });
  console.log(`released ${a}${prev ? ` (${prev})` : ''}`);
  return 0;
}

function dropVerb(X, a, prev) {
  rmSync(X.p(a), { force: true });
  rmSync(X.c(a), { force: true });
  console.log(`dropped ${a}${prev ? ` (${prev})` : ''}`);
  return 0;
}

function doneVerb(X, a, prev) {
  const { proj, d, p, c, args, flag } = X;
  const id = a;
  const ev = flag('--evidence'); // first --evidence wins; a value starting with -- is a flag, not a path
  if (args.includes('--evidence') && (!ev || ev.startsWith('--'))) { console.error('bank: backlog done: --evidence needs a path'); return 2; }
  const date = today();
  const dest = donePath(proj, id, date), rel = relative(d, dest);
  if (existsSync(dest)) { console.error(`${id} already marked done`); return 2; }
  mkdirSync(join(d, 'done'), { recursive: true });
  const it = items(proj, { states: false }).find(x => x.id === id);
  const warn = it ? causeWarning(id, it.kind, it.body) : '';
  renameSync(p(a), dest);
  appendFileSync(dest, `\n${doneLine(ev || 'closed by hand', prev)}\n`); // after the move: never into the open item
  rmSync(c(a), { force: true });
  console.log(`done ${a} -> ${rel}`);
  if (warn) console.error(warn);
  console.log(DONE_REMINDER);
  return 0;
}

const TAKEN_VERBS = { release: releaseVerb, drop: dropVerb, done: doneVerb };

export function backlogCmd(proj, [verb, ...args]) {
  if (!proj || !isProjectName(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); return 2; }
  const X = { proj, d: bdir(proj), p: id => itemPath(proj, id), c: id => claimPath(proj, id), args, ...parseVerbArgs(args) };
  const a = X.positional[0];
  if (verb === 'list') return listVerb(X);
  if (!a) { console.error(`bank: backlog ${verb}: missing <id|title> (an argument starting with -- is read as a flag)`); return 2; }
  if (verb === 'add') return addVerb(X);
  if (!okId(a) || !existsSync(X.p(a))) { console.error(`unknown item ${a}; run backlog list`); return 2; }
  if (verb === 'claim') return claimVerb(X, a);
  if (verb === 'rename') return renameVerb(X, a);
  const prev = ownerOf(proj, a);
  if (prev && prev !== claimKey() && !args.includes('--force')) { console.log(`${a} taken by ${prev}; --force only if that branch is gone`); return 1; }
  return Object.hasOwn(TAKEN_VERBS, verb) ? TAKEN_VERBS[verb](X, a, prev) : 2;
}

// `bank backlog <verb> [--project p]`: project and verb check, error mapping (moved from bin/cmd/backlog.mjs). Returns the exit code.
export async function backlogMain([sub, ...rest]) {
  const allRest = [sub, ...rest].filter(Boolean);
  // No bank: the hook-spawned `sync --bg` fails open (exit 0, silent, like the sibling SessionStart hooks); every other verb exits 2 with NO_BANK.
  if (!existsSync(BANK)) {
    if (allRest[0] === 'sync' && allRest.includes('--bg')) return 0;
    console.error(NO_BANK);
    return 2;
  }
  const i = allRest.indexOf('--project'), proj = i >= 0 ? allRest.splice(i, 2)[1] : project();
  const verb = allRest[0];
  if (!verb || !['list', 'add', 'claim', 'done', 'release', 'rename', 'drop', 'sync'].includes(verb)) {
    console.error('usage: bank backlog <list|add|claim|done|release|rename|drop|sync> [args]; add: bank backlog add "<title>" --kind <fix|feat|chore|decision> [--parent <id>]; sync [--bg]');
    return 2;
  }
  if (verb === 'sync') return await syncVerb(proj, allRest.includes('--bg'));
  try { return backlogCmd(proj, allRest); } catch (e) { console.error(`bank: backlog: ${e.message}`); return 2; }
}

// `backlog sync [--bg]`: exit 0 always. The cold sync module loads only in the foreground branch.
async function syncVerb(proj, bg) {
  if (!proj || !isProjectName(proj)) { console.error('bank: backlog sync: no project'); return 0; }
  if (bg) {
    try {
      const c = spawn(process.execPath, [fileURLToPath(new URL('../bank.mjs', import.meta.url)), 'backlog', 'sync', '--project', proj], { detached: true, stdio: 'ignore', env: process.env });
      c.on('error', e => console.error(`bank: backlog sync --bg: ${e.message}`));
      c.unref();
    } catch (e) { console.error(`bank: backlog sync --bg: ${e.message}`); }
    await new Promise(r => setTimeout(r, cfg('timeouts.bg_settle_ms')));
    return 0;
  }
  try {
    const { syncBacklog } = await import('./backlog-sync.mjs');
    for (const l of syncBacklog(proj).lines) console.log(l);
  } catch (e) { console.error(`bank: backlog sync: ${e.message}`); }
  return 0;
}
