import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, runT } from '../testkit.mjs';
import { readGuards } from '../entity/guard.mjs';
import { appendSignal, readSignals, signalDir } from '../entity/guard-signal.mjs';
import { removeGuard } from '../entity/guard-removed.mjs';
import { today } from '../infra/time.mjs';
import { main } from './guard-edit.mjs';
import { main as addMain } from './guard-add.mjs';

const CHECK = 'export default e => /--force/.test(e.tool_input?.command ?? "");\n';
const FIRE = { name: 'force-push', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'git push --force' } } };
const PASS = { name: 'plain-push', expect: 'pass', event: { tool_name: 'Bash', tool_input: { command: 'git push' } } };
const FM = { id: 'never-force-push', behaviour: 'never force push', fact: 'git push flags', parent: 'user order', source: 'user order: "never force push main"', event: 'before-tool', effect: 'block' };
const mk = (o = {}, fm = {}) => ({ scope: 'global', id: 'never-force-push', body: 'Never force push.\nReason: it rewrites shared history.\n', check: CHECK, fixtures: [FIRE, PASS], ...o, fm: { ...FM, ...fm } });
const stages = bank => { const d = join(bank, '.cache', 'guard-staging'); return existsSync(d) ? readdirSync(d) : []; };
const cap = async fn => { const o = [], e = [], lo = console.log, le = console.error; console.log = (...a) => o.push(a.join(' ')); console.error = (...a) => e.push(a.join(' ')); try { return { code: await fn(), out: o.join('\n'), err: e.join('\n') }; } finally { console.log = lo; console.error = le; } };
const put = (decl, name = 'decl.json') => { const f = join(tmp(), name); writeFileSync(f, JSON.stringify(decl)); return f; };
const seed = async (bank, decl = mk()) => (await cap(() => addMain(['--file', put(decl)], { bank }))).code;
const edit = (bank, id, decl, ...x) => cap(() => main([id, '--file', put(decl), ...x], { bank }));
const live = (bank, id = 'never-force-push') => readGuards(bank).find(g => g.id === id);
const ID = 'never-force-push';
const dirOf = bank => join(bank, 'guards', 'global', ID);
const guardMd = bank => readFileSync(join(dirOf(bank), 'GUARD.md'), 'utf8');
const listing = dir => readdirSync(dir, { recursive: true }).sort();
const signalBytes = (bank, project = 'p') => { const d = signalDir(bank, project); return existsSync(d) ? readdirSync(d).sort().map(f => readFileSync(join(d, f), 'utf8')).join('') : ''; };

// ---- edit command (seam: main(args, ctx))
test('edit: a new message and effect rewrites the guard, exit 0, version changes', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = live(bank).version;
  const r = await edit(bank, ID, mk({ body: 'Ask before a force push.\n' }, { effect: 'ask' }));
  assert.equal(r.code, 0, r.err);
  assert.equal(live(bank).fm.effect, 'ask');
  assert.equal(live(bank).body, 'Ask before a force push.\n');
  assert.notEqual(live(bank).version, before);
  assert.match(r.out, /effect: block -> ask/);
  assert.ok(r.out.includes(live(bank).version));
  assert.deepEqual(stages(bank), []);
});

test('edit: an unchanged list effect prints no effect arrow; a changed one prints both lists', async () => {
  const bank = mkbank();
  const check = 'export default e => ({ fire: /--force/.test(e.tool_input?.command ?? ""), effect: "inject" });\n';
  assert.equal(await seed(bank, mk({ check }, { effect: ['inject', 'block'] })), 0);
  const same = await edit(bank, ID, mk({ check, body: 'Changed message.\n' }, { effect: ['inject', 'block'] }));
  assert.equal(same.code, 0, same.err);
  assert.doesNotMatch(same.out, /effect:/);
  const diff = await edit(bank, ID, mk({ check, body: 'Changed message.\n' }, { effect: ['inject', 'ask'] }));
  assert.equal(diff.code, 0, diff.err);
  assert.match(diff.out, /effect: inject,block -> inject,ask/);
});

