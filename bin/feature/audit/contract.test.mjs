import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIND_TABLE, checkRow, sampleRow } from '../../entity/audit-kinds.mjs';
import { schemaPaths } from '../../entity/audit-schema.mjs';
import { COLLECTORS } from './collectors.mjs';
import { MEASURES } from './measures.mjs';
import { runMeasure } from './measure-run.mjs';
import { cut, weekMonth } from './windows.mjs';
import { latestPer } from './measure-kit.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const load = async list => Promise.all(list.map(async e => ({ entry: e, unit: (await e.load()).default })));
const collectors = await load(COLLECTORS), measures = await load(MEASURES);
const files = dir => readdirSync(join(HERE, dir)).filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).map(f => f.slice(0, -4)).sort();

const proxied = (value, allowed, path = '') => {
  if (value === null || typeof value !== 'object') return value;
  return new Proxy(value, { get(t, k, r) {
    if (typeof k === 'symbol' || Array.isArray(t)) return Reflect.get(t, k, r);
    const p = path ? `${path}.${k}` : k;
    const ok = allowed.some(a => a === p || a.startsWith(`${p}.`) || p.startsWith(`${a}.`)) || k === 'week' || k === 'at' || k === 'v' || k === 'kind' || k === 'key';
    if (!ok) throw new Error(`read of undeclared field ${p}`);
    return proxied(Reflect.get(t, k, r), allowed, p);
  } });
};

for (const { entry, unit } of collectors) test(`collector ${entry.name}: kind is in the table, name matches its file, sample rows pass the schema`, () => {
  assert.equal(unit.kind, entry.name);
  assert.ok(Object.hasOwn(KIND_TABLE, unit.kind), `kind ${unit.kind}`);
  assert.equal(typeof unit.collect, 'function');
  assert.deepEqual(checkRow(unit.kind, sampleRow(unit.kind)), []);
});

for (const { entry, unit } of measures) {
  test(`measure ${entry.name}: id matches, inputs exist in the kind schema, compute reads only declared fields`, () => {
    assert.equal(unit.id, entry.name);
    for (const [kind, fields] of Object.entries(unit.inputs.kinds)) {
      assert.ok(Object.hasOwn(KIND_TABLE, kind), `kind ${kind}`);
      const have = new Set(schemaPaths(KIND_TABLE[kind].fields[KIND_TABLE[kind].v]));
      for (const f of fields) assert.ok(have.has(f), `${kind}.${f} is not in the current schema`);
    }
    const sample = Object.fromEntries(Object.keys(unit.inputs.kinds).map(k => [k, [{ ...sampleRow(k), week: '2026-W45', at: '2026-11-10T00:00:00.000Z' }]]));
    const behind = Object.fromEntries(Object.entries(sample).map(([k, rows]) => [k, proxied(rows, unit.inputs.kinds[k])]));
    assert.doesNotThrow(() => unit.compute(behind, { now: 0, forever: {} }));
  });

  test(`measure ${entry.name}: the proxy catches a field outside inputs`, () => {
    const [kind, fields] = Object.entries(unit.inputs.kinds)[0];
    const all = schemaPaths(KIND_TABLE[kind].fields[KIND_TABLE[kind].v]);
    const outside = all.find(p => !fields.some(f => f === p || f.startsWith(`${p}.`) || p.startsWith(`${f}.`)));
    if (!outside) return;
    const row = proxied({ ...sampleRow(kind) }, fields);
    assert.throws(() => outside.split('.').reduce((o, k) => o[k], row), /undeclared field/);
  });

  test(`measure ${entry.name}: every golden case gives its expected results`, () => {
    assert.ok(unit.cases.length >= 1, 'at least one golden case');
    for (const c of unit.cases) assert.deepEqual(runMeasure(unit, c.rows, { now: c.now, forever: c.forever }), c.expected);
  });
}

test('structure: every file of collect/ and measure/ is in its list and every entry has a file', () => {
  assert.deepEqual(COLLECTORS.map(e => e.name).sort(), files('collect'));
  assert.deepEqual(MEASURES.map(e => e.name).sort(), files('measure'));
});

test('structure: measures import no lossy source', () => {
  const banned = /from '[^']*(\/source\/|entity\/guard-signal|entity\/cache|entity\/run-state)/;
  for (const f of files('measure')) assert.doesNotMatch(readFileSync(join(HERE, 'measure', `${f}.mjs`), 'utf8'), banned, `measure/${f}.mjs`);
});

test('structure: every measure id has a line in docs/spec/audit/instruments.md citing its file', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'spec', 'audit', 'instruments.md'), 'utf8').split('\n');
  for (const m of MEASURES) assert.ok(doc.some(l => l.includes(`\`${m.name}\``) && l.includes(`bin/feature/audit/measure/${m.name}.mjs`)), `instruments.md line for ${m.name}`);
});

test('windows: month takes the Thursday of the ISO week; days and last cut as defined', () => {
  assert.equal(weekMonth('2026-W44'), '2026-10');
  assert.equal(weekMonth('2026-W45'), '2026-11');
  assert.equal(weekMonth('2026-W53'), '2026-12');
  const rows = { k: [{ run: 'a', at: '2026-01-01T00:00:00Z' }, { run: 'a', at: '2026-01-03T00:00:00Z' }, { run: 'b', at: '2026-01-02T00:00:00Z' }, { run: 'c', at: '2026-01-04T00:00:00Z' }] };
  const [one] = cut({ last: 2, group: 'run', by: 'at' }, rows, 0);
  assert.deepEqual(one.rowsByKind.k.map(r => r.run), ['a', 'c'], 'newest row per run, then the 2 newest runs');
  const [d] = cut({ days: [6, 8] }, rows, Date.parse('2026-01-10T00:00:00Z'));
  assert.deepEqual(d.rowsByKind.k.map(r => r.at), ['2026-01-03T00:00:00Z', '2026-01-02T00:00:00Z', '2026-01-04T00:00:00Z'], 'dates 6 to 8 days before now, both ends in');
});

test('latestPer keeps the newest row of each entity', () => {
  const rs = [{ run: 'a', state: 'ready', at: '1' }, { run: 'a', state: 'reviewed', at: '2' }, { run: 'b', state: 'failed', at: '1' }];
  assert.deepEqual(latestPer(rs, 'run').map(r => r.state), ['reviewed', 'failed']);
});
