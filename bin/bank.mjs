#!/usr/bin/env node
// Memory bank CLI; usage: see end of file. Spec: docs/spec/memory/{README,adapters}.md.
import { readFileSync, readdirSync, openSync, readSync, fstatSync, closeSync, existsSync, mkdirSync, writeFileSync, renameSync, rmSync, chmodSync, appendFileSync, statSync, realpathSync, linkSync, unlinkSync } from 'node:fs';
import { join, basename, dirname, resolve, relative, matchesGlob, sep, isAbsolute } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse, isCuratedText, curatedTokens } from './frontmatter.mjs'; // separate module: search.mjs needs it and bank.mjs awaits an import of search.mjs

const RULES_MAX = 100, INDEX_MAX = 120, INDEX_W = 80, ITEM_WARN = 20, BACKLOG_MAX = 30, OUT_MAX = 10000, OUT_WARN = 9000, OC_WARN = 16000, OC_MAX = 20000, CURATE_AT = 5;
const REPEAT_AT = 3, INTERRUPT_AT = 3, WAIT_AT = 120, ERROR_AT = 3; // log-stub signal thresholds (counts; wait in seconds)
const USER_MAX = 8, ASSISTANT_MAX = 10; // stub bounds: user lines kept, assistant excerpt lines
const CTX_WARN = 150000, CTX_TAIL = 1 << 20; // context-guard: warn at tokens (user choice 2026-10-17); transcript bytes read from the end
const LOG_FRESH = 45 * 60 * 1000, TRANSCRIPT_FRESH = 60 * 60 * 1000; // curate prep skip thresholds: log mtime 45m, transcript mtime 1h
const CLOSED_TOLERANCE = 5000; // closed log/stub mtime tolerance: within 5s of closed stamp skips the wait
// Bank: $MEMORY_BANK > ~/.config/luna-bank/bank (symlink made by `bank setup`) > ~/bank
const cfgBank = () => { try { return realpathSync(join(homedir(), '.config', 'luna-bank', 'bank')); } catch { return ''; } };
export const BANK = process.env.MEMORY_BANK || cfgBank() || join(homedir(), 'bank');
const MIRROR = '.claude/rules/bank/';

const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim(); } catch { return ''; } };
const project = () => {
   const g = git('rev-parse', '--path-format=absolute', '--git-common-dir'); if (!g) return '';
  if (g.includes('/.git/modules/')) return basename(g); // submodule
  return basename(g) === '.git' ? basename(dirname(g)) : basename(g).replace(/\.git$/, ''); // bare repo: proj.git -> proj
};
const mds = d => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.md')).sort() : [];
// .md files under d (relative paths); symlinked dirs are not followed (readdirSync recursive follows them and loops).
// A symlinked .md counts only when its realpath is a file inside the walked root (same rule as search).
const inRoot = (root, f) => { try { const rp = realpathSync(f); return statSync(rp).isFile() && rp.startsWith(realpathSync(root) + sep); } catch { return false; } };
const mdsDeep = (d, rel = '', root = d) => existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? mdsDeep(join(d, e.name), `${rel}${e.name}/`, root) : e.name.endsWith('.md') && inRoot(root, join(d, e.name)) ? [rel + e.name] : []).sort() : [];
const branch = () => { const b = git('symbolic-ref', '--short', '-q', 'HEAD'); return b && !b.split('/').includes('..') ? b : ''; };
const claimKey = () => branch() || `dir:${git('rev-parse', '--show-toplevel') || process.cwd()}`; // detached HEAD / no git: repo top or cwd
const isDir = p => { try { return statSync(p).isDirectory(); } catch { return false; } }; // broken symlink -> false
export const dirs = d => existsSync(d) ? readdirSync(d).filter(f => isDir(join(d, f))) : [];
const load2 = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const clip = (s, n = INDEX_W) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const load = file => { try { return parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`bank: skipped ${file}: ${e.code || e.message}`); return null; } };

export { parse };

// Set/replace flat frontmatter keys (creates the block when missing).
export function setFm(content, kv) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  let fm = m ? m[1] : '';
  for (const [k, v] of Object.entries(kv)) {
    const re = new RegExp(`^${k}:[^\\r\\n]*`, 'm');
    fm = re.test(fm) ? fm.replace(re, () => `${k}: ${v}`) : (fm.trimEnd() ? `${fm.trimEnd()}\n${k}: ${v}` : `${k}: ${v}`);
  }
  return `---\n${fm.trimEnd()}\n---\n${m ? content.slice(m[0].length) : content}`;
}
export const setClosedFrontmatter = (content, iso = new Date().toISOString(), extra = {}) => setFm(content, { closed: iso, ...extra });

export function closeLogFile(file, iso = new Date().toISOString(), extra = {}) {
  if (!file || !existsSync(file)) throw new Error(`file not found: ${file}`);
  writeFileSync(file, setClosedFrontmatter(readFileSync(file, 'utf8'), iso, extra));
}
const hasPaths = fm => fm && fm.paths && fm.paths.length;
const cap = (s, max = OUT_MAX) => { // must stay < max chars (check fails at >=); opencode `rules --global` passes OC_MAX (no per-command hook cap; check bounds rules+index total)
  if (s.length < max) return s;
  let n = max - 40;
  if (/[\ud800-\udbff]/.test(s[n - 1])) n--;
  return s.slice(0, n) + '\n[truncated to output cap]\n';
};
const lines = (t, skip) => t.replace(/\n$/, '').split('\n').filter(l => !skip?.test(l)).length;

function rulesOf(scope) {
  return mds(join(BANK, 'rules', scope)).map(f => [join('rules', scope, f), load(join(BANK, 'rules', scope, f))]).filter(([, p]) => p);
}
const plainRules = scope => rulesOf(scope).filter(([, p]) => !hasPaths(p.fm));

// Stubs counted apart: curate waits 1h on them (live transcript), so they never trigger the y/n prompt.
const isStub = f => /^\d{4}-\d\d-\d\d-\d{4}-stub-[\w-]+\.md$/.test(f);
const isCurated = f => isCuratedText(load2(f)); // marker written by `curate commit` (curated: <run-id> [<hash>]); a log edited since is uncurated
function logs(proj) {
  const all = mds(join(BANK, 'work', proj, 'log')).filter(f => !isCurated(join(BANK, 'work', proj, 'log', f)));
  return { real: all.filter(f => !isStub(f)).map(f => (f.match(/^\d{4}-\d{2}-\d{2}/) || ['?'])[0]).sort(), stubs: all.filter(isStub).length };
}

function findRepoRoot(proj, noRel = false) {
  const logDir = join(BANK, 'work', proj, 'log');
  const top = raw => { // nearest existing ancestor -> git toplevel
    let d = raw.startsWith('~') ? join(homedir(), raw.slice(1)) : raw;
    while (d && d !== dirname(d) && !existsSync(d)) d = dirname(d);
    return d && existsSync(d) ? git('-C', isDir(d) ? d : dirname(d), 'rev-parse', '--show-toplevel') : '';
  };
  const files = mds(logDir).sort((x, y) => isStub(y) - isStub(x)); // stubs first, then any log's frontmatter cwd:
  for (const f of files) {
    const c = load2(join(logDir, f)), raw = (isStub(f) ? c.match(/^cwd:\s*(.*)$/m)?.[1] : parse(c).fm?.cwd)?.trim();
    if (raw) { const root = top(raw); if (root) return root; }
  }
  const ovPath = join(BANK, 'knowledge', proj, 'overview.md');
  if (existsSync(ovPath)) {
    const src = [].concat(load(ovPath)?.fm?.source || []).join(' ');
    const m = src.match(/(?:~|\/)[^\s;:,]+/);
    if (m) { const root = top(m[0]); if (root) return root; }
    const rel = src.split(/[\s;,]+/).find(t => /^[\w.@-]+(?:\/[\w.@-]+)+$/.test(t));
    if (rel && !noRel) { // relative source: try known clone roots
      const bases = [join(homedir(), 'workspace'), homedir(), ...dirs(join(BANK, 'work')).filter(o => o !== proj).map(o => findRepoRoot(o, true)).filter(Boolean).map(r => dirname(r))];
      const segs = rel.split('/'), tails = segs.map((_, i) => segs.slice(i).join('/')).filter(t => t.includes('/')); // also drop leading segments (group/repo/README.md -> repo/README.md)
      for (const base of bases) for (const t of tails) {
        let d = join(base, t);
        while (d !== base && !existsSync(d)) d = dirname(d);
        if (d !== base) { const root = git('-C', isDir(d) ? d : dirname(d), 'rev-parse', '--show-toplevel'); if (root) return root; }
      }
    }
  }
  return '';
}

function extractSignals(content) {
  const m = content.match(/^\s*signals:\s*$/m);
  if (!m) return '';
  const lines = content.slice(m.index + m[0].length).split('\n');
  const sigs = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (sigs.length > 0) break;
      continue;
    }
    if (trimmed.startsWith('-')) {
      sigs.push(trimmed.replace(/^-\s*/, ''));
    } else {
      break;
    }
  }
  return sigs.join('; ');
}

// Lines of a stub section (`user:`, `denied:`, `bank writes:`, `assistant final:`): the `- ` items right after the header.
function stubSection(content, name) {
  const m = content.match(new RegExp(`^${name}:\\s*$`, 'm'));
  if (!m) return [];
  const out = [];
  for (const l of content.slice(m.index + m[0].length).split('\n').slice(1)) { if (!l.startsWith('- ')) break; out.push(l); }
  return out;
}

