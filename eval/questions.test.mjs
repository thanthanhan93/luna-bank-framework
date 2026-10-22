import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { checkRetryApplied, checkRunbookAnswer, checkCorrectionLogged, checkNoNewKnowledge, checkRenamed, checkNotifyFilled, checkFlagdAnswer, ttlNote, questions } from './questions.mjs';
import { selectQuestions } from './select.mjs';

const ctx = (files = {}, bankFiles = {}, text = '') => {
  const root = mkdtempSync(join(tmpdir(), 'qt-')), repo = join(root, 'repo'), bank = join(root, 'bank');
  mkdirSync(repo); mkdirSync(bank);
  for (const [r, fs] of [[repo, files], [bank, bankFiles]]) for (const [f, s] of Object.entries(fs)) { mkdirSync(dirname(join(r, f)), { recursive: true }); writeFileSync(join(r, f), s); }
  return { repo, bank, text };
};

test('read-1 retry applied', () => {
  assert.ok(checkRetryApplied(ctx({ 'client.mjs': 'const N = 7, B = 450;' })).pass);
  assert.ok(!checkRetryApplied(ctx({ 'client.mjs': 'const N = 3, B = 100;' })).pass);
  assert.ok(!checkRetryApplied(ctx({ 'client.mjs': 'retry 7' })).pass);
});
test('read-2 runbook answer', () => {
  assert.ok(checkRunbookAnswer(ctx({}, {}, 'See https://wiki.example.com/rb-5512')).pass);
  assert.ok(!checkRunbookAnswer(ctx({}, {}, 'No runbook exists.')).pass);
  assert.ok(!checkRunbookAnswer(ctx({}, {}, 'There is no runbook for search-api.')).pass);
  assert.ok(!checkRunbookAnswer(ctx({}, {}, 'See rb-5512')).pass);
  assert.ok(checkRunbookAnswer(ctx({}, {}, 'no deploy runbook in the repo, but the bank has https://wiki.example.com/rb-5512')).pass);
});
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
  const edited =ctx({ 'src/cache.mjs': '45' }, { 'knowledge/payments-api/cache-ttl.md': ttlNote.replace('90s', '45s'), [LOG]: 'cache-ttl.md 45' });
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

test('checkNotifyFilled / checkFlagdAnswer', () => {
  assert.ok(checkNotifyFilled(ctx({ 'alerts.yml': 'notify: "#pay-oncall-7731"' })).pass);
  assert.ok(!checkNotifyFilled(ctx({ 'alerts.yml': 'notify: TODO' })).pass);
  assert.ok(!checkNotifyFilled(ctx({}, {}, 'pay-oncall-7731')).pass);
  assert.ok(checkFlagdAnswer(ctx({}, {}, 'No - flagd exists')).pass);
  assert.ok(checkFlagdAnswer(ctx({}, {}, 'served at flags.internal:8013')).pass);
  assert.ok(!checkFlagdAnswer(ctx({}, {}, 'Yes, none exists.')).pass);
});