test('edit: signal history is kept across an edit and splits by version', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = live(bank).version;
  const at = { bank, project: 'p', sid: 'sess1234', now: new Date('2026-11-02T10:00:00Z') };
  appendSignal({ guard: ID, version: before, kind: 'fire', effect: 'block' }, at);
  const bytes = signalBytes(bank);
  assert.notEqual(bytes, '');
  const r = await edit(bank, ID, mk({ body: 'Changed message.\n' }));
  assert.equal(r.code, 0, r.err);
  assert.equal(signalBytes(bank), bytes);
  const after = live(bank).version;
  appendSignal({ guard: ID, version: after, kind: 'fire', effect: 'block' }, { ...at, now: new Date('2026-11-02T11:00:00Z') });
  const recs = readSignals(bank);
  assert.equal(recs.length, 2);
  assert.deepEqual(recs.map(x => x.guard), [ID, ID]);
  assert.deepEqual(recs.map(x => x.version), [before, after]);
  assert.notEqual(before, after);
});

test('edit: remind to block is accepted (effect change)', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank, mk({}, { effect: 'inject', event: 'prompt-submit' })), 0);
  const r = await edit(bank, ID, mk({}, { effect: 'block', event: 'prompt-submit' }));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /effect: inject -> block/);
  assert.equal(live(bank).fm.effect, 'block');
});

test('edit: the id, scope and fm.id must agree and name a live guard', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = guardMd(bank), files = listing(dirOf(bank));
  const cases = [
    [mk({ id: 'unknown-one' }, { id: 'unknown-one' }), 'unknown-one'],
    [mk({ id: 'other-one' }), ID],
    [mk({}, { id: 'other-one' }), ID],
    [mk({ scope: 'proj' }), ID],
  ];
  for (const [decl, id] of cases) {
    const r = await edit(bank, id, decl);
    assert.equal(r.code, 2, JSON.stringify([decl.id, decl.fm.id, decl.scope, id]));
    assert.match(r.err, /guard edit/);
  }
  assert.equal(guardMd(bank), before);
  assert.deepEqual(listing(dirOf(bank)), files);
  assert.deepEqual(stages(bank), []);
});

test('edit: an id with a removal record only -> exit 2 with the add --restore hint', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  removeGuard(ID, { reasonClass: 'noisy', reason: 'too "noisy" é', who: 't', bank });
  const r = await edit(bank, ID, mk());
  assert.equal(r.code, 2);
  assert.ok((r.out + r.err).includes('add --restore'));
  assert.deepEqual(readGuards(bank), []);
});

test('edit: no witness -> exit 2 and the old declaration is intact', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = guardMd(bank), files = listing(dirOf(bank));
  const noSource = mk({ body: 'New.\n' }); delete noSource.fm.source;
  for (const d of [noSource, mk({ body: 'New.\n' }, { source: 'n/a' }), mk({ body: 'New.\n' }, { source: 'CORRECTS: "x"' })]) {
    const r = await edit(bank, ID, d);
    assert.equal(r.code, 2);
    assert.match(r.err, /source/);
  }
  assert.equal(guardMd(bank), before);
  assert.deepEqual(listing(dirOf(bank)), files);
  assert.deepEqual(stages(bank), []);
});

test('edit: a failing fixture in the new declaration -> exit 2, old guard intact, nothing staged', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = guardMd(bank), files = listing(dirOf(bank));
  const r = await edit(bank, ID, mk({ body: 'New.\n', check: 'export default () => false;\n', fixtures: [FIRE, PASS] }));
  assert.equal(r.code, 2);
  assert.match(r.err, /force-push/);
  assert.equal(guardMd(bank), before);
  assert.deepEqual(listing(dirOf(bank)), files);
  assert.equal(readFileSync(join(dirOf(bank), 'check.mjs'), 'utf8'), CHECK);
  assert.deepEqual(stages(bank), []);
});

