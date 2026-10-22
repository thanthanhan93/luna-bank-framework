#!/usr/bin/env node
// Memory bank CLI; usage: see end of file. Spec: docs/spec/memory/{README,adapters}.md.
import { readFileSync, readdirSync, openSync, readSync, fstatSync, closeSync, existsSync, mkdirSync, writeFileSync, renameSync, rmSync, chmodSync, appendFileSync, statSync, realpathSync, linkSync, unlinkSync } from 'node:fs';
import { join, basename, dirname, resolve, relative, matchesGlob, sep, isAbsolute } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RULES_MAX = 100, INDEX_MAX = 120, INDEX_W = 80, ITEM_WARN = 20, BACKLOG_MAX = 30, OUT_MAX = 10000, OUT_WARN = 9000, OC_WARN = 16000, OC_MAX = 20000, CURATE_AT = 5;
const REPEAT_AT = 3, INTERRUPT_AT = 3, WAIT_AT = 120, ERROR_AT = 3; // log-stub signal thresholds (counts; wait in seconds)
const CTX_WARN = 150000, CTX_TAIL = 1 << 20; // context-guard: warn at tokens (user choice 2026-10-17); transcript bytes read from the end
const LOG_FRESH = 45 * 60 * 1000, TRANSCRIPT_FRESH = 60 * 60 * 1000; // curate prep skip thresholds: log mtime 45m, transcript mtime 1h
const CLOSED_TOLERANCE = 5000; // closed log/stub mtime tolerance: within 5s of closed stamp skips the wait
const STALE_MIN = 5 * 60 * 1000, STALE_SLOP = 60 * 1000, TR_CHUNK = 64 * 1024; // stale-log check: flag when a transcript outlives the log's last write by >5m; log birth may precede the first timestamped record by 60s; transcript head/tail chunk bytes for first/last record stamps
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
const mdsDeep = d => existsSync(d) ? readdirSync(d, { recursive: true }).filter(f => f.endsWith('.md')).sort() : [];
const branch = () => { const b = git('symbolic-ref', '--short', '-q', 'HEAD'); return b && !b.split('/').includes('..') ? b : ''; };
const claimKey = () => branch() || `dir:${git('rev-parse', '--show-toplevel') || process.cwd()}`; // detached HEAD / no git: repo top or cwd
const isDir = p => { try { return statSync(p).isDirectory(); } catch { return false; } }; // broken symlink -> false
export const dirs = d => existsSync(d) ? readdirSync(d).filter(f => isDir(join(d, f))) : [];
const load2 = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const clip = (s, n = INDEX_W) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const load = file => { try { return parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`bank: skipped ${file}: ${e.code || e.message}`); return null; } };