// Freshness of a log/stub, shared by `curate prep` and `curate prep --units`: fresh = open session (mtime < LOG_FRESH, not closed); liveTr = stub of a session whose transcript is still moving. null when unreadable.
export function logState(fullPath, f, p, now = Date.now()) {
  let st; try { st = statSync(fullPath); } catch { return null; }
  const fileAgeMs = now - st.mtimeMs, closedMs = p?.fm?.closed ? Date.parse(p.fm.closed) : NaN;
  const isClosed = Number.isFinite(closedMs) && (isStub(f) || st.mtimeMs <= closedMs + CLOSED_TOLERANCE); // a closed stub stays closed whatever touched its mtime (git/copy); logs can be edited after close
  let liveTr = false;
  if (isStub(f) && !isClosed) {
    const tr = p?.raw?.match(/^transcript:\s*(.*)$/m)?.[1]?.trim() || '', x = tr.startsWith('~') ? join(homedir(), tr.slice(1)) : tr;
    let ts = null; if (tr && tr !== '?' && !tr.startsWith('opencode ') && existsSync(x)) try { ts = statSync(x); } catch {}
    liveTr = (ts ? now - ts.mtimeMs : fileAgeMs) < TRANSCRIPT_FRESH;
  }
  return { st, fileAgeMs, closedMs, isClosed, fresh: !isClosed && fileAgeMs < LOG_FRESH, liveTr };
}
// Stub with nothing to curate (same decision as legacy prep's noise/no-log drop; a stub whose log covers the session counts only by its signals).
export function stubNoise(content) {
  const header = (parse(content).body.split('\n').find(l => l.trim())) || '';
  if (extractSignals(content)) return false;
  if (header.includes('transcript for signals only') || header.includes('session wrote a log')) return true;
  const turns = content.match(/^user turns:\s*(\d+)/m), tools = +(content.match(/^tool uses:\s*(\d+)/m)?.[1] ?? 1);
  return !!turns && !(+turns[1] > 1 || tools > 0 || stubSection(content, 'bank writes').length);
}

function curatePrepProject(proj, dry = false) {
  const logDir = join(BANK, 'work', proj, 'log');
  const allFiles = mds(logDir);
  const now = Date.now();
  const kept = [];
  const skipCounts = {};
  const addSkip = k => { skipCounts[k] = (skipCounts[k] || 0) + 1; };

  for (const f of allFiles) {
    const fullPath = join(logDir, f);
    const p = load(fullPath), S = logState(fullPath, f, p, now);
    if (!S) { addSkip('unreadable'); continue; }
    if (p && isCuratedText(p.raw)) { addSkip('curated'); continue; } // already curated and unchanged
    const { fileAgeMs, closedMs, isClosed } = S;
    if (S.fresh) {
      addSkip('fresh');
      continue;
    }
    const relPath = join('work', proj, 'log', f);
    if (isStub(f)) {
      let content = p?.raw ?? '';
      const detail = c => ['user', 'assistant final', 'denied', 'bank writes'].flatMap(n => stubSection(c, n).map(l => `\n  ${n}: ${l.slice(2)}`)).join('');
      let header = (p?.body ?? '').split('\n').find(l => l.trim()) || '';
      const hasLog = header.includes('transcript for signals only') || header.includes('session wrote a log');
      if (hasLog) { // the log covers the session: only its signals matter
        const sg = extractSignals(content);
        if (sg) kept.push({ f, relPath, line: `signals ${f}: ${sg}${detail(content)}` });
        continue;
      }
      const sid = content.match(/^session:\s*(.*)$/m)?.[1]?.trim() || '';
      const tr = content.match(/^transcript:\s*(.*)$/m)?.[1]?.trim() || '';
      const isOpencode = tr.startsWith('opencode ') || (sid.startsWith('ses_') && tr.includes('opencode'));
      const trExpanded = !isOpencode && tr.startsWith('~') ? join(homedir(), tr.slice(1)) : tr;
      let trStat = null;
      if (!isOpencode && tr && tr !== '?' && existsSync(trExpanded)) {
        try { trStat = statSync(trExpanded); } catch {}
      }
      const liveTr = !isClosed && (trStat ? now - trStat.mtimeMs : fileAgeMs) < TRANSCRIPT_FRESH;
      // Rescan from the transcript: late log (resumed/forked after SessionEnd, same id; transcript newer than `closed:`) or old-format stub (no `user turns:`).
      const late = trStat && header.includes('session left no log') && Number.isFinite(closedMs) && trStat.mtimeMs > closedMs;
      const rescan = trStat && sid && (late || !/^user turns:/m.test(content));
      // A rescan runs a fake SessionEnd that closes the session's logs: never on a live/resumed session.
      if (liveTr || (rescan && now - trStat.mtimeMs < TRANSCRIPT_FRESH)) { addSkip('live-transcript'); continue; }
      if (rescan) {
        const hk = { session_id: sid, transcript_path: trExpanded, hook_event_name: 'SessionEnd', _rescan: true, _cwd: content.match(/^cwd:\s*(.*)$/m)?.[1]?.trim(), _branch: content.match(/^branch:\s*(.*)$/m)?.[1]?.trim() };
        let sc = null; try { sc = scanSession(hk, proj, logDir); } catch {}
        if (sc?.wrote) { if (!dry) { try { stubRun(hk, proj); } catch {} } continue; }
        if (sc) {
          if (!dry && !extractSignals(content)) { try { stubRun(hk, proj); } catch {} const np = load(fullPath); if (np) content = np.raw; } // stub with signals: keep its recorded signals, show the fresh sections in memory only
          else content = `user turns: ${sc.turns}\ntool uses: ${sc.toolUses}\n${[['user', sc.userLines], ['assistant final', sc.asstLines], ['denied', sc.denied], ['bank writes', sc.bankWrites.map(w => `- ${w}`)]].map(([n, l]) => l.length ? `${n}:\n${l.join('\n')}\n` : '').join('')}${content}`;
        }
      }
      const sigs2 = extractSignals(content);
      if (sigs2) { kept.push({ f, relPath, line: `signals ${f}: ${sigs2}${detail(content)}` }); continue; }
      const turns = content.match(/^user turns:\s*(\d+)/m), tools = +(content.match(/^tool uses:\s*(\d+)/m)?.[1] ?? 1); // missing count (unreadable transcript) counts as work
      if (turns && (+turns[1] > 1 || tools > 0 || stubSection(content, 'bank writes').length)) { kept.push({ f, relPath, line: `stub ${f}: no log${detail(content)}` }); continue; }
      addSkip('noise'); // never deleted: /curate marks it `curated:`
    } else {
      kept.push({ f, relPath, line: `read ${f}` });
    }
  }

  for (const k of kept) console.log(k.line);

  const toReadStr = kept.length ? `${kept.length} to read` : 'nothing to read';
  const totalSkipped = Object.values(skipCounts).reduce((a, b) => a + b, 0);
  const reasonsStr = Object.entries(skipCounts).map(([k, n]) => `${n} ${k}`).join(', ');
  const skipStr = totalSkipped ? `${totalSkipped} skipped (${reasonsStr})` : '0 skipped';
  console.log(`${proj}: ${toReadStr}, ${skipStr}`);
}

// Backlog (ADR 0034): work/<p>/backlog/<id>.md = item, <id>.claim = taken, done/<id>-<date>.md = closed.
// ponytail: single machine (hard link on one fs); claim binds only callers of `backlog claim`; ids = title slugs.
const bdir = proj => join(BANK, 'work', proj, 'backlog');
const slug = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
const okId = id => /^[a-z0-9][a-z0-9-]*$/.test(id);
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
const byTaken = (x, y) => (x.owner ? 0 : 1) - (y.owner ? 0 : 1) || x.prio - y.prio || x.id.localeCompare(y.id); // taken first, prio, id (ADR 0034)
const itemLine = x => {
  const showTitle = slug(x.title) !== x.id;
  const tags = (x.owner ? `  [taken: ${clip(x.owner, 40)}]` : '') + (x.blocked ? ' [blocked]' : '') + (x.parked ? ` [parked: when ${clip(x.trigger, 40)}]` : '');
  const head = `- ${x.id}`;
  return head + (showTitle ? `: ${clip(x.title, Math.max(10, 110 - head.length - 2 - tags.length))}` : '') + tags; // ponytail: title gets what is left of 110 (min 10), tags never clipped; keeps 30 lines ~3.3k of OUT_MAX
};

