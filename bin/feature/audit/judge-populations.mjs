// Judge populations: lists candidate items per judge id (J1-J12) from repo-readable sources or reports no-population.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ROOT } from '../../infra/roots.mjs';
import { DAY_MS } from '../../infra/config.mjs';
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

const PR_FIELDS = ['number', 'title', 'mergedAt', 'body', 'headRefOid'];
const dayAt = ms => today(new Date(ms + 12 * 3600e3));
const clip = (s, max = 4000) => (s.length > max ? `${s.slice(0, max)}\n…[truncated]` : s);

function readBankLogs(bank) {
  const logs = [], stubs = [];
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
            bankWrites: stubSection(text, 'bank writes').map(l => l.slice(2).trim()),
          });
        } else if (date !== '?') {
          logs.push({ proj, name: f, date, text, session: sessionOf(text) });
        }
      }
    }
  }
  return { logs, stubs };
}

function transcriptExcerpt(stubText, needle) {
  const { path } = stubTranscript(stubText);
  if (!path || !existsSync(path)) return '';
  let raw = '';
  try { raw = readFileSync(path, 'utf8'); } catch { return ''; }
  const lines = raw.split('\n').filter(Boolean);
  const idx = needle ? lines.findIndex(l => l.includes(needle)) : -1;
  const slice = idx >= 0 ? lines.slice(Math.max(0, idx - 3), idx + 4) : lines.slice(-6);
  return clip(slice.join('\n'), 2500);
}

const okPop = (items, expectedSubIds) => ({ status: 'ok', items, expectedSubIds });
const noPop = reason => ({ status: 'no-population', reason, items: [] });

function popJ1({ week, repo }) {
  const bounds = weekBounds(week);
  const prs = mergedPrs(repo, PR_FIELDS);
  if (!prs) return { status: 'error', error: 'merged PRs unavailable (gh failed)', items: [] };
  const items = prs
    .filter(pr => {
      const t = Date.parse(pr.mergedAt);
      return Number.isFinite(t) && t >= bounds.startMs && t < bounds.endMs && typeof pr.body === 'string' && pr.body.trim().length > 0;
    })
    .map(pr => ({
      id: String(pr.number),
      vars: { number: String(pr.number), body: clip(pr.body, 6000) },
      sessionIds: [],
    }));
  return okPop(items, id => [`${id}:suite`, `${id}:head`, `${id}:untested`]);
}

function popJ4({ bank, week }) {
  const bounds = weekBounds(week);
  const cutoff = dayAt(bounds.endMs - 14 * DAY_MS);
  const weekEnd = dayAt(bounds.endMs);
  const { logs, stubs } = readBankLogs(bank);
  const items = [];
  for (const log of logs) {
    if (log.date > cutoff) continue;
    const laterStubs = stubs.filter(s => s.proj === log.proj && s.date > log.date && s.date < weekEnd);
    const laterLogs = logs.filter(l => l.proj === log.proj && l.date > log.date && l.date < weekEnd);
    const candParts = [
      ...laterStubs.map(s => `${s.name} user:\n${stubSection(s.text, 'user').join('\n')}`),
      ...laterLogs.map(l => `${l.name}:\n${['Failures', 'Lessons'].map(h => `${h}:\n${section(l.text, h)}`).join('\n')}`),
    ].filter(Boolean);
    const candidates = clip(candParts.slice(0, 20).join('\n\n'), 4000) || '(none)';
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

function popJ5({ bank, week }) {
  const bounds = weekBounds(week);
  const startDay = dayAt(bounds.startMs), endDay = dayAt(bounds.endMs);
  const { stubs } = readBankLogs(bank);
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
        extraContext: `Use item id "${itemId}".\n\nItem (${d.rel}):\n${clip(d.text, 3000)}\n\n${clip(stubInfo || '(no linked stub)', 3000)}`,
        sessionIds: linked.map(s => s.session).filter(Boolean),
      });
    }
  }
  return okPop(items, id => [`${id}:context`, `${id}:delivery`]);
}

