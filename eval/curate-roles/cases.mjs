// Fixtures + checks for the curate-writer pilot eval (haiku vs sonnet). The runner (run.mjs) imports this module.
// A case = a tiny git bank + one facts file; `check` judges what the writer left behind. good/bad simulate a correct/wrong agent (tests, --dry).
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { validateReport } from '../../bin/curate.mjs';
import { unitText, validateBatch } from '../../bin/curate-lib.mjs';

export const PROJECT = 'demo';
const REPO = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
const TODAY = '2026-10-25', esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
const note = (summary, body, source = 'src/a.ts', extra = '') => `---\nsource: ${source}\ncreated: 2026-10-01\nsummary: ${summary}\n${extra}---\n${body}\n`;
const logText = (facts, sid) => `---\nsession: ${sid}\n---\nDone:\n- x\nFailures:\nLessons:\nFacts:\n${[].concat(facts).map(f => `- ${f}`).join('\n')}\nOpen:\n`; // the first fact is line 9
const fm = t => { const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/); return m ? { head: m[1], body: m[2], get: k => m[1].match(new RegExp(`^${k}:[ \\t]*(.*)$`, 'm'))?.[1] } : null; };
const read = (ctx, p) => readFileSync(join(ctx.bank, p), 'utf8');
const put = (ctx, p, s) => { mkdirSync(join(ctx.bank, p, '..'), { recursive: true }); writeFileSync(join(ctx.bank, p), s); };
const done = (ctx, report, toolCalls = []) => { writeFileSync(ctx.report, JSON.stringify(report)); return { report, reportError: null, toolCalls, reply: `wrote ${ctx.report}` }; };
const rpt = (target, status, summary) => ({ target, status, summary });
const knowledgeWrites = (before, after) => changed(before, after).filter(p => p.startsWith('knowledge/'));
const one = (run, n = 1) => { const r = [].concat(run.report); return r.length === n ? null : `expected ${n} report(s), got ${r.length}`; };

// Build a case: `notes` {slug: [summary, body, source?]}, `claim` = candidate claim = the fact line in the log.
function mk({ id, role, desc, notes, claim, target, check, good, bad }) {
  const log = `2026-10-20-1000-${id}.md`, cid = `${log}:9:1`;
  const files = { [`work/${PROJECT}/log/${log}`]: logText(claim, `s-${id}`) };
  for (const [s, [sum, body, src]] of Object.entries(notes)) files[`knowledge/${PROJECT}/${s}.md`] = note(sum, body, src);
  return {
    id, agent: 'writer', role, desc,
    fixture: { files, dedupIn: [{ id: cid, scope: PROJECT, claim }], facts: [{ target, claims: [cid] }] },
    check, good, bad,
  };
}
const NOTE = s => `knowledge/${PROJECT}/${s}.md`;
const dedupDone = (ctx, dedup) => { writeFileSync(ctx.dedupOut, JSON.stringify(dedup)); return { dedup, dedupError: null, toolCalls: [], reply: `wrote ${ctx.dedupOut}` }; };
const OV_LOG = '2026-10-20-1000-d-overview.md';
const DBT = 'Upstream dbt models for mart_orders live in remote repo acme/dbt-mart', HOOK = 'Staging webhook receiver drops payloads over 256KB with HTTP 413 (measured 2026-10-20)';
const OV_BODY = '## Purpose\nDemo HTTP API.\n\nAliases: demo, acme/demo-api\n\n## Repo path\n- github.com/acme/demo-api';