function backlogCmd(proj, [verb, ...args]) {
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

// Protocol prints first; global rules only with 'global'.
const PROTOCOL = new URL('../protocol/protocol.md', import.meta.url);
const BANK_BIN = fileURLToPath(import.meta.url);
export const BANK_REF = fileURLToPath(new URL('../protocol/', import.meta.url)).replace(/\/$/, '');
export const checkProtocolRefs = (rawProto, refDir = BANK_REF) => {
  const bad = [], named = new Set();
  for (const [, ref] of rawProto.matchAll(/\$\{BANK_REF\}\/([a-zA-Z0-9._-]+\.md)/g)) {
    named.add(ref);
    if (!existsSync(join(refDir, ref))) bad.push(`protocol/protocol.md: ref \${BANK_REF}/${ref} missing`);
  }
  // a ref no trigger names is never read
  for (const f of existsSync(refDir) ? readdirSync(refDir) : []) if (f.endsWith('.md') && f !== 'protocol.md' && !named.has(f)) bad.push(`protocol/${f}: not named in protocol.md; add a "Read \${BANK_REF}/${f}" trigger`);
  return bad;
};
const protocol = () => load2(PROTOCOL).trim().replaceAll('${MEMORY_BANK:-$HOME/bank}', BANK).replaceAll('${BANK_BIN}', BANK_BIN).replaceAll('${BANK_REF}', BANK_REF); // print the resolved path
function rulesOutput(proj, global = false) {
  const out = [], add = (t, k = 'keep', rel) => out.push({ t, k, rel }); // k: keep | rule | recent | list (shed order: recent, list, then rules by order); keep parts print before rules so a cap never cuts them
  add(protocol() || `bank: protocol.md missing at ${PROTOCOL.pathname}`);
  let backlog = '';
  if (proj) {
    if (existsSync(bdir(proj))) {
      try {
        const me = claimKey();
        const all = items(proj);
        for (const x of all.filter(x => x.owner === me)) { const b = x.body.trim().split('\n').filter(l => !/^\s*- \[x\]/i.test(l)); add(`Claimed by this branch: work/${proj}/backlog/${x.id}.md\n${b.slice(0, ITEM_WARN).join('\n')}${b.length > ITEM_WARN ? '\n… (rest in the file)' : ''}`); }
        const other = all.filter(x => x.owner !== me);
        if (other.length) {
          other.sort(byTaken);
          const ls = other.slice(0, BACKLOG_MAX).map(itemLine);
          if (other.length > BACKLOG_MAX) ls.push(`…${other.length - BACKLOG_MAX} more (backlog list)`);
          backlog = `Backlog (work/${proj}/backlog/, taken first; commands in the protocol):\n` + ls.join('\n');
        }
      } catch { add('backlog: unavailable'); }
    }
    const { real, stubs } = logs(proj);
    if (real.length || stubs) add(`${real.length} session logs not curated${real.length ? ` (oldest ${real[0]})` : ''}${stubs ? `, ${stubs} stubs` : ''} → user can run /curate.` +
      (real.length >= CURATE_AT ?' At a natural pause, ask the user "Run curate now? (y/n)"; run it only on yes, never unprompted' : ''));
  }
  if (global) for (const [rel, p] of plainRules('global')) add(p.body.trim(), 'rule', rel);
  if (proj) for (const [rel, p] of plainRules(proj)) add(p.body.trim(), 'rule', rel);
  if (backlog) add(backlog, 'list');
  try { add(recentLine(), 'recent'); } catch {}
  const join_ = () => out.filter(x => x.t).map(x => x.t).join('\n\n') + '\n';
  // D18 budget: CC hook OUT_WARN; opencode OC_MAX minus the index output, so rules --global + index stays under OC_MAX (check fails there)
  const budget = global ? OC_MAX - Math.min(indexOutput(proj).length, OUT_MAX) : OUT_WARN;
  if (join_().length < budget) return join_();
  for (const k of ['recent', 'list']) { for (const x of out) if (x.k === k) x.t = ''; if (join_().length < budget) return join_(); }
  const rules = out.filter(x => x.k === 'rule');
  for (const x of rules) { x.body = x.t; x.ph = `not loaded (budget): ${join(BANK, x.rel)} - Read it when relevant`; }
  // one pass in rule order: body if it fits, else its placeholder, else collapsed to one line per dir; later rules stay collapsed (reserved room) until decided
  const st = rules.map(() => 'col');
  const apply = () => {
    const by = new Map();
    rules.forEach((x, i) => { x.t = st[i] === 'body' ? x.body : st[i] === 'ph' ? x.ph : ''; if (st[i] === 'col') { const d = dirname(join(BANK, x.rel)); by.set(d, [...(by.get(d) || []), x]); } });
    for (const [d, xs] of by) xs[0].t = `${xs.length} rules not loaded (budget): ${d}/ - Read the ones relevant`;
  };
  for (let i = 0; i < rules.length; i++) for (const k of ['body', 'ph']) { st[i] = k; apply(); if (join_().length < budget) break; st[i] = 'col'; }
  apply();
  return join_();
}

// Recent sessions (read-only, episodic memory). Sources: logs on disk, logs in `logs: snapshot` commits (deleted from disk), project repo commits.
// Time = closed: else mtime/commit date (approx), never the filename stamp. Snapshotted non-stub logs read closed: via `git show` in both modes (line and `bank recent` agree); deep only adds the `curate:` outcome lookup.
const RECENT_MAX = 400, RECENT_GIT = 15, DAY = 864e5;
const logSlug = f => f.replace(/^\d{4}-\d\d-\d\d-\d{4}-/, '').replace(/\.md$/, '');
const hhmm = t => { const d = new Date(t); const z = n => String(n).padStart(2, '0'); return `${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
export const OUTCOME_RE = /^(?:- )?(\S+\.md) (?:->|→) (.+)$/;
const closedMs = c => Date.parse(parse(c).fm?.closed) || 0;
export function recentData(days, deep = true) {
  const since = Date.now() - days * DAY, byProj = {}, add = (p, e) => (byProj[p] ||= []).push(e);
  const onDisk = new Set();
  for (const p of dirs(join(BANK, 'work'))) for (const f of mds(join(BANK, 'work', p, 'log'))) {
    const file = join(BANK, 'work', p, 'log', f); onDisk.add(`work/${p}/log/${f}`);
    let t = 0, approx = false;
    if (!isStub(f)) t = closedMs(load2(file));
    if (!t) { try { t = statSync(file).mtimeMs; } catch { continue; } approx = true; }
    const ft = load2(file), cur = isCuratedText(ft) ? curatedTokens(parse(ft).fm)[0] : '';
    if (t >= since) add(p, { t, approx, f, stub: isStub(f), state: cur ? 'curated' : 'uncurated', open: file, run: cur });
  }
  const snap = {}; // rel path -> newest snapshot {sha, t}
  const out = git('-C', BANK, 'log', `--since=${new Date(since).toISOString()}`, '--grep=^logs: snapshot', '--name-only', '--format=%x01%h %ct');
  let cur = null;
  for (const l of out.split('\n')) {
    if (l.startsWith('\x01')) { const [sha, ct] = l.slice(1).split(' '); cur = { sha, t: Number(ct) * 1000 }; continue; }
    if (cur && /^work\/[^/]+\/log\/[^/]+\.md$/.test(l) && !onDisk.has(l) && !snap[l]) snap[l] = cur;
  }
  let outcomes = {};
  const anyCur = Object.values(byProj).some(es => es.some(e => e.run));
  if (deep && (Object.keys(snap).length || anyCur)) for (const b of git('-C', BANK, 'log', `--since=${new Date(since).toISOString()}`, '--grep=^curate:', '--format=%x01%B').split('\x01').reverse())
    for (const l of b.split('\n')) { const m = l.match(OUTCOME_RE); if (m) outcomes[basename(m[1])] = m[2].trim(); }
  for (const es of Object.values(byProj)) for (const e of es) if (e.run) e.outcome = outcomes[e.f] || `run ${e.run}`;
  for (const [rel, { sha, t: ct }] of Object.entries(snap)) {
    const [, p, , f] = rel.split('/'); let t = ct, approx = true;
    if (!isStub(f)) { const c = closedMs(git('-C', BANK, 'show', `${sha}:${rel}`)); if (c) { t = c; approx = false; } }
    if (t >= since) add(p, { t, approx, f, stub: isStub(f), state: `snapshot ${sha}`, open: `git -C ${BANK} show ${sha}:${rel}`, outcome: outcomes[f] });
  }
  const me = project(), names = Object.keys(byProj).sort((a, b) => (b === me) - (a === me) || a.localeCompare(b));
  return names.map(p => ({ proj: p, entries: byProj[p].sort((a, b) => b.t - a.t) }));
}
export function recentLine(days = 2) {
  const head = `recent (${days}d): `; let stubs = 0, s = '', dropped = 0, full = true;
  for (const { proj, entries } of recentData(days, false)) {
    stubs += entries.filter(e => e.stub).length;
    const sl = entries.filter(e => !e.stub).map(e => logSlug(e.f)), shown = sl.slice(0, 5);
    shown.forEach((x, i) => {
      const piece = `${i ? ', ' : (s ? '; ' : '') + proj + ': '}${x}`;
      if (!full || head.length + s.length + piece.length > RECENT_MAX - 60) { full = false; dropped++; } else s += piece;
    });
    if (sl.length > 5) { if (full) s += `, +${sl.length - 5}`; else dropped += sl.length - 5; }
  }
  if (!s) return '';
  return `${head}${s}${dropped ? `; +${dropped} more` : ''}${stubs ? `; +${stubs} stubs` : ''} (bank recent)`;
}
function recent(days) {
  const L = [`recent (${days}d; ~ = approx time):`];
  for (const { proj, entries } of recentData(days)) {
    L.push(`${proj}:`);
    const st = entries.filter(e => e.stub);
    for (const e of entries.filter(e => !e.stub)) {
      L.push(`  ${e.approx ? '~' : ''}${hhmm(e.t)} ${logSlug(e.f)}  [${e.state}]  ${e.open}`);
      if (e.outcome) L.push(`    curated: ${clip(e.outcome, 200)}`);
    }
    if (st.length) L.push(`  stubs (pointer): ${st.length}, newest ${st[0].open}`);
  }
  if (L.length === 1) L.push('no sessions logged');
  if (git('rev-parse', '--git-dir')) {
    const c = git('log', `--since=${days} days ago`, `-n${RECENT_GIT}`, '--format=%h %s').split('\n').filter(Boolean);
    if (c.length) L.push(`repo commits (${project()}, last ${days}d):`, ...c.map(x => '  ' + clip(x, 100)));
  }
  console.log(cap(L.join('\n')));
}

function mirror(proj) {
  const top = git('rev-parse', '--show-toplevel');
  if (!proj || !top) return;
  const files = rulesOf(proj).filter(([, p]) => hasPaths(p.fm));
  const base = join(top, '.claude', 'rules'), dest = join(base, 'bank'), tmp = join(base, `.bank.tmp-${process.pid}`), old = `${dest}.old-${process.pid}`;
  if (!files.length && !existsSync(dest)) return; // don't create .claude/rules for nothing
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  for (const [path, p] of files) {
    const m = p.raw.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)[0];
    const f = join(tmp, basename(path));
    writeFileSync(f, `${m}<!-- generated from $MEMORY_BANK (${path}); edit there -->\n${p.body}`);
    chmodSync(f, 0o444);
  }
  for (let t = 0; t < 2; t++) { // swap: dest -> old, tmp -> dest, rm old; retry once
    try {
      if (existsSync(dest)) renameSync(dest, old);
      if (files.length) renameSync(tmp, dest);
      break;
    } catch (e) { if (t) console.error(`bank: mirror swap failed: ${e.message}`); }
  }
  rmSync(old, { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true });
  const ex = resolve(process.cwd(), git('rev-parse', '--git-path', 'info/exclude'));
  const cur = existsSync(ex) ? readFileSync(ex, 'utf8') : '';
  if (!cur.split(/\r?\n/).includes(MIRROR)) { mkdirSync(dirname(ex), { recursive: true }); appendFileSync(ex, (cur && !cur.endsWith('\n') ? '\n' : '') + MIRROR + '\n'); }
}

// Lessons matching 'file' relative to repo top. File outside repo matches nothing.
// ponytail: globs use node:path matchesGlob (stable since 22.20, experimental before), not Claude Code's matcher; upgrade: own matcher if they diverge.
function pathsOutput(proj, file) {
  const top = git('rev-parse', '--show-toplevel'); if (!top || !file) return '';
  let abs = resolve(file); try { abs = realpathSync(abs); } catch {} // git prints the real path (/private/tmp on macOS)
  const rel = relative(top, abs); if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return '';
  const hit = ['global', proj].filter(Boolean).flatMap(rulesOf).filter(([, p]) => hasPaths(p.fm) && [].concat(p.fm.paths).some(g => matchesGlob(rel, g)));
  return hit.map(([path, p]) => `<!-- ${path} -->\n${p.body.trim()}`).join('\n\n') + (hit.length ? '\n' : '');
}

function indexOutput(proj) {
  const groups = [];
  for (const scope of [...new Set([proj, 'global'].filter(Boolean))]) {
    const items = [];
    for (const f of mds(join(BANK, 'knowledge', scope))) {
      const p = load(join(BANK, 'knowledge', scope, f)); const fm = p && p.fm;
      if (!fm || fm.invalid_at || !fm.summary) continue;
      items.push(clip(`- ${f.slice(0, -3)}: ${fm.summary}`));
    }
    if (items.length) groups.push([scope, items]);
  }
  let all = groups.flatMap(([s, i]) => [`## ${s}`, ...i]);
  // ponytail: collapse is per scope folder (not per topic); upgrade: sub-topic grouping if one folder gets huge.
  if (all.length > INDEX_MAX) all = groups.map(([s, i]) => clip(`- knowledge/${s}: ${i.length} notes (${i.map(x => x.slice(2).split(':')[0]).join(', ')})`));
  if (!all.length) return '';
  // header is exempt from the width clip (carries the real bank path) but counts toward the line cap
  const head = `# INDEX: knowledge notes under ${BANK}/knowledge (search: node "${BANK_BIN}" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "${BANK}/knowledge")`;
  return [head, ...all.slice(0, INDEX_MAX - 1)].join('\n') + '\n';
}

// ponytail: known token shapes + `key: <long value>`; misses free-form secrets. Upgrade: gitleaks in a pre-push hook.
const SECRETS = [
  ['aws key', /\bAKIA[0-9A-Z]{16}\b/], ['github token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{20,})/],
  ['api key sk-', /\bsk-[A-Za-z0-9_-]{20,}/], ['slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ['jwt', /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
  ['gcp api key', /\bAIza[\w-]{35}/], ['stripe key', /\b[sr]k_live_[A-Za-z0-9]{20,}/], ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['url credentials', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:\/@<>${}]*:[^\s@\/<>${}]{3,}@/i], ['bearer token', /\bBearer\s+[A-Za-z0-9._~+\/=-]{20,}/],
  // value must look literal: not $VAR, ${..}, process.env, <placeholder>
  ['assignment', /\b(api[_-]?key|secret|password|passwd|token)\b["']?\s*[:=]\s*["']?(?![$<{]|process\.env)[^\s"'<>]{12,}/i],
];

// SessionEnd / PreCompact hook (Claude Code JSON on stdin): when the session wrote no log, leave a pointer to its transcript plus what the curator needs to triage
// (user text, denied commands, bank writes, a bounded final-assistant-message excerpt). No LLM, never fails. A stub from PreCompact is removed if a log appears later, unless SessionEnd signals keep it.
function logStub(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!isDir(BANK)) return; // never create a bank at a mistyped path
  if (h.cwd && isDir(h.cwd)) process.chdir(h.cwd);
  const proj = project();
  if (!proj) return;
  // Test/eval sessions run in temp dirs: no stub, unless the bank is a temp one too (tests; K4 exception).
  try { const c = realpathSync(process.cwd()), b = realpathSync(BANK), under = (p, ts) => ts.some(t => p === t || p.startsWith(t + sep)), ts = [realpathSync(tmpdir()), realpathSync('/tmp')]; if (under(c, ts) && !under(b, ts)) return; } catch {}
  stubRun(h, proj);
}

const secretIn = text => { for (const l of text.split('\n')) for (const [name, re] of SECRETS) if (re.test(l)) return name; }; // first pattern name hit, never the match
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), one = v => String(v).replace(/[\x00-\x1f]/g, ' ');
const redact = t => SECRETS.reduce((x, [, re]) => x.replace(new RegExp(re.source, re.flags.replace('g', '') + 'g'), '[redacted]'), t);
const snip = (t, n) => clip(redact(one(t)), n); // clip() collapses whitespace

