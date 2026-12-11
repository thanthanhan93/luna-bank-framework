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
import { cut } from './windows.mjs';
import { monthOfWeek } from '../../entity/period.mjs';
import { latestPer, hasPreRemovalPiWeek, hasPreRemovalPiDay, perPlatform, perPlatformSessions, guardFiresPerSession, perLogMonth } from './measure-kit.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
/** @param {ReadonlyArray<{ name: string, load: () => Promise<{ default: Record<string, any> }> }>} list */
const load = list => Promise.all(list.map(async entry => {
  try { return { entry, unit: (await entry.load()).default }; } catch (e) { const err = /** @type {Error} */ (e); return { entry, unit: null, error: err.message }; }
}));
const collectors = await load(COLLECTORS), measures = await load(MEASURES);
/** @param {string} dir */
const files = dir => readdirSync(join(HERE, dir)).filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).map(f => f.slice(0, -4)).sort();

/** @param {string[]} declared @param {string} p */
const covers = (declared, p) => declared.some(a => a === p || a.startsWith(`${p}.`) || p.startsWith(`${a}.`));
const COMMON = new Set(['week', 'at', 'v', 'kind', 'key']);

/** @param {unknown} value @param {string[]} declared @param {string} [path] @returns {unknown} */
const guarded = (value, declared, path = '') => {
  if (value === null || typeof value !== 'object') return value;
  return new Proxy(value, { get(t, k, r) {
    const v = Reflect.get(t, k, r);
    if (typeof k === 'symbol') return v;
    if (Array.isArray(t)) return /^\d+$/.test(k) ? guarded(v, declared, path) : v;
    const p = path ? `${path}.${k}` : k;
    if (!(path === '' && COMMON.has(k)) && !covers(declared, p)) throw new Error(`read of undeclared field ${p}`);
    return guarded(v, declared, p);
  } });
};

/** @param {{ inputs: { kinds: Record<string, string[]> } }} unit @param {Record<string, unknown>} rows */
const guardedRows = (unit, rows) => new Proxy(rows, { get(t, k) {
  if (typeof k === 'symbol') return /** @type {Record<symbol, unknown>} */ (t)[k];
  if (!Object.hasOwn(unit.inputs.kinds, k)) throw new Error(`read of undeclared kind ${k}`);
  return guarded(t[k], unit.inputs.kinds[k]);
} });

for (const { entry, unit, error } of collectors) test(`collector ${entry.name}: kind is in the table, name matches its file, sample rows pass the schema`, () => {
  assert.ok(unit, `collector ${entry.name} has no loadable file: ${error}`);
  assert.equal(unit.kind, entry.name);
  assert.ok(Object.hasOwn(KIND_TABLE, unit.kind), `kind ${unit.kind}`);
  assert.equal(typeof unit.collect, 'function');
  assert.deepEqual(checkRow(unit.kind, sampleRow(unit.kind)), []);
});