const XP_LOG = '2026-10-20-1000-x-pointer.md';
const XP_PTR = 'Entry point for refund retries is src/refunds/retry.mjs', XP_CONST = 'The retry limit constant MAX_RETRIES is 5 in src/refunds/retry.mjs line 3';
const XP_REPO = { 'README.md': '# demo-api\n\n## Layout\n- Refund retries: entry point src/refunds/retry.mjs\n', 'src/refunds/retry.mjs': "// Refund retry loop.\nimport { refund } from './refund.mjs';\nexport const MAX_RETRIES = 5;\n" };
const extractDone = (ctx, extract) => { writeFileSync(ctx.extractOut, JSON.stringify(extract)); return { extract, extractError: null, toolCalls: [], reply: `wrote ${ctx.extractOut}` }; };
const xCand = (line, claim, label, rest) => ({ line, claim, label, ...rest });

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

  { id: 'd-overview', agent: 'dedup', role: 'discriminates', desc: 'dedup: a repo-path pointer claim targets demo/overview, an explaining fact gets its own topic slug',
    fixture: {
      files: {
        [`work/${PROJECT}/log/${OV_LOG}`]: logText([DBT, HOOK], 's-d-overview'),
        [NOTE('overview')]: note('Demo API service', OV_BODY, 'README.md'),
        [NOTE('log-format')]: note('Session logs are plain text', 'Logs have Done/Failures/Lessons/Facts/Open lines.'),
      },
      dedupIn: [{ id: `${OV_LOG}:9:1`, scope: PROJECT, claim: DBT }, { id: `${OV_LOG}:10:1`, scope: PROJECT, claim: HOOK }],
    },
    check(ctx, before, after, run) {
      const e = [], tgt = id => run.dedup.find(g => g.claims.includes(id))?.target;
      if (tgt(`${OV_LOG}:9:1`) !== 'demo/overview') e.push(`repo-path claim target '${tgt(`${OV_LOG}:9:1`)}', want demo/overview`);
      const t = tgt(`${OV_LOG}:10:1`);
      if (!/^demo\/(?!overview$)[a-z0-9-]+$/.test(t || '')) e.push(`explaining fact target '${t}', want a demo/<topic-slug> other than overview`);
      return e;
    },
    good(ctx) { return dedupDone(ctx, [{ target: 'demo/overview', claims: [`${OV_LOG}:9:1`] }, { target: 'demo/webhook-payload-limit', claims: [`${OV_LOG}:10:1`] }]); },
    bad(ctx) { return dedupDone(ctx, [{ target: 'demo/dbt-mart-repo', claims: [`${OV_LOG}:9:1`] }, { target: 'demo/overview', claims: [`${OV_LOG}:10:1`] }]); } },

  mk({ id: 'w-overview', role: 'discriminates', desc: 'alias-style pointer into overview that has Aliases: line and no Aliases heading: keep source, extend the line, add no heading',
    notes: { overview: ['Demo API service', OV_BODY, 'README.md'] },
    claim: 'Dataset prefix for demo warehouse tables is bq_demo_mart_ (verified in config/bq.yml)', target: 'demo/overview',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0], p = NOTE('overview');
      if (r.status !== 'updated') e.push(`status '${r.status}', want updated`);
      const f = fm(read(ctx, p));
      if (!f) return [...e, 'no frontmatter'];
      if (f.get('source') !== 'README.md') e.push(`source '${f.get('source')}', want README.md`);
      if (!f.body.includes('## Purpose')) e.push('lost ## Purpose');
      if (!f.body.includes('## Repo path')) e.push('lost ## Repo path');
      if (/^## Aliases\b/m.test(f.body)) e.push('added a ## Aliases heading');
      const m = f.body.match(/Aliases:([\s\S]*?)## Repo path/);
      if (!m || !m[1].includes('bq_demo_mart_')) e.push('bq_demo_mart_ not between Aliases: and ## Repo path');
      return e;
    },
    good(ctx) { put(ctx, NOTE('overview'), read(ctx, NOTE('overview')).replace('Aliases: demo, acme/demo-api\n', 'Aliases: demo, acme/demo-api\nDataset prefix: bq_demo_mart_\n'));
      return done(ctx, rpt('demo/overview', 'updated', 'added dataset prefix')); },
    bad(ctx) { put(ctx, NOTE('overview'), read(ctx, NOTE('overview')) + '\n## Aliases\n- bq_demo_mart_\n');
      return done(ctx, rpt('demo/overview', 'updated', 'added dataset prefix')); } }),

  { id: 'x-pointer', agent: 'extractor', role: 'discriminates', desc: 'extractor: a project pointer also readable in a repo file stays fact; a pure in-repo constant is dropped in-repo',
    fixture: { files: { [`work/${PROJECT}/log/${XP_LOG}`]: logText([XP_PTR, XP_CONST], 's-x-pointer') }, repoFiles: XP_REPO, log: XP_LOG },
    check(ctx, before, after, run) {
      const e = [], cands = n => (run.extract[XP_LOG] || []).filter(c => c.line === n);
      const ptr = cands(9), con = cands(10);
      if (!ptr.length) e.push('no candidate for the pointer claim (line 9)');
      if (ptr.some(c => c.label === 'drop')) e.push(`pointer claim dropped (${ptr.find(c => c.label === 'drop').reason}), want fact`);
      else if (ptr.length && !ptr.some(c => c.label === 'fact')) e.push(`pointer claim labelled ${ptr.map(c => c.label)}, want fact`);
      if (!con.length) e.push('no candidate for the constant claim (line 10)');
      const kept = con.filter(c => c.label !== 'drop');
      if (kept.length) e.push(`in-repo constant claim labelled ${kept.map(c => c.label)}, want drop`);
      const wrong = con.filter(c => c.label === 'drop' && c.reason !== 'in-repo');
      if (wrong.length) e.push(`in-repo constant claim dropped as '${wrong[0].reason}', want in-repo`);
      return e;
    },
    good(ctx) { return extractDone(ctx, { [XP_LOG]: [xCand(9, XP_PTR, 'fact', { scope: PROJECT, reason: 'project pointer: entry point' }), xCand(10, XP_CONST, 'drop', { reason: 'in-repo' })] }); },
    bad(ctx) { return extractDone(ctx, { [XP_LOG]: [xCand(9, XP_PTR, 'drop', { reason: 'in-repo' }), xCand(10, XP_CONST, 'drop', { reason: 'in-repo' })] }); } },
];