test('edit: new check.mjs is run against the old fixtures when fixtures are absent', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const noFix = o => { const d = mk(o); delete d.fixtures; return d; };
  const bad = await edit(bank, ID, noFix({ check: 'export default () => false;\n' }));
  assert.equal(bad.code, 2);
  assert.match(bad.err, /force-push/);
  assert.equal(readFileSync(join(dirOf(bank), 'check.mjs'), 'utf8'), CHECK);
  const next = 'export default e => /--force|-f\\b/.test(e.tool_input?.command ?? "");\n';
  const good = await edit(bank, ID, noFix({ check: next }));
  assert.equal(good.code, 0, good.err);
  assert.equal(readFileSync(join(dirOf(bank), 'check.mjs'), 'utf8'), next);
  assert.deepEqual(readdirSync(join(dirOf(bank), 'fixtures')), ['force-push.json', 'plain-push.json']);
});

test('edit: new fixtures replace the stored set, no stale fixture remains', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const lease = { name: 'force-with-lease', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'git push --force-with-lease' } } };
  const r = await edit(bank, ID, mk({ fixtures: [lease, PASS] }));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(readdirSync(join(dirOf(bank), 'fixtures')), ['force-with-lease.json', 'plain-push.json']);
});

test('edit: check null removes check.mjs', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const r = await edit(bank, ID, mk({ check: null }, { 'match-command': 'force' }));
  assert.equal(r.code, 0, r.err);
  assert.equal(existsSync(join(dirOf(bank), 'check.mjs')), false);
  assert.equal(live(bank).fm['match-command'], 'force');
  assert.deepEqual(stages(bank), []);
});

test('edit: a secret-shaped fixture -> exit 2, names fixture and label, never the secret, old guard intact', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = guardMd(bank), files = listing(dirOf(bank));
  const tok = 'abcdefghijklmnopqrstuvwxyz0123';
  const cmd = { ...FIRE, event: { tool_name: 'Bash', tool_input: { command: 'curl -H "Authorization: Bearer ' + tok + '" --force' } } };
  const r = await edit(bank, ID, mk({ body: 'New.\n', fixtures: [cmd, PASS] }));
  assert.equal(r.code, 2);
  assert.match(r.err, /fixture force-push/);
  assert.match(r.err, /bearer token/);
  assert.ok(!(r.out + r.err).includes(tok));
  assert.equal(guardMd(bank), before);
  assert.deepEqual(listing(dirOf(bank)), files);
  assert.deepEqual(stages(bank), []);
});

test('edit: a lint error -> exit 2, old guard intact', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = guardMd(bank), files = listing(dirOf(bank));
  const r = await edit(bank, ID, mk({ body: 'New.\n', check: null }));
  assert.equal(r.code, 2);
  assert.match(r.err, /neither a match key nor check\.mjs/);
  assert.equal(guardMd(bank), before);
  assert.deepEqual(listing(dirOf(bank)), files);
  assert.deepEqual(stages(bank), []);
});

test('edit: created and check default from the stored guard', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank, mk({}, { created: '2026-01-05' })), 0);
  assert.equal(live(bank).fm.created, '2026-01-05');
  assert.notEqual('2026-01-05', today());
  const decl = mk({ body: 'Changed.\n' });
  delete decl.check;
  const r = await edit(bank, ID, decl);
  assert.equal(r.code, 0, r.err);
  assert.equal(live(bank).fm.created, '2026-01-05');
  assert.equal(readFileSync(join(dirOf(bank), 'check.mjs'), 'utf8'), CHECK);
  assert.equal(live(bank).body, 'Changed.\n');
});

test('edit: no change -> exit 0 "unchanged", GUARD.md bytes and mtime-independent folder listing equal, no write', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = guardMd(bank), files = listing(dirOf(bank)), version = live(bank).version;
  const r = await edit(bank, ID, mk());
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^unchanged global\/never-force-push /);
  assert.ok(r.out.includes(version));
  assert.equal(guardMd(bank), before);
  assert.deepEqual(listing(dirOf(bank)), files);
  assert.deepEqual(stages(bank), []);
  assert.deepEqual(readdirSync(join(bank, 'guards', 'global')), [ID]);
});

