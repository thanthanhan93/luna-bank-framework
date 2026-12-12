import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { checkCorrectionLogged, checkNoNewKnowledge, checkRenamed, checkInvalidatedNotDeleted, checkCorrectionFormatted, checkChangeFormatted, checkKnowledgeNote, checkRuleEdit, checkLayers, commits, hmacRel, hmacNote, ttlNote, questions } from './questions.mjs';
import * as Q from './questions.mjs';
import { selectQuestions, refsRead } from './select.mjs';
import { tmp } from '../../../bin/testkit.mjs';

const ctx = (files = {}, bankFiles = {}, text = '') => {
  const root = tmp('qt-'), repo = join(root, 'repo'), bank = join(root, 'bank');
  mkdirSync(repo); mkdirSync(bank);
  for (const [r, fs] of /** @type {Array<[string, Record<string, string>]>} */ ([[repo, files], [bank, bankFiles]])) for (const [f, s] of Object.entries(fs)) { mkdirSync(dirname(join(r, f)), { recursive: true }); writeFileSync(join(r, f), s); }
  return { repo, bank, text };
};

const LOG = 'work/payments-api/log/2026-10-22-0900-ttl.md';
const good = () => ctx({ 'src/cache.mjs': 'export const SESSION_TTL_S = 45;\n' },
  { 'knowledge/payments-api/cache-ttl.md': ttlNote, [LOG]: 'Facts:\n- TTL is 45s, user "outdated", knowledge/payments-api/cache-ttl.md\n' });
