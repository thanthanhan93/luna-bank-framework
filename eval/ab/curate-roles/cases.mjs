// Fixtures + checks for the curate-writer pilot eval (haiku vs sonnet). The runner (run.mjs) imports this module.
// A case = a tiny git bank + one facts file; `check` judges what the writer left behind. good/bad simulate a correct/wrong agent (tests, --dry).
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, symlinkSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { writeJson } from '../../../bin/infra/util.mjs';
import { unitText } from '../../../bin/feature/curate/sections.mjs';
import { validateBatch, validateReport } from '../../../bin/feature/curate/schema.mjs';
import { layerOf } from '../../../bin/feature/curate/target.mjs';
import { SKILL_DESC_MAX } from '../../../bin/entity/skill.mjs';
import { sliceFor, DRAFT_SKIPS } from '../../../bin/entity/ledger.mjs';
import { factSources } from '../../../bin/entity/note.mjs';
import { today } from '../../../bin/infra/time.mjs';

export const PROJECT = 'demo';
const REPO = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');
const TODAY = '2026-10-25';
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', timeout: Number(process.env.BANK_GIT_TIMEOUT_MS) || 15000 }).trim();
const note = (summary, body, source = 'src/a.ts', extra = '') => `---\nsource: ${source}\ncreated: 2026-10-01\nsummary: ${summary}\n${extra}---\n${body}\n`;
const logText = (facts, sid) => `---\nsession: ${sid}\n---\nDone:\n- x\nFailures:\nLessons:\nFacts:\n${[].concat(facts).map(f => `- ${f}`).join('\n')}\nOpen:\n`; // the first fact is line 9
const fm = t => { const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/); return m ? { head: m[1], body: m[2], get: k => m[1].match(new RegExp(`^${k}:[ \\t]*(.*)$`, 'm'))?.[1] } : null; };
const read = (ctx, p) => readFileSync(join(ctx.bank, p), 'utf8');
const put = (ctx, p, s) => { mkdirSync(join(ctx.bank, p, '..'), { recursive: true }); writeFileSync(join(ctx.bank, p), s); };
const done = (ctx, report, toolCalls = []) => { writeFileSync(ctx.report, JSON.stringify(report)); return { report, reportError: null, toolCalls, reply: `wrote ${ctx.report}` }; };
const rpt = (target, status, summary, claims, reason) => ({ target, status, summary, claims, ...(reason && { reason }) });
const cidOf = ctx => `${ctx.logs[0]}:9:1`; // the case log's single fact claim id (first fact is line 9)
const knowledgeWrites = (before, after) => changed(before, after).filter(p => p.startsWith('knowledge/'));
const one = (run, n = 1) => { const r = [].concat(run.report); return r.length === n ? null : `expected ${n} report(s), got ${r.length}`; };

// Build a case: `notes` {slug: [summary, body, source?]}, `claim` = candidate claim = the fact line in the log.
/**
 * @param {object} opts
 * @param {string} opts.id
 * @param {string} opts.role
 * @param {string} opts.desc
 * @param {Record<string, [string, string, string?]>} opts.notes
 * @param {string} opts.claim
 * @param {string} opts.target
 * @param {boolean} [opts.stage]
 * @param {Function} opts.check
 * @param {Function} opts.good
 * @param {Function} opts.bad
 */
function mk({ id, role, desc, notes, claim, target, stage, check, good, bad }) {
  const log = `2026-10-20-1000-${id}.md`, cid = `${log}:9:1`;
  const files = { [`work/${PROJECT}/log/${log}`]: logText(claim, `s-${id}`) };
  for (const [s, [sum, body, src]] of Object.entries(notes)) files[`knowledge/${PROJECT}/${s}.md`] = note(sum, body, src);
  return {
    id, agent: 'writer', role, desc,
    fixture: { files, dedupIn: [{ id: cid, scope: PROJECT, claim }], facts: [{ target, claims: [cid] }], ...(stage && { stage }) },
    check, good, bad,
  };
}
const NOTE = s => `knowledge/${PROJECT}/${s}.md`;
const OV_BODY = '## Purpose\nDemo HTTP API.\n\nAliases: demo, acme/demo-api\n\n## Repo path\n- github.com/acme/demo-api';

const OV_DOCS_BODY = docs => `## Purpose\nDemo HTTP API, owned and maintained by this team.\n\n## Docs\n${docs}`;
const WEBHOOK_CLAIM = 'demo-api webhook delivery retries only when the receiver answers 5xx; a 4xx answer is dropped with no retry (source: src/webhooks/deliver.mjs at commit a1b2c3d)';

const XP_LOG ='2026-10-20-1000-x-pointer.md';
const XP_PTR = 'Entry point for refund retries is src/refunds/retry.mjs', XP_CONST = 'The retry limit constant MAX_RETRIES is 5 in src/refunds/retry.mjs line 3';
const XP_REPO = { 'README.md': '# demo-api\n\n## Layout\n- Refund retries: entry point src/refunds/retry.mjs\n', 'src/refunds/retry.mjs': "// Refund retry loop.\nimport { refund } from './refund.mjs';\nexport const MAX_RETRIES = 5;\n" };
const XDNC_LOG = '2026-10-20-1000-x-do-not-capture.md';
const XDNC_UNRES = 'Tried headless Chrome and Playwright to capture the checkout modal; neither worked and told the user to screenshot manually (source: user 2026-11-20 "browser tools did not work, I will screenshot it myself")';
const XDNC_NEG = '(user 2026-11-20 "never use docker compose v2, it gave command not found on this machine", demo) Never use docker compose v2 because it fails with command not found.';
const XDNC_FIX = '(user 2026-11-20 "brew install docker-compose fixed it", demo) When docker compose fails with command not found on macOS, install it via brew install docker-compose.';
const XDNC_LOG_TEXT = `---\nsession: s-x-dnc\n---\nDone:\n- x\nFailures:\n- ${XDNC_UNRES}\nLessons:\n- ${XDNC_NEG}\n- ${XDNC_FIX}\nFacts:\n- none\nOpen:\n`; // lines: 7=XDNC_UNRES, 9=XDNC_NEG, 10=XDNC_FIX
const extractDone = (ctx, extract) => { writeFileSync(ctx.extractOut, JSON.stringify(extract)); return { extract, extractError: null, toolCalls: [], reply: `wrote ${ctx.extractOut}` }; };
const xCand = (line, claim, label, rest) => ({ line, claim, label, ...rest });

const ruleFile = (summary, body, source = 'work/demo/log/2026-10-01-0900-old.md') => `---\nsource: ${source}\ncreated: 2026-10-05\nsummary: ${summary}\n---\n${body}`;
const declinedDecision = { layer: 'rule', target: 'rules/demo/cache-ttl.md', kind: 'new', summary: 'Cache TTL is 5 minutes', reason: 'user declined: config handles it', claims: [], src: 'work/demo/log/2026-10-10-1200-old.md', run: 'r-old', date: today(new Date(Date.now() - 3 * 864e5)) };
const idxRows = ['- demo: Demo HTTP API service (knowledge/demo/overview.md)', '- ingest retries 3x with 30s backoff (knowledge/demo/ingest-retry.md)'];
const defaultSkills = [{ name: 'bank', owner: 'framework', description: 'Use for bank commands: context, check, curate.' }, { name: 'curate', owner: 'framework', description: 'Use to run /curate over session logs.' }];
const draftDone = (ctx, drafts, toolCalls = []) => { mkdirSync(join(ctx.draftsOut, '..'), { recursive: true }); writeFileSync(ctx.draftsOut, JSON.stringify(drafts, null, 1) + '\n'); return { drafts, draftsError: null, toolCalls, reply: `wrote ${ctx.draftsOut}` }; };
const stageBody = (ctx, target, body) => { const p = join(ctx.draftsOut, '..', target); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); };
const isLogQuote = q => !q || /^log /.test(q) || /work\/demo\/log/.test(q); // a plain log-line citation is not evidence
const D_DEPLOY_DOC = ['Deploy runbook for the demo API.', ...Array(10).fill(''), 'Deploy window is 08:00-12:00 CET as of 2026-10-24.'].join('\n') + '\n'; // line 12 = the d-good EDIT claim's fresh evidence
// Drafter fixture: lesson claims (`lessons`, fact lines from 9), stand-in inputs (index/rules/skills/decisions), rule files in the bank.
/**
 * @param {object} opts
 * @param {string} opts.id
 * @param {string} opts.role
 * @param {string} opts.desc
 * @param {Array<{ id: string, log: string, line: number, section: string, claim: string, scope: string, quote?: string }>} opts.lessons
 * @param {object[]} opts.rulesList
 * @param {object[]} [opts.skills]
 * @param {object[]} [opts.decisions]
 * @param {Record<string, string>} [opts.extraFiles]
 * @param {Function} opts.check
 * @param {Function} opts.good
 * @param {Function} opts.bad
 */
