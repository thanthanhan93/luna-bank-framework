import test from 'node:test';
import assert from 'node:assert/strict';
import { tmp } from '../testkit.mjs';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_CONTINUES, DISPATCH_TIMEOUT_MS, bumpContinue, resetContinues, firstError, withDeadline } from './guard-limits.mjs';

const withEnv = (vars, fn) => {
  const old = {};
  for (const [k, v] of Object.entries(vars)) { old[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return fn(); } finally { for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};

test('MAX_CONTINUES: default 3, env BANK_GUARD_MAX_CONTINUES wins, junk falls back', () => {
  assert.equal(withEnv({ BANK_GUARD_MAX_CONTINUES: undefined }, MAX_CONTINUES), 3);
  assert.equal(withEnv({ BANK_GUARD_MAX_CONTINUES: '5' }, MAX_CONTINUES), 5);
  for (const junk of ['x', '0', '-2', '2.5', '']) assert.equal(withEnv({ BANK_GUARD_MAX_CONTINUES: junk }, MAX_CONTINUES), 3, junk);
});

test('DISPATCH_TIMEOUT_MS: default 4000 (below the adapter 5000), env BANK_GUARD_DISPATCH_TIMEOUT_MS wins, junk falls back', () => {
  assert.equal(withEnv({ BANK_GUARD_DISPATCH_TIMEOUT_MS: undefined }, DISPATCH_TIMEOUT_MS), 4000);
  assert.equal(withEnv({ BANK_GUARD_DISPATCH_TIMEOUT_MS: '250' }, DISPATCH_TIMEOUT_MS), 250);
  for (const junk of ['x', '0', '-2', '2.5', '']) assert.equal(withEnv({ BANK_GUARD_DISPATCH_TIMEOUT_MS: junk }, DISPATCH_TIMEOUT_MS), 4000, junk);
});

test('bumpContinue: counts 1, 2, 3 then refuses the fourth without moving the count', () => {
  withEnv({ TMPDIR: tmp(), BANK_GUARD_MAX_CONTINUES: undefined }, () => {
    const got = [1, 2, 3, 4, 5].map(() => bumpContinue('s'));
    assert.deepEqual(got, [{ ok: true, count: 1 }, { ok: true, count: 2 }, { ok: true, count: 3 }, { ok: false, count: 3 }, { ok: false, count: 3 }]);
  });
});

test('bumpContinue: a lower per-call bound wins; env bound is read at call time', () => {
  withEnv({ TMPDIR: tmp(), BANK_GUARD_MAX_CONTINUES: undefined }, () => {
    assert.deepEqual(bumpContinue('s', 1), { ok: true, count: 1 });
    assert.deepEqual(bumpContinue('s', 1), { ok: false, count: 1 });
  });
  withEnv({ TMPDIR: tmp(), BANK_GUARD_MAX_CONTINUES: '1' }, () => {
    assert.deepEqual(bumpContinue('e'), { ok: true, count: 1 });
    assert.deepEqual(bumpContinue('e'), { ok: false, count: 1 });
  });
});

test('bumpContinue: sessions count apart', () => {
  withEnv({ TMPDIR: tmp(), BANK_GUARD_MAX_CONTINUES: undefined }, () => {
    for (let i = 0; i < 3; i++) bumpContinue('a');
    assert.equal(bumpContinue('a').ok, false);
    assert.deepEqual(bumpContinue('b'), { ok: true, count: 1 });
  });
});

test('bumpContinue: sid is sanitised to a file name', () => {
  const dir = tmp();
  withEnv({ TMPDIR: dir, BANK_GUARD_MAX_CONTINUES: undefined }, () => {
    assert.deepEqual(bumpContinue('../x\n/y é'), { ok: true, count: 1 });
    const names = readdirSync(dir);
    assert.equal(names.length, 1);
    assert.match(names[0], /^bank-guard-continue-[A-Za-z0-9_-]+$/);
    assert.deepEqual(bumpContinue('../x\n/y é'), { ok: true, count: 2 });
    assert.equal(readdirSync(dir).length, 1);
  });
});

test('bumpContinue: no usable sid refuses and writes nothing', () => {
  const dir = tmp();
  withEnv({ TMPDIR: dir }, () => {
    for (const sid of ['', undefined, '///']) assert.deepEqual(bumpContinue(sid), { ok: false, count: 0 }, String(sid));
    assert.deepEqual(readdirSync(dir), []);
  });
});

test('bumpContinue: corrupt counter file counts as zero', () => {
  const dir = tmp();
  withEnv({ TMPDIR: dir, BANK_GUARD_MAX_CONTINUES: undefined }, () => {
    bumpContinue('c');
    const [name] = readdirSync(dir);
    writeFileSync(join(dir, name), 'banana');
    assert.deepEqual(bumpContinue('c'), { ok: true, count: 1 });
  });
});

test('resetContinues: next bump starts again at 1; unknown sid is a no-op', () => {
  withEnv({ TMPDIR: tmp(), BANK_GUARD_MAX_CONTINUES: undefined }, () => {
    bumpContinue('r'); bumpContinue('r');
    resetContinues('r');
    assert.deepEqual(bumpContinue('r'), { ok: true, count: 1 });
    assert.doesNotThrow(() => resetContinues('never'));
    assert.doesNotThrow(() => resetContinues(''));
  });
});

test('firstError: true once per session and guard, then false', () => {
  const dir = tmp();
  withEnv({ TMPDIR: dir }, () => {
    assert.equal(firstError('s', 'g'), true);
    assert.equal(firstError('s', 'g'), false);
    assert.equal(firstError('s', 'h'), true);
    assert.equal(firstError('t', 'g'), true);
    const before = readdirSync(dir).length;
    for (const [s, g] of [['', 'g'], [undefined, 'g'], ['///', 'g'], ['s', ''], ['s', undefined], ['s', '///']]) assert.equal(firstError(s, g), false, `${s}/${g}`);
    assert.equal(firstError('../x y', 'é/g'), true);
    const names = readdirSync(dir);
    assert.equal(names.length, before + 1);
    for (const n of names) assert.match(n, /^[A-Za-z0-9_-]+$/);
  });
});

test('withDeadline: a value inside the deadline passes through, falsy values too', async () => {
  for (const value of [0, '', undefined, 7]) assert.deepEqual(await withDeadline(Promise.resolve(value), 1000), { timedOut: false, value });
});

test('withDeadline: a promise that never settles times out', async () => {
  const r = await withDeadline(new Promise(() => {}), 5);
  assert.deepEqual(r, { timedOut: true });
  assert.equal('value' in r, false);
});

test('withDeadline: a rejection propagates', async () => {
  await assert.rejects(withDeadline(Promise.reject(new Error('boom')), 1000), /boom/);
});

test('withDeadline: the timer is cleared', async () => {
  assert.deepEqual(await withDeadline(Promise.resolve('x'), 60000), { timedOut: false, value: 'x' });
  assert.deepEqual(await withDeadline(Promise.resolve('y'), 5), { timedOut: false, value: 'y' });
});