// ponytail: flat `key: value`, inline `[a, b]` and block `- x` lists only; no nested YAML/multiline. Files read whole (no size cap; huge files ceiling). Upgrade: real parser if notes need it.
export function parse(t) {
  const fm = {};
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { fm: null, body: t, raw: t };
  const unq = x => x.trim().replace(/^(["'])(.*)\1$/, '$2');
  const ls = m[1].split(/\r?\n/);
  for (let i = 0; i < ls.length; i++) {
    const k = ls[i].match(/^([\w-]+):\s*(.*)$/); if (!k) continue;
    let v = k[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(unq).filter(Boolean);
    else if (v === '') { // block list
      const items = [];
      while (i + 1 < ls.length && /^\s*-\s+/.test(ls[i + 1])) items.push(unq(ls[++i].replace(/^\s*-\s+/, '')));
      if (items.length) v = items;
    } else v = unq(v);
    fm[k[1]] = v;
  }
  return { fm, body: t.slice(m[0].length), raw: t };
}

export function setClosedFrontmatter(content, iso = new Date().toISOString()) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return `---\nclosed: ${iso}\n---\n${content}`;
  const fm = m[1];
  const newFm = /^closed:[^\r\n]*/m.test(fm)
    ? fm.replace(/^closed:[^\r\n]*/m, `closed: ${iso}`)
    : (fm.trimEnd() ? `${fm.trimEnd()}\nclosed: ${iso}\n` : `closed: ${iso}\n`);
  return `---\n${newFm.trimEnd()}\n---\n${content.slice(m[0].length)}`;
}

export function closeLogFile(file, iso = new Date().toISOString()) {
  if (!file || !existsSync(file)) throw new Error(`file not found: ${file}`);
  const content = readFileSync(file, 'utf8');
  writeFileSync(file, setClosedFrontmatter(content, iso));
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
function logs(proj) {
  const all = mds(join(BANK, 'work', proj, 'log'));
  return { real: all.filter(f => !isStub(f)).map(f => (f.match(/^\d{4}-\d{2}-\d{2}/) || ['?'])[0]).sort(), stubs: all.filter(isStub).length };
}

function findRepoRoot(proj) {
  const logDir = join(BANK, 'work', proj, 'log');
  for (const f of mds(logDir)) {
    if (isStub(f)) {
      const c = load2(join(logDir, f));
      const m = c.match(/^cwd:\s*(.*)$/m);
      if (m && m[1].trim()) {
        const raw = m[1].trim();
        const expanded = raw.startsWith('~') ? join(homedir(), raw.slice(1)) : raw;
        let d = expanded;
        while (d && d !== dirname(d) && !existsSync(d)) d = dirname(d);
        if (d && existsSync(d)) {
          const root = git('-C', isDir(d) ? d : dirname(d), 'rev-parse', '--show-toplevel');
          if (root) return root;
        }
      }
    }
  }
  const ovPath = join(BANK, 'knowledge', proj, 'overview.md');
  if (existsSync(ovPath)) {
    const p = load(ovPath);
    const src = [].concat(p?.fm?.source || []).join(' ');
    if (src) {
      const m = src.match(/(?:~|\/)[^\s;:,]+/);
      if (m) {
        const raw = m[0];
        const expanded = raw.startsWith('~') ? join(homedir(), raw.slice(1)) : raw;
        let d = expanded;
        while (d && d !== dirname(d) && !existsSync(d)) d = dirname(d);
        if (d && existsSync(d)) {
          const root = git('-C', isDir(d) ? d : dirname(d), 'rev-parse', '--show-toplevel');
          if (root) return root;
        }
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

// Stale-log detection (audit 2026-10-22 §5 item 2): a log written mid-session loses its tail when the session
// keeps running (stop-hook loops, user interrupts). Claude Code stores transcripts at
// ~/.claude/projects/<cwd with / as ->/<session>.jsonl with a `timestamp` per record; only the first and last
// timestamped records are needed, so head/tail chunks are read (files reach MBs). null when no stamps parse.
function transcriptStamps(file) {
  try {
    const fd = openSync(file, 'r');
    try {
      const size = fstatSync(fd).size;
      const chunk = (start, len) => { const b = Buffer.alloc(len); const n = readSync(fd, b, 0, len, start); return b.toString('utf8', 0, n); };
      const head = chunk(0, Math.min(size, TR_CHUNK));
      const tail = size > TR_CHUNK ? chunk(size - TR_CHUNK, TR_CHUNK) : head;
      const stamp = line => { try { const t = Date.parse(JSON.parse(line).timestamp); return Number.isFinite(t) ? t : NaN; } catch { return NaN; } };
      const headLs = head.split('\n'), tailLs = tail.split('\n');
      let first = NaN;
      for (const line of headLs) { const t = stamp(line); if (Number.isFinite(t)) { first = t; break; } } // cut/partial lines just fail to parse and are skipped
      let last = NaN;
      for (let i = tailLs.length - 1; i >= 0; i--) { const t = stamp(tailLs[i]); if (Number.isFinite(t)) { last = t; break; } }
      return Number.isFinite(first) && Number.isFinite(last) && last >= first ? { first, last } : null;
    } finally { closeSync(fd); }
  } catch { return null; }
}

// Candidate transcripts of a project's sessions: every ~/.claude/projects dir at or under the repo root
// (worktrees and subdirs share the project's log dir). Claude Code slugs the cwd with / and . as -
// (/Users/than.an/x -> -Users-than-an-x, worktrees included). Top-level .jsonl only - subagent transcripts
// live in <session>/subagents/ and would double-count a session. Empty on no match (opencode sessions excluded:
// their store is not addressable by path; limitation of this check).
function transcriptIndex(repoRoot) {
  if (!repoRoot) return [];
  const projectsDir = join(homedir(), '.claude', 'projects');
  if (!isDir(projectsDir)) return [];
  const slug = repoRoot.split(/[/.]/).join('-');
  const out = [];
  for (const d of dirs(projectsDir)) {
    if (d !== slug && !d.startsWith(slug + '-')) continue;
    for (const f of readdirSync(join(projectsDir, d)).filter(x => x.endsWith('.jsonl'))) {
      const file = join(projectsDir, d, f);
      let st; try { st = statSync(file); } catch { continue; }
      const s = transcriptStamps(file);
      if (s) out.push({ session: basename(f, '.jsonl').slice(0, 8), first: s.first, last: s.last, mtimeMs: st.mtimeMs });
    }
  }
  return out;
}

// Repo root for the transcript lookup: cwd's own repo when prep runs inside it (worktree: common dir, so the
// index covers main + worktrees), else findRepoRoot (stub cwd / overview source). '' when unresolvable.
function repoRootOf(proj) {
  if (project() === proj) {
    const g = git('rev-parse', '--path-format=absolute', '--git-common-dir');
    if (g) {
      const root = basename(g) === '.git' ? dirname(g) : g.replace(/\.git$/, ''); // worktree: main repo root; bare X.git -> X
      if (root && existsSync(root)) return root;
    }
  }
  return findRepoRoot(proj);
}

const fmtIso = ms => new Date(ms).toISOString();
const fmtDur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)}h${m % 60}m` : `${m}m`; };
const fileNameMs = f => { const m = f.match(/^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : NaN; }; // log filename = creation time (protocol)

// Pure stale-log decision for one log file against candidate transcripts; null = no flag.
// Candidates = transcript windows containing the log's birth; concurrent sessions can overlap, so uniqueness is
// not required. Silent (no flag) when: no reliable birth time, no candidate window (unmapped - opencode sessions
// and pruned transcripts never map), any candidate is still live (mtime <1h: the session may yet update its log,
// same wait as the stub path), or any candidate ended by the log's last write (transcript outlived by <=5m:
// stop-hook records land just after the log write - that session's log likely covers its end).
export function staleLogLine(f, st, transcripts, now) {
  const born = Number.isFinite(st?.birthtimeMs) && st.birthtimeMs > 0 ? st.birthtimeMs : fileNameMs(f);
  if (!Number.isFinite(born)) return null;
  const cands = transcripts.filter(t => born >= t.first - STALE_SLOP && born <= t.last);
  if (!cands.length || cands.some(t => now - t.mtimeMs < TRANSCRIPT_FRESH) || cands.some(t => t.last - st.mtimeMs <= STALE_MIN)) return null;
  const seg = (t, sid = false) => `${sid ? `${t.session} ` : ''}log ${fmtIso(st.mtimeMs)} -> last record ${fmtIso(t.last)}, ${fmtDur(t.last - st.mtimeMs)} lost`;
  return cands.length === 1
    ? `stale ${f}: transcript ${cands[0].session} ran on past the log's last write (${seg(cands[0])}); update the log from the transcript tail before curation`
    : `stale ${f}: ${cands.length} transcripts contain the log's birth and ran on past its last write (${cands.map(t => seg(t, true)).join('; ')}); update the log from the matching one's tail before curation`;
}

function curatePrepProject(proj, dry = false) {
  const logDir = join(BANK, 'work', proj, 'log');
  const allFiles = mds(logDir);
  const now = Date.now();
  const kept = [], dropped = [], stale = [];
  const skipCounts = {};
  const addSkip = k => { skipCounts[k] = (skipCounts[k] || 0) + 1; };
  let transcripts = null; // lazy candidate transcripts for the stale-log check, built on first need

  for (const f of allFiles) {
    const fullPath = join(logDir, f);
    let st; try { st = statSync(fullPath); } catch { addSkip('unreadable'); continue; }
    const fileAgeMs = now - st.mtimeMs;
    const p = load(fullPath);
    const closedMs = p?.fm?.closed ? Date.parse(p.fm.closed) : NaN;
    const isClosed = Number.isFinite(closedMs) && st.mtimeMs <= closedMs + CLOSED_TOLERANCE;
    if (!isClosed && fileAgeMs < LOG_FRESH) {
      addSkip('fresh');
      continue;
    }
    const relPath = join('work', proj, 'log', f);
    if (isStub(f)) {
      const content = p?.raw ?? '';
      const sigs = extractSignals(content);
      if (sigs) {
        kept.push({ f, relPath, line: `signals ${f}: ${sigs}` });
        continue;
      }
      const header = (p?.body ?? '').split('\n').find(l => l.trim()) || '';
      const hasLog = header.includes('transcript for signals only') || header.includes('session wrote a log');
      if (hasLog) {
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
      const fresh = !isClosed && (trStat ? now - trStat.mtimeMs : fileAgeMs) < TRANSCRIPT_FRESH;
      if (fresh) {
        addSkip('live-transcript');
        continue;
      }
      dropped.push({ f, relPath, line: `drop ${f} no-log` });
    } else {
      kept.push({ f, relPath, line: `read ${f}` });
      // Stale-log check (audit 2026-10-22 §5 item 2): flag (never rewrite or delete) a log whose session
      // transcript outlived its last write, so the curator updates the log from the transcript tail before
      // curation. Candidates are built once per project; a closed log is finalized, skip it.
      if (!isClosed) {
        if (transcripts === null) transcripts = transcriptIndex(repoRootOf(proj));
        const line = staleLogLine(f, st, transcripts, now);
        if (line) stale.push(line);
      }
    }
  }

  for (const k of kept) console.log(k.line);
  for (const s of stale) console.log(s);
  if (dry) {
    for (const d of dropped) console.log(d.line);
  }

  let snapshotSha = 'none';
  if (dry) {
    snapshotSha = 'dry';
  } else {
    const allSnapshotRelPaths = [
      ...kept.map(k => k.relPath),
      ...dropped.map(d => d.relPath),
    ];
    if (allSnapshotRelPaths.length > 0) {
      try {
        execFileSync('git', ['-C', BANK, 'add', '--', ...allSnapshotRelPaths], { stdio: 'ignore', timeout: 5000 });
        let changed = false;
        try {
          execFileSync('git', ['-C', BANK, 'diff', '--cached', '--quiet', '--', ...allSnapshotRelPaths], { stdio: 'ignore', timeout: 5000 });
        } catch {
          changed = true;
        }
        if (changed) {
          execFileSync('git', ['-C', BANK, 'commit', '-m', 'logs: snapshot', '--', ...allSnapshotRelPaths], { stdio: 'ignore', timeout: 5000 });
          const sha = git('-C', BANK, 'rev-parse', '--short', 'HEAD');
          snapshotSha = sha || 'none';
        }
      } catch {
        snapshotSha = 'none';
      }
    }
    if (dropped.length > 0) {
      const dropRelPaths = dropped.map(d => d.relPath);
      try {
        execFileSync('git', ['-C', BANK, 'rm', '--', ...dropRelPaths], { stdio: 'ignore', timeout: 5000 });
        const commitBody = dropped.map(d => d.f).join('\n');
        execFileSync('git', ['-C', BANK, 'commit', '-m', 'logs: drop no-log', '-m', commitBody, '--', ...dropRelPaths], { stdio: 'ignore', timeout: 5000 });
      } catch {
        for (const d of dropped) console.log(d.line);
      }
    }
  }

  const toReadStr = kept.length ? `${kept.length} to read` : 'nothing to read';
  const dropStr = dropped.length ? `, ${dropped.length} dropped` : '';
  const totalSkipped = Object.values(skipCounts).reduce((a, b) => a + b, 0);
  const reasonsStr = Object.entries(skipCounts).map(([k, n]) => `${n} ${k}`).join(', ');
  const skipStr = totalSkipped ? `${totalSkipped} skipped (${reasonsStr})` : '0 skipped';
  console.log(`${proj}: ${toReadStr}${dropStr}, ${skipStr}, snapshot ${dry ? 'dry' : snapshotSha}`);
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
  const rmHandoff = () => {
    const h = join(d, '..', 'handoff', `${prev}.md`); // prev = claiming branch; skip dir: keys and path tricks
    const hasH = prev && !prev.startsWith('dir:') && !prev.split('/').includes('..') && existsSync(h);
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
const PROTOCOL = new URL('../docs/spec/memory/protocol.md', import.meta.url);
const protocol = () => load2(PROTOCOL).trim().replaceAll('${MEMORY_BANK:-$HOME/bank}', BANK); // print the resolved path
function rulesOutput(proj, global = false) {
  const out = [protocol() || `bank: protocol.md missing at ${PROTOCOL.pathname}`, ...(global ? plainRules('global').map(([, p]) => p.body.trim()) : [])];
  if (proj) {
    for (const [, p] of plainRules(proj)) out.push(p.body.trim());
    if (existsSync(bdir(proj))) {
      try {
        const me = claimKey();
        const all = items(proj);
        for (const x of all.filter(x => x.owner === me)) { const b = x.body.trim().split('\n').filter(l => !/^\s*- \[x\]/i.test(l)); out.push(`Claimed by this branch: work/${proj}/backlog/${x.id}.md\n${b.slice(0, ITEM_WARN).join('\n')}${b.length > ITEM_WARN ? '\n… (rest in the file)' : ''}`); }
        const other = all.filter(x => x.owner !== me);
        if (other.length) {
          other.sort(byTaken);
          const ls = other.slice(0, BACKLOG_MAX).map(itemLine);
          if (other.length > BACKLOG_MAX) ls.push(`…${other.length - BACKLOG_MAX} more (backlog list)`);
          out.push(`Backlog (work/${proj}/backlog/, taken first). From the item's worktree, before starting: node ${process.argv[1]} backlog claim <id>; when its PR merges or the user approves: backlog done <id>; new topic: backlog add "<title>"; also release|drop|list|clean (release frees the claim; drop deletes the item):\n` + ls.join('\n'));
        }
      } catch { out.push('backlog: unavailable'); }
    }
    const { real, stubs } = logs(proj);
    if (real.length || stubs) out.push(`${real.length} session logs not curated${real.length ? ` (oldest ${real[0]})` : ''}${stubs ? `, ${stubs} stubs` : ''} → user can run /curate.` +
      (real.length >= CURATE_AT ?' At a natural pause, ask the user "Run curate now? (y/n)"; run it only on yes, never unprompted' : ''));
  }
  return out.filter(Boolean).join('\n\n') + '\n';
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
  const head = `# INDEX: knowledge notes under ${BANK}/knowledge (search: rg -i <terms> "${BANK}/knowledge"; notes are English: translate terms first)`;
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

// SessionEnd / PreCompact hook (Claude Code JSON on stdin): when the session wrote no log, leave a pointer to its transcript
// (for a human; the curator reads only the stub). No LLM, never fails. A stub from PreCompact is removed if a log appears later, unless SessionEnd signals keep it.
function logStub(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!isDir(BANK)) return; // never create a bank at a mistyped path
  if (h.cwd && isDir(h.cwd)) process.chdir(h.cwd);
  const proj = project(), sid = String(h.session_id || '');
  if (!proj || !/^[\w-]{8,}$/.test(sid)) return;
  const dir = join(BANK, 'work', proj, 'log'), id = sid.startsWith('ses_') ? sid.slice(-8) : sid.slice(0, 8), stub = mds(dir).find(f => f.endsWith(`-stub-${id}.md`));
  // "wrote a log" = Write/Edit on a file in this log dir, a Bash redirect (`>`/tee) to one, or a log in it changed since the session started whose heading line is in
  // this session's Write content or Bash command (heredoc with `$B/log/$(date)` etc.); inputs only, so reading another log is not a write.
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), one = v => String(v).replace(/[\x00-\x1f]/g, ' ');
  const logPath = `${esc(dir + '/')}(?!\\d{4}-\\d\\d-\\d\\d-\\d{4}-stub-)[^\\s'"]*\\.md`;
  // Bash `>`/tee: bank dir spelled as its path, `~`/`$HOME` + its home-relative path, or `$MEMORY_BANK`; or `$VAR/log/` with `VAR=<that dir>` in the same
  // command (each Bash call is a fresh shell). Filename may hold `$(date ...)`. Anything else counts as no log: a false match loses the session.
  const rel = BANK.startsWith(homedir() + '/') ? `|(?:~|\\$\\{?HOME\\}?)${esc(BANK.slice(homedir().length))}` : '';
  const bankDir = `(?:${esc(BANK)}${rel}|\\$\\{?MEMORY_BANK(?::-[^}\\s]*)?\\}?)/work/${esc(proj)}`;
  const bashLogRe = new RegExp(`(?:[^\\d&]>>?|\\btee(?:\\s+-a)?)\\s*['"]?(?:${bankDir}/|\\$\\{?(\\w+)\\}?/)log/(?!\\d{4}-\\d\\d-\\d\\d-\\d{4}-stub-)(?:[^\\s'"]|\\$\\([^)]*\\))*\\.md`, 'g');
  const bashWrote = cmd => [...cmd.matchAll(bashLogRe)].some(m => !m[1] || new RegExp(`\\b${m[1]}=['"]?${bankDir}/?['"]?(?:[\\s;&|]|$)`).test(cmd));
  const logRe = new RegExp(`^${logPath}$`);
  const oc = !h.transcript_path && sid.startsWith('ses_') ? opencodeRecords(sid) : null, inputs = [];
  const records = oc || (h.transcript_path ? load2(h.transcript_path).split('\n') : []).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
  const runs = {}, ts = {}, tools = {}; let wrote = false, user = false, start = Infinity, deny = 0, intr = 0, wait = 0, outage = 0, errCount = 0; const errLines = [];
  const writtenLogs = new Set(); // paths of Write/Edit tool calls only: the sole proof this session wrote that log (parallel sessions share the dir)
  for (const o of records) {
    const c = o.message?.content, t = Date.parse(o.timestamp);
    if (t < start) start = t;
    for (const x of typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []) {
      if (o.type === 'user' && x.type === 'text') { user = true; if (String(x.text).startsWith('[Request interrupted')) intr++; }
      if (x.type === 'tool_use') {
        const i = x.input || {}; tools[x.id] = x.name; if (x.name === 'Bash') ts[x.id] = t; // Bash only: a long subagent call is not friction
        if (/^(Write|Edit)$/.test(x.name) && logRe.test(i.file_path)) { wrote = true; writtenLogs.add(i.file_path); }
        if (x.name === 'Write' && typeof i.content === 'string') inputs.push(i.content);
        if (x.name === 'Bash' && typeof i.command === 'string') { runs[i.command] = (runs[i.command] || 0) + 1; inputs.push(i.command); if (bashWrote(i.command)) wrote = true; }
      }
      if (x.type === 'tool_result') {
        if (x.tool_use_id in ts) wait = Math.max(wait, Math.round((t - ts[x.tool_use_id]) / 1000) || 0);
        if (x.is_error) {
          const raw = typeof x.content === 'string' ? x.content : (Array.isArray(x.content) ? x.content.map(b => b?.text || '').join('\n') : JSON.stringify(x.content || ''));
          if (/temporarily unavailable, so auto mode cannot determine the safety of/.test(raw)) outage++;
          else if (/denied by .*classifier|permission\.rejected|tool use was rejected|hook (?:error|block)|\bdenied\b.*safety check/i.test(raw)) deny++;
          else if (raw === 'aborted') intr++;
          else if (tools[x.tool_use_id] === 'Bash' && /^Exit code 1\b/.test(raw)) { /* skip */ }
          else {
            errCount++;
            const ls = raw.split('\n').map(s => s.trim()).filter(Boolean);
            const line = one(/^Exit code \d+/.test(ls[0]) && ls[1] ? `${ls[0]} | ${ls[1]}` : (ls[0] || raw)).slice(0, 100);
            if (line && !errLines.includes(line) && errLines.length < 3) errLines.push(line);
          }
        }
      }
    }
  }
  // Session with no user text (missing transcript, empty, /clear right away): nothing to curate, no stub. Failed opencode export: pointer stub as before.
  if (!(h.transcript_path || oc) ? !sid.startsWith('ses_') : !user) return;
  if (!wrote && inputs.length) for (const f of mds(dir).filter(f => !isStub(f))) { // suppresses the stub only; never closes (heading match is not proof)
    try { if (statSync(join(dir, f)).mtimeMs < (start === Infinity ? 0 : start)) continue; } catch { continue; }
    const head = load2(join(dir, f)).split('\n').find(s => s.trim())?.trim();
    if (head && head.length >= 8 && inputs.some(s => s.includes(head))) { wrote = true; break; }
  }
  const isSessionEnd = h.hook_event_name === 'SessionEnd';
  const iso = new Date().toISOString();
  if (isSessionEnd) for (const f of writtenLogs) {
    try { if (existsSync(f)) closeLogFile(f, iso); } catch {}
  }
  if (isSessionEnd && !wrote && stub) {
    try { closeLogFile(join(dir, stub), iso); } catch {}
  }
  // Signals (SessionEnd, or every opencode turn end: it has no session end): mechanical friction the agent rarely logs itself; ADR 0033.
  const reps = Object.entries(runs).filter(([, n]) => n >= REPEAT_AT).sort((a, b) => b[1] - a[1]);
  const sig = (isSessionEnd || oc) && (reps.length || intr >= INTERRUPT_AT || wait >= WAIT_AT || outage + deny + errCount >= ERROR_AT)
    ? `\nsignals:\n${reps.slice(0, 5).map(([c, n]) => `- repeated ${n}x: \`${one(c).slice(0, 100)}\`\n`).join('')}- classifier outage: ${outage}\n- denials: ${deny}\n- tool errors: ${errCount}\n${errLines.map(l => `  - ${l}\n`).join('')}- interrupts: ${intr}\n- longest tool wait: ${wait}s\n` : '';
  if (!sig) { if (wrote && stub) rmSync(join(dir, stub), { force: true }); if (wrote || stub) return; }
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = stub || `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}-stub-${id}.md`;
  mkdirSync(dir, { recursive: true });
  const tr = h.transcript_path ? one(h.transcript_path) : (sid.startsWith('ses_') ? `opencode session export ${sid}` : '?');
  const stubContent = `# Log stub (${one(h.hook_event_name || 'hook')}): ${wrote ? 'session wrote a log; transcript for signals only' : 'session left no log'}\n\nsession: ${sid}\ntranscript: ${tr}\ncwd: ${one(process.cwd())}\nbranch: ${branch() || '?'}\n${sig}\n${wrote ? 'Curator: the log covers this session; read only the signals, then delete this stub.' : 'Curator: read only the signals, not the transcript, then delete this stub.'}\n`;
  writeFileSync(join(dir, name), isSessionEnd ? setClosedFrontmatter(stubContent, iso) : stubContent);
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
  if (/\bgit\s+commit\b/.test(cmd) && /co-authored-by:\s*claude/i.test(cmd)) return deny('git-guard: drop the Co-Authored-By: Claude trailer (user rule: no agent co-author); commit again without it.');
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

export function check() {
  const bad = [], warn = [];
  if (!protocol()) bad.push('docs/spec/memory/protocol.md: missing or empty');
  const projects = new Set();
  for (const k of ['rules', 'work', 'knowledge']) for (const p of dirs(join(BANK, k))) projects.add(p);
  projects.delete('global');
  const need = (rel, fm, keys) => { if (!fm) return bad.push(`${rel}: missing frontmatter`); for (const k of keys) if (!fm[k]) bad.push(`${rel}: missing frontmatter field '${k}'`); };
  for (const k of ['rules', 'knowledge']) for (const scope of ['global', ...projects]) for (const f of mds(join(BANK, k, scope))) {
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
  // Prints file:line and pattern name, never the match.
  for (const k of ['rules', 'work', 'knowledge']) for (const f of mdsDeep(join(BANK, k))) {
    load2(join(BANK, k, f)).split('\n').forEach((l, i) => { for (const [name, re] of SECRETS) if (re.test(l)) bad.push(`${join(k, f)}:${i + 1}: possible secret (${name}); remove or rotate`); });
  }
  for (const p of ['', ...projects]) {
    const tag = p || 'global';
    const n = [...plainRules('global'), ...(p ? plainRules(p) : [])].reduce((a, [, x]) => a + lines(x.body.trim()), lines(protocol()));
    if (n > RULES_MAX) bad.push(`rules/${tag}: ${n}/${RULES_MAX} lines; trim rules`);
    const r = rulesOutput(p), g = rulesOutput(p, true), i = indexOutput(p); // CC hook runs plain `rules`; opencode runs `rules --global` + `index`
    for (const [name, o] of [['rules', r], ['index', i]]) {
      if (o.length >= OUT_MAX) bad.push(`context ${name} (${tag}): ${o.length} chars, limit ${OUT_MAX}`);
      else if (o.length >= OUT_WARN) warn.push(`warn: context ${name} (${tag}): ${o.length} chars, warn at ${OUT_WARN}`);
    }
    const oc = g.length + i.length;
    if (oc >= OC_MAX) bad.push(`opencode context (${tag}): rules --global + index ${oc} chars, limit ${OC_MAX}`);
    else if (oc >= OC_WARN) warn.push(`warn: opencode context (${tag}): rules --global + index ${oc} chars, warn at ${OC_WARN}`);
    if (i && lines(i) > INDEX_MAX) bad.push(`context index (${tag}): over ${INDEX_MAX} lines`);
  }
  warn.push(...staleRefs([...projects]));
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

export function syncBank(dry = false) {
  if (!existsSync(BANK) || !isDir(BANK)) {
    console.error('bank sync: not a git repository');
    process.exit(1);
  }
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const runGit = args => spawnSync('git', args, { cwd: BANK, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

  const isRepo = runGit(['rev-parse', '--is-inside-work-tree']);
  if (isRepo.status !== 0 || isRepo.stdout.trim() !== 'true') {
    console.error('bank sync: not a git repository');
    process.exit(1);
  }

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = branchRes.stdout.trim();
  if (branchRes.status !== 0 || !branch || branch === 'HEAD') {
    console.error('bank sync: detached HEAD');
    process.exit(1);
  }

  const remoteRes = runGit(['remote', 'get-url', 'origin']);
  if (remoteRes.status !== 0 || !remoteRes.stdout.trim()) {
    console.log('bank sync: no remote, skipped');
    process.exit(0);
  }

  const diffUnstaged = runGit(['diff', '--quiet']);
  const diffStaged = runGit(['diff', '--cached', '--quiet']);
  if (diffUnstaged.status !== 0 || diffStaged.status !== 0) {
    const u = runGit(['diff', '--name-only']);
    const c = runGit(['diff', '--cached', '--name-only']);
    const files = [...new Set([...u.stdout.split(/\r?\n/), ...c.stdout.split(/\r?\n/)].map(s => s.trim()).filter(Boolean))];
    console.error(`bank sync: dirty tracked files ${files.join(', ')}, skipped`);
    process.exit(1);
  }

  const fetchRes = runGit(['fetch', '-q', 'origin', branch]);
  if (fetchRes.status !== 0) {
    const errLine = (fetchRes.stderr || fetchRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'fetch failed';
    console.error(`bank sync: ${errLine}`);
    process.exit(1);
  }

  const pulledRes = runGit(['rev-list', '--count', `HEAD..origin/${branch}`]);
  if (pulledRes.status !== 0) {
    const errLine = (pulledRes.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'rev-list failed';
    console.error(`bank sync: ${errLine}`);
    process.exit(1);
  }
  const pulled = parseInt(pulledRes.stdout.trim(), 10) || 0;

  const pushedRes = runGit(['rev-list', '--count', `origin/${branch}..HEAD`]);
  if (pushedRes.status !== 0) {
    const errLine = (pushedRes.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'rev-list failed';
    console.error(`bank sync: ${errLine}`);
    process.exit(1);
  }
  let pushed = parseInt(pushedRes.stdout.trim(), 10) || 0;

  if (dry) {
    if (pulled === 0 && pushed === 0) console.log('bank sync: up to date');
    else console.log(`bank sync: would pull ${pulled}, push ${pushed}`);
    process.exit(0);
  }

  if (pulled === 0 && pushed === 0) {
    console.log('bank sync: up to date');
    process.exit(0);
  }

  if (pulled > 0) {
    const rebaseRes = runGit(['rebase', `origin/${branch}`]);
    if (rebaseRes.status !== 0) {
      const conflictRes = runGit(['diff', '--name-only', '--diff-filter=U']);
      const files = conflictRes.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      runGit(['rebase', '--abort']);
      const errLine = (rebaseRes.stderr || rebaseRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0];
      const detail = files.length ? `conflict in ${files.join(', ')}, aborted (resolve by hand)` : (errLine || 'conflict, aborted (resolve by hand)');
      console.error(`bank sync: ${detail}`);
      process.exit(1);
    }
  }

  const repushedRes = runGit(['rev-list', '--count', `origin/${branch}..HEAD`]);
  pushed = parseInt(repushedRes.stdout.trim(), 10) || 0;

  if (pushed > 0) {
    const pushRes = runGit(['push', 'origin', branch]);
    if (pushRes.status !== 0) {
      const errLine = (pushRes.stderr || pushRes.error?.message || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || 'push failed';
      console.error(`bank sync: ${errLine}`);
      process.exit(1);
    }
  }

  console.log(`bank sync: pulled ${pulled}, pushed ${pushed}`);
  process.exit(0);
}

const isMain = realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); // imported (serve.mjs): no CLI
const rawArgs = isMain ? process.argv.slice(2) : [];
const USAGE = 'usage: bank.mjs context rules [--global] [--no-mirror] | context index | context paths <file> | log-stub < hook.json | log-close <file> | context-guard < hook.json | git-guard < hook.json | check | backlog list|add|claim|release|drop|done|clean [--apply] [--project p] | curate prep [--dry] [--all] [--project p] | sync [--dry] | ui [port] [--no-open] | setup [--dry]';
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
if (cmd === 'ui') import('./serve.mjs'); // browse/delete UI; keeps running. No await: serve.mjs imports this module back (TLA cycle deadlocks)
if (cmd === 'sync') syncBank([sub, ...rest].includes('--dry'));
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
if (cmd === 'curate') {
  if (sub !== 'prep') {
    console.error('usage: bank.mjs curate prep [--dry] [--all] [--project <p>]');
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