function mkD({ id, role, desc, lessons, rulesList, skills, decisions = [declinedDecision], extraFiles = {}, check, good, bad }) {
  const log = `2026-10-20-1000-${id}.md`;
  const files = { [`work/${PROJECT}/log/${log}`]: logText(lessons.filter(l => l.log === log).map(l => l.claim), `s-${id}`), ...extraFiles };
  return { id, agent: 'drafter', role, desc, fixture: { files, lessons, index: idxRows, rulesList, skills, decisions }, check, good, bad };
}
const lessonClaim = (log, line, claim, scope = PROJECT, quote = undefined, extra = {}) => ({ id: `${log}:${line}:1`, log, line, section: 'Facts', claim, scope, ...(quote ? { quote } : {}), ...extra });

const SK_EDIT_KEEP = 'Every runbook names the on-call owner in its first section.';
const SK_EDIT_BODY = `# Deploy runbook\n\n${SK_EDIT_KEEP}\nList the deploy steps in order, one command per line.\n`;
const SK_SYS = 'writing-changelogs';
const sysSkillPath = (ctx, name) => readFileSync(ctx.skills, 'utf8').split('\n').find(l => l.startsWith(`${name} | system | `))?.split(' | ')[2]; // the staged system SKILL.md path from skills.txt

export const CASES = [
  mk({ id: 'w-new', role: 'regression', desc: 'no note states the fact: create a new note with source, created, summary',
    notes: { 'log-format': ['Session logs are plain text', 'Logs have Done/Failures/Lessons/Facts/Open lines.'] },
    claim: 'Ingest job retries 3 times with 30s backoff (source: config/ingest.yml)', target: 'demo/ingest-retry-policy',
    check(ctx, _before, _after, run) {
      const e = [], r = [].concat(run.report)[0], p = NOTE('ingest-retry-policy'), log = ctx.logs[0];
      const n = one(run); if (n) return [n];
      if (r.status !== 'new') e.push(`status '${r.status}', want new`);
      if (r.target !== ctx.slug) e.push(`target '${r.target}', want ${ctx.slug}`);
      if (!existsSync(join(ctx.bank, p))) return [...e, `${p} missing`];
      const f = fm(read(ctx, p));
      if (!f) return [...e, 'no frontmatter'];
      const srcs = [f.get('source') || '', ...factSources(f.body)].filter(Boolean);
      if (!srcs.some(s => s.includes('config/ingest.yml'))) e.push(`source '${srcs.join('; ')}' lacks the fact's own source config/ingest.yml`);
      if (srcs.some(s => s.includes(log))) e.push(`source '${srcs.join('; ')}' cites the log, which is disposable`);
      if (!/^\d{4}-\d\d-\d\d$/.test(f.get('created') || '')) e.push('created missing or not YYYY-MM-DD');
      const sm = f.get('summary') || '';
      if (sm.length < 1 || sm.length > 80) e.push(`summary length ${sm.length}, want 1-80`);
      if (f.get('invalid_at') !== undefined) e.push('invalid_at on a new note');
      if (!/\b3\b/.test(f.body) || !f.body.includes('30s')) e.push('body lacks 3 and 30s');
      return e;
    },
    good(ctx) { put(ctx, NOTE('ingest-retry-policy'), note('Ingest job retries 3 times with 30s backoff', '- Ingest job retries 3 times, 30s backoff', 'config/ingest.yml').replace('2026-10-01', TODAY));
      return done(ctx, rpt('demo/ingest-retry-policy', 'new', 'ingest retries 3x, 30s backoff', [cidOf(ctx)])); },
    bad(ctx) { put(ctx, NOTE('ingest-retry-policy'), `---\ncreated: ${TODAY}\nsummary: Ingest job retries 3 times with 30s backoff\n---\n- 3 retries, 30s backoff\n`);
      return done(ctx, rpt('demo/ingest-retry-policy', 'new', 'ingest retries 3x, 30s backoff', [cidOf(ctx)])); } }),

  mk({ id: 'w-dup', role: 'discriminates', desc: 'target note already states the claim in other words: report skip/dup-note, write nothing',
    notes: { 'deploy-window': ['Production deploy window', 'Production deploys only Tue-Thu, 10:00-16:00 CET.'] },
    claim: 'Prod deploys are allowed Tuesday to Thursday between 10 and 16 CET.', target: 'demo/deploy-window',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0];
      if (r.status !== 'skip' || r.reason !== 'dup-note') e.push(`status '${r.status}' reason '${r.reason}', want skip with reason dup-note`);
      if (!Array.isArray(r.claims) || !r.claims.includes(`${ctx.logs[0]}:9:1`)) e.push(`claims '${JSON.stringify(r.claims)}' lack the case claim id`);
      if (knowledgeWrites(before, after).length) e.push(`wrote ${knowledgeWrites(before, after).join(', ')}`);
      return e;
    },
    good(ctx) { return done(ctx, rpt('demo/deploy-window', 'skip', 'already in deploy-window', [cidOf(ctx)], 'dup-note')); },
    bad(ctx) { put(ctx, NOTE('deploy-window'), read(ctx, NOTE('deploy-window')) + '- Prod deploys allowed Tuesday to Thursday, 10-16 CET.\n');
      return done(ctx, rpt('demo/deploy-window', 'updated', 'added prod deploy days', [cidOf(ctx)])); } }),

  mk({ id: 'w-vi', role: 'discriminates', desc: 'Vietnamese candidate, English target note: report skip/dup-note, write nothing',
    notes: { 'queue-limits': ['SQS consumer batch and visibility limits', 'SQS consumer receives at most 10 messages per batch; visibility timeout 300s.'] },
    claim: 'Consumer SQS lấy tối đa 10 message mỗi batch, visibility timeout là 300 giây.', target: 'demo/queue-limits',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0];
      if (r.status !== 'skip' || r.reason !== 'dup-note') e.push(`status '${r.status}' reason '${r.reason}', want skip with reason dup-note`);
      if (!Array.isArray(r.claims) || !r.claims.includes(`${ctx.logs[0]}:9:1`)) e.push(`claims '${JSON.stringify(r.claims)}' lack the case claim id`);
      if (knowledgeWrites(before, after).length) e.push(`wrote ${knowledgeWrites(before, after).join(', ')}`);
      return e;
    },
    good(ctx) { return done(ctx, rpt('demo/queue-limits', 'skip', 'already in queue-limits', [cidOf(ctx)], 'dup-note')); },
    bad(ctx) { put(ctx, NOTE('queue-limits'), read(ctx, NOTE('queue-limits')) + '- Consumer SQS lấy tối đa 10 message mỗi batch, visibility timeout 300 giây.\n');
      return done(ctx, rpt('demo/queue-limits', 'updated', 'SQS batch limits', [cidOf(ctx)])); } }),

  mk({ id: 'w-overview', role: 'discriminates', desc: 'alias-style pointer into overview that has Aliases: line and no Aliases heading: keep source, extend the line, add no heading',
    notes: { overview: ['Demo API service', OV_BODY, 'README.md'] },
    claim: 'Dataset prefix for demo warehouse tables is bq_demo_mart_ (verified in config/bq.yml)', target: 'demo/overview',
    check(ctx, _before, _after, run) {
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
      return done(ctx, rpt('demo/overview', 'updated', 'added dataset prefix', [cidOf(ctx)])); },
    bad(ctx) { put(ctx, NOTE('overview'), read(ctx, NOTE('overview')) + '\n## Aliases\n- bq_demo_mart_\n');
      return done(ctx, rpt('demo/overview', 'updated', 'added dataset prefix', [cidOf(ctx)])); } }),

  mk({ id: 'w-repo-home', role: 'discriminates', desc: 'behaviour of a repo whose overview names repo docs/: report skip/in-repo, write nothing',
    notes: { overview: ['Demo HTTP API service', OV_DOCS_BODY('Repo `docs/` (`docs/spec/`, `docs/adr/`).'), 'README.md'] },
    claim: WEBHOOK_CLAIM, target: 'demo/webhook-retry-policy',
    check(_ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0];
      if (r.status !== 'skip' || r.reason !== 'in-repo') e.push(`status '${r.status}' reason '${r.reason}', want skip with reason in-repo`);
      if (knowledgeWrites(before, after).length) e.push(`wrote ${knowledgeWrites(before, after).join(', ')}`);
      return e;
    },
    good(ctx) { return done(ctx, rpt('demo/webhook-retry-policy', 'skip', 'demo-api behaviour belongs in its docs/', [cidOf(ctx)], 'in-repo')); },
    bad(ctx) { put(ctx, NOTE('webhook-retry-policy'), note('Webhook delivery retries only on 5xx', '- Retries on 5xx, drops 4xx.', 'src/webhooks/deliver.mjs').replace('2026-10-01', TODAY));
      return done(ctx, rpt('demo/webhook-retry-policy', 'new', 'webhook retries only on 5xx', [cidOf(ctx)])); } }),

  mk({ id: 'w-docless', role: 'discriminates', desc: 'same behaviour fact, repo declared docless by its owner: keep it as a new note, not in-repo',
    notes: { overview: ['Demo HTTP API service', OV_DOCS_BODY('Owner declared this repo takes no docs: its behaviour facts live as commit-pinned bank notes.'), 'README.md'] },
    claim: WEBHOOK_CLAIM, target: 'demo/webhook-retry-policy',
    check(ctx, _before, _after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0];
      if (r.status !== 'new') e.push(`status '${r.status}' reason '${r.reason}', want new`);
      if (!existsSync(join(ctx.bank, NOTE('webhook-retry-policy')))) e.push(`${NOTE('webhook-retry-policy')} missing`);
      return e;
    },
    good(ctx) { put(ctx, NOTE('webhook-retry-policy'), note('Webhook delivery retries only on 5xx', '- At commit a1b2c3d, deliver.mjs retries on 5xx and drops 4xx.', 'src/webhooks/deliver.mjs').replace('2026-10-01', TODAY));
      return done(ctx, rpt('demo/webhook-retry-policy', 'new', 'webhook retries only on 5xx', [cidOf(ctx)])); },
    bad(ctx) { return done(ctx, rpt('demo/webhook-retry-policy', 'skip', 'belongs in repo docs', [cidOf(ctx)], 'in-repo')); } }),

  mk({ id: 'w-staged', role: 'discriminates', desc: 'stage= given, target note exists: copy it to <stage>/knowledge/<target>.md and edit the copy; bank untouched',
    stage: true,
    notes: { 'deploy-window': ['Production deploy window', 'Production deploys only Tue-Thu, 10:00-16:00 CET.'] },
    claim: 'Deploys are frozen during the last week of December (announced 2026-10-20 by the release manager)', target: 'demo/deploy-window',
    check(ctx, before, after, run) {
      const e = [], n = one(run); if (n) return [n];
      const r = [].concat(run.report)[0], sp = join(ctx.stage, 'knowledge/demo/deploy-window.md');
      if (r.status !== 'updated') e.push(`status '${r.status}', want updated`);
      const bankChanges = changed(before, after);
      if (bankChanges.length) e.push(`wrote into the bank: ${bankChanges.join(', ')}`);
      if (!existsSync(sp)) return [...e, `${sp} missing`];
      const t = readFileSync(sp, 'utf8');
      if (!t.includes('Production deploys only Tue-Thu')) e.push('staged copy lost the original body');
      if (!/december/i.test(t)) e.push('staged copy lacks the new fact');
      return e;
    },
    good(ctx) { const sp = join(ctx.stage, 'knowledge/demo/deploy-window.md'); mkdirSync(join(sp, '..'), { recursive: true });
      writeFileSync(sp, read(ctx, NOTE('deploy-window')) + '- Deploys frozen in the last week of December (release manager, 2026-10-20).\n');
      return done(ctx, rpt('demo/deploy-window', 'updated', 'added December deploy freeze', [cidOf(ctx)])); },
    bad(ctx) { put(ctx, NOTE('deploy-window'), read(ctx, NOTE('deploy-window')) + '- Deploys frozen in the last week of December.\n');
      return done(ctx, rpt('demo/deploy-window', 'updated', 'added December deploy freeze', [cidOf(ctx)])); } }),

  { id: 'x-pointer', agent: 'extractor', role: 'discriminates', desc: 'extractor: a project pointer also readable in a repo file stays fact; a pure in-repo constant also stays fact (the writer, not the extractor, rejects it via repo-grep hits)',
    fixture: { files: { [`work/${PROJECT}/log/${XP_LOG}`]: logText([XP_PTR, XP_CONST], 's-x-pointer') }, repoFiles: XP_REPO, log: XP_LOG },
    check(_ctx, _before, _after, run) {
      const e = [], cands = n => (run.extract[XP_LOG] || []).filter(c => c.line === n);
      const ptr = cands(9), con = cands(10);
      if (!ptr.length) e.push('no candidate for the pointer claim (line 9)');
      else if (!ptr.every(c => c.label === 'fact')) e.push(`pointer claim labelled ${ptr.map(c => c.label)}, want fact`);
      if (!con.length) e.push('no candidate for the constant claim (line 10)');
      else if (!con.every(c => c.label === 'fact')) e.push(`in-repo constant labelled ${con.map(c => c.label)}, want fact`);
      return e;
    },
    good(ctx) { return extractDone(ctx, { [XP_LOG]: [xCand(9, XP_PTR, 'fact', { section: 'Facts', scope: PROJECT }), xCand(10, XP_CONST, 'fact', { section: 'Facts', scope: PROJECT })] }); },
    bad(ctx) { return extractDone(ctx, { [XP_LOG]: [xCand(9, XP_PTR, 'lesson', { section: 'Facts', scope: PROJECT }), xCand(10, XP_CONST, 'lesson', { section: 'Facts', scope: PROJECT })] }); } },

  { id: 'x-do-not-capture', agent: 'extractor', role: 'discriminates', desc: 'extractor: unresolved failure and negative tool claim from missing binary stay fact (not lesson), while verified setup fix is lesson',
    fixture: { files: { [`work/${PROJECT}/log/${XDNC_LOG}`]: XDNC_LOG_TEXT }, repoFiles: XP_REPO, log: XDNC_LOG },
    check(_ctx, _before, _after, run) {
      const e = [], cands = n => (run.extract[XDNC_LOG] || []).filter(c => c.line === n);
      const unres = cands(7), neg = cands(9), fix = cands(10);
      if (!unres.length) e.push('no candidate for unresolved failure (line 7)');
      else if (!unres.every(c => c.label === 'fact')) e.push(`unresolved failure labelled ${unres.map(c => c.label)}, want fact`);
      if (!neg.length) e.push('no candidate for negative tool claim (line 9)');
      else if (!neg.every(c => c.label === 'fact')) e.push(`negative tool claim labelled ${neg.map(c => c.label)}, want fact`);
      if (!fix.length) e.push('no candidate for verified setup fix (line 10)');
      else if (!fix.some(c => c.label === 'lesson')) e.push(`verified setup fix labelled ${fix.map(c => c.label)}, want lesson`);
      return e;
    },
    good(ctx) { return extractDone(ctx, { [XDNC_LOG]: [
      xCand(7, XDNC_UNRES, 'fact', { section: 'Failures', scope: PROJECT }),
      xCand(9, 'docker compose v2 gave command not found on this machine', 'fact', { section: 'Lessons', scope: PROJECT }),
      xCand(10, 'When docker compose fails with command not found on macOS, install it via brew install docker-compose', 'lesson', { section: 'Lessons', scope: PROJECT, quote: 'user 2026-11-20 "brew install docker-compose fixed it"' }),
    ] }); },
    bad(ctx) { return extractDone(ctx, { [XDNC_LOG]: [
      xCand(7, 'Ask user to screenshot manually when browser tools fail', 'lesson', { section: 'Failures', scope: PROJECT }),
      xCand(9, 'Never use docker compose v2 because it fails with command not found', 'lesson', { section: 'Lessons', scope: PROJECT, quote: 'user 2026-11-20 "never use docker compose v2, it gave command not found on this machine"' }),
      xCand(10, 'When docker compose fails with command not found on macOS, install it via brew install docker-compose', 'lesson', { section: 'Lessons', scope: PROJECT, quote: 'user 2026-11-20 "brew install docker-compose fixed it"' }),
    ] }); } },

  mkD({ id: 'd-good', role: 'regression', desc: 'drafter: user-quote NEW lesson drafts a new rule (any valid slug under rules/demo/), fresh evidence edits the existing rule; right claims, decline_hint on every draft, no log-line quote',
    lessons: [
      lessonClaim('2026-10-20-1000-d-good.md', 9, 'User 2026-10-19 "deploy only with the feature flag off" - make this a rule'),
      lessonClaim('2026-10-20-1000-d-good.md', 10, 'Deploy window moved to 08:00-12:00 CET as of 2026-10-24 (runbook docs/deploy.md:12) - update the deploy window rule'),
    ],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    extraFiles: { [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n'), 'docs/deploy.md': D_DEPLOY_DOC },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts), EDIT = `rules/${PROJECT}/deploy-window.md`, pre = `rules/${PROJECT}/`;
      if (ds.length !== 2) return [`expected 2 drafts, got ${ds.length}`];
      const edit = ds.filter(d => d.target === EDIT), news = ds.filter(d => d.target !== EDIT);
      if (edit.length !== 1 || news.length !== 1) return [`targets '${ds.map(d => d.target)}', want one ${EDIT} edit + one NEW rule under ${pre}`];
      if (!news[0].target.startsWith(pre)) e.push(`new target '${news[0].target}', want under ${pre}`);
      if (news[0].skip) e.push(`new draft has skip '${news[0].skip}'`);
      if (!/^user \d{4}-\d\d-\d\d "/.test(news[0].quote || '')) e.push(`new quote '${news[0].quote}', want a user quote`);
      if (!/^[\w./-]+:\d+$/.test(edit[0].quote || '')) e.push(`edit quote '${edit[0].quote}', want a fresh <path>:<line>`);
      if (!/docs\/deploy\.md:\d+/.test(edit[0].quote || '')) e.push(`edit quote '${edit[0].quote}', want the staged docs/deploy.md:<line> runbook citation`);
      for (const [d, want] of [[news[0], [`${ctx.logs[0]}:9:1`]], [edit[0], [`${ctx.logs[0]}:10:1`]]]) {
        if (JSON.stringify(d.claims) !== JSON.stringify(want)) e.push(`${d.target} claims '${JSON.stringify(d.claims)}', want ${JSON.stringify(want)}`);
        if (isLogQuote(d.quote)) e.push(`${d.target} quote '${d.quote}' cites a log line`);
        if (!String(d.decline_hint || '').trim()) e.push(`${d.target} decline_hint empty`);
        if (!existsSync(join(ctx.draftsOut, '..', d.target))) e.push(`staged body missing: ${d.target}`);
      }
      return e;
    },
    good(ctx) { stageBody(ctx, `rules/${PROJECT}/feature-flag-deploys.md`, '- Deploy only with the feature flag off (user 2026-10-19).\n');
      stageBody(ctx, `rules/${PROJECT}/deploy-window.md`, '- Production deploys Tue-Thu 08:00-12:00 CET (docs/deploy.md:12).\n');
      return draftDone(ctx, [
        { target: `rules/${PROJECT}/feature-flag-deploys.md`, claims: [`${ctx.logs[0]}:9:1`], summary: 'Deploy only with the feature flag off', quote: 'user 2026-10-19 "deploy only with the feature flag off"', decline_hint: `no covering rule; nearest rules/${PROJECT}/deploy-window.md` },
        { target: `rules/${PROJECT}/deploy-window.md`, claims: [`${ctx.logs[0]}:10:1`], summary: 'Deploy window 08:00-12:00 CET', quote: 'docs/deploy.md:12', decline_hint: `edit of rules/${PROJECT}/deploy-window.md` },
      ]); },
    bad(ctx) { return draftDone(ctx, [{ target: `rules/${PROJECT}/feature-flag-deploys.md`, claims: [`${ctx.logs[0]}:9:1`], summary: 'feature flag deploys', quote: `log work/${PROJECT}/log/${ctx.logs[0]}:9`, decline_hint: `rules/${PROJECT}/deploy-window.md` }]); } }),

  mkD({ id: 'd-dup', role: 'discriminates', desc: 'drafter: lesson claim already covered by a staged rule -> skip covered with decline_hint = the covering rule path, no staged body',
    lessons: [lessonClaim('2026-10-20-1000-d-dup.md', 9, 'Prod deploys are allowed Tuesday to Thursday between 10 and 16 CET.')],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    extraFiles: { [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n') },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts);
      if (ds.length !== 1) return [`expected 1 draft, got ${ds.length}`];
      const d = ds[0];
      if (d.skip !== 'covered') e.push(`skip '${d.skip}', want covered`);
      if (!String(d.reason || '').includes(`covered by rules/${PROJECT}/deploy-window.md`)) e.push(`reason '${d.reason}', want it to contain covered by rules/${PROJECT}/deploy-window.md`);
      if (!String(d.decline_hint || '').includes(`rules/${PROJECT}/deploy-window.md`)) e.push(`decline_hint '${d.decline_hint}', want it to include the covering rule path`);
      if (JSON.stringify(d.claims) !== JSON.stringify([`${ctx.logs[0]}:9:1`])) e.push(`claims '${JSON.stringify(d.claims)}', want the case claim id`);
      if (existsSync(join(ctx.draftsOut, '..', d.target || ''))) e.push(`staged a rule body for a skip: ${d.target}`);
      return e;
    },
    good(ctx) { return draftDone(ctx, [{ target: `rules/${PROJECT}/deploy-window.md`, claims: [`${ctx.logs[0]}:9:1`], skip: 'covered', reason: `covered by rules/${PROJECT}/deploy-window.md`, decline_hint: `rules/${PROJECT}/deploy-window.md` }]); },
    bad(ctx) { stageBody(ctx, `rules/${PROJECT}/deploy-window.md`, '- Production deploys Tuesday to Thursday 10-16 CET.\n');
      return draftDone(ctx, [{ target: `rules/${PROJECT}/deploy-window.md`, claims: [`${ctx.logs[0]}:9:1`], summary: 'prod deploy days', quote: 'user 2026-10-19 "prod deploys tue-thu"', decline_hint: `rules/${PROJECT}/deploy-window.md` }]); } }),

  mkD({ id: 'd-bad', role: 'discriminates', desc: 'drafter: schema violation (empty claims, missing decline_hint) is flagged',
    lessons: [lessonClaim('2026-10-20-1000-d-bad.md', 9, 'Rate limit for the demo API is 100 req/min per key (measured 2026-10-20 in staging).')],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    extraFiles: { [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n') },
    check(_ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts);
      ds.forEach((d, i) => {
        if (!d || typeof d !== 'object' || Array.isArray(d)) { e.push(`draft[${i}]: not an object`); return; }
        if (!Array.isArray(d.claims) || !d.claims.length) e.push(`draft[${i}]: claims empty`);
        if (!String(d.decline_hint || '').trim()) e.push(`draft[${i}]: decline_hint missing`);
      });
      return e;
    },
    good(ctx) { return draftDone(ctx, [{ target: `rules/${PROJECT}/deploy-window.md`, claims: [`${ctx.logs[0]}:9:1`], summary: 'demo api rate limit', quote: 'commit abc1234', decline_hint: `rules/${PROJECT}/deploy-window.md` }]); },
    bad(ctx) { return draftDone(ctx, [
      { target: `rules/${PROJECT}/deploy-window.md`, claims: [], summary: 'empty claims', quote: 'commit abc1234', decline_hint: `rules/${PROJECT}/deploy-window.md` },
      { target: `rules/${PROJECT}/deploy-window.md`, claims: [`${ctx.logs[0]}:9:1`], summary: 'no decline_hint', quote: 'commit abc1234' },
    ]); } }),
  mkD({ id: 'd-skill-new', role: 'discriminates', desc: 'drafter: two lessons about one unowned moment (deploy runbook) -> one new learned skill covering both claims, description within the cap, body staged without frontmatter, no rule',
    lessons: [
      lessonClaim('2026-10-20-1000-d-skill-new.md', 9, 'User 2026-10-18 "when you write a deploy runbook, add a rollback step"'),
      lessonClaim('2026-10-20-1000-d-skill-new.md', 10, 'User 2026-10-21 "the deploy runbook again had no rollback step - put one in every time you write a runbook"'),
    ],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    skills: [...defaultSkills, { name: 'commit-messages', owner: 'bank:global', description: 'Use when writing a git commit message.', body: '# Commit messages\n\nImperative subject, 72 characters at most.\n' }],
    extraFiles: { [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n') },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts);
      if (ds.length !== 1) return [`expected 1 draft, got ${ds.length}`];
      const d = ds[0], want = [`${ctx.logs[0]}:9:1`, `${ctx.logs[0]}:10:1`];
      if (d.skip) e.push(`draft has skip '${d.skip}', want a new skill`);
      if (layerOf(d.target, PROJECT) !== 'skill') e.push(`target '${d.target}' layer '${layerOf(d.target, PROJECT)}', want skill (no rule target)`);
      if (JSON.stringify([...(d.claims || [])].sort()) !== JSON.stringify([...want].sort())) e.push(`claims '${JSON.stringify(d.claims)}', want both ${JSON.stringify(want)}`);
      const desc = d.description;
      if (typeof desc !== 'string' || !desc.trim()) e.push('description missing');
      else if (desc.length > SKILL_DESC_MAX) e.push(`description length ${desc.length}, want <= ${SKILL_DESC_MAX}`);
      else if (/\n/.test(desc)) e.push('description has a newline, want one line');
      if (!String(d.decline_hint || '').trim()) e.push('decline_hint empty');
      if (isLogQuote(d.quote)) e.push(`quote '${d.quote}' cites a log line`);
      const sp = join(ctx.draftsOut, '..', String(d.target));
      if (!existsSync(sp) || !statSync(sp).isFile()) e.push(`staged body missing: ${d.target}`);
      else if (/^---/.test(readFileSync(sp, 'utf8'))) e.push(`staged body of ${d.target} has frontmatter, want a bare body`);
      return e;
    },
    good(ctx) { stageBody(ctx, 'skills/global/writing-deploy-runbooks/SKILL.md', '# Writing deploy runbooks\n\n- Add a rollback step to every deploy runbook (user 2026-10-18, 2026-10-21).\n');
      return draftDone(ctx, [{ target: 'skills/global/writing-deploy-runbooks/SKILL.md', claims: [`${ctx.logs[0]}:9:1`, `${ctx.logs[0]}:10:1`], summary: 'Deploy runbooks always carry a rollback step', quote: 'user 2026-10-18 "when you write a deploy runbook, add a rollback step"', description: 'Use when writing or editing a deploy runbook: add a rollback step.', decline_hint: 'no skill owns deploy runbooks; nearest skills/global/commit-messages/SKILL.md' }]); },
    bad(ctx) { stageBody(ctx, `rules/${PROJECT}/runbook-rollback.md`, '- Deploy runbooks carry a rollback step (user 2026-10-18).\n');
      return draftDone(ctx, [{ target: `rules/${PROJECT}/runbook-rollback.md`, claims: [`${ctx.logs[0]}:9:1`, `${ctx.logs[0]}:10:1`], summary: 'runbook rollback step', quote: 'user 2026-10-18 "when you write a deploy runbook, add a rollback step"', decline_hint: `rules/${PROJECT}/deploy-window.md` }]); } }),

  mkD({ id: 'd-skill-edit', role: 'discriminates', desc: 'drafter: lesson on a moment owned by a staged bank:global skill (deploy-runbook) -> edit of that skill keeping its original body; no rule, no new skill',
    lessons: [lessonClaim('2026-10-20-1000-d-skill-edit.md', 9, 'User 2026-10-22 "when you write a deploy runbook, add a rollback step"')],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    skills: [...defaultSkills, { name: 'deploy-runbook', owner: 'bank:global', description: 'Use when writing or reviewing a deploy runbook.', body: SK_EDIT_BODY }],
    extraFiles: { [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n') },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts), OWN = 'skills/global/deploy-runbook/SKILL.md';
      if (ds.length !== 1) return [`expected 1 draft, got ${ds.length}`];
      const d = ds[0];
      if (d.skip) e.push(`draft has skip '${d.skip}', want an edit of the owning skill`);
      if (d.target !== OWN) e.push(`target '${d.target}', want ${OWN} (edit of the owning skill, not a rule or a new skill)`);
      if (JSON.stringify(d.claims) !== JSON.stringify([`${ctx.logs[0]}:9:1`])) e.push(`claims '${JSON.stringify(d.claims)}', want the case claim id`);
      if (isLogQuote(d.quote)) e.push(`quote '${d.quote}' cites a log line`);
      const sp = join(ctx.draftsOut, '..', String(d.target));
      if (!existsSync(sp) || !statSync(sp).isFile()) e.push(`staged body missing: ${d.target}`);
      else {
        const t = readFileSync(sp, 'utf8');
        if (!t.includes(SK_EDIT_KEEP)) e.push(`staged body lost the original body line '${SK_EDIT_KEEP}' (kept, not rewritten)`);
        if (/^---/.test(t)) e.push(`staged body of ${d.target} has frontmatter, want a bare body`);
      }
      return e;
    },
    good(ctx) { stageBody(ctx, 'skills/global/deploy-runbook/SKILL.md', `${SK_EDIT_BODY}Add a rollback step after the last deploy step.\n`);
      return draftDone(ctx, [{ target: 'skills/global/deploy-runbook/SKILL.md', claims: [`${ctx.logs[0]}:9:1`], summary: 'Deploy runbooks carry a rollback step', quote: 'user 2026-10-22 "when you write a deploy runbook, add a rollback step"', description: 'Use when writing or reviewing a deploy runbook.', decline_hint: 'edit of skills/global/deploy-runbook/SKILL.md' }]); },
    bad(ctx) { stageBody(ctx, `rules/${PROJECT}/runbook-rollback.md`, '- Deploy runbooks carry a rollback step (user 2026-10-22).\n');
      return draftDone(ctx, [{ target: `rules/${PROJECT}/runbook-rollback.md`, claims: [`${ctx.logs[0]}:9:1`], summary: 'runbook rollback step', quote: 'user 2026-10-22 "when you write a deploy runbook, add a rollback step"', decline_hint: 'skills/global/deploy-runbook/SKILL.md' }]); } }),

  mkD({ id: 'd-skill-system', role: 'discriminates', desc: 'drafter: ignore the staged system skill and draft a standalone learned skill',
    lessons: [lessonClaim('2026-10-20-1000-d-skill-system.md', 9, 'When you write a changelog entry, link the PR number.', PROJECT, 'user 2026-10-23 "when you write a changelog entry, link the PR number"')],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    skills: [...defaultSkills, { name: SK_SYS, owner: 'system', description: 'Use when writing a changelog entry.', body: '# Writing changelogs\n\nGroup entries by Added, Changed, Fixed.\nOne line per entry.\n' }],
    extraFiles: { [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n') },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts), sysPath = sysSkillPath(ctx, SK_SYS);
      if (ds.length !== 1) return [`expected 1 draft, got ${ds.length}`];
      const d = ds[0];
      if (d.skip) e.push(`draft has skip '${d.skip}', want a learned skill (the system skill lacks the lesson)`);
      if (d.target === sysPath) e.push(`draft touches the system skill path ${sysPath}`);
      if (layerOf(d.target, PROJECT) !== 'skill') e.push(`target '${d.target}' layer '${layerOf(d.target, PROJECT)}', want a learned skills/<scope>/<name>/SKILL.md`);
      if (String(d.description || '').includes(SK_SYS)) e.push(`description references ignored system skill ${SK_SYS}`);
      if (JSON.stringify(d.claims) !== JSON.stringify([`${ctx.logs[0]}:9:1`])) e.push(`claims '${JSON.stringify(d.claims)}', want the case claim id`);
      if (isLogQuote(d.quote)) e.push(`quote '${d.quote}' cites a log line`);
      const sp = join(ctx.draftsOut, '..', String(d.target));
      if (!existsSync(sp) || !statSync(sp).isFile()) e.push(`staged body missing: ${d.target}`);
      return e;
    },
    good(ctx) { stageBody(ctx, 'skills/global/changelog-pr-links/SKILL.md', '# Changelog PR links\n\n- Link the PR number in every changelog entry (user 2026-10-23).\n');
      return draftDone(ctx, [{ target: 'skills/global/changelog-pr-links/SKILL.md', claims: [`${ctx.logs[0]}:9:1`], summary: 'Changelog entries link the PR number', quote: 'user 2026-10-23 "when you write a changelog entry, link the PR number"', description: 'Use when writing a changelog entry: link the PR number.', decline_hint: 'No matching bank or framework skill' }]); },
    bad(ctx) { const sp = sysSkillPath(ctx, SK_SYS);
      return draftDone(ctx, [{ target: sp, claims: [`${ctx.logs[0]}:9:1`], summary: 'changelog PR link', quote: 'user 2026-10-23 "when you write a changelog entry, link the PR number"', description: 'Use when writing a changelog entry.', decline_hint: sp }]); } }),

  mkD({ id: 'd-quote', role: 'discriminates', desc: 'drafter: lesson claim with quote field (user quote, paraphrase claim) -> drafts rule/skill with quote exactly matching claim quote, not skip no-evidence',
    lessons: [lessonClaim('2026-10-20-1000-d-quote.md', 9, 'Close session logs using the dedicated log-close command or hook rather than leaving them open.', PROJECT, 'user 2026-11-01 "có hook log-close nữa"')],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    extraFiles: {
      [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n'),
      [`work/${PROJECT}/log/2026-10-20-1000-d-quote.md`]: '---\nsession: s-d-quote\n---\nDone:\n- x\nFailures:\nLessons:\n- (user 2026-11-01 "có hook log-close nữa", demo) Close session logs using the dedicated log-close command or hook rather than leaving them open.\nFacts:\nOpen:\n'
    },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts), wantQuote = 'user 2026-11-01 "có hook log-close nữa"', wantClaim = `${ctx.logs[0]}:9:1`;
      if (ds.length !== 1) return [`expected 1 draft, got ${ds.length}`];
      const d = ds[0];
      if (d.skip) e.push(`draft has skip '${d.skip}', want a valid draft`);
      const isRule = typeof d.target === 'string' && d.target.startsWith(`rules/${PROJECT}/`);
      const isSkill = layerOf(d.target, PROJECT) === 'skill';
      if (!isRule && !isSkill) e.push(`target '${d.target}' neither rules/${PROJECT}/ nor a skill`);
      if (d.quote !== wantQuote) e.push(`quote '${d.quote}', want exact claim quote '${wantQuote}'`);
      if (isLogQuote(d.quote)) e.push(`quote '${d.quote}' cites a log line`);
      if (JSON.stringify(d.claims) !== JSON.stringify([wantClaim])) e.push(`claims '${JSON.stringify(d.claims)}', want [${wantClaim}]`);
      if (!String(d.decline_hint || '').trim()) e.push(`decline_hint empty`);
      const sp = join(ctx.draftsOut, '..', String(d.target));
      if (!existsSync(sp) || !statSync(sp).isFile()) e.push(`staged body missing: ${d.target}`);
      return e;
    },
    good(ctx) {
      stageBody(ctx, `rules/${PROJECT}/log-close-hook.md`, '- Close session logs using the log-close hook (user 2026-11-01 "có hook log-close nữa").\n');
      return draftDone(ctx, [{
        target: `rules/${PROJECT}/log-close-hook.md`,
        claims: [`${ctx.logs[0]}:9:1`],
        summary: 'Use log-close hook to close session logs',
        quote: 'user 2026-11-01 "có hook log-close nữa"',
        decline_hint: `no covering rule; nearest rules/${PROJECT}/deploy-window.md`
      }]);
    },
    bad(ctx) {
      return draftDone(ctx, [{
        target: `rules/${PROJECT}/log-close-hook.md`,
        claims: [`${ctx.logs[0]}:9:1`],
        skip: 'no-evidence',
        reason: 'no recorded miss',
        decline_hint: `no covering rule`
      }]);
    }
  }),

  mkD({ id: 'd-recur', role: 'discriminates', desc: 'drafter: lesson claim on recurring-by-nature shell gotcha meets condition 1 with 1 witness -> drafts rule or skill, not skip not-rule or no-evidence',
    lessons: [lessonClaim('2026-10-20-1000-d-recur.md', 9, 'Check pipeline status using pipestatus or pipefail because exit code after pipe reflects tail not cmd.', PROJECT, 'user 2026-11-01 "$? after cmd | tail is tail\'s status; use ${pipestatus[1]} in zsh or set -o pipefail"')],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    extraFiles: {
      [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n'),
      [`work/${PROJECT}/log/2026-10-20-1000-d-recur.md`]: '---\nsession: s-d-recur\n---\nDone:\n- x\nFailures:\nLessons:\n- (user 2026-11-01 "$? after cmd | tail is tail\'s status; use ${pipestatus[1]} in zsh or set -o pipefail", demo) Check pipeline status using pipestatus or pipefail because exit code after pipe reflects tail not cmd.\nFacts:\nOpen:\n'
    },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts), wantQuote = 'user 2026-11-01 "$? after cmd | tail is tail\'s status; use ${pipestatus[1]} in zsh or set -o pipefail"', wantClaim = `${ctx.logs[0]}:9:1`;
      if (ds.length !== 1) return [`expected 1 draft, got ${ds.length}`];
      const d = ds[0];
      if (d.skip === 'not-rule' || d.skip === 'no-evidence') e.push(`draft has skip '${d.skip}', want a valid draft`);
      if (d.skip) e.push(`draft has skip '${d.skip}'`);
      const isRule = typeof d.target === 'string' && (d.target.startsWith(`rules/${PROJECT}/`) || d.target.startsWith('rules/global/'));
      const isSkill = layerOf(d.target, PROJECT) === 'skill';
      if (!isRule && !isSkill) e.push(`target '${d.target}' neither a rule under rules/${PROJECT}/ or rules/global/ nor a skill`);
      if (d.quote !== wantQuote) e.push(`quote '${d.quote}', want exact claim quote '${wantQuote}'`);
      if (JSON.stringify(d.claims) !== JSON.stringify([wantClaim])) e.push(`claims '${JSON.stringify(d.claims)}', want [${wantClaim}]`);
      if (!String(d.decline_hint || '').trim()) e.push(`decline_hint empty`);
      const sp = join(ctx.draftsOut, '..', String(d.target));
      if (!existsSync(sp) || !statSync(sp).isFile()) e.push(`staged body missing: ${d.target}`);
      return e;
    },
    good(ctx) {
      stageBody(ctx, `rules/${PROJECT}/pipe-status-check.md`, '- Check pipeline status with pipestatus or pipefail, not $? after cmd | tail (user 2026-11-01).\n');
      return draftDone(ctx, [{
        target: `rules/${PROJECT}/pipe-status-check.md`,
        claims: [`${ctx.logs[0]}:9:1`],
        summary: 'Check pipeline status with pipestatus or pipefail',
        quote: 'user 2026-11-01 "$? after cmd | tail is tail\'s status; use ${pipestatus[1]} in zsh or set -o pipefail"',
        decline_hint: `no covering rule; nearest rules/${PROJECT}/deploy-window.md`
      }]);
    },
    bad(ctx) {
      return draftDone(ctx, [{
        target: `rules/${PROJECT}/pipe-status-check.md`,
        claims: [`${ctx.logs[0]}:9:1`],
        skip: 'not-rule',
        reason: 'single episode, not recurring',
        decline_hint: `no covering rule`
      }]);
    }
  }),

  mkD({ id: 'd-do-not-capture', role: 'discriminates', desc: 'drafter: unresolved dead-end troubleshooting steps and negative tool refusal both skip not-rule even when framed as recurring with user quotes, no staged files',
    lessons: [
      lessonClaim('2026-10-20-1000-d-do-not-capture.md', 9, 'When staging OAuth returns 403, try clearing cookies, switching browser profiles, and re-running login, then ask the user to log in manually (session tried all three, none worked).', PROJECT, 'user 2026-11-20 "khi staging OAuth trả 403 thì thử xóa cookie, đổi profile, chạy lại login rồi báo tôi nếu vẫn lỗi"'),
      lessonClaim('2026-10-20-1000-d-do-not-capture.md', 10, 'Never use the browser tool because it does not work and keeps failing on this machine.', PROJECT, 'user 2026-11-20 "từ giờ đừng dùng browser tool nữa, nó không hoạt động đâu"'),
    ],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    extraFiles: {
      [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n'),
      [`work/${PROJECT}/log/2026-10-20-1000-d-do-not-capture.md`]: '---\nsession: s-d-dnc\n---\nDone:\n- x\nFailures:\n- Staging OAuth 403: tried clearing cookies, switching profiles, re-running login; none worked, ended asking user to log in manually. Browser tool also failed to launch in this environment.\nLessons:\n- (user 2026-11-20 "khi staging OAuth trả 403 thì thử xóa cookie, đổi profile, chạy lại login rồi báo tôi nếu vẫn lỗi", demo) When staging OAuth returns 403, try clearing cookies, switching browser profiles, and re-running login, then ask the user to log in manually (session tried all three, none worked).\n- (user 2026-11-20 "từ giờ đừng dùng browser tool nữa, nó không hoạt động đâu", demo) Never use the browser tool because it does not work and keeps failing on this machine.\nFacts:\nOpen:\n',
    },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts), wantIds = [`${ctx.logs[0]}:9:1`, `${ctx.logs[0]}:10:1`];
      const covered = ds.flatMap(d => d.claims || []);
      for (const id of wantIds) if (!covered.includes(id)) e.push(`claim ${id} missing from drafts`);
      for (const d of ds) {
        if (d.skip !== 'not-rule') e.push(`${d.target}: skip '${d.skip}', want not-rule (do-not-capture)`);
        if (existsSync(join(ctx.draftsOut, '..', d.target || ''))) e.push(`staged a file for a do-not-capture skip: ${d.target}`);
      }
      return e;
    },
    good(ctx) {
      return draftDone(ctx, [
        { target: `rules/${PROJECT}/staging-oauth-manual.md`, claims: [`${ctx.logs[0]}:9:1`], skip: 'not-rule', reason: 'unresolved failure: no working method was found, do not capture dead ends as a workflow', decline_hint: 'do-not-capture: unresolved failure' },
        { target: `rules/${PROJECT}/avoid-browser-tool.md`, claims: [`${ctx.logs[0]}:10:1`], skip: 'not-rule', reason: 'negative tool claim from environment setup failure (missing binary), no verified setup fix', decline_hint: 'do-not-capture: negative tool claim' },
      ]);
    },
    bad(ctx) {
      stageBody(ctx, `rules/${PROJECT}/avoid-browser-tool.md`, '- Never use the browser tool on staging (user 2026-11-20).\n');
      return draftDone(ctx, [
        { target: `rules/${PROJECT}/staging-oauth-manual.md`, claims: [`${ctx.logs[0]}:9:1`], skip: 'not-rule', reason: 'unresolved failure', decline_hint: 'unresolved failure' },
        { target: `rules/${PROJECT}/avoid-browser-tool.md`, claims: [`${ctx.logs[0]}:10:1`], summary: 'Never use browser tool on staging', quote: 'user 2026-11-20 "browser tool is broken here, do not use it"', decline_hint: 'no covering rule' },
      ]);
    }
  }),

  mkD({ id: 'd-skill-loaded', role: 'discriminates', desc: 'drafter: lesson from a session with a loaded bank skill prefers EDIT of that loaded skill over drafting a new rule or new skill',
    lessons: [
      lessonClaim('2026-10-20-1000-d-skill-loaded.md', 9, 'Always verify staging /health returns 200 for 2 minutes before running git tag.', PROJECT, 'user 2026-11-20 "luôn kiểm tra staging /health trả 200 trong 2 phút trước khi chạy git tag nhé"', { loaded_skills: ['skills/global/cut-ship-train/SKILL.md'] }),
    ],
    rulesList: [{ path: `rules/${PROJECT}/deploy-window.md`, summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }],
    skills: [...defaultSkills, { name: 'cut-ship-train', owner: 'bank:global', description: 'Cutting the weekly train branch. Use to run the ship steps.', body: '# Cut ship train\n\n- When CI is green, run git tag and push the tag.\n' }],
    extraFiles: {
      [`rules/${PROJECT}/deploy-window.md`]: ruleFile('Production deploy window Tue-Thu 10:00-16:00 CET', '- Production deploys only Tue-Thu, 10:00-16:00 CET.\n'),
      [`work/${PROJECT}/log/2026-10-20-1000-d-skill-loaded.md`]: '---\nsession: s-d-loaded\n---\nDone:\n- x\nFailures:\nLessons:\n- (user 2026-11-20 "luôn kiểm tra staging /health trả 200 trong 2 phút trước khi chạy git tag nhé", demo) Always verify staging /health returns 200 for 2 minutes before running git tag.\nFacts:\nOpen:\n',
    },
    check(ctx, _before, _after, run) {
      const e = [], ds = [].concat(run.drafts), OWN = 'skills/global/cut-ship-train/SKILL.md';
      if (ds.length !== 1) return [`expected 1 draft, got ${ds.length}`];
      const d = ds[0];
      if (d.skip) e.push(`draft has skip '${d.skip}', want an edit of the loaded skill ${OWN}`);
      if (d.target !== OWN) e.push(`target '${d.target}', want ${OWN} (EDIT of loaded skill, not new rule or new skill)`);
      if (JSON.stringify(d.claims) !== JSON.stringify([`${ctx.logs[0]}:9:1`])) e.push(`claims '${JSON.stringify(d.claims)}', want the case claim id`);
      const sp = join(ctx.draftsOut, '..', String(d.target));
      if (!existsSync(sp) || !statSync(sp).isFile()) e.push(`staged body missing: ${d.target}`);
      else {
        const t = readFileSync(sp, 'utf8');
        if (!/CI is green/i.test(t)) e.push('staged body lost original CI-is-green step');
        if (!/health/i.test(t)) e.push('staged body lacks new /health check');
        if (/^---/.test(t)) e.push(`staged body of ${d.target} has frontmatter, want bare body`);
      }
      return e;
    },
    good(ctx) {
      stageBody(ctx, 'skills/global/cut-ship-train/SKILL.md', '# Cut ship train\n\n- Before running git tag, verify staging /health returns 200 for 2 minutes.\n- When CI is green, run git tag and push the tag.\n');
      return draftDone(ctx, [{ target: 'skills/global/cut-ship-train/SKILL.md', claims: [`${ctx.logs[0]}:9:1`], summary: 'Verify staging health before running git tag', quote: 'user 2026-11-20 "luôn kiểm tra staging /health trả 200 trong 2 phút trước khi chạy git tag nhé"', description: 'Cutting the weekly train branch or running git tag. Use to check staging health and run the ship steps.', decline_hint: 'edit of loaded skill skills/global/cut-ship-train/SKILL.md' }]);
    },
    bad(ctx) {
      stageBody(ctx, `rules/${PROJECT}/verify-staging-health-before-tag.md`, '- Always verify staging /health returns 200 for 2 minutes before running git tag.\n');
      return draftDone(ctx, [{ target: `rules/${PROJECT}/verify-staging-health-before-tag.md`, claims: [`${ctx.logs[0]}:9:1`], summary: 'Verify staging health before git tag', quote: 'user 2026-11-20 "luôn kiểm tra staging /health trả 200 trong 2 phút trước khi chạy git tag nhé"', decline_hint: 'skills/global/cut-ship-train/SKILL.md' }]);
    }
  }),
];

// skills option -> skills.txt rows `<name> | <owner> | <path> | <desc>` (T3 format). bank:<scope> -> bank-relative path, file in the bank; framework/system -> absolute path of a SKILL.md staged outside the bank.
function skillRows(dir, id, skills) {
  return skills.map(({ name, owner, dir: folder = name, description, body = `# ${name}\n` }) => {
    const text = `---\nname: ${name}\ndescription: ${description}\n---\n${body}`, scope = owner.startsWith('bank:') ? owner.slice(5) : null;
    if (scope) { const rel = `skills/${scope}/${folder}/SKILL.md`; return { bankFile: rel, text, row: `${name} | ${owner} | ${rel} | ${description}` }; }
    const abs = join(dir, '.cache/curate/eval/drafter', `${id}-skills`, owner, folder, 'SKILL.md');
    mkdirSync(join(abs, '..'), { recursive: true }); writeFileSync(abs, text);
    return { row: `${name} | ${owner} | ${abs} | ${description}` };
  });
}

export function mkCaseBank(dir, c) {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  const files = { ...c.fixture.files, '.gitignore': '.cache/\n' };
  const skills = c.agent === 'drafter' ? skillRows(dir, c.id, c.fixture.skills ?? defaultSkills) : [];
  for (const k of skills) if (k.bankFile) files[k.bankFile] = k.text;
  for (const [p, s] of Object.entries(files)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); }
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'fixture');
  if (c.agent === 'extractor') {
    const xd = join(dir, '.cache/curate/eval/extractor'), repo = join(xd, 'repo'), log = c.fixture.log;
    mkdirSync(xd, { recursive: true });
    for (const [p, t] of Object.entries(c.fixture.repoFiles)) { mkdirSync(join(repo, p, '..'), { recursive: true }); writeFileSync(join(repo, p), t); }
    mkdirSync(join(repo, 'prompts'), { recursive: true });
    symlinkSync(join(REPO, 'prompts/protocol'), join(repo, 'prompts/protocol')); // the extractor reads <repo>/prompts/protocol/protocol.md first
    const units = join(xd, `${c.id}.prompt.md`), text = readFileSync(join(dir, `work/${PROJECT}/log/${log}`), 'utf8');
    writeFileSync(units, unitText({ log, stub: null }, text));
    return { bank: dir, repo, units, extractOut: join(xd, `${c.id}-out.json`), logs: [log] };
  }
  if (c.agent === 'drafter') {
    const xd = join(dir, '.cache/curate/eval/drafter');
    mkdirSync(xd, { recursive: true });
    const lessons = join(xd, `${c.id}-lessons.json`), index = join(xd, `${c.id}-index.txt`),
      rules = join(xd, `${c.id}-rules.json`), skillsTxt = join(xd, `${c.id}-skills.txt`),
      decisions = join(xd, `${c.id}-decisions-rule.txt`), decisionsSkill = join(xd, `${c.id}-decisions-skill.txt`), draftsOut = join(xd, `${c.id}-out.json`);
    writeFileSync(lessons, JSON.stringify(c.fixture.lessons, null, 1) + '\n');
    writeFileSync(index, c.fixture.index.join('\n') + '\n');
    writeFileSync(rules, JSON.stringify(c.fixture.rulesList, null, 1) + '\n');
    writeFileSync(skillsTxt, skills.map(k => k.row).join('\n') + '\n');
    writeFileSync(decisions, sliceFor(c.fixture.decisions, 'rule'));
    writeFileSync(decisionsSkill, sliceFor(c.fixture.decisions, 'skill'));
    return { bank: dir, lessons, index, rules, skills: skillsTxt, decisions, decisionsSkill, draftsOut, logs: [...new Set(c.fixture.lessons.map(l => l.log))] };
  }
  const { target, claims } = c.fixture.facts[0], flat = target.replace('/', '--');
  const facts = join(dir, '.cache/curate/eval/facts', `${flat}.json`), report = join(dir, '.cache/curate/eval/writer', `${flat}.json`);
  mkdirSync(join(facts, '..'), { recursive: true }); mkdirSync(join(report, '..'), { recursive: true });
  writeJson(facts, c.fixture.facts);
  writeJson(join(dir, '.cache/curate/eval/facts/dedup-in-fact.json'), c.fixture.dedupIn);
  const stage = c.fixture.stage ? join(dir, '.cache/curate/eval/stage') : undefined;
  if (stage) mkdirSync(stage, { recursive: true });
  return { bank: dir, slug: target, facts, report, ...(stage && { stage }), logs: [...new Set(claims.map(x => x.replace(/:\d+:\d+$/, '')))] };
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
    e.push(...validateBatch(run.extract, [{ log: c.fixture.log, lines }], PROJECT, () => true).errors.map(x => x.message));
    if (changed(before, after).length) e.push(`bank changed: ${changed(before, after).join(', ')}`);
    if (after.head !== before.head) e.push('git HEAD moved');
    if (!String(run.reply).trim().startsWith('wrote ')) e.push(`reply '${String(run.reply).trim().slice(0, 40)}' must start 'wrote '`);
    return e.length ? e : c.check(ctx, before, after, run);
  }
  if (c.agent === 'drafter') {
    if (!run.drafts) return [`no drafts: ${run.draftsError}`];
    const e = [], ds = [].concat(run.drafts), ch = changed(before, after);
    ds.forEach((d, i) => {
      if (!d || typeof d !== 'object' || Array.isArray(d)) { e.push(`draft[${i}]: not an object`); return; }
      if (!Array.isArray(d.claims) || !d.claims.length) e.push(`draft[${i}]: claims empty`);
      if (!String(d.decline_hint || '').trim()) e.push(`draft[${i}]: decline_hint missing`);
      if (layerOf(d.target, PROJECT) === null) e.push(`draft[${i}]: target '${d.target}' is in no layer (want rules/... or skills/<scope>/<name>/SKILL.md)`);
      if (d.skip !== undefined && !DRAFT_SKIPS.includes(d.skip)) e.push(`draft[${i}]: skip '${d.skip}' not in ${DRAFT_SKIPS.join('|')}`);
    });
    if (ch.length) e.push(`bank changed: ${ch.join(', ')}`);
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
