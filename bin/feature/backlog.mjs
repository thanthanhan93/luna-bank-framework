// backlogCmd: the `backlog list|add|claim|release|rename|drop|done` flows (a feature after migration step 4). Layout, ids and claim keys live in bin/entity/backlog.mjs; handoff paths in bin/entity/handoff.mjs.
import { existsSync, mkdirSync, writeFileSync, appendFileSync, renameSync, rmSync, linkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { git, project } from '../infra/git.mjs';
import { load2 } from '../infra/fs.mjs';
import { today } from '../infra/time.mjs';
import { isProjectName } from '../entity/project.mjs';
import { claimKey, linkText, doneLine, ownerOf, bdir, itemPath, claimPath, items, byTaken, itemLine, isOpen, doneChecker, slug, okId, okNewId, ID_MAX, KINDS } from '../entity/backlog.mjs';
import { handoffPath, handoffName } from '../entity/handoff.mjs';

const ADD_USAGE = `usage: bank backlog add "<title> (<=5 words)" --kind <${KINDS.join('|')}> [--parent <id>] [--id <id>] [--source <s>] --intent "<finish line>"`;
const DONE_REMINDER = 'reminder: update the session log in place; run log-close <logfile> if the user says the session is finished';

export function backlogCmd(proj, [verb, ...args]) {
  if (!proj || !isProjectName(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); return 2; }
  const d = bdir(proj), p = id => itemPath(proj, id), c = id => claimPath(proj, id);
  const flag = k => { const i = args.indexOf(k); return i < 0 ? '' : args[i + 1]; };
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { if (['--id', '--source', '--intent', '--kind', '--parent', '--evidence'].includes(args[i])) i++; continue; }
    positional.push(args[i]);
  }
  const a = positional[0];
  if (verb === 'list') {
    const all = items(proj);
    all.sort(byTaken);
    for (const x of all) console.log(itemLine(x));
    return 0;
  }
  if (!a) { console.error(`bank: backlog ${verb}: missing <id|title> (an argument starting with -- is read as a flag)`); return 2; }
  if (verb === 'add') {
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
  if (!okId(a) || !existsSync(p(a))) { console.error(`unknown item ${a}; run backlog list`); return 2; }
  if (verb === 'claim') {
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
  if (verb === 'rename') {
    const b = positional[1];
    if (!b || !okNewId(b)) { console.error(`bank: backlog rename: <new-id> must use a-z0-9- (<=${ID_MAX} chars)`); return 2; }
    if (existsSync(p(b))) { console.error(`${b} exists; pick another <new-id>`); return 2; }
    const owner = ownerOf(proj, a); // the link file holds the branch, not the id: it moves with the item
    if (owner && owner !== claimKey() && !args.includes('--force')) { console.log(`${a} taken by ${owner}; --force only if that session has no use of the old id`); return 1; }
    rmSync(c(b), { force: true }); // leftover claim of a finished item
    renameSync(p(a), p(b));
    if (owner) renameSync(c(a), c(b));
    console.log(`renamed ${a} -> ${b}${owner ? ` (${owner})` : ''}`);
    return 0;
  }
  const prev = ownerOf(proj, a);
  if (prev && prev !== claimKey() && !args.includes('--force')) { console.log(`${a} taken by ${prev}; --force only if that branch is gone`); return 1; }
  const hl = load2(p(a)).match(/^Handoff:[ \t]*(\S+)/m)?.[1] || ''; // read before the item is moved/removed
  const rmHandoff = () => {
    const nm = handoffName(proj, hl, prev); // Handoff: line inside this project's handoff dir wins, else the claim branch
    const h = handoffPath(proj, nm), hasH = nm && existsSync(h);
    if (hasH) rmSync(h, { force: true });
    return hasH;
  };
  if (verb === 'release') {
    rmSync(c(a), { force: true });
    console.log(`released ${a}${prev ? ` (${prev})` : ''}`);
    return 0;
  }
  if (verb === 'drop') {
    rmSync(p(a), { force: true });
    rmSync(c(a), { force: true });
    const hasH = rmHandoff();
    console.log(`dropped ${a}${prev ? ` (${prev})` : ''}${hasH ? ' (handoff removed)' : ''}`);
    return 0;
  }
  if (verb === 'done') {
    const id = a;
    const ev = flag('--evidence'); // first --evidence wins; a value starting with -- is a flag, not a path
    if (args.includes('--evidence') && (!ev || ev.startsWith('--'))) { console.error('bank: backlog done: --evidence needs a path'); return 2; }
    const date = today();
    const rel = join('done', `${id}-${date}.md`), dest = join(d, rel);
    if (existsSync(dest)) { console.error(`${id} already marked done`); return 2; }
    mkdirSync(join(d, 'done'), { recursive: true });
    renameSync(p(a), dest);
    if (ev) appendFileSync(dest, `\n${doneLine(ev, prev)}\n`); // after the move: never into the open item
    rmSync(c(a), { force: true });
    const hasH = rmHandoff();
    console.log(`done ${a} -> ${rel}${hasH ? ' (handoff removed)' : ''}`);
    console.log(DONE_REMINDER);
    return 0;
  }
  return 2;
}

// `bank backlog <verb> [--project p]`: project and verb check, error mapping (moved from bin/cmd/backlog.mjs). Returns the exit code.
export function backlogMain([sub, ...rest]) {
  const allRest = [sub, ...rest].filter(Boolean);
  const i = allRest.indexOf('--project'), proj = i >= 0 ? allRest.splice(i, 2)[1] : project();
  const verb = allRest[0];
  if (!verb || !['list', 'add', 'claim', 'done', 'release', 'rename', 'drop'].includes(verb)) {
    console.error('usage: bank backlog <list|add|claim|done|release|rename|drop> [args]; add: bank backlog add "<title>" --kind <fix|feat|chore|decision> [--parent <id>]');
    return 2;
  }
  try { return backlogCmd(proj, allRest); } catch (e) { console.error(`bank: backlog: ${e.message}`); return 2; }
}
