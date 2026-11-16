// `bank skill-misses`: per learned skill with a `match-command`, the Claude Code sessions that ran a matching shell command before loading the skill (a miss).
// Rebuilds the ledger `<bank>/.cache/skill-misses.jsonl` (one miss per line) and prints a rate per skill. Used by: bin/cmd/skill-misses.mjs.
import { renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { cap, underTmp } from '../infra/fs.mjs';
import { project, resolveDir } from '../infra/git.mjs';
import { learnedSkills, matchCommand, runsCommand, commandText } from '../entity/skill.mjs';
import { cacheRoot, ensureCache } from '../entity/cache.mjs';
import { list, toolCalls } from '../source/claude.mjs';
import { isoWeek } from '../entity/audit-history.mjs';

export const ledgerPath = bank => join(cacheRoot(bank), 'skill-misses.jsonl');

// Names of the skills a tool call loads: a Skill call (plugin prefix dropped), a Read of a SKILL.md, or a Bash command naming `<skill>/SKILL.md` (cat, sed).
export const loadedSkills = c => {
  if (c.name === 'Skill') return [String(c.input.skill ?? c.input.name ?? '').replace(/^.*:/, '')];
  if (c.name === 'Read' && typeof c.input.file_path === 'string' && basename(c.input.file_path) === 'SKILL.md') return [basename(dirname(c.input.file_path))];
  if (c.name === 'Bash' && typeof c.input.command === 'string') return [...commandText(c.input.command).matchAll(/([\w.-]+)\/SKILL\.md\b/g)].map(m => m[1]);
  return [];
};

// One session against the watched skills: per skill installed in the session's project (scope `global` or that project) whose created date is
// on or before the session start and whose match-command a Bash call runs, the first match as { key, skill, scope, loaded, line, at }.
export function sessionHits(calls, watched, proj) {
  const start = calls.find(c => c.ts)?.ts.slice(0, 10) ?? '';
  const live = watched.filter(w => (w.scope === 'global' || w.scope === proj) && (!w.created || (start && start >= w.created)));
  const loaded = new Set(), hits = new Map();
  for (const c of calls) {
    for (const n of loadedSkills(c)) loaded.add(n);
    if (c.name !== 'Bash' || typeof c.input.command !== 'string') continue;
    for (const w of live) if (!hits.has(w.key) && runsCommand(w.re, c.input.command)) hits.set(w.key, { key: w.key, skill: w.name, scope: w.scope, loaded: loaded.has(w.name), line: c.line, at: c.ts });
  }
  return [...hits.values()];
}

export const watchedSkills = (bank = BANK) => learnedSkills(bank).flatMap(({ scope, name, fm }) => {
  let re; try { re = matchCommand(fm); } catch { return []; } // a bad regex is a `bank check` error, not a reason to stop the scan
  return re ? [{ key: `${scope}/${name}`, scope, name, re, created: typeof fm.created === 'string' ? fm.created : '' }] : [];
});

// Project of a session cwd (a removed worktree resolves to its repo), cached per cwd; '' outside a repo.
const projects = new Map();
const projectOf = cwd => { if (!projects.has(cwd)) { const d = resolveDir(cwd); projects.set(cwd, d ? project(d) : ''); } return projects.get(cwd); };

// Claude Code sessions of the window as { s, proj, calls }; test and eval sessions (temp cwd) are skipped, as the log stub skips them, unless the bank is temp too (tests).
function* sessions(bank, sinceMs, root) {
  for (const s of list(sinceMs, ...(root ? [root] : []))) {
    if (underTmp(s.cwd) && !underTmp(bank)) continue;
    yield { s, proj: projectOf(s.cwd), calls: toolCalls(s.transcript_path) };
  }
}

// Scan the window; returns { rows (misses), stats: Map<`<scope>/<name>`, { name, scope, sessions, misses }> }.
export function scan({ bank = BANK, days = cfg('windows.skill_miss_days'), root } = {}) {
  const watched = watchedSkills(bank), stats = new Map(), rows = [];
  for (const w of watched) stats.set(w.key, { name: w.name, scope: w.scope, sessions: 0, misses: 0 });
  if (!watched.length) return { rows, stats };
  for (const { s, proj, calls } of sessions(bank, Date.now() - days * DAY_MS, root)) {
    for (const h of sessionHits(calls, watched, proj)) {
      const st = stats.get(h.key); st.sessions++;
      if (h.loaded) continue;
      st.misses++;
      rows.push({ session: s.session_id, skill: h.skill, scope: h.scope, at: h.at, transcript: s.transcript_path, line: h.line });
    }
  }
  return { rows, stats };
}

// Audit history rows of kind `skill-use` (bin/entity/audit-history.mjs): one per learned skill and ended ISO week whose start lies inside the window, zeros included,
// so an unused skill shows; no row before the skill's `created` week. Week = the session's start; loads = sessions in the skill's scope that loaded it; sessions and misses as in `scan`, null without match-command.
export function weeklyUse({ bank = BANK, days = cfg('windows.skill_miss_days'), root, now = Date.now() } = {}) {
  const skills = learnedSkills(bank), watched = watchedSkills(bank), hasTrigger = new Set(watched.map(w => w.key));
  if (!skills.length) return [];
  const current = isoWeek(new Date(now)), first = isoWeek(new Date(now - days * DAY_MS)), cells = new Map();
  const cell = (week, sk) => {
    const id = `${week}|${sk.scope}/${sk.name}`;
    if (!cells.has(id)) { const t = hasTrigger.has(`${sk.scope}/${sk.name}`); cells.set(id, { kind: 'skill-use', week, scope: sk.scope, skill: sk.name, loads: 0, sessions: t ? 0 : null, misses: t ? 0 : null }); }
    return cells.get(id);
  };
  const weeks = new Set();
  for (let t = now - days * DAY_MS; isoWeek(new Date(t)) < current; t += DAY_MS) { const w = isoWeek(new Date(t)); if (w > first) weeks.add(w); }
  const since = new Map(skills.map(sk => [`${sk.scope}/${sk.name}`, typeof sk.fm.created === 'string' && Number.isFinite(Date.parse(sk.fm.created)) ? isoWeek(new Date(sk.fm.created)) : '']));
  const live = (week, sk) => week >= (since.get(`${sk.scope}/${sk.name}`) ?? ''); // no row for a week before the skill existed
  for (const w of weeks) for (const sk of skills) if (live(w, sk)) cell(w, sk);
  for (const { proj, calls } of sessions(bank, now - days * DAY_MS, root)) {
    const ts = calls.find(c => c.ts)?.ts;
    if (!ts) continue;
    const week = isoWeek(new Date(ts));
    if (!weeks.has(week)) continue;
    const loaded = new Set(calls.flatMap(loadedSkills));
    for (const sk of skills) if ((sk.scope === 'global' || sk.scope === proj) && live(week, sk) && loaded.has(sk.name)) cell(week, sk).loads++;
    for (const h of sessionHits(calls, watched, proj)) { const c = cell(week, { scope: h.scope, name: h.skill }); c.sessions++; if (!h.loaded) c.misses++; }
  }
  return [...cells.values()];
}

function writeLedger(bank, rows) {
  ensureCache(bank);
  const p = ledgerPath(bank), t = `${p}.tmp-${process.pid}`;
  writeFileSync(t, rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  renameSync(t, p);
}

export function reportLines(stats, days) {
  const rows = [...stats.entries()].sort((a, b) => b[1].misses - a[1].misses || (a[0] < b[0] ? -1 : 1));
  if (!rows.length) return ['no learned skill has match-command'];
  return [`skill-misses (${days}d; sessions = sessions that ran the skill's match-command; miss = command ran before the skill was loaded):`,
    ...rows.map(([, s]) => `${s.name} (${s.scope}): ${s.misses}/${s.sessions} missed${s.sessions ? ` (${Math.round(100 * s.misses / s.sessions)}%)` : ''}`)];
}

// `bank skill-misses [--days N]`. Returns the exit code.
export function skillMissesMain(args) {
  const a = args.filter(Boolean), i = a.indexOf('--days');
  const days = i >= 0 ? a[i + 1] : String(cfg('windows.skill_miss_days'));
  if (a.length !== (i >= 0 ? 2 : 0) || !/^[1-9]\d*$/.test(days ?? '')) { console.error('usage: bank.mjs skill-misses [--days N]'); return 2; }
  const { rows, stats } = scan({ days: Number(days) });
  writeLedger(BANK, rows);
  console.log(cap([...reportLines(stats, days), `ledger: ${ledgerPath(BANK)} (${rows.length} misses)`].join('\n')));
  return 0;
}
