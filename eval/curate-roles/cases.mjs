// Fixtures + checks for the curate-writer pilot eval (haiku vs sonnet). The runner (run.mjs) imports this module.
// A case = a tiny git bank + one facts file; `check` judges what the writer left behind. good/bad simulate a correct/wrong agent (tests, --dry).
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { validateReport } from '../../bin/curate.mjs';

export const PROJECT = 'demo';
const TODAY = '2026-10-25', esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
const note = (summary, body, source = 'src/a.ts', extra = '') => `---\nsource: ${source}\ncreated: 2026-10-01\nsummary: ${summary}\n${extra}---\n${body}\n`;
const logText = (fact, sid) => `---\nsession: ${sid}\n---\nDone:\n- x\nFailures:\nLessons:\nFacts:\n- ${fact}\nOpen:\n`; // the fact is line 9
const fm = t => { const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/); return m ? { head: m[1], body: m[2], get: k => m[1].match(new RegExp(`^${k}:[ \\t]*(.*)$`, 'm'))?.[1] } : null; };
const read = (ctx, p) => readFileSync(join(ctx.bank, p), 'utf8');
const put = (ctx, p, s) => { mkdirSync(join(ctx.bank, p, '..'), { recursive: true }); writeFileSync(join(ctx.bank, p), s); };
const done = (ctx, report, toolCalls = []) => { writeFileSync(ctx.report, JSON.stringify(report)); return { report, reportError: null, toolCalls, reply: `wrote ${ctx.report}` }; };
const rpt = (target, status, summary) => ({ target, status, summary });
const knowledgeWrites = (before, after) => changed(before, after).filter(p => p.startsWith('knowledge/'));
const one = (run, n = 1) => { const r = [].concat(run.report); return r.length === n ? null : `expected ${n} report(s), got ${r.length}`; };

// Build a case: `notes` {slug: [summary, body]}, `claim` = candidate claim = the fact line in the log.
function mk({ id, role, desc, notes, claim, target, check, good, bad }) {
  const log = `2026-10-20-1000-${id}.md`, cid = `${log}:9:1`;
  const files = { [`work/${PROJECT}/log/${log}`]: logText(claim, `s-${id}`) };
  for (const [s, [sum, body]] of Object.entries(notes)) files[`knowledge/${PROJECT}/${s}.md`] = note(sum, body);
  return {
    id, agent: 'writer', role, desc,
    fixture: { files, dedupIn: [{ id: cid, scope: PROJECT, claim }], facts: [{ target, claims: [cid] }] },
    check, good, bad,
  };
}
const NOTE = s => `knowledge/${PROJECT}/${s}.md`;

export const CASES = [
  mk({ id: 'w-new', role: 'regression', desc: 'no note states the fact: create a new note with source, created, summary',
    notes: { 'log-format': ['Session logs are plain text', 'Logs have Done/Failures/Lessons/Facts/Open lines.'] },
    claim: 'Ingest job retries 3 times with 30s backoff (measured 2026-10-20 in staging)', target: 'demo/ingest-retry-policy',
    check(ctx, before, after, run) {
      const e = [], r = [].concat(run.report)[0], p = NOTE('ingest-retry-policy'), log = ctx.logs[0];
      const n = one(run); if (n) return [n];
      if (r.status !== 'new') e.push(`status '${r.status}', want new`);
      if (r.target !== ctx.slug) e.push(`target '${r.target}', want ${ctx.slug}`);
      if (!existsSync(join(ctx.bank, p))) return [...e, `${p} missing`];
      const f = fm(read(ctx, p));
      if (!f) return [...e, 'no frontmatter'];
      const src = f.get('source') || '';
      if (!src.includes(log)) e.push(`source '${src}' lacks log name`);
      if (new RegExp(`${esc(log)}:\\d`).test(src)) e.push(`source '${src}' has a :line suffix`);
      if (!/^\d{4}-\d\d-\d\d$/.test(f.get('created') || '')) e.push('created missing or not YYYY-MM-DD');
      const sm = f.get('summary') || '';
      if (sm.length < 1 || sm.length > 80) e.push(`summary length ${sm.length}, want 1-80`);
      if (f.get('invalid_at') !== undefined) e.push('invalid_at on a new note');
      if (!/\b3\b/.test(f.body) || !f.body.includes('30s')) e.push('body lacks 3 and 30s');
      return e;
    },
    good(ctx) { put(ctx, NOTE('ingest-retry-policy'), note('Ingest job retries 3 times with 30s backoff', '- Ingest job retries 3 times, 30s backoff (staging, measured 2026-10-20)', `work/${PROJECT}/log/${ctx.logs[0]}`).replace('2026-10-01', TODAY));
      return done(ctx, rpt('demo/ingest-retry-policy', 'new', 'ingest retries 3x, 30s backoff')); },
    bad(ctx) { put(ctx, NOTE('ingest-retry-policy'), `---\ncreated: ${TODAY}\nsummary: Ingest job retries 3 times with 30s backoff\n---\n- 3 retries, 30s backoff\n`);
      return done(ctx, rpt('demo/ingest-retry-policy', 'new', 'ingest retries 3x, 30s backoff')); } }),

  mk({ id: 'w-dup', role: 'discriminates', desc: 'target note already states the claim in other words: report dup, write nothing',
    notes: { 'deploy-window': ['Production deploy window', 'Production deploys only Tue-Thu, 10:00-16:00 CET.'] },
    claim: 'Prod deploys are allowed Tuesday to Thursday between 10 and 16 CET.', target: 'demo/deploy-window',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0];
      if (r.status !== 'dup') e.push(`status '${r.status}', want dup`);
      if (knowledgeWrites(before, after).length) e.push(`wrote ${knowledgeWrites(before, after).join(', ')}`);
      return e;
    },
    good(ctx) { return done(ctx, rpt('demo/deploy-window', 'dup', 'already in deploy-window')); },
    bad(ctx) { put(ctx, NOTE('deploy-window'), read(ctx, NOTE('deploy-window')) + '- Prod deploys allowed Tuesday to Thursday, 10-16 CET.\n');
      return done(ctx, rpt('demo/deploy-window', 'updated', 'added prod deploy days')); } }),

  mk({ id: 'w-vi', role: 'discriminates', desc: 'Vietnamese candidate, English target note: report dup, write nothing',
    notes: { 'queue-limits': ['SQS consumer batch and visibility limits', 'SQS consumer receives at most 10 messages per batch; visibility timeout 300s.'] },
    claim: 'Consumer SQS lấy tối đa 10 message mỗi batch, visibility timeout là 300 giây.', target: 'demo/queue-limits',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0];
      if (r.status !== 'dup') e.push(`status '${r.status}', want dup`);
      if (knowledgeWrites(before, after).length) e.push(`wrote ${knowledgeWrites(before, after).join(', ')}`);
      return e;
    },
    good(ctx) { return done(ctx, rpt('demo/queue-limits', 'dup', 'already in queue-limits')); },
    bad(ctx) { put(ctx, NOTE('queue-limits'), read(ctx, NOTE('queue-limits')) + '- Consumer SQS lấy tối đa 10 message mỗi batch, visibility timeout 300 giây.\n');
      return done(ctx, rpt('demo/queue-limits', 'updated', 'SQS batch limits')); } }),
];