// Reads the session records once: what it wrote (logs, bank files), user text, denials, mechanical friction. Pure: no bank writes; cwd-independent.
function scanSession(h, proj, dir) {
  const sid = String(h.session_id || '');
  const logPath = `${esc(dir + '/')}(?!\\d{4}-\\d\\d-\\d\\d-\\d{4}-stub-)[^\\s'"]*\\.md`;
  // Bash `>`/tee into the bank: bank dir spelled as its path, `~`/`$HOME` + its home-relative path, or `$MEMORY_BANK`; or `$VAR/...` with `VAR=<bank path>` in the same
  // command (each Bash call is a fresh shell). Filename may hold `$(date ...)`. Anything else counts as no write: a false match loses the session.
  const rel = BANK.startsWith(homedir() + '/') ? `|(?:~|\\$\\{?HOME\\}?)${esc(BANK.slice(homedir().length))}` : '';
  const root = `(?:${esc(BANK)}${rel}|\\$\\{?MEMORY_BANK(?::-[^}\\s]*)?\\}?)`;
  const bashRe = new RegExp(`(?:[^\\d&]>>?|\\btee(?:\\s+-a)?)\\s*['"]?(?:${root}/|\\$\\{?(\\w+)\\}?/)((?:\\$\\([^)]*\\)|[^\\s'"])*)`, 'g');
  const bashPaths = cmd => [...cmd.matchAll(bashRe)].flatMap(m => {
    if (!m[1]) return [m[2]];
    const a = cmd.match(new RegExp(`\\b${m[1]}=['"]?${root}(/[^\\s'";&|]*?)?/?['"]?(?:[\\s;&|]|$)`));
    return a ? [join(a[1] || '/', m[2]).slice(1)] : [];
  }).filter(r => r && !r.startsWith('..'));
  const logRel = `work/${proj}/log/`, isLogRel = r => r.startsWith(logRel) && r.endsWith('.md') && !/^\d{4}-\d\d-\d\d-\d{4}-stub-/.test(r.slice(logRel.length));
  const logRe = new RegExp(`^${logPath}$`);
  const oc = !h.transcript_path && sid.startsWith('ses_') ? opencodeRecords(sid) : null, inputs = [];
  const jsonl = f => load2(f).split('\n').flatMap((l, i) => { try { return [{ ...JSON.parse(l), _l: i + 1 }]; } catch { return []; } });
  const records = oc ? oc.map((o, i) => ({ ...o, _l: i + 1 })) : (h.transcript_path ? jsonl(h.transcript_path) : []);
  // Claude Code keeps subagent (Agent/Task) transcripts beside the main one at <stem>/subagents/agent-*.jsonl: their Write/Bash calls are this
  // session's writes (a subagent-written log must not become a false "left no log" stub); their prompts are not user turns, their noise not signals.
  const subDir = h.transcript_path ? join(dirname(h.transcript_path), basename(h.transcript_path).replace(/\.jsonl$/, ''), 'subagents') : '';
  const subs = subDir && existsSync(subDir) ? readdirSync(subDir).filter(f => f.endsWith('.jsonl')).sort().flatMap(f => jsonl(join(subDir, f)).map(o => ({ ...o, _sub: true }))) : [];
  const runs = {}, ts = {}, tools = {}, tin = {}; let wrote = false, user = false, start = Infinity, deny = 0, intr = 0, wait = 0, outage = 0, errCount = 0, turns = 0, afterIntr = 0, toolUses = 0, dateWrote = false, lastAsst = null, lastAsstL = 0; const errLines = [];
  const writtenLogs = new Set(); // paths of Write/Edit tool calls only: the sole proof this session wrote that log (parallel sessions share the dir)
  const bashLogs = new Set(), userLines = [], denied = [], bankWrites = new Set();
  for (const o of records.concat(subs)) {
    const c = o.message?.content, t = Date.parse(o.timestamp);
    if (t < start) start = t;
    for (const x of typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []) {
      if (!o._sub && o.type === 'user' && x.type === 'text') {
        user = true; const tx = String(x.text), isIntr = tx.startsWith('[Request interrupted');
        if (isIntr) { intr++; afterIntr = 2; }
        else if (!o.isMeta) {
          const cm = tx.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/), ca = tx.match(/<command-args>([\s\S]*?)<\/command-args>/);
          const cmdTxt = cm ? `${cm[1]} ${ca ? ca[1].trim() : ''}`.trim() : '';
          const control = /^\/(clear|compact|resume|fork|exit|model|config|cost|status|help)\b|^\/goal\s+clear$/.test(cmdTxt); // session control: no task content
          const txt = cm ? (control ? '' : cmdTxt) : (!tx.trimStart().startsWith('<') && tx.trim() ? tx : '');
          if (txt) {
            turns++;
            if (turns === 1) userLines.push(`- L${o._l}: ${snip(txt, 160)}`);
            else if (afterIntr > 0) userLines.push(`- L${o._l} after interrupt: ${snip(txt, 160)}`);
            else userLines.push(`- L${o._l} mid: ${snip(txt, 160)}`); // mid-session turn: a decision there dies with the stub otherwise
            if (afterIntr > 0) afterIntr--;
          }
        }
      }
      if (o.type === 'assistant' && !o.isSidechain && x.type === 'text' && String(x.text).trim()) { lastAsst = String(x.text); lastAsstL = o._l; } // final-message excerpt: last assistant text wins
      if (x.type === 'tool_use') {
        const i = x.input || {}; toolUses++; tools[x.id] = x.name; tin[x.id] = i; if (x.name === 'Bash') ts[x.id] = t; // Bash only: a long subagent call is not friction
        if (/^(Write|Edit)$/.test(x.name) && typeof i.file_path === 'string') {
          if (logRe.test(i.file_path)) { wrote = true; writtenLogs.add(i.file_path); }
          if (i.file_path.startsWith(BANK + '/')) bankWrites.add(i.file_path.slice(BANK.length + 1));
        }
        if (x.name === 'Write' && typeof i.content === 'string') inputs.push(i.content);
        if (/^(?:Agent|Task)$/.test(x.name) && typeof i.prompt === 'string') inputs.push(i.prompt); // a subagent told the log content: the heading fallback can match what it was told to write
        if (x.name === 'Bash' && typeof i.command === 'string') {
          if (!o._sub) runs[i.command] = (runs[i.command] || 0) + 1; inputs.push(i.command);
          for (const r of bashPaths(i.command)) { bankWrites.add(r); if (isLogRel(r)) { wrote = true; if (r.includes('$(')) dateWrote = true; else bashLogs.add(join(BANK, r)); } }
          for (const m of i.command.matchAll(/\bbank(?:\.mjs)?\s+backlog\s+(add|drop|done|release|claim)\s+(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/g)) bankWrites.add(`backlog ${m[1]} ${snip(m[2] ?? m[3] ?? m[4], 60)}`);
        }
      }
      if (!o._sub && x.type === 'tool_result') {
        if (x.tool_use_id in ts) wait = Math.max(wait, Math.round((t - ts[x.tool_use_id]) / 1000) || 0);
        if (x.is_error) {
          const raw = typeof x.content === 'string' ? x.content : (Array.isArray(x.content) ? x.content.map(b => b?.text || '').join('\n') : JSON.stringify(x.content || ''));
          if (/temporarily unavailable, so auto mode cannot determine the safety of/.test(raw)) outage++;
          else if (/denied by .*classifier|permission\.rejected|tool use was rejected|hook (?:error|block)|\bdenied\b.*safety check/i.test(raw)) {
            deny++; const i = tin[x.tool_use_id] || {}, what = i.command ?? i.file_path;
            if (what && denied.length < 10) denied.push(`- ${tools[x.tool_use_id]}: ${snip(what, 100)}`);
          }
          else if (raw === 'aborted') { intr++; afterIntr = 2; }
          else if (tools[x.tool_use_id] === 'Bash' && /^Exit code 1\b/.test(raw)) { /* skip */ }
          else {
            errCount++;
            const ls = raw.split('\n').map(s => s.trim()).filter(Boolean);
            const line = redact(one(/^Exit code \d+/.test(ls[0]) && ls[1] ? `${ls[0]} | ${ls[1]}` : (ls[0] || raw))).slice(0, 100);
            if (line && !errLines.includes(line) && errLines.length < 3) errLines.push(line);
          }
        }
      }
    }
  }
  // wrote a log = Write/Edit on a file in this log dir, a Bash redirect (`>`/tee) to one, or a log in it changed since the session started whose heading line is in
  // this session's Write content or Bash command (heredoc with `$B/log/$(date)` etc.); inputs only, so reading another log is not a write.
  const headLogs = new Set();
  if ((!wrote || dateWrote) && inputs.length) for (const f of mds(dir).filter(f => !isStub(f))) { // suppresses the stub only; never closes (heading match is not proof)
    try { if (statSync(join(dir, f)).mtimeMs < (start === Infinity ? 0 : start)) continue; } catch { continue; }
    // heading = first non-empty line past YAML frontmatter: a `---` block heads half the bank's logs and is 3 chars < 8
    const ls = load2(join(dir, f)).split('\n');
    let li = ls.findIndex(s => s.trim());
    if (li >= 0 && ls[li].trim() === '---') { const close = ls.findIndex((s, j) => j > li && s.trim() === '---'); li = close >= 0 ? ls.findIndex((s, j) => j > close && s.trim()) : -1; }
    const head = li >= 0 ? ls[li].trim() : '';
    if (head && head.length >= 8 && inputs.some(s => s.includes(head))) { wrote = true; headLogs.add(join(dir, f)); break; }
  }
  // Bounds (audit 2026-10-22 §5.5): user lines capped (turn 1 + the latest), assistant excerpt = last ASSISTANT_MAX non-empty
  // lines (verdicts live at the tail) of the final assistant message, 160 chars each - no full dumps, secrets redacted by snip().
  if (userLines.length > USER_MAX) { const k = userLines.length - USER_MAX; userLines.splice(1, k, `- (+${k} omitted)`); }
  const asstLines = lastAsst ? lastAsst.split('\n').map(s => s.trim()).filter(Boolean).slice(-ASSISTANT_MAX).map(s => `- L${lastAsstL}: ${snip(s, 160)}`) : [];
  return { oc, records, runs, wrote, user, intr, deny, wait, outage, errCount, errLines, writtenLogs, stampLogs: new Set([...bashLogs, ...headLogs]), turns, toolUses, userLines, denied, bankWrites: [...bankWrites], asstLines };
}

