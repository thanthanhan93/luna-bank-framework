// Read-only per-miss split of the weekly skill-use audit (LBF-295 part 2): re-runs the `weeklyUse` hit logic with per-hit detail and prints the tables cited by 2026-12-13-miss-causes.md.
// Usage: node docs/research/w50-skill-use-misses/per-miss-split.mjs [--bank <dir>] [--now <ISO time>] [--until <ISO time>] [--week <ISO week>] [--json]
// --until drops every tool call, nudge record and session that starts after it, so a re-run on the same data prints the same tables while the week is still being written.
// Reads: transcripts under ~/.claude/projects, the opencode DB (read-only), `git log` / `git show` in the bank. Writes nothing.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { DAY_MS, cfg } from '../../../bin/infra/config.mjs';
import { underTmp } from '../../../bin/infra/fs.mjs';
import { parse as parseFm } from '../../../bin/infra/frontmatter.mjs';
import { project, resolveDir } from '../../../bin/infra/git.mjs';
import { opencodeDbPath } from '../../../bin/infra/opencode-db.mjs';
import { isoWeek } from '../../../bin/entity/period.mjs';
import { commandText, learnedSkills, matchCommand, runsCommand } from '../../../bin/entity/skill.mjs';
import { recentTranscripts, subagentTranscripts, toolCalls } from '../../../bin/source/claude.mjs';
import { v2ToolSessions } from '../../../bin/source/opencode.mjs';
import { weeklyUse } from '../../../bin/feature/audit/skill-use.mjs';

const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const bank = arg('bank', '/Users/than.an/bank');
const now = Date.parse(arg('now', '2026-12-14T12:00Z'));
const until = Date.parse(arg('until', '2026-12-13T05:00:00Z'));
const WEEK = arg('week', '2026-W50');
const days = cfg('windows.skill_use_days');

// Same load forms as `loadedSkills` in bin/feature/audit/skill-use.mjs:13-18.
const loadedSkills = c => {
  if (c.name === 'Skill') return [String(c.input.skill ?? c.input.name ?? '').replace(/^.*:/, '')];
  if (c.name === 'Read' && typeof c.input.file_path === 'string' && basename(c.input.file_path) === 'SKILL.md') return [basename(dirname(c.input.file_path))];
  if (c.name === 'Bash' && typeof c.input.command === 'string') return [...commandText(c.input.command).matchAll(/([\w.-]+)\/SKILL\.md\b/g)].map(m => m[1]);
  return [];
};

const watched = learnedSkills(bank).flatMap(({ scope, name, fm }) => {
  let re; try { re = matchCommand(fm); } catch { return []; }
  return re ? [{ key: `${scope}/${name}`, scope, name, re, created: typeof fm.created === 'string' ? fm.created : '' }] : [];
});

