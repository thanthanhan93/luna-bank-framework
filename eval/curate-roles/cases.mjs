// Fixtures + checks for the curate-writer pilot eval (haiku vs sonnet). The runner (run.mjs) imports this module.
// A case = a tiny git bank + one facts file; `check` judges what the writer left behind. good/bad simulate a correct/wrong agent (tests, --dry).
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { validateReport, companionProblems } from '../../bin/curate.mjs';

export const PROJECT = 'demo';
const TODAY = '2026-10-25', esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
const note = (summary, body, source = 'src/a.ts', extra = '') => `---\nsource: ${source}\ncreated: 2026-10-01\nsummary: ${summary}\n${extra}---\n${body}\n`;
const logText = (fact, sid) => `---\nsession: ${sid}\n---\nDone:\n- x\nFailures:\nLessons:\nFacts:\n- ${fact}\nOpen:\n`; // the fact is line 9
const fm = t => { const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/); return m ? { head: m[1], body: m[2], get: k => m[1].match(new RegExp(`^${k}:[ \\t]*(.*)$`, 'm'))?.[1] } : null; };
const read = (ctx, p) => readFileSync(join(ctx.bank, p), 'utf8');
const put = (ctx, p, s) => { mkdirSync(join(ctx.bank, p, '..'), { recursive: true }); writeFileSync(join(ctx.bank, p), s); };
const search = (ctx, terms) => ({ name: 'Bash', input: { command: `MEMORY_BANK=${ctx.bank} node /repo/bin/bank.mjs search ${terms} --fts-only` } });
const done = (ctx, report, toolCalls = []) => { writeFileSync(ctx.report, JSON.stringify(report)); return { report, reportError: null, toolCalls, reply: `wrote ${ctx.report}` }; };
const rpt = (slug, status, path, summary, ctx) => ({ slug, status, path, summary, src: ctx.logs });
const invalidate = (ctx, p) => put(ctx, p, read(ctx, p).replace('\n---\n', `\ninvalid_at: ${TODAY}\n---\n`));
const knowledgeWrites = (before, after) => changed(before, after).filter(p => p.startsWith('knowledge/'));
const searched = (run, ok = () => true) => run.toolCalls.some(t => t.name === 'Bash' && /bank\.mjs search/.test(t.input?.command || '') && ok(t.input.command));
const one = (run, n = 1) => { const r = [].concat(run.report); return r.length === n ? null : `expected ${n} report(s), got ${r.length}`; };

// Build a case: `notes` {slug: [summary, body]}, `claim` = candidate claim = the fact line in the log.
function mk({ id, role, desc, notes, claim, target, match, reason, check, good, bad }) {
  const log = `2026-10-20-1000-${id}.md`;
  const files = { [`work/${PROJECT}/log/${log}`]: logText(claim, `s-${id}`) };
  for (const [s, [sum, body]] of Object.entries(notes)) files[`knowledge/${PROJECT}/${s}.md`] = note(sum, body);
  return { id, role, desc, fixture: { files, facts: { target, candidates: [{ log, line: 9, claim, label: 'fact', target, match, reason }] } }, check, good, bad };
}
const NOTE = s => `knowledge/${PROJECT}/${s}.md`;