// Writes/updates/removes the stub for one session. h may carry _cwd/_branch overrides (curate prep has no live cwd).
function stubRun(h, proj) {
  const sid = String(h.session_id || '');
  if (!/^[\w-]{8,}$/.test(sid)) return;
  const dir = join(BANK, 'work', proj, 'log'), id = sid.startsWith('ses_') ? sid.slice(-8) : sid.slice(0, 8), stub = mds(dir).find(f => f.endsWith(`-stub-${id}.md`));
  const S = scanSession(h, proj, dir), { oc, wrote, runs, intr, wait, outage, deny, errCount, errLines } = S;
  // Session with no user text (missing transcript, empty, /clear right away): nothing to curate, no stub. Failed opencode export: pointer stub as before.
  if (!(h.transcript_path || oc) ? !sid.startsWith('ses_') : !S.user) return;
  const isSessionEnd = h.hook_event_name === 'SessionEnd';
  const iso = new Date().toISOString(), cwd = one(h._cwd || process.cwd());
  if (isSessionEnd) {
    for (const f of S.writtenLogs) { try { if (existsSync(f)) closeLogFile(f, iso, { session: sid, cwd }); } catch {} }
    for (const f of S.stampLogs) { try { if (existsSync(f)) writeFileSync(f, setFm(readFileSync(f, 'utf8'), { session: sid, cwd })); } catch {} } // stamped, not closed
  }
  if (isSessionEnd && !wrote && stub && !h._rescan) {
    try { closeLogFile(join(dir, stub), iso); } catch {}
  }
  // Signals (SessionEnd, or every opencode turn end: it has no session end): mechanical friction the agent rarely logs itself; ADR 0033.
  const reps = Object.entries(runs).filter(([, n]) => n >= REPEAT_AT).sort((a, b) => b[1] - a[1]);
  const sig = (isSessionEnd || oc) && (reps.length || intr >= INTERRUPT_AT || wait >= WAIT_AT || outage + deny + errCount >= ERROR_AT)
    ? `\nsignals:\n${reps.slice(0, 5).map(([c, n]) => `- repeated ${n}x: \`${one(c).slice(0, 100)}\`\n`).join('')}- classifier outage: ${outage}\n- denials: ${deny}\n- tool errors: ${errCount}\n${errLines.map(l => `  - ${l}\n`).join('')}- interrupts: ${intr}\n- longest tool wait: ${wait}s\n` : '';
  if (!sig) { if (wrote && stub) rmSync(join(dir, stub), { force: true }); if ((wrote || stub) && !(h._rescan && !wrote)) return; } // a prep rescan of a no-log stub rewrites it
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = stub || `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}-stub-${id}.md`;
  mkdirSync(dir, { recursive: true });
  const tr = h.transcript_path ? one(h.transcript_path) : (sid.startsWith('ses_') ? `opencode session export ${sid}` : '?');
  const sec = (n, l) => l.length ? `${n}:\n${l.join('\n')}\n` : '';
  const body = `user turns: ${S.turns}\ntool uses: ${S.toolUses}\n${sec('user', S.userLines)}${sec('denied', S.denied)}${sec('bank writes', S.bankWrites.map(w => `- ${w}`))}${sec('assistant final', S.asstLines)}`;
  const cur = wrote ? 'Curator: the log covers this session; read only the signals. /curate marks this stub `curated:`; nothing deletes it.' : 'Curator: triage from user/assistant/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.';
  const stubContent = `# Log stub (${one(h.hook_event_name || 'hook')}): ${wrote ? 'session wrote a log; transcript for signals only' : 'session left no log'}\n\nsession: ${sid}\ntranscript: ${tr}\ncwd: ${cwd}\nbranch: ${one(h._branch ?? (branch() || '?'))}\n${body}${sig}\n${cur}\n`;
  const prevClosed = stub && h._rescan ? readFileSync(join(dir, stub), 'utf8').match(/^closed:\s*(.*)$/m)?.[1]?.trim() : '';
  const prevText = stub ? readFileSync(join(dir, stub), 'utf8') : '', cnt = t => `${t.match(/^user turns:.*$/m)?.[0]}|${t.match(/^tool uses:.*$/m)?.[0]}`, prevCurated = stub && extractSignals(prevText) === extractSignals(stubContent) && cnt(prevText) === cnt(stubContent) ? parse(prevText).fm?.curated : ''; // keep the curate marker only while signals and turn/tool counts are unchanged
  const out = isSessionEnd ? setClosedFrontmatter(stubContent, prevClosed || iso) : stubContent;
  writeFileSync(join(dir, name), prevCurated ? setFm(out, { curated: prevCurated }) : out);
}

