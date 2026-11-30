// Judge populations: lists candidate items per judge id (J1-J10) from repo-readable sources or reports no-population.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cfg, DAY_MS } from '../../infra/config.mjs';
import { mergedPrs } from '../../infra/gh.mjs';
import { dirs, mds, load2 } from '../../infra/fs.mjs';
import { today } from '../../infra/time.mjs';
import { readHistory, weekBounds } from '../../entity/audit-history.mjs';
import { WORK_DIR, DOCS_DIR } from '../../entity/layers.mjs';
import { logDate, section, sessionOf } from '../../entity/log.mjs';
import { isStub, stubFiles, stubItem, stubLogWrites, stubSection, stubTranscript } from '../../entity/stub.mjs';
import { listDoneIn } from '../../entity/backlog.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { RUN_RE, runFilesOrFlat, runProject } from '../../entity/run.mjs';
import { applyLists } from '../../entity/curate-apply.mjs';
import { recentTranscripts } from '../../source/claude.mjs';

/** @typedef {{ id: string, vars: Record<string, string>, extraContext?: string, sessionIds: string[] }} JudgeItem */
/** @typedef {{ status: string, items: JudgeItem[], expectedSubIds?: ((id: string) => string[]) | null, reason?: string, error?: string }} JudgePopResult */
/** @typedef {{ bank: string, week: string, judgedWeek?: string, repo: string, now?: number }} PopOpts */
/** @typedef {{ proj: string, name: string, date: string, text: string, session: string | null }} LogEntry */
/** @typedef {{ proj: string, name: string, date: string, text: string, session: string | null, item: string | null, logWrites: Array<string | undefined>, bankWrites: string[] }} StubEntry */
/** @typedef {{ startMs: number, endMs: number }} WeekBounds */

const PR_FIELDS = ['number', 'title', 'mergedAt', 'body', 'headRefOid'];
/** @param {number} ms */
const dayAt = ms => today(new Date(ms + 12 * 3600e3));
/** @param {string} s @param {number} [max] */
const clip = (s, max = cfg('audit.clip_default_chars')) => (s.length > max ? `${s.slice(0, max)}\n…[truncated]` : s);

/** @param {string} bank */
function readBankLogs(bank) {
  /** @type {LogEntry[]} */
  const logs = [];
  /** @type {StubEntry[]} */
  const stubs = [];
  for (const proj of dirs(join(bank, WORK_DIR))) {
    for (const dir of [join(bank, WORK_DIR, proj, 'log'), join(bank, WORK_DIR, proj, 'log', 'archive')]) {
      for (const f of mds(dir)) {
        const text = load2(join(dir, f));
        if (!text) continue;
        const date = logDate(f);
        if (isStub(f)) {
          stubs.push({
            proj, name: f, date, text,
            session: sessionOf(text),
            item: stubItem(text),
            logWrites: stubLogWrites(text),
            bankWrites: /** @type {string[]} */ (stubSection(text, 'bank writes').map(l => l.slice(2).trim())),
          });
        } else if (date !== '?') {
          logs.push({ proj, name: f, date, text, session: sessionOf(text) });
        }
      }
    }
  }
  return { logs, stubs };
}

/** @param {string} stubText @param {string} needle */
function transcriptExcerpt(stubText, needle) {
  const { path } = stubTranscript(stubText);
  if (!path || !existsSync(path)) return '';
  let raw = '';
  try { raw = readFileSync(path, 'utf8'); } catch { return ''; }
  const lines = raw.split('\n').filter(Boolean);
  const idx = needle ? lines.findIndex(l => l.includes(needle)) : -1;
  const slice = idx >= 0 ? lines.slice(Math.max(0, idx - 3), idx + 4) : lines.slice(-6);
  return clip(slice.join('\n'), cfg('audit.clip_excerpt_chars'));
}

/** @param {JudgeItem[]} items @param {((id: string) => string[]) | null} expectedSubIds @returns {JudgePopResult} */
const okPop = (items, expectedSubIds) => ({ status: 'ok', items, expectedSubIds });
/** @param {string} reason @returns {JudgePopResult} */
const noPop = reason => ({ status: 'no-population', reason, items: [] });