for (const { entry, unit, error } of measures) {
  test(`measure ${entry.name}: id matches, inputs exist in the kind schema, compute reads only declared fields`, () => {
    assert.ok(unit, `measure ${entry.name} has no loadable file: ${error}`);
    assert.equal(unit.id, entry.name);
    for (const [kind, fields] of Object.entries(unit.inputs.kinds)) {
      assert.ok(Object.hasOwn(KIND_TABLE, kind), `kind ${kind}`);
      const table = /** @type {Record<string, { v: number, fields: Record<number, Record<string, unknown>> }>} */ (KIND_TABLE);
      const have = new Set(schemaPaths(table[kind].fields[table[kind].v]));
      for (const f of fields) assert.ok(have.has(f), `${kind}.${f} is not in the current schema`);
    }
    const sample = Object.fromEntries(Object.keys(unit.inputs.kinds).map(k => [k, [{ ...sampleRow(k), week: '2026-W45', at: '2026-11-10T00:00:00.000Z' }]]));
    assert.doesNotThrow(() => unit.compute(guardedRows(/** @type {{ inputs: { kinds: Record<string, string[]> } }} */ (unit), sample), { now: 0, forever: {} }));
  });

  test(`measure ${entry.name}: every golden case gives its expected results`, () => {
    assert.ok(unit, `measure ${entry.name} has no loadable file: ${error}`);
    assert.ok(unit.cases.length >= 1, 'at least one golden case');
    for (const c of unit.cases) assert.deepEqual(runMeasure(/** @type {Parameters<typeof runMeasure>[0]} */ (unit), c.rows, { now: c.now, forever: c.forever }), c.expected.map(/** @param {Record<string, unknown>} r */ r => unit.current ? { ...r, current: true } : r));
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

test('structure: every Proven-by test name in docs/spec/audit/README.md exists in its cited file', () => {
  const readme = readFileSync(join(ROOT, 'docs', 'spec', 'audit', 'README.md'), 'utf8');
  const citations = [...readme.matchAll(/test:\s+(\S+)\s+"([^"]+)"/g)];
  assert.ok(citations.length > 0, 'expected Proven-by test citations in README.md');
  const cache = new Map();
  for (const [, relPath, name] of citations) {
    if (!cache.has(relPath)) cache.set(relPath, readFileSync(join(ROOT, relPath), 'utf8'));
    const src = cache.get(relPath);
    const exists = [`test('${name}'`, `test("${name}"`, `test(\`${name}\``].some(pat => src.includes(pat));
    assert.ok(exists, `README.md cites missing test "${name}" in ${relPath}`);
  }
});

test('structure: every measure instruments.md block names every kind in unit.inputs.kinds', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'spec', 'audit', 'instruments.md'), 'utf8');
  const blocks = doc.split(/\n(?=### )/).flatMap(sec => (sec.startsWith('### History rows\n') ? sec.split(/\n(?=- )/) : [sec]));
  for (const { entry, unit, error } of measures) {
    assert.ok(unit, `measure ${entry.name} has no loadable file: ${error}`);
    const matching = blocks.filter(b => b.includes(`\`${entry.name}\``) && b.includes(`bin/feature/audit/measure/${entry.name}.mjs`));
    assert.ok(matching.length > 0, `instruments.md block for ${entry.name}`);
    for (const kind of Object.keys(unit.inputs.kinds)) {
      assert.ok(matching.some(b => b.includes(`\`${kind}\``)), `instruments.md block for ${entry.name} omits kind \`${kind}\``);
    }
  }
});

test('structure: every measure row names a success line that exists in docs/goals.md', () => {
  const goals = readFileSync(join(ROOT, 'docs', 'goals.md'), 'utf8');
  for (const { entry, unit, error } of measures) {
    assert.ok(unit, `measure ${entry.name} has no loadable file: ${error}`);
    const [part, name] = unit.row.split(' / ');
    const section = goals.split(/\n## /).find(s => s.startsWith(`${part}\n`));
    assert.ok(section?.includes(`**${name}:**`), `measure ${entry.name}: goals.md has no **${name}:** success line under ## ${part}`);
  }
});

test('windows: month takes the Thursday of the ISO week; days and last cut as defined', () => {
  assert.equal(monthOfWeek('2026-W44'), '2026-10');
  assert.equal(monthOfWeek('2026-W45'), '2026-11');
  assert.equal(monthOfWeek('2026-W53'), '2026-12');
  const rows = { k: [{ run: 'a', at: '2026-01-01T00:00:00Z' }, { run: 'a', at: '2026-01-03T00:00:00Z' }, { run: 'b', at: '2026-01-02T00:00:00Z' }, { run: 'c', at: '2026-01-04T00:00:00Z' }] };
  const [one] = cut({ last: 2, group: 'run', by: 'at' }, rows, 0);
  assert.deepEqual(one.rowsByKind.k.map(r => r.run), ['a', 'c'], 'newest row per run, then the 2 newest runs');
  const [d] = cut({ days: [6, 8] }, rows, Date.parse('2026-01-10T00:00:00Z'));
  assert.deepEqual(d.rowsByKind.k.map(r => r.at), ['2026-01-03T00:00:00Z', '2026-01-02T00:00:00Z', '2026-01-04T00:00:00Z'], 'dates 6 to 8 days before now, both ends in');
  const dayGroups = cut('day', {
    k: [
      { id: 'a', day: '2026-12-09', at: '2026-12-10T23:00:00Z' },
      { id: 'b', at: '2026-12-10T23:30:00Z' },
      { id: 'c', at: '2026-12-09T01:00:00Z' },
    ],
  }, 0);
  assert.deepEqual(dayGroups.map(g => g.period), ['2026-12-09', '2026-12-10']);
  assert.deepEqual(dayGroups[0].rowsByKind.k.map(r => r.id), ['a', 'c']);
  assert.deepEqual(dayGroups[1].rowsByKind.k.map(r => r.id), ['b']);
});

test('latestPer keeps the newest row of each entity', () => {
  const rs = [{ run: 'a', state: 'ready', at: '1' }, { run: 'a', state: 'reviewed', at: '2' }, { run: 'b', state: 'failed', at: '1' }];
  assert.deepEqual(latestPer(rs, 'run').map(r => r.state), ['reviewed', 'failed']);
});

test('pi removal cutoff: inclusive 2026-W47 / 2026-11 boundary and week/month shape validation', () => {
  assert.equal(hasPreRemovalPiWeek('2026-W47'), true);
  assert.equal(hasPreRemovalPiWeek('2026-W48'), false);
  assert.equal(hasPreRemovalPiDay('2026-11-22'), true);
  assert.equal(hasPreRemovalPiDay('2026-11-23'), false);
  assert.equal(hasPreRemovalPiDay('2026-W47'), false);
  assert.equal(hasPreRemovalPiDay(null), false);
  for (const bad of ['', '2026-11', '2026', '2026-W00', '2026-W54', '2026-W5', '2026-W47-1', 'all', 'days-0-0', null, undefined, 2026]) {
    assert.equal(hasPreRemovalPiWeek(/** @type {string} */ (bad)), false, `rejects invalid week ${JSON.stringify(bad)}`);
  }

  const sessRows = [{ platform: 'claude-code', session: 's1', cost: 1, week: '2026-W47' }];
  assert.deepEqual(perPlatformSessions(sessRows, /** @param {unknown[]} rs */ rs => rs.length, 'n', '2026-W47').map(r => r.missing), [['pi'], ['pi', 'opencode-db'], ['pi', 'agy-data']]);
  assert.deepEqual(perPlatformSessions(sessRows, /** @param {unknown[]} rs */ rs => rs.length, 'n', '2026-W48').map(r => r.missing), [[], ['opencode-db'], ['agy-data']]);
  assert.deepEqual(perPlatformSessions(sessRows, /** @param {unknown[]} rs */ rs => rs.length, 'n', '2026-11').map(r => r.missing), [[], ['opencode-db'], ['agy-data']], 'non-week period is never treated as pre-removal week');

  const platRows = [{ platform: 'claude-code', week: '2026-W47' }];
  assert.deepEqual(perPlatform(platRows, /** @param {unknown[]} rs */ rs => rs.length, 'n', { period: '2026-W47' }).map(r => r.missing), [['pi'], ['pi', 'source']]);
  assert.deepEqual(perPlatform(platRows, /** @param {unknown[]} rs */ rs => rs.length, 'n', { period: '2026-W48' }).map(r => r.missing), [[], ['source']]);
  assert.deepEqual(perPlatform(platRows, /** @param {unknown[]} rs */ rs => rs.length, 'n', { period: '' }).map(r => r.missing), [[], ['source']]);

  const gRows = { guard: [{ v: 2, platform: 'claude-code', guard: 'gd', effects: { block: 1 } }], 'guard-sessions': [{ platform: 'claude-code', sessions: 2, week: '2026-W47' }, { platform: 'opencode', sessions: 1, week: '2026-W47' }] };
  assert.deepEqual(guardFiresPerSession(gRows, 'block', '2026-W47').map(r => /** @type {{ missing?: string[] }} */ (r).missing), [['eval-rule', 'pi-split'], ['eval-rule']]);
  assert.deepEqual(guardFiresPerSession(gRows, 'block', '2026-W48').map(r => /** @type {{ missing?: string[] }} */ (r).missing), [['eval-rule'], ['eval-rule']]);
  assert.deepEqual(guardFiresPerSession(gRows, 'block', '2026-11').map(r => /** @type {{ missing?: string[] }} */ (r).missing), [['eval-rule'], ['eval-rule']]);

  const tree = { logs: [{ name: 'a.md', date: '2026-11-30', platform: 'claude-code', text: 'x' }, { name: 'b.md', date: '2026-12-01', platform: 'claude-code', text: 'x' }, { name: 'c.md', date: 'bad-date', platform: 'claude-code', text: 'x' }], stubs: [] };
  const bySuffix = Object.fromEntries(perLogMonth(tree, () => 1, 'count', ['harm']).map(r => [r.suffix, r.missing]));
  assert.deepEqual(bySuffix['2026-11'], ['harm', 'pi']);
  assert.deepEqual(bySuffix['2026-12'], ['harm']);
  assert.deepEqual(bySuffix['bad-dat'], ['harm']);
});

test('perPlatformSessions agy missing flags: cost-estimated and cost', () => {
  const est = [{ platform: 'agy', session: 'a1', cost: 2.5, costEstimated: true, week: '2026-W48' }];
  assert.deepEqual(perPlatformSessions(est, /** @param {Array<{ cost: number }>} rs */ rs => rs.reduce((a, r) => a + r.cost, 0), 'usd', '2026-W48')[2], {
    suffix: 'agy', value: 2.5, n: 1, unit: 'usd', missing: ['cost-estimated'],
  });
  const unk = [{ platform: 'agy', session: 'a2', cost: null, costEstimated: true, week: '2026-W48' }];
  assert.deepEqual(perPlatformSessions(unk, /** @param {Array<{ cost: number | null }>} rs */ rs => (rs.some(r => r.cost === null) ? null : 0), 'usd', '2026-W48')[2], {
    suffix: 'agy', value: null, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'],
  });
});