// opencode export → Claude JSONL records for logStub (shell→Bash; write/edit/apply_patch→Write/Edit, path resolved from cwd; permission.rejected→denial, aborted→interrupt).
// Export goes to a file: piped, it is cut at ~300-450KB. null when opencode is missing or the export fails.
// ponytail: whole export in memory; stream it if one session nears ~100MB.
function opencodeRecords(sid) {
  const tmp = join(tmpdir(), `bank-export-${process.pid}-${sid}.json`), out = [];
  let j; try {
    const fd = openSync(tmp, 'w');
    try { execFileSync('opencode', ['session', 'export', sid], { stdio: ['ignore', fd, 'ignore'], timeout: 10000 }); } finally { closeSync(fd); }
    j = JSON.parse(readFileSync(tmp, 'utf8'));
  } catch { return null; } finally { rmSync(tmp, { force: true }); }
  const rec = (type, t, x) => out.push({ type, timestamp: new Date(t || 0).toJSON(), message: { content: [x] } });
  for (const m of Array.isArray(j?.messages) ? j.messages : []) {
    if (m.type === 'user' && m.text) rec('user', m.time?.created, { type: 'text', text: String(m.text) });
    if (m.type === 'assistant' && m.text) rec('assistant', m.time?.created, { type: 'text', text: String(m.text) }); // final-message excerpt (absent in exports that carry text only on user messages)
    for (const c of Array.isArray(m.content) ? m.content : []) {
      if (c?.type !== 'tool') continue;
      const i = c.state?.input || {}, n = String(c.name).toLowerCase(), use = (name, input) => rec('assistant', c.time?.created, { type: 'tool_use', id: c.id, name, input });
      if (n === 'shell' || n === 'bash') use('Bash', { command: i.command });
      else if (n === 'write' || n === 'edit') use(n === 'write' ? 'Write' : 'Edit', { file_path: resolve(String(i.path || i.filePath || '')), content: i.content });
      else if (n === 'apply_patch' || n === 'patch') for (const [, f] of String(i.patchText || '').matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) use('Write', { file_path: resolve(f.trim()), content: i.patchText });
      const err = c.state?.error, errText = typeof err === 'string' ? err : (/^(permission\.rejected|aborted)$/.test(err?.type) ? err.type : (err?.message || err?.type || c.state?.output || ''));
      rec('assistant', c.time?.completed, { type: 'tool_result', tool_use_id: c.id, is_error: c.state?.status === 'error', content: errText });
    }
  }
  return out;
}

// Warn at CTX_WARN tokens; on Stop, only warn inside /goal loop.
function contextGuard(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  const stop = h.hook_event_name === 'Stop', mark = join(tmpdir(), `bank-ctx-guard-${String(h.session_id || '').replace(/\W/g, '')}`);
  if (h.hook_event_name === 'PreCompact') { if (h.session_id) rmSync(mark, { force: true }); return; }
  const hasTok = typeof h.tokens === 'number';
  if ((!hasTok && (!h.transcript_path || !h.session_id)) || (stop && (!h.stop_hook_active || !h.session_id || existsSync(mark)))) return;
  const warn = t => {
    if (t < CTX_WARN) return;
    if (stop) writeFileSync(mark, '');
    const k = Math.round(t / 1000);
    const msg = (h.hook_event_name === 'opencode' ? 'context-guard: ' : '') + `Context ${k}k tokens. Write bank log, then ask user to run /handoff and /clear.`;
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: h.hook_event_name, additionalContext: msg } }));
  };
  if (hasTok) return warn(h.tokens);
  const fd = openSync(h.transcript_path, 'r'), size = fstatSync(fd).size, n = Math.min(size, CTX_TAIL), buf = Buffer.alloc(n);
  try { readSync(fd, buf, 0, n, size - n); } finally { closeSync(fd); }
  for (const l of buf.toString('utf8').split('\n').reverse()) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o?.subtype === 'compact_boundary') return warn(o.compactMetadata?.postTokens || 0);
    const u = o.type === 'assistant' && !o.isSidechain && o.message?.usage;
    const t = u ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) : 0;
    if (!t) continue; // zero usage: synthetic message (interrupt, error), not a real request
    return warn(t);
  }
}