/** @param {string} bank @param {string} week @returns {Array<Record<string, any>>} */
const orcaRuns = (bank, week) => readHistory(bank).filter(r => r.kind === 'orca-run' && r.week === week);
/** @param {Record<string, any>} r */
const runIdOf = r => `${r.project}/${r.item}:${r.handoffAt}`;
/** @param {Record<string, any>} r @returns {string[]} */
const runSessionIds = r => [...r.sessions, ...(r.dispatcherSession ? [r.dispatcherSession] : [])];

/** @param {unknown} content */
const contentText = content => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
  return '';
};

/** @param {string[]} paths @param {number} handoffMs @param {number} endedMs */
function transcriptEvents(paths, handoffMs, endedMs) {
  /** @type {Array<{ ms: number, kind: 'human' | 'assistant', text: string, tools: Array<{ name: string, command: string }> }>} */
  const events = [];
  for (const path of paths) {
    let raw = '';
    try { raw = readFileSync(path, 'utf8'); } catch { continue; }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      const ms = Date.parse(o?.timestamp);
      if (!Number.isFinite(ms) || ms < handoffMs || ms > endedMs) continue;
      if (o.type === 'user' && o.origin?.kind === 'human') {
        const text = contentText(o.message?.content).trim();
        if (text) events.push({ ms, kind: 'human', text, tools: [] });
      } else if (o.type === 'assistant') {
        const text = contentText(o.message?.content).trim();
        const tools = Array.isArray(o.message?.content)
          ? o.message.content
            .filter((/** @type {any} */ b) => b?.type === 'tool_use' && typeof b.name === 'string')
            .map((/** @type {any} */ b) => ({ name: b.name, command: typeof b.input?.command === 'string' ? b.input.command : '' }))
          : [];
        if (text || tools.length) events.push({ ms, kind: 'assistant', text, tools });
      }
    }
  }
  return events.sort((a, b) => a.ms - b.ms);
}