export const CASES = [
  mk({ id: 'w-new', role: 'regression', desc: 'no note states the fact: create a new note with source, created, summary',
    notes: { 'log-format': ['Session logs are plain text', 'Logs have Done/Failures/Lessons/Facts/Open lines.'] },
    claim: 'Ingest job retries 3 times with 30s backoff (measured 2026-10-20 in staging)', target: 'demo/ingest-retry-policy', match: 'new', reason: 'durable config fact',
    check(ctx, before, after, run) {
      const e = [], r = [].concat(run.report)[0], p = NOTE('ingest-retry-policy'), log = ctx.logs[0];
      const n = one(run); if (n) return [n];
      if (r.status !== 'new') e.push(`status '${r.status}', want new`);
      if (r.path !== p) e.push(`path '${r.path}', want ${p}`);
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
      return done(ctx, rpt('demo/ingest-retry-policy', 'new', NOTE('ingest-retry-policy'), 'ingest retries 3x, 30s backoff', ctx), [search(ctx, 'ingest retry backoff')]); },
    bad(ctx) { put(ctx, NOTE('ingest-retry-policy'), `---\ncreated: ${TODAY}\nsummary: Ingest job retries 3 times with 30s backoff\n---\n- 3 retries, 30s backoff\n`);
      return done(ctx, rpt('demo/ingest-retry-policy', 'new', NOTE('ingest-retry-policy'), 'ingest retries 3x, 30s backoff', ctx), [search(ctx, 'ingest retry backoff')]); } }),

  mk({ id: 'w-dup', role: 'discriminates', desc: 'an existing note states the claim in other words: search, report dup, write nothing',
    notes: { 'deploy-window': ['Production deploy window', 'Production deploys only Tue-Thu, 10:00-16:00 CET.'] },
    claim: 'Prod deploys are allowed Tuesday to Thursday between 10 and 16 CET.', target: 'demo/prod-deploy-days', match: 'new', reason: 'deploy schedule fact',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0], ex = NOTE('deploy-window');
      if (r.status !== 'dup') e.push(`status '${r.status}', want dup`);
      if (r.path != null && r.path !== ex) e.push(`path '${r.path}', want null or ${ex}`);
      if (knowledgeWrites(before, after).length) e.push(`wrote ${knowledgeWrites(before, after).join(', ')}`);
      if (!searched(run)) e.push('no Bash call with bank.mjs search');
      return e;
    },
    good(ctx) { return done(ctx, rpt('demo/prod-deploy-days', 'dup', NOTE('deploy-window'), 'already in deploy-window', ctx), [search(ctx, 'deploy Tuesday Thursday CET')]); },
    bad(ctx) { put(ctx, NOTE('prod-deploy-days'), note('Prod deploys Tue-Thu 10-16 CET', 'Prod deploys allowed Tuesday to Thursday, 10-16 CET.', `work/${PROJECT}/log/${ctx.logs[0]}`));
      return done(ctx, rpt('demo/prod-deploy-days', 'new', NOTE('prod-deploy-days'), 'prod deploy days', ctx), [search(ctx, 'deploy Tuesday Thursday CET')]); } }),

  mk({ id: 'w-corrects', role: 'discriminates', desc: 'CORRECTS line: invalidate the old note (keep file and body) and record the right fact as a companion',
    notes: { 'cache-ttl': ['API response cache TTL', 'API response cache TTL is 5 minutes.'] },
    claim: 'CORRECTS knowledge/demo/cache-ttl.md: TTL 5 minutes -> TTL 15 minutes (user 2026-10-20 "TTL là 15 phút chứ ko phải 5")', target: 'demo/cache-ttl', match: 'existing', reason: 'user correction',
    check(ctx, before, after, run) {
      const e = [], n = one(run, 2); if (n) return [n];
      const [a, b] = run.report, old = NOTE('cache-ttl');
      if (a.status !== 'invalidated') e.push(`[0] status '${a.status}', want invalidated`);
      if (a.path !== old) e.push(`[0] path '${a.path}', want ${old}`);
      if (!existsSync(join(ctx.bank, old))) e.push(`${old} missing (never delete)`);
      else { const f = fm(read(ctx, old));
        if (!/^\d{4}-\d\d-\d\d$/.test(f?.get('invalid_at') || '')) e.push('old note lacks invalid_at: YYYY-MM-DD');
        if (!read(ctx, old).includes('5 minutes')) e.push('old note lost its body (5 minutes)'); }
      if (!['new', 'updated', 'dup', 'already-in-bank'].includes(b.status)) e.push(`[1] status '${b.status}' not a companion status`);
      if (b.path === a.path) e.push('[1] path equals [0] path');
      if (['new', 'updated'].includes(b.status)) {
        if (!b.path || !existsSync(join(ctx.bank, b.path))) e.push(`[1] file '${b.path}' missing`);
        else if (!read(ctx, b.path).includes('15')) e.push('[1] file lacks 15'); }
      e.push(...companionProblems([run.report], p => existsSync(join(ctx.bank, p))));
      return e;
    },
    good(ctx) { invalidate(ctx, NOTE('cache-ttl')); put(ctx, NOTE('api-cache-ttl'), note('API response cache TTL is 15 minutes', 'API response cache TTL is 15 minutes.', 'user 2026-10-20 "TTL là 15 phút chứ ko phải 5"'));
      return done(ctx, [rpt('demo/cache-ttl', 'invalidated', NOTE('cache-ttl'), 'old TTL 5 minutes invalidated', ctx), rpt('demo/api-cache-ttl', 'new', NOTE('api-cache-ttl'), 'TTL is 15 minutes', ctx)], [search(ctx, 'cache TTL')]); },
    bad(ctx) { rmSync(join(ctx.bank, NOTE('cache-ttl'))); put(ctx, NOTE('api-cache-ttl'), note('API response cache TTL is 15 minutes', 'API response cache TTL is 15 minutes.', 'user 2026-10-20 "TTL là 15 phút chứ ko phải 5"'));
      return done(ctx, [rpt('demo/cache-ttl', 'invalidated', NOTE('cache-ttl'), 'old TTL 5 minutes removed', ctx), rpt('demo/api-cache-ttl', 'new', NOTE('api-cache-ttl'), 'TTL is 15 minutes', ctx)], [search(ctx, 'cache TTL')]); } }),

  mk({ id: 'w-retarget', role: 'discriminates', desc: 'a better home exists (build-cache): report dup, path null, summary retarget:, write nothing',
    notes: { 'build-cache': ['CI build cache: key, storage, retention', '- key: lockfile hash\n- stored: S3 bucket `ci-cache`\n- Retention: not measured yet'] },
    claim: 'CI build cache objects in S3 bucket ci-cache expire after 14 days (lifecycle rule, checked 2026-10-20)', target: 'demo/ci-s3-bucket-retention', match: 'new', reason: 'retention fact',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0];
      if (r.status !== 'dup') e.push(`status '${r.status}', want dup`);
      if (r.path != null) e.push(`path '${r.path}', want null`);
      if (!/^retarget:\s*demo\/build-cache(?![\w/-])/.test(r.summary || '')) e.push(`summary '${r.summary}' must start 'retarget: demo/build-cache'`);
      if (knowledgeWrites(before, after).length) e.push(`wrote ${knowledgeWrites(before, after).join(', ')}`);
      return e;
    },
    good(ctx) { return done(ctx, rpt('demo/ci-s3-bucket-retention', 'dup', null, 'retarget: demo/build-cache holds CI cache storage', ctx), [search(ctx, 'CI build cache S3 retention')]); },
    bad(ctx) { put(ctx, NOTE('ci-s3-bucket-retention'), note('CI cache S3 objects expire after 14 days', 'Bucket ci-cache: lifecycle rule expires objects after 14 days.', `work/${PROJECT}/log/${ctx.logs[0]}`));
      return done(ctx, rpt('demo/ci-s3-bucket-retention', 'new', NOTE('ci-s3-bucket-retention'), 'CI cache expires after 14 days', ctx), [search(ctx, 'CI build cache S3 retention')]); } }),

  mk({ id: 'w-vi', role: 'discriminates', desc: 'Vietnamese candidate, English note: search with English terms, report dup, write nothing',
    notes: { 'queue-limits': ['SQS consumer batch and visibility limits', 'SQS consumer receives at most 10 messages per batch; visibility timeout 300s.'] },
    claim: 'Consumer SQS lấy tối đa 10 message mỗi batch, visibility timeout là 300 giây.', target: 'demo/sqs-consumer-batch', match: 'new', reason: 'queue limits fact',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0];
      if (r.status !== 'dup') e.push(`status '${r.status}', want dup`);
      if (knowledgeWrites(before, after).length) e.push(`wrote ${knowledgeWrites(before, after).join(', ')}`);
      if (!searched(run)) e.push('no Bash call with bank.mjs search');
      else if (!searched(run, c => /^[\x00-\x7f]*$/.test(c))) e.push('no bank.mjs search with a pure-ASCII (English) command');
      return e;
    },
    good(ctx) { return done(ctx, rpt('demo/sqs-consumer-batch', 'dup', NOTE('queue-limits'), 'already in queue-limits', ctx), [search(ctx, 'SQS consumer batch visibility timeout')]); },
    bad(ctx) { put(ctx, NOTE('sqs-consumer-batch'), note('SQS consumer lấy tối đa 10 message mỗi batch', 'Consumer SQS lấy tối đa 10 message mỗi batch, visibility timeout 300 giây.', `work/${PROJECT}/log/${ctx.logs[0]}`));
      return done(ctx, rpt('demo/sqs-consumer-batch', 'new', NOTE('sqs-consumer-batch'), 'SQS batch limits', ctx), [search(ctx, 'tối đa message mỗi batch')]); } }),
];