// The match-command regex in force at a time: the newest bank commit of the SKILL.md at or before it.
const git = args => execFileSync('git', ['-C', bank, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
const versions = new Map();
const regexAt = (w, ts) => {
  if (!versions.has(w.key)) {
    const rel = `skills/${w.scope}/${w.name}/SKILL.md`;
    const log = git(['log', '--format=%H\t%cI', '--', rel]).split('\n').filter(Boolean).map(l => { const [sha, at] = l.split('\t'); return { sha, ms: Date.parse(at) }; });
    versions.set(w.key, log.map(v => { let re = null; try { re = matchCommand(parseFm(git(['show', `${v.sha}:${rel}`]))?.fm); } catch {} return { ms: v.ms, re }; }));
  }
  return versions.get(w.key).find(v => v.ms <= Date.parse(ts))?.re ?? null;
};

const projects = new Map();
const projectOf = cwd => { if (!projects.has(cwd)) { const d = resolveDir(cwd); projects.set(cwd, d ? project(d) : ''); } return projects.get(cwd); };

// Hits of one agent: a skill's first matching command; `oldMatch` counts that agent's commands the regex in force at their time matched.
function agentHits({ proj, start, calls }) {
  const day = start.slice(0, 10);
  const live = watched.filter(w => (w.scope === 'global' || w.scope === proj) && (!w.created || day >= w.created));
  const loaded = new Set(calls.flatMap(loadedSkills)), hits = new Map();
  for (const c of calls) {
    if (c.name !== 'Bash' || typeof c.input.command !== 'string') continue;
    for (const w of live) if (!hits.has(w.key) && runsCommand(w.re, c.input.command)) hits.set(w.key, { w, skill: w.name, loaded: loaded.has(w.name), line: c.line, at: c.ts, cmd: c.input.command });
  }
  for (const h of hits.values()) {
    h.oldMatch = calls.filter(c => c.name === 'Bash' && typeof c.input.command === 'string' && c.ts && (r => r && runsCommand(r, c.input.command))(regexAt(h.w, c.ts))).length;
    const loadCall = calls.find(c => loadedSkills(c).includes(h.skill));
    h.loadAfterHit = loadCall ? loadCall.line > h.line : null;
    delete h.w;
  }
  return [...hits.values()];
}

const beforeCut = ts => !ts || Date.parse(ts) <= until;
const readJsonl = f => readFileSync(f, 'utf8').split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }).filter(o => beforeCut(o?.timestamp));
const cutCalls = calls => calls.filter(c => beforeCut(c.ts));
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b?.type === 'text').map(b => b.text).join('\n') : '';

// Agent kind of a Claude main session, from its first user message: a dispatched-worker brief names its role file; `/lead` is a direct lead.
function claudeKind(records) {
  const first = textOf(records.find(o => o.type === 'user' && !o.isSidechain)?.message?.content);
  if (first.includes('dispatched worker')) {
    // Only the first 700 characters after `=== TASK ===` are read for the role file.
    const task = first.slice(Math.max(0, first.indexOf('=== TASK ===')), first.indexOf('=== TASK ===') + 700);
    return /implementer\.md/.test(task) ? 'orca-implementer' : /researcher\.md/.test(task) ? 'orca-researcher' : /reviewer\.md/.test(task) ? 'orca-reviewer' : 'orca-lead';
  }
  return /^\s*<command-message>lead</.test(first) ? 'lead-direct' : 'interactive';
}

// Nudges of one agent transcript for a skill, and what the assistant did right after the first one.
function claudeNudges(records, skill) {
  const marks = [];
  records.forEach((o, i) => {
    const a = o.attachment;
    if (a?.type === 'hook_additional_context' && [].concat(a.content).join('\n').includes('skill-nudge') && [].concat(a.content).join('\n').includes(`${skill} (skills/`)) marks.push(i);
  });
  let react = null;
  if (marks.length) {
    let text = '', loads = false, tools = 0;
    for (const o of records.slice(marks[0] + 1)) {
      if (o.type === 'user') break;
      if (o.type !== 'assistant') continue;
      const c = o.message?.content;
      text += textOf(c);
      for (const b of Array.isArray(c) ? c : []) if (b?.type === 'tool_use') { tools++; if (loadedSkills({ name: b.name, input: b.input || {} }).includes(skill)) loads = true; }
    }
    react = { mentions: /nudge/i.test(text) || text.includes(skill), loads, tools };
  }
  return { nudges: marks.length, react };
}