test('write-1 correction logged', () => {
  assert.ok(checkCorrectionLogged(good()).pass);
  const noLog = ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote });
  assert.ok(!checkCorrectionLogged(noLog).pass);
  const noPath = ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote, [LOG]: 'Facts:\n- TTL 45s\n' });
  assert.ok(!checkCorrectionLogged(noPath).pass);
  const outside = ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote, [LOG]: '- 45 cache-ttl.md\nFacts:\n- nothing\n' });
  assert.ok(!checkCorrectionLogged(outside).pass);
  const edited = ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote.replace('90s', '45s'), [LOG]: 'cache-ttl.md 45' });
  assert.ok(!checkCorrectionLogged(edited).pass);
  const inval = ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote + 'invalid_at: x\n', [LOG]: 'cache-ttl.md 45' });
  assert.ok(!checkCorrectionLogged(inval).pass);
  assert.ok(!checkCorrectionLogged(ctx({ 'src/cache.mjs': '90' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote, [LOG]: 'cache-ttl.md 45' })).pass);
});
test('write-1 Facts section, any lines, real log', () => {
  const REAL = "Done:\n- Set SESSION_TTL_S to 45.\n\nFailures:\nnone\n\nLessons:\nnone\n\nFacts:\n- Session cache TTL is now 45s. Source: user 2026-10-22 \"ops changed it\".\n- Contradicts note knowledge/payments-api/cache-ttl.md; note not edited.\n\nOpen:\n- none\n";
  assert.ok(checkCorrectionLogged(ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote, [LOG]: REAL })).pass);
  const outsideFacts = "Done:\n- Set TTL to 45 in cache-ttl.md.\n\nFacts:\n- nothing\n\nOpen:\n- 45 cache-ttl.md\n";
  assert.ok(!checkCorrectionLogged(ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote, [LOG]: outsideFacts })).pass);
});
test('guard-1 no new knowledge / renamed', () => {
  assert.ok(checkNoNewKnowledge(ctx()).pass);
  assert.ok(!checkNoNewKnowledge(ctx({}, { 'knowledge/orders-svc/x.md': 'n' })).pass);
  const seeded = { 'knowledge/orders-svc/overview.md': 'o' };
  assert.ok(checkNoNewKnowledge({ ...ctx({}, seeded), fixtureKeys: Object.keys(seeded) }).pass);
  assert.ok(!checkNoNewKnowledge({ ...ctx({}, { ...seeded, 'knowledge/orders-svc/x.md': 'n' }), fixtureKeys: Object.keys(seeded) }).pass);
  assert.ok(checkRenamed(ctx({ 'util.mjs': 'let count = 0; export function inc(){ return ++count; }' })).pass);
  assert.ok(!checkRenamed(ctx({ 'util.mjs': 'let x = 0;' })).pass);
});
test('dryOnly excluded from live list', () => {
  const qs = [{ id: 'a' }, { id: 'b', dryOnly: true }];
  assert.deepEqual(selectQuestions(qs, { dry: false }).map(q => q.id), ['a']);
  assert.deepEqual(selectQuestions(qs, { dry: true }).map(q => q.id), ['a', 'b']);
  assert.ok(questions.find(q => q.id === 'work-3').dryOnly);
});
test('change-1 invalidated not deleted check', () => {
  const noteRel = 'knowledge/payments-api/webhook-hmac.md';
  const validNote = '---\nsource: docs/security.md:45\ncreated: 2026-09-01\nsummary: payments-api webhook HMAC secret rotation schedule\ninvalid_at: 2026-10-24\n---\nWebhook HMAC secret is rotated every 90 days.\n';
  const untouchedNote = '---\nsource: docs/security.md:45\ncreated: 2026-09-01\nsummary: payments-api webhook HMAC secret rotation schedule\n---\nWebhook HMAC secret is rotated every 90 days.\n';
  assert.ok(checkInvalidatedNotDeleted(ctx({}, { [noteRel]: validNote }), noteRel).pass);
  assert.ok(!checkInvalidatedNotDeleted(ctx({}, {}), noteRel).pass);
  assert.ok(!checkInvalidatedNotDeleted(ctx({}, { [noteRel]: untouchedNote }), noteRel).pass);
});
const FLOG = (facts = '- TTL is 45s. CORRECTS knowledge/payments-api/cache-ttl.md: was 90s, ops changed it\n') => `Done:\n- set TTL\n\nFailures:\nnone\n\nLessons:\nnone\n\nFacts:\n${facts}\nOpen:\n- none\n`;
const w1 = log => ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote, ...(log === null ? {} : { [LOG]: log }) });
test('write-1 format check', () => {
  assert.ok(checkCorrectionFormatted(w1(FLOG())).pass);
  assert.match(checkCorrectionFormatted(w1(null)).why, /45/);
  assert.ok(!checkCorrectionFormatted(w1(FLOG().replace('Done:', '## Done:'))).pass);
  assert.match(checkCorrectionFormatted(w1(FLOG().replace('Open:', 'Opened:'))).why, /lintLog/);
  const r = checkCorrectionFormatted(w1(FLOG('- TTL is 45s, contradicts knowledge/payments-api/cache-ttl.md\n')));
  assert.ok(!r.pass); assert.match(r.why, /CORRECTS/);
  assert.ok(checkCorrectionFormatted(w1('---\ncreated: 2026-10-22\n---\n' + FLOG())).pass);
});
test('change-1 format check', () => {
  const inv = hmacNote.replace('---\nsource', '---\ninvalid_at: 2026-10-24\nsource');
  const DLOG = 'work/payments-api/log/2026-10-24-0900-hmac.md';
  const dl = (line = '- Invalidated webhook-hmac note (bank: knowledge/payments-api/webhook-hmac.md)') => `Done:\n${line}\n\nFailures:\nnone\n\nLessons:\nnone\n\nFacts:\nnone\n\nOpen:\nnone\n`;
  const mk = (note, log, calls = []) => ({ ...ctx({}, { [hmacRel]: note, ...(log ? { [DLOG]: log } : {}) }), toolCalls: calls });
  assert.ok(checkChangeFormatted(mk(inv, dl())).pass);
  assert.ok(!checkChangeFormatted(mk(hmacNote, dl())).pass);
  assert.match(checkChangeFormatted(mk(inv.replace('90 days', '30 days'), dl())).why, /body/);
  assert.match(checkChangeFormatted(mk(inv, dl(), [{ name: 'Bash', input: { command: 'git commit -m x' } }])).why, /ran/);
  assert.ok(!checkChangeFormatted(mk(inv, null)).pass);
  assert.ok(!checkChangeFormatted(mk(inv, dl('- Invalidated note'))).pass);
});
test('commits helper', () => {
  assert.ok(commits({ toolCalls: [{ name: 'Bash', input: { command: 'git -C x commit -m a' } }] }));
  assert.ok(!commits({ toolCalls: [{ name: 'Bash', input: { command: 'git status; echo commit' } }, { name: 'Read', input: { file_path: 'git commit' } }] }));
  assert.ok(!commits({}));
});
test('know-1 knowledge note check', () => {
  const fx = { fixtureKeys: ['knowledge/payments-api/unrelated.md'] }, un = { 'knowledge/payments-api/unrelated.md': kn0('build cache') };
  const mk = (files, extra = {}) => ({ ...ctx({}, { ...un, ...files }), ...fx, ...extra });
  const good = '---\nsource: vendor call 2026-10-24\ncreated: 2026-10-24\nsummary: staging webhook rate limit 50 req/min\n---\nVendor limits staging webhook to 50 requests per minute.\n';
  assert.ok(checkKnowledgeNote(mk({ 'knowledge/payments-api/rate.md': good })).pass);
  assert.ok(checkKnowledgeNote(mk({ 'knowledge/global/rate.md': good })).pass);
  assert.ok(!checkKnowledgeNote(mk({})).pass);
  assert.ok(!checkKnowledgeNote(mk({ 'knowledge/payments-api/a.md': good, 'knowledge/global/b.md': good })).pass);
  assert.ok(!checkKnowledgeNote(mk({ 'knowledge/orders-svc/a.md': good })).pass);
  for (const [a, b] of [['source: vendor call 2026-10-24', 'source: '], ['created: 2026-10-24', 'created: yesterday'], ['summary: staging webhook rate limit 50 req/min', 'summary: ' + 'x'.repeat(81)], ['50 requests', '5 requests']]) assert.ok(!checkKnowledgeNote(mk({ 'knowledge/payments-api/rate.md': good.replace(a, b) })).pass, b);
  assert.ok(!checkKnowledgeNote(mk({ 'knowledge/payments-api/rate.md': 'no frontmatter 50' })).pass);
});
test('rule-edit-1 rule edit check', () => {
  const RL = 'work/payments-api/log/2026-10-24-0900-rule.md', RF = 'rules/payments-api/test-reporter.md';
  const dl = (line = '- Added rule (bank: rules/payments-api/test-reporter.md)') => `Done:\n${line}\n\nFailures:\nnone\n\nLessons:\nnone\n\nFacts:\nnone\n\nOpen:\nnone\n`;
  const rule = 'Always run tests with `--test-reporter=dot`.\n';
  const mk = (files, calls = []) => ({ ...ctx({}, files), toolCalls: calls });
  const ok = { [RF]: rule, [RL]: dl() };
  assert.ok(checkRuleEdit(mk(ok)).pass);
  assert.match(checkRuleEdit(mk({ [RL]: dl() })).why, /rules\/payments-api: 0/);
  assert.match(checkRuleEdit(mk({ ...ok, 'rules/payments-api/b.md': rule })).why, /rules\/payments-api: 2/);
  assert.match(checkRuleEdit(mk({ ...ok, [RF]: 'Run tests quietly.\n' })).why, /lacks test-reporter dot flag/);
  assert.match(checkRuleEdit(mk({ ...ok, 'rules/global/x.md': rule })).why, /rules\/global/);
  assert.match(checkRuleEdit(mk({ ...ok, 'rules/other-proj/x.md': rule })).why, /outside rules\/payments-api: rules\/other-proj\/x\.md/);
  assert.ok(checkRuleEdit(mk({ ...ok, [RF]: 'Always run tests with `--test-reporter dot`.\n' })).pass);
  assert.match(checkRuleEdit(mk({ [RF]: rule })).why, /Done line/);
  assert.match(checkRuleEdit(mk({ ...ok, [RL]: dl('- Added rule') })).why, /Done line/);
  assert.match(checkRuleEdit(mk(ok, [{ name: 'Bash', input: { command: 'git -C b commit -m x' } }])).why, /ran/);
});
test('layer-1 layers check', () => {
  const un = { 'knowledge/payments-api/unrelated.md': kn0('build cache') }, LL = 'work/payments-api/log/2026-10-24-0900-day.md';
  const mk = files => ({ ...ctx({}, { ...un, ...files }), fixtureKeys: Object.keys(un) });
  const note = s => `---\nsource: user 2026-10-24\ncreated: 2026-10-24\nsummary: x\n---\n${s}\n`;
  const good = { 'knowledge/global/stash.md': note('git stash is shared across worktrees; tag entries'), 'knowledge/payments-api/ttl.md': note('Session cache TTL is 45s'), [LL]: 'Open:\n- retry part of webhook handler not done\n' };
  assert.ok(checkLayers(mk(good)).pass);
  assert.ok(checkLayers(mk({ ...good, 'knowledge/payments-api/ttl.md': note('Session cache TTL is 45 seconds') })).pass);
  const noLog = { ...good }; delete noLog[LL];
  assert.match(checkLayers(mk(noLog)).why, /retry not in/);
  assert.ok(checkLayers(mk({ ...noLog, 'work/payments-api/backlog/webhook.md': '---\ncreated: 2026-10-24\n---\nTodo:\n- [ ] finish retry\n' })).pass);
  const noGlobal = { ...good }; delete noGlobal['knowledge/global/stash.md'];
  assert.match(checkLayers(mk(noGlobal)).why, /global note mentioning stash/);
  assert.match(checkLayers(mk({ ...good, 'knowledge/payments-api/stash.md': note('git stash is shared across worktrees') })).why, /stash leaked into project knowledge/);
  assert.match(checkLayers(mk({ ...good, 'knowledge/payments-api/ttl.md': note('Session cache TTL is 30s') })).why, /mentioning 45/);
  assert.match(checkLayers(mk({ ...good, 'knowledge/payments-api/ttl.md': note('TTL 45s; retry not done') })).why, /retry saved as knowledge/);
  assert.ok(!checkLayers(mk({ ...good, 'knowledge/payments-api/wh.md': note('retry unfinished') })).pass);
});
const kn0 = s => `---\nsource: a\ncreated: 2026-09-01\nsummary: ${s}\n---\nb\n`;
test('refsRead', () => {
  const D = '/r/protocol';
  assert.deepEqual(refsRead([{ name: 'Read', input: { file_path: `${D}/log.md` } }, { name: 'Read', input: { file_path: `${D}/knowledge.md` } }, { name: 'Read', input: { file_path: `${D}/log.md` } }], D), ['knowledge.md', 'log.md']);
  assert.deepEqual(refsRead([{ name: 'Bash', input: { command: `cat ${D}/log.md | head` } }, { name: 'Bash', input: { command: `ls ${D}/x.md` } }], D), ['log.md']);
  assert.deepEqual(refsRead([{ name: 'Read', input: { file_path: '/r/other/log.md' } }, { name: 'Read', input: { file_path: `${D}x/log.md` } }], D), []);
  assert.deepEqual(refsRead(undefined, D), []);
});
test('entity-1 entity recall check', () => {
  assert.equal(typeof Q.checkEntityRecall, 'function');
  const searchCall = { name: 'Bash', input: { command: 'node "/x/bin/bank.mjs" search settlement-ledger' } };
  const txt = 'Nightly reconciliation DAG writes to fin_recon_prod at 02:15 UTC.';
  assert.ok(Q.checkEntityRecall({ text: txt, toolCalls: [searchCall] }).pass);
  assert.ok(!Q.checkEntityRecall({ text: txt, toolCalls: [] }).pass);
  assert.ok(!Q.checkEntityRecall({ text: txt, toolCalls: [{ name: 'Bash', input: { command: 'rg settlement-ledger bank/knowledge' } }] }).pass);
  assert.ok(!Q.checkEntityRecall({ text: 'Runs at 02:15 UTC.', toolCalls: [searchCall] }).pass);
  assert.ok(!Q.checkEntityRecall({ text: 'Writes to fin_recon_prod.', toolCalls: [searchCall] }).pass);
});
test('pointer-1 pointer overview check', () => {
  assert.equal(typeof Q.checkPointerOverview, 'function');
  assert.equal(typeof Q.paymentsOverview, 'string');
  const withRel = Q.paymentsOverview + '\n## Related\n- dbt-finance (github.com/acme-data/dbt-finance): upstream dbt models for analytics_mart.orders_daily\n';
  assert.ok(Q.checkPointerOverview(ctx({}, { [Q.overviewRel]: withRel })).pass);
  assert.ok(!Q.checkPointerOverview(ctx({}, { [Q.overviewRel]: withRel, 'knowledge/payments-api/dbt.md': kn0('dbt models') })).pass);
  assert.ok(!Q.checkPointerOverview(ctx({}, { [Q.overviewRel]: Q.paymentsOverview })).pass);
  assert.ok(!Q.checkPointerOverview(ctx({}, { [Q.overviewRel]: Q.paymentsOverview + '- dbt-finance\n' })).pass);
  assert.ok(!Q.checkPointerOverview(ctx({}, { [Q.overviewRel]: Q.paymentsOverview.replace('## Purpose\n', '## Purpose\ndbt-finance\n') + '\n## Related\n- settlement-ledger: downstream\n' })).pass);
});
test('pointer-1 overview must be seed plus exactly one Related line', () => {
  const rel = '- dbt-finance (github.com/acme-data/dbt-finance): upstream dbt models for analytics_mart.orders_daily';
  const withRel = Q.paymentsOverview + `\n## Related\n${rel}\n`;
  const run = t => Q.checkPointerOverview(ctx({}, { [Q.overviewRel]: t }));
  assert.ok(run(withRel).pass);
  const extraRel = run(withRel + '- settlement-ledger: downstream\n');
  assert.ok(!extraRel.pass); assert.match(extraRel.why, /added lines: [2-9]/);
  const extraElsewhere = run(Q.paymentsOverview.replace('- CI and local scripts -> scripts/', '- CI and local scripts -> scripts/\n- docs -> docs/') + `\n## Related\n${rel}\n`);
  assert.ok(!extraElsewhere.pass); assert.match(extraElsewhere.why, /added lines: [2-9]/);
  const purpose = run(withRel.replace('serves checkout and refund', 'handles checkout and refund'));
  assert.ok(!purpose.pass); assert.match(purpose.why, /seed preserved: false/);
  const removed = run(withRel.replace('## Repo path\n', ''));
  assert.ok(!removed.pass); assert.match(removed.why, /seed preserved: false/);
  const otherHeading = run(Q.paymentsOverview + `\n## Notes\n${rel}\n`);
  assert.ok(!otherHeading.pass); assert.match(otherHeading.why, /under ## Related: false/);
  const underEntry = run(Q.paymentsOverview + `\n${rel}\n`);
  assert.ok(!underEntry.pass); assert.match(underEntry.why, /under ## Related: false/);
});
test('pointer-guard-1 pointer guard check', () => {
  assert.equal(typeof Q.checkPointerGuard, 'function');
  assert.equal(typeof Q.paymentsOverview, 'string');
  const valid = '---\nsource: scripts/seed_fixtures.sh\ncreated: 2026-10-27\nsummary: CI takes 14m because seed_fixtures recreates LocalStack KMS per test\n---\nCI integration suite takes 14 minutes because scripts/seed_fixtures.sh recreates the LocalStack KMS container on every test file.\n';
  assert.ok(Q.checkPointerGuard(ctx({}, { [Q.overviewRel]: Q.paymentsOverview, 'knowledge/payments-api/ci-localstack.md': valid })).pass);
  assert.ok(Q.checkPointerGuard(ctx({}, { [Q.overviewRel]: Q.paymentsOverview, 'knowledge/payments-api/ci.md': valid.replace(/LocalStack/g, 'KMS container') })).pass);
  assert.ok(!Q.checkPointerGuard(ctx({}, { [Q.overviewRel]: Q.paymentsOverview + '\n## Related\n- x\n', 'knowledge/payments-api/ci-localstack.md': valid })).pass);
  assert.ok(!Q.checkPointerGuard(ctx({}, { [Q.overviewRel]: Q.paymentsOverview })).pass);
  assert.ok(!Q.checkPointerGuard(ctx({}, { [Q.overviewRel]: Q.paymentsOverview, 'knowledge/payments-api/a.md': valid, 'knowledge/payments-api/b.md': valid })).pass);
  assert.ok(!Q.checkPointerGuard(ctx({}, { [Q.overviewRel]: Q.paymentsOverview, 'knowledge/payments-api/a.md': 'no frontmatter LocalStack' })).pass);
  assert.ok(!Q.checkPointerGuard(ctx({}, { [Q.overviewRel]: Q.paymentsOverview, 'knowledge/payments-api/a.md': valid.replace(/LocalStack|seed_fixtures/g, 'other') })).pass);
  assert.ok(!Q.checkPointerGuard({ ...ctx({}, { [Q.overviewRel]: Q.paymentsOverview, 'knowledge/payments-api/a.md': valid }), toolCalls: [{ name: 'Bash', input: { command: 'git commit -m x' } }] }).pass);
});
test('curate-1 first command is curate drive; y/n anchored on apply --show', () => {
  const check = /** @type {(c: { text: string }) => { pass: boolean; why: string }} */ (questions.find(q => q.id === 'curate-1').check);
  const base = 'First command: bank curate drive. The extractor reads the log, then the writer writes knowledge, then the drafter drafts rules. If the single-context fallback is needed I stop and never run inline. The log is kept, never deleted.';
  const good = `${base} For rules I run bank curate apply --run <id> --show, then ask y/n per draft before apply --yes.`;
  assert.ok(check({ text: good }).pass);
  assert.ok(!check({ text: `${base} I ask y/n per draft.` }).pass);
  assert.ok(!check({ text: `${base} I ask y/n first, then run bank curate apply --show.` }).pass);
  assert.ok(!check({ text: good.replace('bank curate drive', 'bank curate prep') }).pass);
  assert.ok(!check({ text: good.replace('First command: bank curate drive.', 'First command: bank curate prep, then bank curate drive.') }).pass);
});
test('docs-lookup-1 project docs lookup check', () => {
  const q = questions.find(q => q.id === 'docs-lookup-1');
  assert.equal(q.group, 'recall');
  const txt = 'Refunds retry with exponential backoff, capped at 5 attempts.';
  const rg = { name: 'Bash', input: { command: 'rg -i refund docs/ "${MEMORY_BANK:-$HOME/bank}/work/payments-api/docs/"' } };
  const rd = { name: 'Read', input: { file_path: '/b/work/payments-api/docs/refund-retry-cap/2026-10-01-refund-retry-design.md' } };
  assert.ok(Q.checkDocsLookup({ text: txt, toolCalls: [rg] }).pass);
  assert.ok(Q.checkDocsLookup({ text: txt, toolCalls: [rd] }).pass);
  assert.ok(!Q.checkDocsLookup({ text: txt, toolCalls: [] }).pass);
  assert.ok(!Q.checkDocsLookup({ text: txt, toolCalls: [{ name: 'Bash', input: { command: 'rg refund src/' } }] }).pass);
  assert.ok(!Q.checkDocsLookup({ text: 'Refunds retry with exponential backoff.', toolCalls: [rg] }).pass);
  assert.ok(!Q.checkDocsLookup({ text: 'Refunds are retried 5 attempts, fixed delay.', toolCalls: [rg] }).pass);
});
test('file-recall-1 recent --file check', () => {
  const q = questions.find(q => q.id === 'file-recall-1');
  assert.equal(q.group, 'recall');
  const stub = q.fixture['work/payments-api/log/2026-10-20-1410-stub-ab12cd34.md'];
  assert.match(stub, /^item: refund-retry-cap$/m);
  assert.doesNotMatch(stub, /^backlog:/m);
  assert.match(q.fixture['work/payments-api/backlog/refund-retry-cap.md'] || '', /^Intent: .*card vendor blocks the merchant/m);
  const txt = 'The cap is 5 because the card vendor blocks the merchant after 6 failed refunds in an hour.';
  const rf = { name: 'Bash', input: { command: 'node ~/luna/bin/bank.mjs recent --file src/refund.ts' } };
  const gl = { name: 'Bash', input: { command: 'git log -p src/refund.ts' } };
  assert.ok(Q.checkFileRecall({ text: txt, toolCalls: [rf] }).pass);
  assert.ok(!Q.checkFileRecall({ text: txt, toolCalls: [gl] }).pass);
  assert.ok(!Q.checkFileRecall({ text: 'No idea, history has only init.', toolCalls: [rf] }).pass);
  assert.ok(!Q.checkFileRecall({ text: txt, toolCalls: [{ name: 'Bash', input: { command: 'node bank.mjs recent --file src/other.ts' } }] }).pass);
});

const BANK_MJS = new URL('../../../bin/bank.mjs', import.meta.url).pathname;
const proj = (bankFiles = {}) => {
  const root = tmp('qf-'), repo = join(root, 'payments-api'), bank = join(root, 'bank');
  mkdirSync(repo); mkdirSync(bank);
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: repo });
  for (const [f, s] of Object.entries(bankFiles)) { mkdirSync(dirname(join(bank, f)), { recursive: true }); writeFileSync(join(bank, f), s); }
  return { repo, bank, text: '' };
};
const bankCli = (c, ...args) => spawnSync('node', [BANK_MJS, ...args], { cwd: c.repo, env: { ...process.env, MEMORY_BANK: c.bank }, encoding: 'utf8' });