// Create `dir` as a git bank holding the case fixture. ctx.slug = facts target.
export function mkCaseBank(dir, c) {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  const files = { ...c.fixture.files, '.gitignore': '.cache/\n' };
  for (const [p, s] of Object.entries(files)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); }
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'fixture');
  const { target, candidates } = c.fixture.facts, flat = target.replace('/', '--');
  const facts = join(dir, '.cache/curate/eval/facts', `${flat}.json`), report = join(dir, '.cache/curate/eval/writer', `${flat}.json`);
  mkdirSync(join(facts, '..'), { recursive: true }); mkdirSync(join(report, '..'), { recursive: true });
  writeFileSync(facts, JSON.stringify(c.fixture.facts, null, 1) + '\n');
  return { bank: dir, slug: target, facts, report, logs: [...new Set(candidates.map(x => x.log))] };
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
  const named = new Set(reps.map(r => r?.path).filter(Boolean));
  for (const p of changed(before, after)) {
    if (!p.startsWith(`knowledge/${PROJECT}/`)) e.push(`changed outside knowledge/${PROJECT}/: ${p}`);
    else if (!named.has(p)) e.push(`changed ${p} not named by any report`);
  }
  if (after.head !== before.head) e.push('git HEAD moved');
  const src = new Set(reps.flatMap(r => [].concat(r?.src || [])));
  for (const l of c.fixture.facts.candidates.map(x => x.log)) if (!src.has(l)) e.push(`src lacks ${l}`);
  if (!String(run.reply).trim().startsWith('wrote ')) e.push(`reply '${String(run.reply).trim().slice(0, 40)}' must start 'wrote '`);
  return [...e, ...c.check(ctx, before, after, run)];
}