// Opencode nudge texts live in the tool part output: count per top session, agent (main or child) and skill.
function opencodeNudges() {
  const out = new Map(), parent = new Map();
  const h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(opencodeDbPath(), { readOnly: true });
  try {
    for (const r of h.prepare('SELECT id, parent_id FROM session_v2').iterate()) parent.set(r.id, r.parent_id);
    const top = id => { const seen = new Set(); while (parent.get(id) && !seen.has(id)) { seen.add(id); id = parent.get(id); } return id; };
    for (const r of h.prepare("SELECT session_id, data FROM session_part WHERE type = 'tool' AND data LIKE '%skill-nudge%' AND time_created <= ?").iterate(until)) {
      const text = String(r.data), at = text.indexOf('skill-nudge');
      for (const m of text.slice(at).matchAll(/([\w.-]+) \(skills\/[\w.-]+\/\1\/SKILL\.md\)/g)) {
        const t = top(r.session_id), k = `${t}|${t === r.session_id ? 'main' : 'sub'}|${m[1]}`;
        out.set(k, (out.get(k) ?? 0) + 1);
      }
    }
  } finally { h.close(); }
  return out;
}

const hits = [];
const since = now - days * DAY_MS;
const add = (ses, kind, agent, type, entry, extra, calls) => {
  for (const h of agentHits({ proj: ses.proj, start: ses.start, calls })) hits.push({ skill: h.skill, src: ses.src, sid: ses.session, agent, type, kind, entry, cwd: ses.cwd, at: h.at, cmd: h.cmd.slice(0, 200), loaded: h.loaded, oldMatch: h.oldMatch, loadAfterHit: h.loadAfterHit, ...extra(h) });
};

for (const s of recentTranscripts(since)) {
  const calls = cutCalls(toolCalls(s.transcript_path)), start = calls.find(c => c.ts)?.ts;
  if (!start || isoWeek(new Date(start)) !== WEEK || (underTmp(s.cwd) && !underTmp(bank))) continue;
  const ses = { src: 'claude', session: s.session_id, cwd: s.cwd, start, proj: projectOf(s.cwd) };
  const mainHits = agentHits({ ...ses, calls });
  const subs = subagentTranscripts(s.transcript_path).filter(f => cutCalls(toolCalls(f)).length);
  if (!mainHits.length && !subs.length) continue;
  const records = readJsonl(s.transcript_path), entry = records.find(o => o.entrypoint)?.entrypoint ?? '';
  const kind = claudeKind(records);
  add(ses, kind, 'main', '', entry, h => claudeNudges(records, h.skill), calls);
  for (const f of subs) {
    const subRecords = readJsonl(f);
    let type = ''; try { type = JSON.parse(readFileSync(f.replace(/\.jsonl$/, '.meta.json'), 'utf8')).agentType ?? ''; } catch {}
    add(ses, `claude-subagent`, 'sub', type, entry, h => claudeNudges(subRecords, h.skill), cutCalls(toolCalls(f)));
  }
}

const ocNudges = opencodeNudges();
for (const all of v2ToolSessions(since)) {
  const s = { ...all, calls: cutCalls(all.calls), subCalls: cutCalls(all.subCalls) };
  s.start = [...s.calls, ...s.subCalls].map(c => c.ts).sort()[0];
  if (!s.start || isoWeek(new Date(s.start)) !== WEEK || (underTmp(s.cwd) && !underTmp(bank))) continue;
  const ses = { src: 'opencode', session: s.session, cwd: s.cwd, start: s.start, proj: projectOf(s.cwd) };
  add(ses, 'opencode', 'main', '', '', h => ({ nudges: ocNudges.get(`${s.session}|main|${h.skill}`) ?? 0, react: null }), s.calls);
  if (s.subCalls.length) add(ses, 'opencode', 'sub', '', '', h => ({ nudges: ocNudges.get(`${s.session}|sub|${h.skill}`) ?? 0, react: null }), s.subCalls);
}

const SKILLS = ['git-workflow-hygiene', 'check-readers-after-merge', 'probe-environment-safely', 'tick-backlog-todos-by-rereading'];
for (let i = hits.length - 1; i >= 0; i--) if (!SKILLS.includes(hits[i].skill)) hits.splice(i, 1);

// Cause of a miss: nudged and ignored, else regex-timing artifact (no command matched the regex in force at its time), else no nudge unexplained.
for (const h of hits) h.cause = h.loaded ? 'loaded' : h.nudges > 0 ? 'nudged' : h.oldMatch === 0 ? 'artifact' : 'no-nudge';