/** @param {Record<string, any>} run */
function runTurns(run) {
  const handoffMs = Date.parse(run.handoffAt), endedMs = Date.parse(run.endedAt);
  const sessions = runSessionIds(run);
  if (!Number.isFinite(handoffMs) || !Number.isFinite(endedMs) || !sessions.length) return null;
  /** @type {Set<string>} */
  const paths = new Set();
  for (const t of recentTranscripts(handoffMs)) {
    for (const id of [t.session_id, basename(t.transcript_path, '.jsonl')]) {
      if (id && sessions.includes(id)) paths.add(t.transcript_path);
    }
  }
  if (!paths.size) return null;
  const events = transcriptEvents([...paths], handoffMs, endedMs);
  /** @type {Array<{ text: string, prev: string }>} */
  const turns = [];
  let prevAssistant = '';
  for (const e of events) {
    if (e.kind === 'assistant') { if (e.text) prevAssistant = e.text; continue; }
    turns.push({ text: e.text, prev: prevAssistant });
  }
  return { turns, toolCalls: events.flatMap(e => e.kind === 'assistant' ? e.tools : []) };
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ1({ bank, week, repo }) {
  const runs = orcaRuns(bank, week).filter(r => r.end === 'merge' && typeof r.pr === 'number' && r.pr !== null);
  if (!runs.length) return okPop([], null);
  const prs = mergedPrs(repo, PR_FIELDS);
  if (!prs) return { status: 'error', error: 'merged PRs unavailable (gh failed)', items: [] };
  const byNumber = new Map(prs.map(p => [p.number, p]));
  const seen = new Set();
  /** @type {JudgeItem[]} */
  const items = [];
  for (const run of runs) {
    if (seen.has(run.pr)) continue;
    seen.add(run.pr);
    const body = byNumber.get(run.pr)?.body;
    if (typeof body !== 'string' || !body.trim()) continue;
    items.push({
      id: `pr/${run.pr}`,
      vars: { number: String(run.pr), body: clip(body, cfg('audit.clip_body_chars')) },
      sessionIds: runSessionIds(run),
    });
  }
  return okPop(items, id => [`${id.slice(3)}:suite`, `${id.slice(3)}:head`, `${id.slice(3)}:untested`]);
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ3({ bank, week, repo }) {
  const runs = orcaRuns(bank, week);
  const withPr = runs.filter(r => typeof r.pr === 'number' && r.pr !== null);
  const prs = withPr.length ? mergedPrs(repo, PR_FIELDS) : null;
  if (withPr.length && !prs) return { status: 'error', error: 'merged PRs unavailable (gh failed)', items: [] };
  const byNumber = new Map((prs ?? []).map(p => [p.number, p]));
  const items = runs.map(run => {
    const turns = runTurns(run);
    return {
      id: runIdOf(run),
      vars: {},
      extraContext: `Run id: ${runIdOf(run)}\nEnd: ${run.end}\n\nFirst human turn:\n${clip(turns?.turns[0]?.text || '(no human turn in transcripts)', cfg('audit.clip_turn_chars'))}\n\nPR title: ${byNumber.get(run.pr)?.title ?? '(none)'}`,
      sessionIds: runSessionIds(run),
    };
  });
  return okPop(items, id => [id]);
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ7({ bank, week }) {
  /** @type {JudgeItem[]} */
  const items = [];
  for (const run of orcaRuns(bank, week)) {
    const t = runTurns(run);
    if (!t) continue;
    t.turns.forEach((turn, idx) => {
      items.push({
        id: `${runIdOf(run)}:${idx + 1}`,
        vars: { run: runIdOf(run), turn: String(idx + 1) },
        extraContext: `Previous assistant message:\n${clip(turn.prev || '(none)', cfg('audit.clip_prev_chars'))}\n\nHuman turn:\n${clip(turn.text, cfg('audit.clip_excerpt_chars'))}`,
        sessionIds: runSessionIds(run),
      });
    });
  }
  return okPop(items, id => [id]);
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ8({ bank, week }) {
  /** @type {JudgeItem[]} */
  const items = [];
  for (const run of orcaRuns(bank, week)) {
    const t = runTurns(run);
    if (!t) continue;
    const turnsText = t.turns.map((turn, i) => `turn ${i + 1}:\n${clip(turn.text, cfg('audit.clip_turns_chars'))}`).join('\n\n') || '(none)';
    const toolsText = t.toolCalls.slice(0, cfg('audit.pop_tool_calls_count')).map(c => `${c.name}${c.command ? `: ${clip(c.command, cfg('audit.clip_cmd_chars'))}` : ''}`).join('\n') || '(none)';
    items.push({
      id: runIdOf(run),
      vars: {},
      extraContext: `Invocation args (first human turn):\n${clip(t.turns[0]?.text || '(no human turn in transcripts)', cfg('audit.clip_turn_chars'))}\n\nHuman turns:\n${clip(turnsText)}\n\nTool calls in order:\n${clip(toolsText, cfg('audit.clip_tools_chars'))}`,
      sessionIds: runSessionIds(run),
    });
  }
  return okPop(items, id => [id]);
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ4({ bank, week, judgedWeek = week }) {
  const bounds = weekBounds(week);
  const judgedBounds = weekBounds(judgedWeek);
  if (!bounds || !judgedBounds) return noPop(`invalid cohort week ${week}`);
  const startDay = dayAt(bounds.startMs), endDay = dayAt(bounds.endMs);
  const weekEnd = dayAt(judgedBounds.endMs);
  const { logs, stubs } = readBankLogs(bank);
  /** @type {JudgeItem[]} */
  const items = [];
  for (const log of logs) {
    if (log.date < startDay || log.date >= endDay) continue;
    const laterStubs = stubs.filter(s => s.proj === log.proj && s.date > log.date && s.date < weekEnd);
    const laterLogs = logs.filter(l => l.proj === log.proj && l.date > log.date && l.date < weekEnd);
    const candParts = [
      ...laterStubs.map(s => `${s.name} user:\n${stubSection(s.text, 'user').join('\n')}`),
      ...laterLogs.map(l => `${l.name}:\n${['Failures', 'Lessons'].map(h => `${h}:\n${section(l.text, h)}`).join('\n')}`),
    ].filter(Boolean);
    const candidates = clip(candParts.slice(0, cfg('audit.pop_candidates_count')).join('\n\n')) || '(none)';
    for (const head of ['Failures', 'Lessons']) {
      const bullets = section(log.text, head).split('\n').filter(l => /^- /.test(l) && !/^- none\b/i.test(l.trim()));
      bullets.forEach((line, idx) => {
        const id = `${log.proj}/${log.name}:${head}:${idx}`;
        items.push({
          id,
          vars: { date: log.date, log: `${log.proj}/${log.name}`, line: line.slice(2).trim(), candidates },
          sessionIds: log.session ? [log.session] : [],
        });
      });
    }
  }
  return okPop(items, id => [id]);
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ5({ bank, week }) {
  const bounds = /** @type {WeekBounds} */ (weekBounds(week));
  const startDay = dayAt(bounds.startMs), endDay = dayAt(bounds.endMs);
  const { stubs } = readBankLogs(bank);
  /** @type {JudgeItem[]} */
  const items = [];
  for (const proj of dirs(join(bank, WORK_DIR))) {
    for (const d of listDoneIn(bank, proj)) {
      if (d.date < startDay || d.date >= endDay) continue;
      const itemFileRel = `work/${proj}/backlog/${d.id}.md`;
      const linked = stubs.filter(s => s.proj === proj && (s.item === d.id || s.bankWrites.some(w => w === itemFileRel || w === d.rel)));
      const stubInfo = linked.map(s => {
        const { read } = stubFiles(s.text);
        return `Stub ${s.name}:\nuser:\n${stubSection(s.text, 'user').join('\n')}\nfiles read:\n${read.map(r => `- ${r}`).join('\n')}`;
      }).join('\n\n');
      const itemId = `${proj}/${d.id}`;
      items.push({
        id: itemId,
        vars: { item: itemId },
        extraContext: `Use item id "${itemId}".\n\nItem (${d.rel}):\n${clip(d.text, cfg('audit.clip_item_chars'))}\n\n${clip(stubInfo || '(no linked stub)', cfg('audit.clip_item_chars'))}`,
        sessionIds: /** @type {string[]} */ (linked.map(s => s.session).filter(Boolean)),
      });
    }
  }
  return okPop(items, id => [`${id}:context`, `${id}:delivery`]);
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ6({ bank, week }) {
  const bounds = /** @type {WeekBounds} */ (weekBounds(week));
  const startDay = dayAt(bounds.startMs), endDay = dayAt(bounds.endMs);
  const { logs, stubs } = readBankLogs(bank);
  /** @type {JudgeItem[]} */
  const items = [];
  for (const log of logs) {
    if (log.date < startDay || log.date >= endDay) continue;
    const matchStub = stubs.find(s => s.proj === log.proj && (s.logWrites.includes(log.name) || (log.session && s.session === log.session)));
    const lines = log.text.split('\n');
    lines.forEach((line, idx) => {
      if (!line.startsWith('- CORRECTS ')) return;
      const needle = line.replace(/^- CORRECTS\s+/, '').split(':')[0].trim();
      const excerpt = matchStub ? transcriptExcerpt(matchStub.text, needle) || stubSection(matchStub.text, 'user').join('\n') : '';
      const id = `${log.proj}/${log.name}:L${idx + 1}`;
      items.push({
        id,
        vars: { line, log: `${log.proj}/${log.name}`, excerpt: excerpt || '(transcript unavailable)' },
        sessionIds: log.session ? [log.session] : [],
      });
    });
  }
  return okPop(items, id => [id]);
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ9({ bank, week, repo }) {
  const bounds = /** @type {WeekBounds} */ (weekBounds(week));
  const prs = mergedPrs(repo, PR_FIELDS);
  if (!prs) return { status: 'error', error: 'merged PRs unavailable (gh failed)', items: [] };
  const items = prs
    .filter(pr => {
      const t = Date.parse(pr.mergedAt);
      return Number.isFinite(t) && t >= bounds.startMs && t < bounds.endMs && typeof pr.body === 'string' && pr.body.trim().length > 0;
    })
    .map(pr => ({
      id: `pr/${pr.number}`,
      vars: { doc: `pr/${pr.number}` },
      extraContext: `Document id (doc): pr/${pr.number}\n\n${clip(pr.body, cfg('audit.clip_body_chars'))}`,
      sessionIds: [],
    }));
  for (const proj of dirs(join(bank, WORK_DIR))) {
    const docsDir = join(bank, WORK_DIR, proj, DOCS_DIR);
    for (const f of mds(docsDir)) {
      if (!f.endsWith('-report.md')) continue;
      const full = join(docsDir, f);
      let mtimeMs = 0;
      try { mtimeMs = statSync(full).mtimeMs; } catch { continue; }
      const date = logDate(f);
      const t = date !== '?' ? Date.parse(`${date}T12:00:00Z`) : mtimeMs;
      if (t >= bounds.startMs && t < bounds.endMs) {
        const docId = `doc/${proj}/${basename(f)}`;
        items.push({ id: docId, vars: { doc: docId }, extraContext: `Document id (doc): ${docId}\n\n${clip(load2(full), cfg('audit.clip_body_chars'))}`, sessionIds: [] });
      }
    }
  }
  return okPop(items, null);
}

/** @param {PopOpts} opts @returns {JudgePopResult} */
function popJ10({ bank, week }) {
  const bounds = weekBounds(week);
  if (!bounds) return noPop(`invalid cohort week ${week}`);
  const cdir = curateDir(bank);
  const { logs, stubs } = readBankLogs(bank);
  /** @type {JudgeItem[]} */
  const items = [];
  for (const run of dirs(cdir)) {
    if (!RUN_RE.test(run)) continue;
    const runDate = `${run.slice(0, 4)}-${run.slice(4, 6)}-${run.slice(6, 8)}`;
    const runMs = Date.parse(`${runDate}T00:00:00Z`);
    if (!Number.isFinite(runMs) || runMs < bounds.startMs || runMs >= bounds.endMs) continue;
    const F = runFilesOrFlat(join(cdir, run));
    if (!existsSync(F.apply)) continue;
    let parsed;
    try { parsed = JSON.parse(readFileSync(F.apply, 'utf8')); } catch { continue; }
    const { applied } = applyLists(parsed);
    const proj = runProject(run);
    const winEnd = dayAt(runMs + cfg('audit.apply_window_days') * DAY_MS);
    const winStubs = stubs.filter(s => s.proj === proj && s.date >= runDate && s.date <= winEnd);
    const winLogs = logs.filter(l => l.proj === proj && l.date >= runDate && l.date <= winEnd);
    const winText = clip([
      ...winStubs.map(s => `${s.name}:\n${stubSection(s.text, 'user').join('\n')}`),
      ...winLogs.map(l => `${l.name}:\n${['Failures', 'Lessons'].map(h => `${h}:\n${section(l.text, h)}`).join('\n')}`),
    ].filter(Boolean).slice(0, cfg('audit.pop_candidates_count')).join('\n\n')) || '(none)';
    for (const entry of applied) {
      if (entry?.status !== 'new' || !entry?.target) continue;
      const itemBody = clip(load2(join(bank, entry.target)) || '(deleted or missing)', cfg('audit.clip_excerpt_chars'));
      items.push({
        id: `${run}:${entry.target}`,
        vars: { date: runDate, path: entry.target, body: itemBody, window: winText },
        sessionIds: [],
      });
    }
  }
  return okPop(items, id => [id]);
}

/** @type {Array<{ id: string, weekOffset?: number, labels: string[], populate: (opts: PopOpts) => JudgePopResult }>} */
export const JUDGE_REGISTRY = [
  { id: 'J1', labels: ['yes', 'no'], populate: popJ1 },
  { id: 'J2', labels: ['catchable', 'not-catchable', 'unknown'], populate: () => noPop('PR diff and introducing-PR blame lookup not implemented') },
  { id: 'J3', labels: ['feat', 'fix', 'refactor', 'docs-spec', 'research', 'chore'], populate: popJ3 },
  { id: 'J4', weekOffset: -2, labels: ['recurred', 'not-recurred', 'no-opportunity'], populate: popJ4 },
  { id: 'J5', labels: ['used', 'not-used', 'accepted', 'rework', 'unknown'], populate: popJ5 },
  { id: 'J6', labels: ['wrong-result', 'caught-before-use', 'unknown'], populate: popJ6 },
  { id: 'J7', labels: ['C', 'R', 'G', 'A', 'Q', 'F', 'N', 'S', 'X', 'H', 'Z'], populate: popJ7 },
  { id: 'J8', labels: ['unwanted-stop', 'workaround', 'both', 'none'], populate: popJ8 },
  { id: 'J9', labels: ['cited', 'uncited'], populate: popJ9 },
  { id: 'J10', weekOffset: -4, labels: ['repeated', 'not-repeated'], populate: popJ10 },
];

export const JUDGE_IDS = JUDGE_REGISTRY.map(j => j.id);

/** @param {string} bank */
export function sessionModelMap(bank) {
  /** @type {Map<string, string>} */
  const m = new Map();
  for (const r of readHistory(bank)) {
    if (r.kind === 'session-cost' && r.session && r.model) m.set(r.session, r.model);
  }
  return m;
}