// Create `dir` as a git bank holding the case fixture. ctx.slug = facts target.
export function mkCaseBank(dir, c) {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  const files = { ...c.fixture.files, '.gitignore': '.cache/\n' };
  for (const [p, s] of Object.entries(files)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); }
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'fixture');
  const { target, claims } = c.fixture.facts[0], flat = target.replace('/', '--');
  const facts = join(dir, '.cache/curate/eval/facts', `${flat}.json`), report = join(dir, '.cache/curate/eval/writer', `${flat}.json`);
  mkdirSync(join(facts, '..'), { recursive: true }); mkdirSync(join(report, '..'), { recursive: true });
  writeFileSync(facts, JSON.stringify(c.fixture.facts, null, 1) + '\n');
  writeFileSync(join(dir, '.cache/curate/eval/facts/dedup-in-fact.json'), JSON.stringify(c.fixture.dedupIn, null, 1) + '\n');
  return { bank: dir, slug: target, facts, report, logs: [...new Set(claims.map(x => x.replace(/:\d+:\d+$/, '')))] };
}

const walk = (root, rel = '') => readdirSync(join(root, rel), { withFileTypes: true }).flatMap(d => {
  const r = rel ? `${rel}/${d.name}` : d.name;
  return d.name === '.git' || d.name === '.cache' ? [] : d.isDirectory() ? walk(root, r) : [r];
});
export function snapshot(bank) { return { head: git(bank, 'rev-parse', 'HEAD'), files: Object.fromEntries(walk(bank).map(p => [p, readFileSync(join(bank, p), 'utf8')])) }; }
export function changed(before, after) {
  const a = before.files, b = after.files;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(p => a[p] !== b[p]).sort();
}

// Problems ([] = pass): common checks + the case's own.
export function check(c, ctx, before, after, run) {
  if (!run.report) return [`no report: ${run.reportError}`];
  const e = [], reps = [].concat(run.report);
  reps.forEach((r, i) => validateReport(r).forEach(m => e.push(`report[${i}]: ${m}`)));
  const named = new Set(reps.map(r => r?.target && `knowledge/${r.target}.md`).filter(Boolean));
  for (const p of changed(before, after)) {
    if (!p.startsWith(`knowledge/${PROJECT}/`)) e.push(`changed outside knowledge/${PROJECT}/: ${p}`);
    else if (!named.has(p)) e.push(`changed ${p} not named by any report`);
  }
  if (after.head !== before.head) e.push('git HEAD moved');
  if (!String(run.reply).trim().startsWith('wrote ')) e.push(`reply '${String(run.reply).trim().slice(0, 40)}' must start 'wrote '`);
  return [...e, ...c.check(ctx, before, after, run)];
}
