// Backlog items (list/add/claim/done/release/drop) and claim keys. Used by: bin/bank.mjs backlog, bin/context.mjs, bin/curate-commit.mjs, bin/curate-todos.mjs, bin/curate-verify.mjs, bin/guards.mjs, bin/serve.mjs; the only module that knows the backlog file layout (ADR 0034)
import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync, renameSync, rmSync, linkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, git, branch, isDir, load2, load, clip } from './paths.mjs';
import { today } from './time.mjs';

export const claimKey = () => branch() || `dir:${git('rev-parse', '--show-toplevel') || process.cwd()}`; // detached HEAD / no git: repo top or cwd

// Backlog (ADR 0034): work/<p>/backlog/<id>.md = item, <id>.claim = taken, done/<id>-<date>.md = closed.
// ponytail: single machine (hard link on one fs); claim binds only callers of `backlog claim`; ids = title slugs.
export const bdir = proj => join(BANK, 'work', proj, 'backlog');
export const itemPath = (proj, id) => join(bdir(proj), id + '.md');
export const claimPath = (proj, id) => join(bdir(proj), id + '.claim');
export const itemRel = (proj, id) => `work/${proj}/backlog/${id}.md`; // bank-relative, '/' separators
export const bdirRel = proj => `work/${proj}/backlog/`;
export const isOpen = (proj, id) => existsSync(itemPath(proj, id));
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// id => closed under work/<p>/backlog/done/<id>-<YYYY-MM-DD>.md (dir listed once; missing dir = none)
export const doneChecker = proj => {
  const d = join(bdir(proj), 'done');
  const names = existsSync(d) ? readdirSync(d) : [];
  return id => {
    const re = new RegExp(`^${esc(id)}-\\d{4}-\\d{2}-\\d{2}\\.md$`);
    return names.some(n => re.test(n));
  };
};
// todo targets with no open backlog file that are closed under backlog/done/
export const closedTargets = (p, todos) => {
  const isDone = doneChecker(p);
  return new Set(todos.map(t => t.target).filter(id => !isOpen(p, id) && isDone(id)));
};
// id of the open item whose claim content equals owner, else '' (leftover claim without an open item = unclaimed)
export const claimedBy = (proj, owner) => {
  const d = bdir(proj);
  let ents; try { ents = readdirSync(d); } catch { ents = []; }
  const f = ents.find(f => f.endsWith('.claim') && ents.includes(`${f.slice(0, -6)}.md`)
    && readFileSync(join(d, f), 'utf8').trim() === owner);
  return f ? f.slice(0, -6) : '';
};
// bank-relative path -> { proj, done } when inside a project backlog (done = under done/), else null
export const backlogOf = rel => {
  const m = rel.match(/^work\/([^/]+)\/backlog\//);
  return m ? { proj: m[1], done: /^work\/[^/]+\/backlog\/done\//.test(rel) } : null;
};
export const slug = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
export const okId = id => /^[a-z0-9][a-z0-9-]*$/.test(id);
export function items(proj) {
  const d = bdir(proj);
  if (!existsSync(d)) return [];
  const fs = readdirSync(d);
  const open = fs.filter(x => x.endsWith('.md') && x !== 'README.md' && !isDir(join(d, x)));
  return open.map(f => {
    const id = f.slice(0, -3), p = load(join(d, f));
    const title = p?.body.split('\n').find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || id;
    const todos = (p?.body || '').split('\n').map(l => l.match(/^\s*-\s*\[ \]\s*(.*)$/)).filter(Boolean).map(m => m[1]);
    const cfile = claimPath(proj, id);
    const owner = fs.includes(`${id}.claim`) ? (load2(cfile).trim() || '?') : '';
    const blocked = todos.length > 0 && todos[0].includes('(blocked:');
    const parked = todos.length > 0 && todos.every(t => / when /.test(t));
    const trigger = todos[0]?.includes(' when ') ? todos[0].slice(todos[0].indexOf(' when ') + 6).trim() : '';
    return { id, title, todos, owner, blocked, parked, trigger, body: p?.body || '' };
  });
}
export const byTaken = (x, y) => (x.owner ? 0 : 1) - (y.owner ? 0 : 1) || x.id.localeCompare(y.id); // taken first, then id (ADR 0034; prio dropped 2026-10-25)
export const itemLine = x => {
  const showTitle = slug(x.title) !== x.id;
  const tags = (x.owner ? `  [taken: ${clip(x.owner, 40)}]` : '') + (x.blocked ? ' [blocked]' : '') + (x.parked ? ` [parked: when ${clip(x.trigger, 40)}]` : '');
  const head = `- ${x.id}`;
  return head + (showTitle ? `: ${clip(x.title, Math.max(10, 110 - head.length - 2 - tags.length))}` : '') + tags; // ponytail: title gets what is left of 110 (min 10), tags never clipped; keeps 30 lines ~3.3k of OUT_MAX
};

export function backlogCmd(proj, [verb, ...args]) {
  const d = bdir(proj), p = id => itemPath(proj, id), c = id => claimPath(proj, id);
  const flag = k => { const i = args.indexOf(k); return i < 0 ? '' : args[i + 1]; };
  const positional = [];
  // unknown flags are skipped but their values are not: `add --prio 1 "T"` titles the item "1" (kept by user choice, 2026-10-25)
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { if (['--id', '--source', '--intent'].includes(args[i])) i++; continue; }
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
    const title = a.replace(/\s+/g, ' ').trim(), id = flag('--id') || slug(title); // one line: a newline must not inject Todo lines
    if (!okId(id)) { console.error(`bank: backlog: bad id '${id}' (give --id <a-z0-9->)`); return 2; }
    const source = (flag('--source') || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim();
    const intent = (flag('--intent') || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim();
    if (existsSync(p(id))) { console.error(`${id} exists; pick another --id`); return 2; }
    mkdirSync(d, { recursive: true }); rmSync(c(id), { force: true }); // leftover claim of a finished item
    try {
      writeFileSync(p(id), `---\ncreated: ${today()}\n${source ? `source: ${source}\n` : ''}---\n# ${title}\nIntent:${intent ? ` ${intent}` : ''}\nTodo:\n`, { flag: 'wx' });
    } catch (e) {
      if (e.code === 'EEXIST') { console.error(`${id} exists; pick another --id`); return 2; }
      throw e;
    }
    console.log(id); return 0;
  }
  if (!okId(a) || !existsSync(p(a))) { console.error(`unknown item ${a}; run backlog list`); return 2; }
  if (verb === 'claim') {
    // no --force here (checked only for release/drop/done below): a stale claim is cleared by `release <id> --force`, then claim again
    const [gd, cd] = git('rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir').split('\n'); // ponytail: fails open (git error/timeout, non-git cwd, `worktree add -f` same branch,
    // two sessions in the same linked worktree); upgrade: per-session key
    if (gd && gd === cd) { console.error(`bank: backlog: ${a}: main checkout refused; git -C ${git('rev-parse', '--show-toplevel') || '.'} worktree add .worktrees/<branch> -b <branch>, then claim ${a} from there`); return 1; }
    const me = claimKey(), t = join(d, `.tmp-${process.pid}-${Date.now()}`);
    writeFileSync(t, me + '\n');
    try {
      linkSync(t, c(a));
      if (!existsSync(p(a))) { unlinkSync(c(a)); console.error(`bank: backlog: ${a} was just done`); return 2; }
      console.log(`claimed ${a} by ${me}`);
      return 0;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const owner = existsSync(c(a)) ? load2(c(a)).trim() : '';
      if (owner === me) { console.log(`claimed ${a} by ${me}`); return 0; }
      console.log(`${a} taken by ${owner}`);
      return 1;
    } finally {
      try { unlinkSync(t); } catch {}
    }
  }
  const prev = load2(c(a)).trim();
  // checks the claim file, not the branch: deleting a stale branch does not clear the claim, --force stays required
  if (prev && prev !== claimKey() && !args.includes('--force')) { console.log(`${a} taken by ${prev}; --force only if that branch is gone`); return 1; }
  const hl = load2(p(a)).match(/^Handoff:[ \t]*(\S+)/m)?.[1] || ''; // read before the item is moved/removed
  const rmHandoff = () => {
    const own = hl.match(/^work\/([^/]+)\/handoff\/([^/]+\.md)$/), via = own?.[1] === proj ? own[2] : ''; // Handoff: line inside this project's handoff dir wins
    const nm = via || (prev && !prev.startsWith('dir:') && !prev.split('/').includes('..') ? `${prev}.md` : ''); // else claim branch; skip dir: keys and path tricks
    const h = join(d, '..', 'handoff', nm), hasH = nm && existsSync(h);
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
    // no reopen verb: reopen = move the file back from done/ by hand, then claim again
    const id = a;
    const date = today();
    const rel = join('done', `${id}-${date}.md`), dest = join(d, rel);
    if (existsSync(dest)) { console.error(`${id} already marked done`); return 2; }
    mkdirSync(join(d, 'done'), { recursive: true });
    renameSync(p(a), dest);
    rmSync(c(a), { force: true });
    const hasH = rmHandoff();
    console.log(`done ${a} -> ${rel}${hasH ? ' (handoff removed)' : ''}`);
    return 0;
  }
  return 2;
}