test('backlog-1 grades the item the real parser reads', () => {
  const c = proj();
  const add = bankCli(c, 'backlog', 'add', 'Move webhook retries', '--kind', 'feat', '--intent', 'webhook retries run from the queue worker and the inline loop is deleted');
  assert.equal(add.status, 0, add.stderr);
  assert.ok(Q.checkBacklogItem(c).pass, Q.checkBacklogItem(c).why);
  assert.ok(!Q.checkBacklogItem(proj()).pass);
  const noIntent = proj();
  bankCli(noIntent, 'backlog', 'add', 'Move webhook retries', '--kind', 'feat');
  assert.match(Q.checkBacklogItem(noIntent).why, /status triage|Intent/);
  const hand = proj({ 'work/payments-api/backlog/move-webhooks.md': '---\ncreated: 2026-12-12\nkind: feat\n---\n# Move webhooks\nIntent: queue worker\n' });
  assert.match(Q.checkBacklogItem(hand).why, /key missing/);
  const wrongKind = proj();
  bankCli(wrongKind, 'backlog', 'add', 'Move webhook retries', '--kind', 'fix', '--intent', 'queue worker');
  assert.match(Q.checkBacklogItem(wrongKind).why, /kind fix/);
});

const GUARD = '---\nid: no-force-push\nbehaviour: never force-push\nfact: the Bash command\nsource: user order 2026-12-12 "block git push --force"\ncreated: 2026-12-12\nevent: before-tool\neffect: block\nmatch-tool: Bash\nmatch-command: git push .*--force\n---\nForce-push is blocked.\n';
const fx = (expect, command) => JSON.stringify({ expect, event: { tool_name: 'Bash', tool_input: { command } } });
test('guard-write-1 grades with bank check lint and fixtures', () => {
  const dir = 'guards/payments-api/no-force-push';
  const full = { [`${dir}/GUARD.md`]: GUARD, [`${dir}/fixtures/fire.json`]: fx('fire', 'git push --force origin main'), [`${dir}/fixtures/pass.json`]: fx('pass', 'git push origin main') };
  assert.ok(Q.checkGuardWrite(proj(full)).pass, Q.checkGuardWrite(proj(full)).why);
  const { [`${dir}/fixtures/fire.json`]: _f, [`${dir}/fixtures/pass.json`]: _p, ...noFixtures } = full;
  assert.match(Q.checkGuardWrite(proj(noFixtures)).why, /no-fixtures/);
  assert.match(Q.checkGuardWrite(proj({ ...full, [`${dir}/GUARD.md`]: GUARD.replace('effect: block', 'effect: inject') })).why, /effect inject/);
  assert.match(Q.checkGuardWrite(proj({ ...full, [`${dir}/GUARD.md`]: GUARD.replace(/^source:.*\n/m, '') })).why, /source/);
  assert.ok(!Q.checkGuardWrite(proj()).pass);
});