function popJ6({ bank, week }) {
  const bounds = weekBounds(week);
  const startDay = dayAt(bounds.startMs), endDay = dayAt(bounds.endMs);
  const { logs, stubs } = readBankLogs(bank);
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

function popJ9({ bank, week, repo }) {
  const bounds = weekBounds(week);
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
      extraContext: `Document id (doc): pr/${pr.number}\n\n${clip(pr.body, 5000)}`,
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
        items.push({ id: docId, vars: { doc: docId }, extraContext: `Document id (doc): ${docId}\n\n${clip(load2(full), 5000)}`, sessionIds: [] });
      }
    }
  }
  return okPop(items, null);
}

function popJ10({ bank, week }) {
  const bounds = weekBounds(week);
  const cutoffMs = bounds.endMs - 30 * DAY_MS;
  const cdir = curateDir(bank);
  const { logs, stubs } = readBankLogs(bank);
  const items = [];
  for (const run of dirs(cdir)) {
    if (!RUN_RE.test(run)) continue;
    const runDate = `${run.slice(0, 4)}-${run.slice(4, 6)}-${run.slice(6, 8)}`;
    const runMs = Date.parse(`${runDate}T00:00:00Z`);
    if (!Number.isFinite(runMs) || runMs > cutoffMs) continue;
    const F = runFilesOrFlat(join(cdir, run));
    if (!existsSync(F.apply)) continue;
    let parsed;
    try { parsed = JSON.parse(readFileSync(F.apply, 'utf8')); } catch { continue; }
    const { applied } = applyLists(parsed);
    const proj = runProject(run);
    const winEnd = dayAt(runMs + 30 * DAY_MS);
    const winStubs = stubs.filter(s => s.proj === proj && s.date >= runDate && s.date <= winEnd);
    const winLogs = logs.filter(l => l.proj === proj && l.date >= runDate && l.date <= winEnd);
    const winText = clip([
      ...winStubs.map(s => `${s.name}:\n${stubSection(s.text, 'user').join('\n')}`),
      ...winLogs.map(l => `${l.name}:\n${['Failures', 'Lessons'].map(h => `${h}:\n${section(l.text, h)}`).join('\n')}`),
    ].filter(Boolean).slice(0, 20).join('\n\n'), 4000) || '(none)';
    for (const entry of applied) {
      if (entry?.status !== 'new' || !entry?.target) continue;
      const itemBody = clip(load2(join(bank, entry.target)) || '(deleted or missing)', 2500);
      items.push({
        id: `${run}:${entry.target}`,
        vars: { date: runDate, path: entry.target, body: itemBody, window: winText },
        sessionIds: [],
      });
    }
  }
  return okPop(items, id => [id]);
}

export const JUDGE_REGISTRY = [
  { id: 'J1', labels: ['yes', 'no'], populate: popJ1 },
  { id: 'J2', labels: ['catchable', 'not-catchable', 'unknown'], populate: () => noPop('PR diff and introducing-PR blame lookup not implemented') },
  { id: 'J3', labels: ['feat', 'fix', 'refactor', 'docs-spec', 'research', 'chore'], populate: () => noPop('orchestrate run finder not implemented') },
  { id: 'J4', labels: ['recurred', 'not-recurred', 'no-opportunity'], populate: popJ4 },
  { id: 'J5', labels: ['used', 'not-used', 'accepted', 'rework', 'unknown'], populate: popJ5 },
  { id: 'J6', labels: ['wrong-result', 'caught-before-use', 'unknown'], populate: popJ6 },
  { id: 'J7', labels: ['C', 'R', 'G', 'A', 'Q', 'F', 'N', 'S', 'X', 'H', 'Z'], populate: () => noPop('orchestrate run finder not implemented') },
  { id: 'J8', labels: ['unwanted-stop', 'workaround', 'both', 'none'], populate: () => noPop('orchestrate run finder not implemented') },
  { id: 'J9', labels: ['cited', 'uncited'], populate: popJ9 },
  { id: 'J10', labels: ['repeated', 'not-repeated'], populate: popJ10 },
  { id: 'J11', labels: ['applies', 'does-not-apply'], populate: () => noPop('historical session-start INDEX and session human turns not stored') },
  { id: 'J12', labels: ['meets', 'misses'], populate: () => noPop('no curated-item eval cases or eval results exist') },
];

export const JUDGE_IDS = JUDGE_REGISTRY.map(j => j.id);

export function sessionModelMap(bank) {
  const m = new Map();
  for (const r of readHistory(bank)) {
    if (r.kind === 'session-cost' && r.session && r.model) m.set(r.session, r.model);
  }
  return m;
}
