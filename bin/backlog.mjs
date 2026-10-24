import { existsSync, readdirSync, mkdirSync, writeFileSync, renameSync, rmSync, statSync, linkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { BANK, git, project, isDir, load2, load, clip } from './paths.mjs';

export const branch = () => { const b = git('symbolic-ref', '--short', '-q', 'HEAD'); return b && !b.split('/').includes('..') ? b : ''; };
export const claimKey = () => branch() || `dir:${git('rev-parse', '--show-toplevel') || process.cwd()}`; // detached HEAD / no git: repo top or cwd

// Backlog (ADR 0034): work/<p>/backlog/<id>.md = item, <id>.claim = taken, done/<id>-<date>.md = closed.
// ponytail: single machine (hard link on one fs); claim binds only callers of `backlog claim`; ids = title slugs.
export const bdir = proj => join(BANK, 'work', proj, 'backlog');
export const slug = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
export const okId = id => /^[a-z0-9][a-z0-9-]*$/.test(id);
export function items(proj) {
  const d = bdir(proj);
  if (!existsSync(d)) return [];
  const fs = readdirSync(d);
  const open = fs.filter(x => x.endsWith('.md') && x !== 'README.md' && !isDir(join(d, x)));
  return open.map(f => {
    const id = f.slice(0, -3), p = load(join(d, f)), fm = p?.fm || {};
    const title = p?.body.split('\n').find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || id;
    const todos = (p?.body || '').split('\n').map(l => l.match(/^\s*-\s*\[ \]\s*(.*)$/)).filter(Boolean).map(m => m[1]);
    const cfile = join(d, `${id}.claim`);
    const owner = fs.includes(`${id}.claim`) ? (load2(cfile).trim() || '?') : '';
    const blocked = todos.length > 0 && todos[0].includes('(blocked:');
    const parked = todos.length > 0 && todos.every(t => / when /.test(t));
    const trigger = todos[0]?.includes(' when ') ? todos[0].slice(todos[0].indexOf(' when ') + 6).trim() : '';
    return { id, prio: Number(fm.prio) || 2, title, todos, owner, blocked, parked, trigger, body: p?.body || '' };
  });
}
export const byTaken = (x, y) => (x.owner ? 0 : 1) - (y.owner ? 0 : 1) || x.prio - y.prio || x.id.localeCompare(y.id); // taken first, prio, id (ADR 0034)
export const itemLine = x => {
  const showTitle = slug(x.title) !== x.id;
  const tags = (x.owner ? `  [taken: ${clip(x.owner, 40)}]` : '') + (x.blocked ? ' [blocked]' : '') + (x.parked ? ` [parked: when ${clip(x.trigger, 40)}]` : '');
  const head = `- ${x.id}`;
  return head + (showTitle ? `: ${clip(x.title, Math.max(10, 110 - head.length - 2 - tags.length))}` : '') + tags; // ponytail: title gets what is left of 110 (min 10), tags never clipped; keeps 30 lines ~3.3k of OUT_MAX
};

export function backlogCmd(proj, [verb, ...args]) {
  const d = bdir(proj), p = id => join(d, `${id}.md`), c = id => join(d, `${id}.claim`);
  const flag = k => { const i = args.indexOf(k); return i < 0 ? '' : args[i + 1]; };
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { if (['--id', '--prio', '--source'].includes(args[i])) i++; continue; }
    positional.push(args[i]);
  }
  const a = positional[0];
  if (verb === 'list') {
    const all = items(proj);
    all.sort(byTaken);
    for (const x of all) console.log(itemLine(x));
    return 0;
  }
  if (verb === 'clean') {
    const curP = project();
    if (!curP || curP !== proj) { console.log(`clean: skipped; run from ${proj} repo`); return 0; }
    const apply = args.includes('--apply');
    const cfiles = existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.claim')).sort() : [];
    const claims = cfiles.map(f => ({ id: f.slice(0, -6), cfile: join(d, f), branch: load2(join(d, f)).trim() })).filter(x => x.branch && !x.branch.startsWith('dir:'));
    if (!claims.length) { console.log('clean: no claims'); return 0; }
    // ponytail: gh --limit 200 ceiling (PRs merged earlier are not seen); upgrade: per-branch gh pr list --head
    let prs, wtOut;
    try {
      const out = execFileSync('gh', ['pr', 'list', '--state', 'merged', '--json', 'headRefName,number,mergedAt', '--limit', '200'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 });
      prs = JSON.parse(out);
      if (!Array.isArray(prs)) throw new Error('non-JSON output');
    } catch (e) { console.error(`bank: backlog clean: gh failed: ${e.message}`); return 1; }
    try { wtOut = execFileSync('git', ['worktree', 'list', '--porcelain'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000 }).trim(); } catch { wtOut = ''; }
    if (!wtOut) { console.error('bank: backlog clean: git worktree list empty'); return 1; }
    const wtBranches = new Set(wtOut.split('\n').filter(l => l.startsWith('branch refs/heads/')).map(l => l.slice(18)));
    const actions = [];
    for (const { id, cfile, branch } of claims) {
      let mtime = 0; try { mtime = statSync(cfile).mtimeMs; } catch {}
      const pr = prs.find(x => x.headRefName === branch && Date.parse(x.mergedAt) > mtime);
      if (pr) actions.push({ type: 'done', id, branch, pr: pr.number });
      else if (!wtBranches.has(branch)) actions.push({ type: 'release', id, branch });
    }
    if (!actions.length) { console.log('clean: all claims active'); return 0; }
    for (const act of actions) {
      if (act.type === 'done') {
        if (apply) backlogCmd(proj, ['done', act.id, '--force']);
        else console.log(`would done ${act.id} (PR #${act.pr})`);
      } else if (act.type === 'release') {
        if (apply) backlogCmd(proj, ['release', act.id, '--force']);
        else console.log(`would release ${act.id} (no worktree: ${act.branch})`);
      }
    }
    if (!apply) console.log('dry run; rerun with --apply');
    return 0;
  }
  if (!a) { console.error(`bank: backlog ${verb}: missing <id|title> (an argument starting with -- is read as a flag)`); return 2; }
  if (verb === 'add') {
    const title = a.replace(/\s+/g, ' ').trim(), id = flag('--id') || slug(title); // one line: a newline must not inject Todo lines
    if (!okId(id)) { console.error(`bank: backlog: bad id '${id}' (give --id <a-z0-9->)`); return 2; }
    const prio = [1, 2, 3].includes(Number(flag('--prio'))) ? Number(flag('--prio')) : 2;
    const source = (flag('--source') || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim();
    if (existsSync(p(id))) { console.error(`${id} exists; pick another --id`); return 2; }
    mkdirSync(d, { recursive: true }); rmSync(c(id), { force: true }); // leftover claim of a finished item
    try {
      writeFileSync(p(id), `---\ncreated: ${new Date().toISOString().slice(0, 10)}\nprio: ${prio}\n${source ? `source: ${source}\n` : ''}---\n# ${title}\nIntent:\nTodo:\n`, { flag: 'wx' });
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
    const id = a;
    const date = new Date().toISOString().slice(0, 10);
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