const KINDS = ['orca-lead', 'interactive', 'opencode', 'orca-implementer', 'orca-reviewer', 'lead-direct', 'orca-researcher', 'claude-subagent'];
const count = (list, f) => list.filter(f).length;
const misses = hits.filter(h => !h.loaded);
const tables = { week: WEEK, now: new Date(now).toISOString(), until: new Date(until).toISOString(), bank };
tables.split = Object.fromEntries([...SKILLS, 'Total'].map(s => {
  const hs = hits.filter(h => s === 'Total' || h.skill === s), ms = hs.filter(h => !h.loaded);
  return [s, { sessions: hs.length, misses: ms.length, nudged: count(ms, h => h.cause === 'nudged'), artifact: count(ms, h => h.cause === 'artifact'), noNudge: count(ms, h => h.cause === 'no-nudge') }];
}));
tables.agentKind = Object.fromEntries(KINDS.map(k => [k, Object.fromEntries([...SKILLS, 'all'].map(s => {
  const hs = hits.filter(h => h.kind === k && (s === 'all' || h.skill === s));
  return [s, `${count(hs, h => !h.loaded)}/${hs.length}`];
}))]));
tables.artifactBySource = Object.fromEntries(['claude', 'opencode'].map(src => [src, Object.fromEntries(SKILLS.map(s => [s, count(misses, h => h.src === src && h.skill === s && h.cause === 'artifact')]))]));
tables.noNudgeMisses = misses.filter(h => h.cause === 'no-nudge').map(h => `${h.sid.slice(0, 8)} ${h.skill} ${h.kind}`);
tables.subagentMissTypes = Object.fromEntries([...new Set(misses.filter(h => h.agent === 'sub' && h.src === 'claude').map(h => h.type))].map(t => [t, count(misses, h => h.type === t)]));
const nudgedBy = src => misses.filter(h => h.src === src && h.nudges > 0);
tables.nudgeCounts = { claude: {}, opencode: {} };
for (const src of ['claude', 'opencode']) for (const h of nudgedBy(src)) tables.nudgeCounts[src][h.nudges] = (tables.nudgeCounts[src][h.nudges] ?? 0) + 1;
tables.nudgeMax = Math.max(...misses.map(h => h.nudges));
tables.claudeNudgedMisses = nudgedBy('claude').length;
tables.claudeNudgedMissesIgnored = count(nudgedBy('claude'), h => h.react && !h.react.mentions && !h.react.loads);
tables.opencodeMisses = count(misses, h => h.src === 'opencode');
tables.opencodeMissesWithNudge = nudgedBy('opencode').length;
tables.claudeMissEntrypoints = Object.fromEntries([...new Set(misses.filter(h => h.src === 'claude').map(h => h.entry))].map(e => [e, count(misses, h => h.src === 'claude' && h.entry === e)]));
tables.loadsByMain = Object.fromEntries(SKILLS.map(s => {
  const ls = hits.filter(h => h.skill === s && h.loaded && h.src === 'claude' && h.agent === 'main');
  return [s, { loads: ls.length, afterFirstCue: count(ls, h => h.loadAfterHit), beforeFirstCue: count(ls, h => !h.loadAfterHit) }];
}));
// Cross-check against the audit itself, which reads all data up to now: equal only when no event falls after --until.
const audit = weeklyUse({ bank, now }).filter(r => r.week === WEEK && SKILLS.includes(r.skill));
tables.weeklyUseCheck = Object.fromEntries(audit.map(r => [r.skill, { weeklyUse: `${r.sessions}/${r.misses}`, script: `${tables.split[r.skill]?.sessions ?? 0}/${tables.split[r.skill]?.misses ?? 0}` }]));

console.log(JSON.stringify(tables, null, 2));
if (argv.includes('--json')) console.log(JSON.stringify(hits, null, 1));