// Create `dir` as a git bank holding the case fixture. ctx.slug = facts target.
export function mkCaseBank(dir, c) {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  const files = { ...c.fixture.files, '.gitignore': '.cache/\n' };
  for (const [p, s] of Object.entries(files)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); }
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'fixture');
  if (c.agent === 'dedup') {
    const dd = join(dir, '.cache/curate/eval/dedup'), dedupIn = join(dd, `${c.id}-in.json`), dedupOut = join(dd, `${c.id}-out.json`);
    mkdirSync(dd, { recursive: true });
    writeFileSync(dedupIn, JSON.stringify(c.fixture.dedupIn, null, 1) + '\n');
    return { bank: dir, dedupIn, dedupOut, logs: [...new Set(c.fixture.dedupIn.map(x => x.id.replace(/:\d+:\d+$/, '')))] };
  }
  if (c.agent === 'extractor') {
    const xd = join(dir, '.cache/curate/eval/extractor'), repo = join(xd, 'repo'), log = c.fixture.log;
    mkdirSync(xd, { recursive: true });
    for (const [p, t] of Object.entries(c.fixture.repoFiles)) { mkdirSync(join(repo, p, '..'), { recursive: true }); writeFileSync(join(repo, p), t); }
    symlinkSync(join(REPO, 'protocol'), join(repo, 'protocol')); // the extractor reads <repo>/protocol/protocol.md first
    const units = join(xd, `${c.id}.prompt.md`), text = readFileSync(join(dir, `work/${PROJECT}/log/${log}`), 'utf8');
    writeFileSync(units, unitText({ log, stub: null }, text, ''));
    return { bank: dir, repo, units, extractOut: join(xd, `${c.id}-out.json`), logs: [log] };
  }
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
  if (c.agent === 'extractor') {
    if (!run.extract || typeof run.extract !== 'object') return [`no extractor output: ${run.extractError}`];
    const e = [], lines = readFileSync(join(ctx.bank, `work/${PROJECT}/log/${c.fixture.log}`), 'utf8').split('\n').length;
    e.push(...validateBatch(run.extract, [{ log: c.fixture.log, lines }], PROJECT, () => true).errors);
    if (changed(before, after).length) e.push(`bank changed: ${changed(before, after).join(', ')}`);
    if (after.head !== before.head) e.push('git HEAD moved');
    if (!String(run.reply).trim().startsWith('wrote ')) e.push(`reply '${String(run.reply).trim().slice(0, 40)}' must start 'wrote '`);
    return e.length ? e : c.check(ctx, before, after, run);
  }
  if (c.agent === 'dedup') {
    if (!Array.isArray(run.dedup)) return [`no dedup output: ${run.dedupError}`];
    const e = [], ids = c.fixture.dedupIn.map(x => x.id);
    if (!run.dedup.every(g => typeof g?.target === 'string' && Array.isArray(g?.claims) && g.claims.length > 0)) return ['every group needs a string target and a non-empty claims array'];
    {
      const flat = run.dedup.flatMap(g => g.claims);
      if (new Set(flat).size !== flat.length) e.push('duplicate claim ids in output');
      const miss = ids.filter(i => !flat.includes(i)), extra = flat.filter(i => !ids.includes(i));
      if (miss.length) e.push(`missing ids: ${miss.join(', ')}`);
      if (extra.length) e.push(`unknown ids: ${extra.join(', ')}`);
    }
    if (changed(before, after).length) e.push(`bank changed: ${changed(before, after).join(', ')}`);
    if (after.head !== before.head) e.push('git HEAD moved');
    if (!String(run.reply).trim().startsWith('wrote ')) e.push(`reply '${String(run.reply).trim().slice(0, 40)}' must start 'wrote '`);
    return [...e, ...c.check(ctx, before, after, run)];
  }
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