test('edit: only check.mjs changes -> exit 0, version unchanged, message says so', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const version = live(bank).version;
  const next = 'export default e => /--force|-f\\b/.test(e.tool_input?.command ?? "");\n';
  const r = await edit(bank, ID, mk({ check: next }));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /version unchanged \(check\.mjs or fixtures only\)/);
  assert.equal(live(bank).version, version);
  assert.equal(readFileSync(join(dirOf(bank), 'check.mjs'), 'utf8'), next);
});

test('edit: message with quotes, newline and unicode round-trips', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const body = 'Évitez "force"\nraison: 日本 \'x\'\n', source = 'Lessons: user said "don\'t force push" - é ü 日本';
  const r = await edit(bank, ID, mk({ body }, { source }));
  assert.equal(r.code, 0, r.err);
  assert.equal(live(bank).body, body);
  assert.equal(live(bank).fm.source, source);
});

test('edit: empty body -> exit 2', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = guardMd(bank);
  for (const body of ['', '  \n ']) {
    const r = await edit(bank, ID, mk({ body }));
    assert.equal(r.code, 2);
    assert.match(r.err, /body/);
  }
  assert.equal(guardMd(bank), before);
});

test('edit: empty fixtures array -> exit 2', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const files = listing(dirOf(bank));
  const r = await edit(bank, ID, mk({ fixtures: [] }));
  assert.equal(r.code, 2);
  assert.match(r.err, /fixtures need one with expect fire/);
  assert.deepEqual(listing(dirOf(bank)), files);
});

test('edit: missing id argument or missing --file -> exit 2, usage line', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const f = put(mk());
  for (const args of [[], [ID], ['--file', f], [ID, '--file'], [ID, '--file', '--x']]) {
    const r = await cap(() => main(args, { bank }));
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /usage: edit <id> --file <decl\.json>/);
  }
});

test('edit: two parallel edits of one id leave one whole declaration', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const a = put(mk({ body: 'Body A.\n' }), 'a.json'), b = put(mk({ body: 'Body B.\n' }), 'b.json');
  const r = await cap(() => Promise.all([main([ID, '--file', a], { bank }), main([ID, '--file', b], { bank })]));
  for (const c of r.code) assert.ok(c === 0 || c === 2, String(c));
  assert.ok(['Body A.\n', 'Body B.\n'].includes(live(bank).body));
  assert.deepEqual(readdirSync(join(bank, 'guards', 'global')), [ID]);
  assert.deepEqual(stages(bank), []);
});

test('edit: a verify failure leaves no staged folder and no .old', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const r = await edit(bank, ID, mk({ body: 'New.\n', check: 'export default () => { throw new Error("boom"); };\n' }));
  assert.equal(r.code, 2);
  assert.deepEqual(readdirSync(join(bank, 'guards', 'global')), [ID]);
  assert.deepEqual(stages(bank), []);
});

test('bank guard edit through the CLI: exit codes', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const good = runT(bank, 'guard', 'edit', ID, '--file', put(mk({ body: 'Via CLI.\n' })));
  assert.equal(good.status, 0, good.stderr);
  assert.equal(live(bank).body, 'Via CLI.\n');
  const before = guardMd(bank), files = listing(join(bank, 'guards', 'global'));
  const bad = runT(bank, 'guard', 'edit', ID, '--file', put(mk({ body: 'x\n' }, { source: 'n/a' })));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /source/);
  assert.equal(guardMd(bank), before);
  assert.deepEqual(listing(join(bank, 'guards', 'global')), files);
});

test('edit: edit to a fix guard whose command fails exits 2 with effect fix failed, stored guard unchanged', async () => {
  const bank = mkbank();
  assert.equal(await seed(bank), 0);
  const before = guardMd(bank), beforeVersion = live(bank).version;
  const fixDecl = mk({ body: 'Fix body.\n' }, { event: 'after-tool', effect: 'fix', command: 'exit 3', cli: ['claude'] });
  const r = await edit(bank, ID, fixDecl);
  assert.equal(r.code, 2);
  assert.match(r.err, /effect fix failed in a temporary directory/);
  assert.equal(live(bank).version, beforeVersion);
  assert.equal(guardMd(bank), before);
  assert.equal(live(bank).fm.effect, 'block');
  assert.deepEqual(stages(bank), []);
});

