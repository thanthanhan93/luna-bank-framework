import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from './testkit.mjs';
import { routerDb, readRouter, byOutput, joinRouter, rateOf, priceFamily, JOIN_MS, NEAR_MS } from './router-usage.mjs';

const mkRouterDb = (rows, file = join(tmp(), 'data.sqlite')) => {
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE usageHistory (timestamp TEXT, provider TEXT, model TEXT, promptTokens INTEGER, completionTokens INTEGER, cost REAL, tokens TEXT, meta TEXT)');
  const ins = db.prepare('INSERT INTO usageHistory VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const r of rows) ins.run(r.t, 'p', r.model, r.p, r.c, r.cost, '{}', '{}');
  db.close();
  return file;
};

test('routerDb sits under HOME; readRouter reads rows since a time; missing db is null', async () => {
  assert.equal(routerDb({ HOME: '/h' }), join('/h', '.9router', 'db', 'data.sqlite'));
  assert.equal(await readRouter(join(tmp(), 'nope.sqlite')), null);
  const f = mkRouterDb([{ t: '2026-10-30T10:00:00.000Z', model: 'claude-opus-5-5', p: 100, c: 5, cost: 0.1 }, { t: '2026-10-31T10:00:00.000Z', model: 'claude-opus-5-5', p: 200, c: 6, cost: 0.2 }]);
  const all = await readRouter(f);
  assert.equal(all.length, 2);
  assert.deepEqual(all[0], { ms: Date.parse('2026-10-30T10:00:00.000Z'), model: 'claude-opus-5-5', p: 100, c: 5, cost: 0.1 });
  assert.equal((await readRouter(f, '2026-10-31')).length, 1);
});

test('joinRouter: exact prompt wins over a nearer-in-time near match; gemini +2000 offset joins; window and gap bound it', () => {
  const t = 1e12;
  const reqs = [
    { ms: t + 1000, model: 'claude-opus-5-5', p: 5000, c: 9, cost: 1 },
    { ms: t + 20000, model: 'claude-opus-5-5', p: 4000, c: 9, cost: 2 },
    { ms: t, model: 'gemini-4-argon-medium', p: 26264, c: 39, cost: 3 },
    { ms: t, model: 'gemini-3.8-flash-medium', p: 15000, c: 41, cost: 4 },
    { ms: t + NEAR_MS + 5000, model: 'claude-opus-5-5', p: 7000, c: 42, cost: 5 },
  ];
  const idx = byOutput(reqs);
  assert.equal(joinRouter({ ms: t, out: 9, prompt: 4000 }, idx).cost, 2, 'exact prompt');
  assert.equal(joinRouter({ ms: t, out: 39, prompt: 28264 }, idx).cost, 3, 'gemini offset');
  assert.equal(joinRouter({ ms: t, out: 41, prompt: 17000 }, idx).cost, 4, 'gemini offset under a 20k prompt');
  assert.equal(joinRouter({ ms: t, out: 42, prompt: 7000 }, idx).cost, 5, 'exact prompt joins up to JOIN_MS');
  assert.equal(joinRouter({ ms: t, out: 42, prompt: 7100 }, idx), null, 'a near prompt joins only within NEAR_MS');
  assert.equal(joinRouter({ ms: t - JOIN_MS - 2000, out: 9, prompt: 5000 }, idx), null, 'outside time window');
  assert.equal(joinRouter({ ms: t, out: 9, prompt: 9000 }, idx), null, 'prompt gap too large');
  assert.equal(joinRouter({ ms: t, out: 10, prompt: 5000 }, idx), null, 'different output tokens');
  const taken = new Set();
  assert.equal(joinRouter({ ms: t, out: 9, prompt: 5000 }, idx, taken).cost, 1);
  assert.equal(joinRouter({ ms: t, out: 9, prompt: 5000 }, idx, taken).cost, 2, 'a taken request is not reused; the next best (gap 1000) is taken');
});

test('priceFamily folds Gemini variants and Claude aliases; other names stay', () => {
  assert.equal(priceFamily('gemini-3.8-flash-n'), 'gemini-3.8-flash');
  assert.equal(priceFamily('gemini-3.8-flash-medium'), 'gemini-3.8-flash');
  assert.equal(priceFamily('gemini-4-argon-trial'), priceFamily('gemini-4-argon-high'));
  assert.equal(priceFamily('claude-haiku-5-5'), 'haiku');
  assert.equal(priceFamily('claude-opus-5-5-low'), 'claude-opus-5-5-low');
  assert.equal(priceFamily('gemini-3.8-flash'), 'gemini-3.8-flash', 'a bare Gemini name has no variant word to drop');
});

test('rateOf pools the 7 days ending on the day, per family; no traffic is null', () => {
  const days = [
    { day: '2026-10-20', model: 'claude-haiku-5-5', cost: 100, tokens: 1 },
    { day: '2026-10-25', model: 'claude-haiku-5-5', cost: 1, tokens: 1e6 },
    { day: '2026-10-30', model: 'claude-haiku-5-5', cost: 3, tokens: 1e6 },
    { day: '2026-10-30', model: 'claude-opus-5-5', cost: 50, tokens: 1e6 },
  ];
  assert.equal(rateOf(days, 'haiku', '2026-10-30'), 4 / 2e6);
  assert.equal(rateOf(days, 'haiku', '2026-10-31'), 4 / 2e6);
  assert.equal(rateOf(days, 'haiku', '2026-11-10'), null);
  assert.equal(rateOf(days, 'gemini-x', '2026-10-30'), null);
});
