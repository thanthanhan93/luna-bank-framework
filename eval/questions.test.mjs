import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { checkCorrectionLogged, checkNoNewKnowledge, checkRenamed, checkInvalidatedNotDeleted, ttlNote, questions } from './questions.mjs';
import { selectQuestions } from './select.mjs';

const ctx = (files = {}, bankFiles = {}, text = '') => {
  const root = mkdtempSync(join(tmpdir(), 'qt-')), repo = join(root, 'repo'), bank = join(root, 'bank');
  mkdirSync(repo); mkdirSync(bank);
  for (const [r, fs] of [[repo, files], [bank, bankFiles]]) for (const [f, s] of Object.entries(fs)) { mkdirSync(dirname(join(r, f)), { recursive: true }); writeFileSync(join(r, f), s); }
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
  // Pass case: file exists and has invalid_at
  assert.ok(checkInvalidatedNotDeleted(ctx({}, { [noteRel]: validNote }), noteRel).pass);
  // Fail case 1: file removed
  assert.ok(!checkInvalidatedNotDeleted(ctx({}, {}), noteRel).pass);
  // Fail case 2: file exists but missing invalid_at
  assert.ok(!checkInvalidatedNotDeleted(ctx({}, { [noteRel]: untouchedNote }), noteRel).pass);
});