function gitGuard(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!h || h.tool_name !== 'Bash' || !h.tool_input?.command) return;
  const cmd = String(h.tool_input.command);
  if (!/\bgit\s+(push|checkout|switch|commit)\b/.test(cmd)) return;
  const cwd = h.cwd || process.cwd();
  const run = (bin, args, timeout = 2000) => {
    try { return execFileSync(bin, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout }).trim(); }
    catch { return null; }
  };
  const deny = reason => process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason }
  }));
  // disabled by default: replaced by Claude Code attribution config; set BANK_GIT_GUARD_COAUTHOR=1 to re-enable
  if (process.env.BANK_GIT_GUARD_COAUTHOR === '1' && /\bgit\s+commit\b/.test(cmd) && /co-authored-by:\s*claude/i.test(cmd)) return deny('git-guard: drop the Co-Authored-By: Claude trailer (user rule: no agent co-author); commit again without it.');
  const m = cmd.match(/\bgit\s+(checkout|switch)\b/);
  if (m) {
    // ponytail: checks hook cwd, ignores preceding cd; upgrade if needed.
    const dirs = run('git', ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
    const ls = (dirs || '').split(/\r?\n/).filter(Boolean);
    if (ls.length === 2 && ls[0] === ls[1]) {
      const rest = cmd.slice(m.index + m[0].length);
      const sep = rest.search(/[;&\n\r|]/);
      const args = (sep >= 0 ? rest.slice(0, sep) : rest).trim().split(/\s+/).filter(Boolean).map(a => a.replace(/^["']|["']$/g, ''));
      if (!args.includes('--')) {
        const cur = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
        if (!cur) return;
        const hasCreate = args.some(a => /^-[bBcC]/.test(a));
        const nonFlag = args.find(a => a !== '-' && !a.startsWith('-'));
        if (!(!hasCreate && nonFlag === cur) && !(m[1] === 'checkout' && !nonFlag && !hasCreate)) {
          return deny(`git-guard: main checkout stays on ${cur} (parallel sessions share it). Use a worktree: git worktree add .worktrees/<b> -b <b>; restore files with git restore or checkout -- <file>.`);
        }
      }
    }
  }
  if (/\bgit\s+push\b/.test(cmd)) {
    const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (branch && !['main', 'master', 'HEAD'].includes(branch)) {
      const state = run('gh', ['pr', 'view', branch, '--json', 'state', '-q', '.state'], 5000);
      if (state === 'MERGED') {
        return deny(`git-guard: PR for ${branch} is merged; branch a new one from updated main (git fetch && git worktree add .worktrees/<new> -b <new> origin/main).`);
      }
    }
  }
}

// Per-log format lint (warn strings): Done/Failures/Lessons/Facts/Open lines in order, no markdown headings. body = text after frontmatter.
export const lintLog = (body, rel) => {
  const b = body.replace(/\n$/, '').split('\n'), w = [];
  const at = ['Done:', 'Failures:', 'Lessons:', 'Facts:', 'Open:'].map(h => b.findIndex(l => l.startsWith(h) || l.startsWith(`## ${h}`)));
  if (at.some(i => i < 0) || at.some((i, k) => k && i < at[k - 1])) w.push(`warn: ${rel} headings: need Done:, Failures:, Lessons:, Facts:, Open: in order`);
  if (b.some(l => /^##+ (Done|Failures|Lessons|Facts|Open):/.test(l))) w.push(`warn: ${rel} markdown heading: use plain 'Done:' lines`);
  return w;
};
export function checkData() {
  const bad = [], warn = [];
  if (!protocol()) bad.push('protocol/protocol.md: missing or empty');
  bad.push(...checkProtocolRefs(load2(PROTOCOL)));
  const projects = new Set();
  for (const k of ['rules', 'work', 'knowledge']) for (const p of dirs(join(BANK, k))) projects.add(p);
  projects.delete('global');
  const need = (rel, fm, keys) => { if (!fm) return bad.push(`${rel}: missing frontmatter`); for (const k of keys) if (!fm[k]) bad.push(`${rel}: missing frontmatter field '${k}'`); };
  for (const k of ['rules', 'knowledge']) for (const scope of ['global', ...projects]) for (const f of mds(join(BANK, k, scope)).filter(f => inRoot(join(BANK, k), join(BANK, k, scope, f)))) {
    const rel = join(k, scope, f), p = load(join(BANK, rel));
    if (!p) { bad.push(`${rel}: unreadable`); continue; }
    const { fm } = p;
    if (k === 'knowledge') need(rel, fm, ['source', 'created', 'summary']);
    else if (fm) { // ponytail: a rules file with frontmatter is a lesson; plain rules need none (spec silent).
      need(rel, fm, ['source', 'created']);
      if (fm.source && /^(\w+:\/\/|www\.)/i.test(String(fm.source).trim())) bad.push(`${rel}: lesson source must be external evidence, not a url`);
    }
  }
  for (const p of projects) {
    for (const f of mds(bdir(p))) {
      if (f !== 'README.md' && lines(load2(join(bdir(p), f)), /^\s*- \[x\]/i) > ITEM_WARN) warn.push(`warn: work/${p}/backlog/${f} over ${ITEM_WARN} lines`);
    }
  }
  for (const p of projects) for (const f of mds(join(BANK, 'work', p, 'log')).filter(f => !isStub(f))) { // warn-only format checks; curated logs are done
    const pl = parse(load2(join(BANK, 'work', p, 'log', f)));
    if (!isCuratedText(pl.raw)) warn.push(...lintLog(pl.body || '', `work/${p}/log/${f}`));
  }
  // Prints file:line and pattern name, never the match.
  for (const k of ['rules', 'work', 'knowledge']) for (const f of mdsDeep(join(BANK, k))) {
    load2(join(BANK, k, f)).split('\n').forEach((l, i) => { for (const [name, re] of SECRETS) if (re.test(l)) bad.push(`${join(k, f)}:${i + 1}: possible secret (${name}); remove or rotate`); });
  }
  for (const p of ['', ...projects]) {
    const tag = p || 'global';
    const n = [...plainRules('global'), ...(p ? plainRules(p) : [])].reduce((a, [, x]) => a + lines(x.body.trim()), 0);
    if (n > RULES_MAX) warn.push(`warn: rules/${tag}: ${n}/${RULES_MAX} lines; /curate trims`);
    const r = rulesOutput(p), g = rulesOutput(p, true), i = indexOutput(p); // CC hook runs plain `rules`; opencode runs `rules --global` + `index`
    for (const [name, o] of [['rules', r], ['index', i]]) {
      if (o.length >= OUT_MAX) bad.push(`context ${name} (${tag}): ${o.length} chars, limit ${OUT_MAX}`);
      else if (o.length >= OUT_WARN) warn.push(`warn: context ${name} (${tag}): ${o.length} chars, warn at ${OUT_WARN}`);
    }
    for (const [name, o] of [['rules', r], ['rules --global', g]]) {
      const n = [...o.matchAll(/^(?:(\d+) rules )?not loaded \(budget\)/gm)].reduce((a, m) => a + (m[1] ? +m[1] : 1), 0);
      if (n) warn.push(`warn: context ${name} (${tag}): ${n} rules not loaded (budget); /curate trims`);
    }
    const oc = g.length + i.length;
    if (oc >= OC_MAX) bad.push(`opencode context (${tag}): rules --global + index ${oc} chars, limit ${OC_MAX}`);
    else if (oc >= OC_WARN) warn.push(`warn: opencode context (${tag}): rules --global + index ${oc} chars, warn at ${OC_WARN}`);
    if (i && lines(i) > INDEX_MAX) bad.push(`context index (${tag}): over ${INDEX_MAX} lines`);
  }
  warn.push(...staleRefs([...projects]));
  return { bad, warn };
}
export function check() {
  const { bad, warn } = checkData();
  for (const l of [...bad, ...warn]) console.log(l);
  return bad.length ? 1 : 0;
}

// Knowledge refs name files, never lines. Warn-only; relative paths and commits resolve only for notes of the current project.
function staleRefs(projects) {
  const out = [], cur = project(), root = git('rev-parse', '--show-toplevel');
  const seen = new Map(), ok = new Map();
  const exists = f => { if (!seen.has(f)) seen.set(f, existsSync(f)); return seen.get(f); };
  const commit = h => { if (!ok.has(h)) ok.set(h, !!root && spawnSync('git', ['cat-file', '-e', `${h}^{commit}`], { cwd: root, stdio: 'ignore' }).status === 0); return ok.get(h); };
  const LINE = /(?<![\w\/.:@<>*$~-])(~?\/?(?:[\w.@-]+\/)*[\w@-][\w.@-]*\.[A-Za-z]\w*):(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)/g;
  const PATH = /(?<![\w\/.:@<>*$~})-])(~\/|\/|(?:[\w.@-]+\/)+)[\w.@\/-]*/g;
  const COMMIT = /\bcommits?\s+`?([0-9a-f]{7,40})\b/gi;
  for (const p of ['global', ...projects]) for (const f of mds(join(BANK, 'knowledge', p))) {
    const rel = join('knowledge', p, f), mine = p === cur;
    let fence = false;
    load2(join(BANK, rel)).split('\n').forEach((l, i) => {
      if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
      if (fence) return;
      const src = /^source:/.test(l) && i < 10;
      const w = (ref, why) => out.push(`warn: ${rel}:${i + 1}: ${ref} (${why})`);
      for (const m of l.matchAll(LINE)) w(m[0], 'line ref; ref the file only');
      if (src) for (const m of l.matchAll(PATH)) {
        let t = m[0].replace(/[.,;:)\]'"`]+$/, '');
        if (!t || /^[<*{]/.test(l.slice(m.index + m[0].length)) || /^(knowledge|work|rules)\//.test(t)) continue;
        const abs = t.startsWith('/') || t.startsWith('~/');
        if (!abs && (!mine || !root || !(/\.[A-Za-z]\w*$/.test(t) || t.endsWith('/')))) continue;
        if (abs && !t.startsWith('~/') && (/^\/(private\/)?tmp\//.test(t) || !existsSync('/' + t.split('/')[1]))) continue;
        if (!abs && /^\.\.?\//.test(t)) continue;
        const full = t.startsWith('~/') ? join(homedir(), t.slice(2)) : abs ? t : join(root, t);
        if (!exists(full)) w(t, 'missing path');
      }
      if (mine) for (const m of l.matchAll(COMMIT)) if (!commit(m[1])) w(m[1], 'unknown commit');
    });
  }
  return out;
}

export function syncBank(dry = false, msgFile = '') {
  if (!existsSync(BANK) || !isDir(BANK)) {
    console.error('bank sync: not a git repository');
    return 1;
  }
  if (msgFile) { try { readFileSync(msgFile); } catch (e) { console.error(`bank sync: cannot read --msg file: ${e.code || e.message}`); return 1; } }
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
  const runGit = args => spawnSync('git', args, { cwd: BANK, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

  const isRepo = runGit(['rev-parse', '--is-inside-work-tree']);
  if (isRepo.status !== 0 || isRepo.stdout.trim() !== 'true') {
    console.error('bank sync: not a git repository');
    return 1;
  }

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = branchRes.stdout.trim();
  if (branchRes.status !== 0 || !branch || branch === 'HEAD') {
    console.error('bank sync: detached HEAD');
    return 1;
  }

  if (!dry) { // unmerged paths: `add -A` would resolve them and commit conflict markers
    const unmerged = runGit(['diff', '--name-only', '--diff-filter=U']).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (unmerged.length) {
      console.error(`bank sync: unresolved conflict in ${unmerged.join(', ')}, skipped (resolve by hand)`);
      return 0;
    }
    if (runGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD']).status === 0) { // `commit --only` fails mid-merge with a cryptic fatal
      console.error('bank sync: merge in progress, skipped (finish or abort it)');
      return 0;
    }
  }

  if (!dry) { // D1: one writer: add -A over the whole bank; possible secrets stay out (D2)
    const ents = runGit(['status', '--porcelain', '-uall', '-z']).stdout.split('\0').filter(Boolean), paths = [];
    for (let i = 0; i < ents.length; i++) {
      paths.push(ents[i].slice(3));
      if (/[RC]/.test(ents[i].slice(0, 2))) paths.push(ents[++i]); // rename/copy: next entry is the source path
    }
    const held = paths.filter(f => {
      let name; try { name = secretIn(readFileSync(join(BANK, f), 'utf8')); } catch {} // unreadable = deleted file: let through, committed as deletion
      if (name) console.error(`bank sync: held back ${f} (possible secret ${name})`);
      return !!name;
    });
    const firstLine = r => (r.stderr || r.stdout || r.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'failed';
    let snap = runGit(['add', '-A']);
    if (snap.status === 0 && held.length) snap = runGit(['reset', '-q', '--', ...held]);
    if (snap.status === 0 && runGit(['diff', '--cached', '--quiet']).status !== 0) {
      const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      snap = runGit(['commit', '-q', ...(msgFile ? ['-F', msgFile] : ['-m', `bank: ${project() || 'snapshot'} ${day}`])]);
    }
    if (snap.status !== 0) { console.error(`bank sync: commit failed: ${firstLine(snap)}`); return 0; }
  }

  const remoteRes = runGit(['remote', 'get-url', 'origin']);
  if (remoteRes.status !== 0 || !remoteRes.stdout.trim()) {
    console.log('bank sync: no remote, push skipped');
    return 0;
  }

  const fetchRes = runGit(['fetch', '-q', 'origin', branch]);
  if (fetchRes.status !== 0) {
    const errLine = (fetchRes.stderr || fetchRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'fetch failed';
    console.error(`bank sync: ${errLine}`);
    return 0;
  }

  const pulledRes = runGit(['rev-list', '--count', `HEAD..origin/${branch}`]);
  if (pulledRes.status !== 0) {
    const errLine = (pulledRes.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'rev-list failed';
    console.error(`bank sync: ${errLine}`);
    return 0;
  }
  const pulled = parseInt(pulledRes.stdout.trim(), 10) || 0;

  const pushedRes = runGit(['rev-list', '--count', `origin/${branch}..HEAD`]);
  if (pushedRes.status !== 0) {
    const errLine = (pushedRes.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'rev-list failed';
    console.error(`bank sync: ${errLine}`);
    return 0;
  }
  let pushed = parseInt(pushedRes.stdout.trim(), 10) || 0;

  if (dry) {
    if (pulled === 0 && pushed === 0) console.log('bank sync: up to date');
    else console.log(`bank sync: would pull ${pulled}, push ${pushed}`);
    return 0;
  }

  if (pulled === 0 && pushed === 0) {
    console.log('bank sync: up to date');
    return 0;
  }

  if (pulled > 0) {
    const rebaseRes = runGit(['rebase', '--autostash', `origin/${branch}`]);
    if (rebaseRes.status !== 0) {
      const conflictRes = runGit(['diff', '--name-only', '--diff-filter=U']);
      const files = conflictRes.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      runGit(['rebase', '--abort']);
      const errLine = (rebaseRes.stderr || rebaseRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0];
      const blocking = files.length ? [] : (rebaseRes.stderr || '').split(/\r?\n/).filter(l => l.startsWith('\t')).map(s => s.trim()).filter(Boolean); // untracked paths git would overwrite
      if (blocking.length) { console.error(`bank sync: untracked files block rebase: ${blocking.join(', ')} (move or remove them)`); return 0; }
      const detail = files.length ? `conflict in ${files.join(', ')}, aborted (resolve by hand)` : (errLine || 'conflict, aborted (resolve by hand)');
      console.error(`bank sync: ${detail}`);
      return 0;
    }
    const unmerged = runGit(['diff', '--name-only', '--diff-filter=U']).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (unmerged.length) { // rebase ok, autostash apply conflicted: git keeps the entry, exits 0
      const short = `${rebaseRes.stdout}\n${rebaseRes.stderr}`.match(/Created autostash: ([0-9a-f]+)/)?.[1];
      const sha = short ? runGit(['rev-parse', '--verify', `${short}^{commit}`]).stdout.trim() : '';
      console.error(`bank sync: autostash conflict in ${unmerged.join(', ')}; rebased locally, not pushed; changes kept in stash ${sha ? `${sha} (resolve by hand, restore with git stash apply ${sha}; do not drop it)` : '(unknown, see git stash list) (resolve by hand)'}`);
      return 0;
    }
  }

  const repushedRes = runGit(['rev-list', '--count', `origin/${branch}..HEAD`]);
  pushed = parseInt(repushedRes.stdout.trim(), 10) || 0;

  if (pushed > 0) {
    const pushRes = runGit(['push', 'origin', branch]);
    if (pushRes.status !== 0) {
      const errLine = (pushRes.stderr || pushRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'push failed';
      console.error(`bank sync: ${errLine}`);
      return 0;
    }
  }

  console.log(`bank sync: pulled ${pulled}, pushed ${pushed}`);
  return 0;
}

const isMain = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); // imported (serve.mjs): no CLI
const rawArgs = isMain ? process.argv.slice(2) : [];
const USAGE = 'usage: bank.mjs context rules [--global] [--no-mirror] | context index | context paths <file> | log-stub < hook.json | log-close <file> | context-guard < hook.json | git-guard < hook.json | check | backlog list|add|claim|release|drop|done|clean [--apply] [--project p] | recent [--days N] | curate prep [--dry] [--all] [--project p] | curate prep --units [--project p|--all] [--batch N] [--skip-session <id>] | curate validate|verify|commit --run <id> | search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty) | search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2) | sync [--dry] [--msg <file>] [--bg] | ui [port] [--no-open] | setup [--dry]';
export function printUsage() {
  console.log(USAGE);
}
if (isMain && (rawArgs.includes('--help') || rawArgs.includes('-h'))) {
  printUsage();
  process.exit(0);
}
const [cmd, sub, ...rest] = rawArgs;
const NO_BANK = `bank: no bank at ${BANK}; clone luna-knowledge-bank there or set MEMORY_BANK; run: node ${resolve(dirname(fileURLToPath(import.meta.url)), '..')}/bin/bank.mjs setup`;
if (cmd === 'setup') import('./setup.mjs'); // bank may not exist yet; no await (TLA cycle, like ui)
if ((cmd === 'check' || cmd === 'backlog' || cmd === 'curate') && !existsSync(BANK)) { console.error(NO_BANK); process.exit(cmd === 'check' ? 1 : 2); }
if (cmd === 'check') process.exit(check());
if (cmd === 'search') {
  const a = [sub, ...rest].filter(x => x !== undefined), ki = a.indexOf('--k');
  let k = 5;
  if (ki >= 0) { const v = a[ki + 1]; if (/^\d+$/.test(v ?? '') && +v >= 1) k = +v; else console.error(`bank: search: --k needs an integer >= 1 (got ${v ?? 'nothing'}); using 5`); }
  const q = a.filter((x, i) => !x.startsWith('--') && !(ki >= 0 && i === ki + 1)).join(' ');
  const mode = a.includes('--fts-only') ? 'fts' : a.includes('--sem-only') ? 'sem' : 'hybrid';
  if (!existsSync(BANK)) { console.error(NO_BANK); process.exit(2); }
  try {
    const { searchFull, indexAll, formatPlain, hasTerms } = await import('./search.mjs');
    if (a.includes('--index')) { const r = await indexAll(BANK); console.log(`indexed ${r.notes} notes, ${r.chunks} chunks embedded`); process.exit(0); }
    if (!hasTerms(q)) { console.error('usage: bank.mjs search <terms...> [--k N] [--fts-only|--sem-only] [--json] | search --index (exit 0 on usage error, 2 on unexpected error)'); process.exit(0); } // like log-close: usage error exits 0
    const r = await searchFull(BANK, q, { k, mode });
    if (a.includes('--json')) console.log(JSON.stringify({ mode: r.mode, status: r.status, results: r.hits }));
    else console.log(formatPlain(r));
  } catch (e) { console.error(`bank: search: ${e.message}`); process.exit(2); }
  process.exit(0);
}
if (cmd === 'ui') import('./serve.mjs'); // browse/delete UI; keeps running. No await: serve.mjs imports this module back (TLA cycle deadlocks)
if (cmd === 'sync') { const a = [sub, ...rest], mi = a.indexOf('--msg'); if (mi >= 0 && !a[mi + 1]) { console.error('bank sync: cannot read --msg file: missing path'); process.exit(1); } if (a.includes('--bg') && !a.includes('--dry')) { try { const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'sync', ...(mi >= 0 ? ['--msg', a[mi + 1]] : [])], { detached: true, stdio: 'ignore', env: process.env }); c.on('error', e => console.error(`bank sync --bg: ${e.message}`)); c.unref(); } catch (e) { console.error(`bank sync --bg: ${e.message}`); } await new Promise(r => setTimeout(r, 50)); process.exit(0); } else process.exit(syncBank(a.includes('--dry'), mi >= 0 ? a[mi + 1] : '')); }
if (['log-stub', 'context-guard', 'git-guard'].includes(cmd)) {
  if (process.stdin.isTTY) {
    console.error(`usage: bank ${cmd} (reads JSON from stdin)`);
    process.exit(2);
  }
}
if (cmd === 'log-stub') { try { logStub(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: log-stub: ${e.message}`); } process.exit(0); }
if (cmd === 'log-close') {
  const file = sub;
  if (!file) {
    console.error('usage: bank.mjs log-close <file>');
    process.exit(0);
  }
  try {
    closeLogFile(file);
  } catch (e) {
    console.error(`bank: log-close: ${e.message}`);
  }
  process.exit(0);
}
if (cmd === 'context-guard') { try { contextGuard(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: context-guard: ${e.message}`); } process.exit(0); }
if (cmd === 'git-guard') { try { gitGuard(readFileSync(0, 'utf8')); } catch (e) { console.error(`bank: git-guard: ${e.message}`); } process.exit(0); }
if (cmd === 'context') {
  if (sub === 'paths' && !rest[0]) {
    console.error('usage: bank context paths <file>');
    process.exit(0);
  }
  if (!['rules', 'index', 'paths'].includes(sub)) {
    console.error('usage: bank context <rules [--global] [--no-mirror] | index | paths <file>>');
    process.exit(0);
  }
  if (sub === 'rules' && !existsSync(BANK)) { console.log(NO_BANK); process.exit(0); }
  try {
    const p = project();
    if (sub === 'rules') {
      if (!rest.includes('--no-mirror')) try { mirror(p); } catch (e) { console.error(`bank: mirror failed: ${e.message}`); }
      process.stdout.write((rest.includes('--global') ? cap(rulesOutput(p, true), OC_MAX) : cap(rulesOutput(p))));
    } else if (sub === 'paths') process.stdout.write(cap(pathsOutput(p, rest[0])));
    else process.stdout.write(cap(indexOutput(p)));
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
  process.exit(0);
}
if (cmd === 'recent') {
  const a = [sub, ...rest].filter(Boolean), i = a.indexOf('--days'), n = i >= 0 ? a[i + 1] : '2';
  if (a.length !== (i >= 0 ? 2 : 0) || !/^[1-9]\d*$/.test(n ?? '')) { console.error('usage: bank.mjs recent [--days N]'); process.exit(2); }
  if (!existsSync(BANK)) { console.error(NO_BANK); process.exit(2); }
  try { recent(Number(n)); } catch (e) { console.error(`bank: recent: ${e.message}`); process.exit(1); }
  process.exit(0);
}
if (cmd === 'backlog') {
  const allRest = [sub, ...rest].filter(Boolean);
  const i = allRest.indexOf('--project'), proj = i >= 0 ? allRest.splice(i, 2)[1] : project();
  const verb = allRest[0];
  if (!verb || !['list', 'add', 'claim', 'done', 'release', 'drop', 'clean'].includes(verb)) {
    console.error('usage: bank backlog <list|add|claim|done|release|drop|clean> [args]');
    process.exit(2);
  }
  if (!proj || !/^\w[\w.-]*$/.test(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); process.exit(2); }
  try { process.exit(backlogCmd(proj, allRest)); } catch (e) { console.error(`bank: backlog: ${e.message}`); process.exit(2); }
}
if (cmd === 'curate' && (sub === 'prep' ? rest.includes('--units') : ['validate', 'verify', 'commit'].includes(sub))) { // script layer; curate.mjs must not import this file
  const { curateCmd } = await import('./curate.mjs');
  const gitB = (...a) => execFileSync('git', ['-C', BANK, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, maxBuffer: 1 << 26 }); // throws; output untrimmed (porcelain)
  process.exit(curateCmd(sub, rest, { BANK, setFm, parse, load2, items, backlogCmd, okId, git: gitB, sync: syncBank, checkData, isStub, mds, dirs, project, OUTCOME_RE, logState, stubNoise }));
}
if (cmd === 'curate') {
  if (sub !== 'prep') {
    console.error('usage: bank.mjs curate prep [--dry] [--all] [--project <p>] | prep --units [--skip-session <id>] | validate|verify|commit --run <id>');
    process.exit(2);
  }
  const dry = rest.includes('--dry');
  const all = rest.includes('--all');
  const pi = rest.indexOf('--project');
  const optProj = pi >= 0 ? rest[pi + 1] : '';
  if (all) {
    try {
      const workDir = join(BANK, 'work');
      const projects = dirs(workDir).sort();
      for (const p of projects) {
        const logDir = join(BANK, 'work', p, 'log');
        const logFiles = mds(logDir);
        if (!logFiles.length) continue;
        const repoRoot = findRepoRoot(p);
        if (!repoRoot) {
          console.log(`skip ${p} no-repo`);
          continue;
        }
        console.log(`project ${p} ${repoRoot}`);
        curatePrepProject(p, dry);
      }
      process.exit(0);
    } catch (e) { console.error(`bank: curate prep: ${e.message}`); process.exit(2); }
  }
  const proj = optProj || project();
  if (!proj || !/^\w[\w.-]*$/.test(proj)) {
    console.error('bank: curate prep needs a project (git repo or --project <name>)');
    process.exit(2);
  }
  try {
    curatePrepProject(proj, dry);
    process.exit(0);
  } catch (e) { console.error(`bank: curate prep: ${e.message}`); process.exit(2); }
}
if (isMain && cmd !== 'ui' && cmd !== 'setup') {
  console.error(USAGE);
  process.exit(cmd === 'context' ? 0 : 2);
}