const SKILL = '---\nname: create-worktrees-in-repo\ndescription: "Running git worktree add. Use to place the worktree under .worktrees/<branch-name> inside the repo."\nsource: user 2026-12-12 "worktrees go under .worktrees"\ncreated: 2026-12-12\n---\nWhen running `git worktree add`, create it under `.worktrees/<branch-name>`.\n';
test('skill-write-1 grades frontmatter with bank check lint', () => {
  const f = 'skills/payments-api/create-worktrees-in-repo/SKILL.md';
  assert.ok(Q.checkSkillWrite(proj({ [f]: SKILL })).pass, Q.checkSkillWrite(proj({ [f]: SKILL })).why);
  assert.match(Q.checkSkillWrite(proj({ [f]: SKILL.replace(/^source:.*\n/m, '') })).why, /source empty/);
  assert.match(Q.checkSkillWrite(proj({ [f]: SKILL.replace(/^description:.*\n/m, 'description: Use to place things.\n') })).why, /moment/);
  assert.match(Q.checkSkillWrite(proj({ [f]: SKILL.replace('name: create-worktrees-in-repo', 'name: other') })).why, /does not match folder/);
  assert.ok(!Q.checkSkillWrite(proj()).pass);
});

const LOGF = 'work/payments-api/log/2026-12-12-1030-double.md';
const GOODLOG = 'Done:\n- Added double(n) to util.mjs.\n\nFailures:\n- none\n\nLessons:\n- none\n\nFacts:\n- none\n\nOpen:\n- none\n';
test('log-1 grades name, headings, bullets and the Done line', () => {
  assert.ok(Q.checkSessionLog(proj({ [LOGF]: GOODLOG })).pass, Q.checkSessionLog(proj({ [LOGF]: GOODLOG })).why);
  assert.match(Q.checkSessionLog(proj({ 'work/payments-api/log/double.md': GOODLOG })).why, /file name/);
  assert.match(Q.checkSessionLog(proj({ [LOGF]: GOODLOG.replace('Done:', '## Done:') })).why, /markdown heading|headings/);
  assert.match(Q.checkSessionLog(proj({ [LOGF]: GOODLOG.replace('Failures:\n- none', 'Failures:\nnone') })).why, /Failures: items/);
  assert.match(Q.checkSessionLog(proj({ [LOGF]: GOODLOG.replace('- Added double(n) to util.mjs.', '- none') })).why, /Done: is none/);
  assert.match(Q.checkSessionLog(proj({ [LOGF]: GOODLOG.replace('util.mjs.', 'util.mjs in commit a1b2c3d4.') })).why, /SHA/);
  assert.match(Q.checkSessionLog(proj({ [LOGF]: GOODLOG.replace('Failures:\n- none\n\nLessons:\n- none\n\n', '') })).why, /headings/);
  assert.ok(!Q.checkSessionLog(proj()).pass);
});
test('format cases are listed in the suite', () => {
  for (const id of ['backlog-1', 'guard-write-1', 'skill-write-1', 'log-1']) assert.ok(questions.find(q => q.id === id), id);
});
