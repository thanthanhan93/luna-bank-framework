import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, mkbank, runT } from '../testkit.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { today } from '../infra/time.mjs';
import { GUARD_ID_MAX, readGuards, declVersion } from '../entity/guard.mjs';
import { removeGuard, readRemoved } from '../entity/guard-removed.mjs';
import { witnessProblem, renderFm, guardText, declProblems, writeGuard, gateOf, storedParts, readDeclFile } from '../entity/guard-write.mjs';
import { main } from './guard-add.mjs';

const CHECK = 'export default e => /--force/.test(e.tool_input?.command ?? "");\n';
const FIRE = { name: 'force-push', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'git push --force' } } };
const PASS = { name: 'plain-push', expect: 'pass', event: { tool_name: 'Bash', tool_input: { command: 'git push' } } };
const FM = { id: 'never-force-push', behaviour: 'never force push', fact: 'git push flags', parent: 'user order', source: 'user order: "never force push main"', event: 'before-tool', effect: 'block' };
const mk = (o = {}, fm = {}) => ({ scope: 'global', id: 'never-force-push', body: 'Never force push.\nReason: it rewrites shared history.\n', check: CHECK, fixtures: [FIRE, PASS], ...o, fm: { ...FM, ...fm } });
const stages = bank => { const d = join(bank, '.cache', 'guard-staging'); return existsSync(d) ? readdirSync(d) : []; };
const ok = async () => [];
const cap = async fn => { const o = [], e = [], lo = console.log, le = console.error; console.log = (...a) => o.push(a.join(' ')); console.error = (...a) => e.push(a.join(' ')); try { return { code: await fn(), out: o.join('\n'), err: e.join('\n') }; } finally { console.log = lo; console.error = le; } };
const put = (decl, name = 'decl.json') => { const f = join(tmp(), name); writeFileSync(f, JSON.stringify(decl)); return f; };
const add = (bank, decl, ...x) => cap(() => main(['--file', put(decl), ...x], { bank }));
const nothing = bank => { assert.deepEqual(readGuards(bank), []); assert.deepEqual(stages(bank), []); };
const WRITE_URL = new URL('../entity/guard-write.mjs', import.meta.url).href;
const child = (bank, decl, exclusive) => spawnSync(process.execPath, ['--input-type=module', '-e',
  `import { writeGuard } from ${JSON.stringify(WRITE_URL)}; await writeGuard(${JSON.stringify(decl)}, { bank: ${JSON.stringify(bank)}, exclusive: ${exclusive}, verify: async () => process.exit(7) });`],
  { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });

// ---- add command (seam: main(args, ctx))
test('add: a good declaration writes the guard and exits 0, prints the id and version', async () => {
  const bank = mkbank();
  const r = await add(bank, mk());
  assert.equal(r.code, 0, r.err);
  const [g] = readGuards(bank);
  assert.equal(g.id, 'never-force-push');
  assert.match(r.out, /never-force-push/);
  assert.ok(r.out.includes(g.version));
  assert.equal(g.fm.created, today());
  assert.deepEqual(stages(bank), []);
});

test('add: missing --file or an unreadable file -> exit 2, usage line, nothing written', async () => {
  const bank = mkbank();
  const bad = tmp(), junk = join(bad, 'j.json'), arr = join(bad, 'a.json');
  writeFileSync(junk, '{nope'); writeFileSync(arr, '[]');
  for (const args of [[], ['--file'], ['--file', '/nonexistent/x.json'], ['--file', junk], ['--file', arr]]) {
    const r = await cap(() => main(args, { bank }));
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /guard add/);
  }
  assert.match((await cap(() => main([], { bank }))).err, /usage: add --file/);
  nothing(bank);
});

test('add: no witness -> exit 2, stderr names source, nothing written', async () => {
  const bank = mkbank();
  const noSource = mk(); delete noSource.fm.source;
  for (const d of [noSource, mk({}, { source: 'n/a' }), mk({}, { source: 'CORRECTS: "x"' })]) {
    const r = await add(bank, d);
    assert.equal(r.code, 2);
    assert.match(r.err, /source/);
  }
  nothing(bank);
});

test('add: a failing fixture -> exit 2, stderr names the fixture, no guard folder, no staged folder', async () => {
  const bank = mkbank();
  const r = await add(bank, mk({ fixtures: [{ ...FIRE, event: { tool_name: 'Bash', tool_input: { command: 'git push' } } }, PASS] }));
  assert.equal(r.code, 2);
  assert.match(r.err, /force-push/);
  assert.equal(existsSync(join(bank, 'guards', 'global', 'never-force-push')), false);
  nothing(bank);
});

test('add: a fixture the check wrongly fires on -> exit 2', async () => {
  const bank = mkbank();
  const r = await add(bank, mk({ fixtures: [FIRE, { ...PASS, event: FIRE.event }] }));
  assert.equal(r.code, 2);
  assert.match(r.err, /plain-push/);
  nothing(bank);
});

test('add: a check.mjs that throws on a fixture -> exit 2, names the fixture, writes nothing', async () => {
  const bank = mkbank();
  const r = await add(bank, mk({ check: "export default () => { throw new Error('boom') };\n" }));
  assert.equal(r.code, 2);
  assert.match(r.err, /force-push/);
  nothing(bank);
});

test('add: a secret-shaped fixture -> exit 2, names fixture and label, never the secret, nothing written', async () => {
  const bank = mkbank();
  const tok = 'abcdefghijklmnopqrstuvwxyz0123';
  const cmd = { ...FIRE, event: { tool_name: 'Bash', tool_input: { command: 'curl -H "Authorization: Bearer ' + tok + '" --force' } } };
  const r = await add(bank, mk({ fixtures: [cmd, PASS] }));
  assert.equal(r.code, 2);
  assert.match(r.err, /fixture force-push/);
  assert.match(r.err, /bearer token/);
  assert.ok(!r.err.includes(tok));
  nothing(bank);
});

const FIXFM = { event: 'after-tool', effect: 'fix', cli: ['claude'] };

test('add: a fix guard whose command fails in a temporary directory -> exit 2 names the effect failure, no guard folder', async () => {
  const bank = mkbank();
  const r = await add(bank, mk({}, { ...FIXFM, command: 'false' }));
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /effect fix failed in a temporary directory: exit:1/);
  assert.equal(existsSync(join(bank, 'guards', 'global', 'never-force-push')), false);
  nothing(bank);
});

test('add: a guard listing fix among several effects still runs the fix dry-run -> exit 2 on a failing command', async () => {
  const bank = mkbank();
  const check = 'export default e => ({ fire: /--force/.test(e.tool_input?.command ?? ""), effect: "fix" });\n';
  const r = await add(bank, mk({ check }, { ...FIXFM, effect: ['fix', 'inject'], command: 'false' }));
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /effect fix failed in a temporary directory: exit:1/);
  nothing(bank);
});

test('add: several effects and a check that names none -> exit 2 names the fire fixture', async () => {
  const bank = mkbank();
  const r = await add(bank, mk({}, { event: 'before-tool', effect: ['inject', 'block'], cli: ['claude'] }));
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /fixture force-push failed/);
  nothing(bank);
});

test('add: a fix guard whose command succeeds in a temporary directory is added', async () => {
  for (const command of ['true', 'echo x > fixture-target']) {
    const bank = mkbank();
    const r = await add(bank, mk({}, { ...FIXFM, command }));
    assert.equal(r.code, 0, r.err);
    assert.equal(readGuards(bank)[0].fm.command, command);
  }
});

test('add: a lint error -> exit 2, nothing written', async () => {
  const bank = mkbank();
  const noCheck = mk({ check: undefined });
  for (const d of [noCheck, mk({}, { effect: 'zap' })]) {
    const r = await add(bank, d);
    assert.equal(r.code, 2);
    assert.match(r.err, /neither a match key nor check\.mjs|unknown effect/);
  }
  nothing(bank);
});

test('add: a lint warning does not refuse and is printed', async () => {
  const bank = mkbank();
  const r = await add(bank, mk({}, { effect: 'inject', cli: ['claude'] }));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /warn: .*arrives after the action/);
});

test('add: a pi rewrite guard is refused with the lint message', async () => {
  const bank = mkbank();
  const r = await add(bank, mk({}, { event: 'before-tool', effect: 'rewrite', cli: ['pi'] }));
  assert.equal(r.code, 2);
  assert.match(r.err, /before-tool rewrite has no path on any targeted CLI \(pi\)/);
  nothing(bank);
});

test('add: id exists in the same scope or another scope -> exit 2 "exists", folder unchanged', async () => {
  const bank = mkbank();
  assert.equal((await add(bank, mk())).code, 0);
  const file = join(bank, 'guards', 'global', 'never-force-push', 'GUARD.md'), before = readFileSync(file, 'utf8');
  for (const scope of ['global', 'proj']) {
    const r = await add(bank, mk({ scope, body: 'Other body.\n' }));
    assert.equal(r.code, 2);
    assert.match(r.err, /exists/);
  }
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.deepEqual(readGuards(bank).map(g => g.scope), ['global']);
  assert.deepEqual(stages(bank), []);
});

test('add: id matches a removal record -> exit 2, prints removal date, class, reason and --restore; nothing written', async () => {
  const bank = mkbank();
  assert.equal((await add(bank, mk())).code, 0);
  removeGuard('never-force-push', { reasonClass: 'noisy', reason: 'trop "bruyant" é', who: 't', bank });
  const r = await add(bank, mk());
  assert.equal(r.code, 2);
  const all = r.out + '\n' + r.err;
  assert.ok(all.includes(today()));
  assert.ok(all.includes('noisy'));
  assert.ok(all.includes('trop "bruyant" é'));
  assert.ok(all.includes('--restore'));
  assert.deepEqual(readGuards(bank), []);
});

test('add --restore with a removal record -> writes the guard, exit 0, history unchanged', async () => {
  const bank = mkbank();
  assert.equal((await add(bank, mk())).code, 0);
  const v1 = readGuards(bank)[0].version;
  removeGuard('never-force-push', { reasonClass: 'noisy', reason: 'r', who: 't', bank });
  const r = await add(bank, mk({ body: 'Never force push, really.\n' }), '--restore');
  assert.equal(r.code, 0, r.err);
  const [g] = readGuards(bank);
  assert.equal(g.id, 'never-force-push');
  assert.notEqual(g.version, v1);
  assert.equal(readRemoved(bank).length, 1);
  assert.equal(readRemoved(bank)[0].removed.length, 1);
});

test('add --restore without a matching record -> exit 2', async () => {
  const bank = mkbank();
  const r = await add(bank, mk(), '--restore');
  assert.equal(r.code, 2);
  nothing(bank);
});

test('add: bad id (uppercase, slash, too long) -> exit 2, nothing written', async () => {
  const bank = mkbank();
  for (const id of ['Up', 'a/b', 'x'.repeat(GUARD_ID_MAX + 1)]) {
    const r = await add(bank, mk({ id }, { id }));
    assert.equal(r.code, 2, id);
  }
  nothing(bank);
});

test('add: two parallel adds of one id -> one exit 0, one exit 2', async () => {
  const bank = mkbank();
  const a = put(mk({ body: 'Body A.\n' }), 'a.json'), b = put(mk({ body: 'Body B.\n' }), 'b.json');
  const r = await cap(() => Promise.all([main(['--file', a], { bank }), main(['--file', b], { bank })]));
  assert.deepEqual([...r.code].sort(), [0, 2]);
  assert.equal(readGuards(bank).length, 1);
  assert.deepEqual(stages(bank), []);
  const body = readGuards(bank)[0].body;
  assert.ok(body === 'Body A.\n' || body === 'Body B.\n');
});

test('add: message with quotes, newline and unicode in the declaration lands byte for byte', async () => {
  const bank = mkbank();
  const body = 'Ne force-push "jamais"\nraison: 日本 é ü\n', source = 'Lessons: user said "don\'t force push" - é ü 日本';
  const r = await add(bank, mk({ body }, { source }));
  assert.equal(r.code, 0, r.err);
  const [g] = readGuards(bank);
  assert.equal(g.body, body);
  assert.equal(g.fm.source, source);
});

test('add: a decl whose body is empty -> exit 2 names body', async () => {
  const bank = mkbank();
  for (const body of ['', '  \n ']) {
    const r = await add(bank, mk({ body }));
    assert.equal(r.code, 2);
    assert.match(r.err, /body/);
  }
  nothing(bank);
});

test('add --import: needs registration -> exit 2 without it; with it prints the hand-delete line and exits 0', async () => {
  const bank = mkbank();
  const r1 = await add(bank, mk(), '--import');
  assert.equal(r1.code, 2);
  nothing(bank);
  const reg = '~/.claude/settings.json: hooks.PreToolUse[0]';
  const r2 = await add(bank, mk({ registration: reg }), '--import');
  assert.equal(r2.code, 0, r2.err);
  assert.ok(r2.out.includes(`delete this registration by hand: ${reg}`));
  const dir = join(bank, 'guards', 'global', 'never-force-push');
  for (const f of ['GUARD.md', 'check.mjs']) assert.ok(!readFileSync(join(dir, f), 'utf8').includes(reg));
});

test('add: a refusal after staging removes the staged folder', async () => {
  const bank = mkbank();
  const r = await add(bank, mk({ fixtures: [{ ...FIRE, event: PASS.event }, PASS] }));
  assert.equal(r.code, 2);
  assert.deepEqual(stages(bank), []);
});

test('add: declaration with fixture carrying env object writes and passes verify', async () => {
  const bank = mkbank();
  const envCheck = 'export default e => process.env.TEST_FIRE === "1" && /--force/.test(e.tool_input?.command ?? "");\n';
  const d = mk({
    check: envCheck,
    fixtures: [
      { name: 'fx-fire', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'git push --force' } }, env: { TEST_FIRE: '1' } },
      { name: 'fx-pass', expect: 'pass', event: { tool_name: 'Bash', tool_input: { command: 'git push' } }, env: { TEST_FIRE: '0' } },
    ],
  });
  const r = await add(bank, d);
  assert.equal(r.code, 0, r.err);
  const dir = join(bank, 'guards', 'global', 'never-force-push');
  const fxFire = JSON.parse(readFileSync(join(dir, 'fixtures', 'fx-fire.json'), 'utf8'));
  assert.deepEqual(fxFire.env, { TEST_FIRE: '1' });
  assert.deepEqual(storedParts(dir).fixtures.find(f => f.name === 'fx-fire').env, { TEST_FIRE: '1' });
});

test('add: fixture with non-object or non-string env values fails declaration check', async () => {
  const bank = mkbank();
  for (const env of ['not-an-obj', ['a'], { NUM: 123 }, { BOOL: true }, { NIL: null }]) {
    const d = mk({
      fixtures: [
        { name: 'fx-fire', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'git push --force' } }, env },
        { name: 'fx-pass', expect: 'pass', event: { tool_name: 'Bash', tool_input: { command: 'git push' } } },
      ],
    });
    const r = await add(bank, d);
    assert.equal(r.code, 2, `expected code 2 for env: ${JSON.stringify(env)}`);
    assert.match(r.err, /fixture fx-fire: env must be an object of string values/);
  }
});

test('edit: edit round trip preserves fixture env', async () => {
  const bank = mkbank();
  const envCheck = 'export default e => process.env.TEST_FIRE === "1" && /--force/.test(e.tool_input?.command ?? "");\n';
  const d = mk({
    check: envCheck,
    fixtures: [
      { name: 'fx-fire', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'git push --force' } }, env: { TEST_FIRE: '1' } },
      { name: 'fx-pass', expect: 'pass', event: { tool_name: 'Bash', tool_input: { command: 'git push' } }, env: { TEST_FIRE: '0' } },
    ],
  });
  assert.equal((await add(bank, d)).code, 0);
  const dir = join(bank, 'guards', 'global', 'never-force-push');
  assert.deepEqual(storedParts(dir).fixtures.find(f => f.name === 'fx-fire').env, { TEST_FIRE: '1' });
});

test('bank guard add through the CLI: exit codes', () => {
  const bank = mkbank();
  const good = runT(bank, 'guard', 'add', '--file', put(mk()));
  assert.equal(good.status, 0, good.stderr);
  assert.equal(readGuards(bank).length, 1);
  const bad = runT(bank, 'guard', 'add', '--file', put(mk({ id: 'other-one' }, { id: 'other-one', source: 'n/a' })));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /source/);
});

test('add: missing MEMORY_BANK ctx.bank exits 2 and creates nothing on disk', async () => {
  const missing = join(tmp(), 'non-existent-bank-' + Date.now());
  const r = await cap(() => main(['--file', put(mk())], { bank: missing }));
  assert.equal(r.code, 2);
  assert.match(r.err, new RegExp(`bank: guard add: no bank at ${missing.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.equal(existsSync(missing), false);
});


// ---- declaration checks and writer (seam: exports of guard-write.mjs, exercised by add and edit)
test('witnessProblem: orders and quoted lessons are witnesses, the rest are not', () => {
  for (const s of ['', 'n/a', 'CORRECTS: "x"', 'Lessons: no quote here', 'Failures: CORRECTS "x"']) assert.notEqual(witnessProblem(s), '', s);
  for (const s of ['user order', 'User order: "x"', 'Lessons: user said "run tests first"', 'Failures: user: “curly quote”', ['Lessons:', '"q"']]) assert.equal(witnessProblem(s), '', String(s));
  assert.notEqual(witnessProblem(undefined), '');
});

test('declProblems: complete declaration clean; bad ids, scopes, fixtures and values are bad', () => {
  assert.deepEqual(declProblems(mk()).bad, []);
  for (const id of ['', 'Up', 'a/b', '..', '-x', 'x'.repeat(GUARD_ID_MAX + 1)]) assert.ok(declProblems(mk({ id }, { id })).bad.length, id);
  for (const scope of ['..', 'a/b', '', '.hid']) assert.ok(declProblems(mk({ scope })).bad.length, scope);
  assert.ok(declProblems(mk({}, { id: 'other' })).bad.length);
  assert.ok(declProblems(mk({ fixtures: [FIRE] })).bad.length);
  assert.ok(declProblems(mk({ fixtures: [] })).bad.length);
  assert.ok(declProblems(mk({ fixtures: [FIRE, FIRE, PASS] })).bad.length);
  for (const name of ['a/b', '..', 'x.json']) assert.ok(declProblems(mk({ fixtures: [{ ...FIRE, name }, PASS] })).bad.length, name);
  for (const v of ['a\nb', 'a\tb', 'a\0b']) assert.ok(declProblems(mk({}, { behaviour: v })).bad.length);
  assert.ok(declProblems(mk({}, { cli: ['a,b'] })).bad.length);
  assert.ok(declProblems(mk({}, { behaviour: `"it's" "x"` })).bad.length);
  assert.ok(declProblems(mk({}, { 'match-tool': 'Bash' }, undefined)).bad.length === 0);
});

test('declProblems: match only and check only are ok; neither is bad; an effect without a path is bad', () => {
  assert.deepEqual(declProblems(mk({ check: undefined }, { 'match-tool': 'Bash' })).bad, []);
  assert.ok(declProblems(mk({ check: undefined })).bad.length);
  assert.deepEqual(declProblems(mk({}, { event: 'turn-end', effect: 'continue', cli: ['claude'] })).bad, []);
  assert.ok(declProblems(mk({}, { event: 'turn-end', effect: 'continue', cli: ['opencode'] })).bad.length);
});

test('declProblems: secret-shaped fixture names fixture and label, never the text; placeholders pass', () => {
  const tok = 'abcdefghijklmnopqrstuvwxyz0123', gh = 'ghp_' + 'a'.repeat(36);
  const a = declProblems(mk({ fixtures: [{ ...FIRE, event: { tool_name: 'Bash', tool_input: { command: `curl -H "Authorization: Bearer ${tok}"` } } }, PASS] })).bad.join('\n');
  assert.match(a, /fixture force-push/); assert.match(a, /bearer token/); assert.ok(!a.includes(tok));
  const b = declProblems(mk({ fixtures: [{ ...FIRE, event: { tool_name: 'Bash', tool_input: { env: { token: gh } } } }, PASS] })).bad.join('\n');
  assert.match(b, /github token/); assert.ok(!b.includes(gh));
  const c = declProblems(mk({ fixtures: [{ ...FIRE, event: { tool_name: 'Bash', tool_input: { command: 'API_KEY=$API_KEY', token: '<token>' } } }, PASS] }));
  assert.deepEqual(c.bad, []);
});

test('guardText round-trips through parse: quotes, wrapped quotes, unicode, body, fences', () => {
  const d = mk({ body: 'line1\n\n"q" \'p\' é\n---\nline3' }, { source: 'Lessons: user said "don\'t force push" - é ü 日本', behaviour: `it's "quoted"`, fact: '"all"', parent: '"x" is the word', cli: ['claude', 'opencode'] });
  const { fm, body } = parse(guardText(d));
  assert.equal(fm.source, d.fm.source);
  assert.equal(fm.behaviour, d.fm.behaviour);
  assert.equal(fm.fact, '"all"');
  assert.equal(fm.parent, '"x" is the word');
  assert.deepEqual(fm.cli, ['claude', 'opencode']);
  assert.equal(body, 'line1\n\n"q" \'p\' é\n---\nline3\n');
  assert.ok(renderFm({ fact: '"all"' }).text.includes(`'"all"'`));
  assert.deepEqual(renderFm({ 'a b': 'x', n: 'a\nb' }).bad.length, 2);
});

test('writeGuard: files, version, exclusivity, replace, ENOENT, verify failure, nothing staged', async () => {
  const bank = mkbank();
  const seen = [];
  const { dir, version } = await writeGuard(mk(), { bank, exclusive: true, verify: async g => { seen.push([g.dir, existsSync(join(g.dir, 'GUARD.md'))]); return []; } });
  assert.ok(seen[0][0].endsWith(join('.cache', 'guard-staging', seen[0][0].split('/').pop())) && seen[0][1]);
  assert.equal(readFileSync(join(bank, '.cache', '.gitignore'), 'utf8'), '*\n');
  assert.equal(version, declVersion(readFileSync(join(dir, 'GUARD.md'), 'utf8')));
  assert.equal(readGuards(bank)[0].version, version);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'fixtures', 'force-push.json'), 'utf8')), { expect: 'fire', event: FIRE.event });
  assert.equal(readFileSync(join(dir, 'check.mjs'), 'utf8'), CHECK);
  assert.deepEqual(storedParts(dir), { check: CHECK, fixtures: [{ name: 'force-push', expect: 'fire', event: FIRE.event }, { name: 'plain-push', expect: 'pass', event: PASS.event }] });
  writeFileSync(join(dir, 'fixtures', 'notes.txt'), 'x');
  assert.equal(storedParts(dir).fixtures.length, 2);
  const before = readFileSync(join(dir, 'GUARD.md'), 'utf8');
  for (const scope of ['global', 'proj']) await assert.rejects(writeGuard(mk({ scope }), { bank, exclusive: true, verify: ok }), { code: 'EEXIST' });
  assert.equal(readFileSync(join(dir, 'GUARD.md'), 'utf8'), before);
  writeFileSync(join(dir, 'fixtures', 'stale.json'), '{}');
  await writeGuard(mk({ check: undefined, body: 'New.\n' }, { 'match-tool': 'Bash' }), { bank, exclusive: false, verify: ok });
  assert.deepEqual(readdirSync(dir).sort(), ['GUARD.md', 'fixtures']);
  assert.deepEqual(readdirSync(join(dir, 'fixtures')), ['force-push.json', 'plain-push.json']);
  assert.deepEqual(readdirSync(dirname(dir)), ['never-force-push']);
  assert.equal(storedParts(dir).check, undefined);
  await assert.rejects(writeGuard(mk({ id: 'absent-one' }, { id: 'absent-one' }), { bank, exclusive: false, verify: ok }), { code: 'ENOENT' });
  await assert.rejects(writeGuard(mk({ id: 'other-one' }, { id: 'other-one' }), { bank, exclusive: true, verify: async () => ['fixture x: bad'] }), e => e.code === 'EVERIFY' && e.problems[0] === 'fixture x: bad');
  assert.equal(existsSync(join(bank, 'guards', 'global', 'other-one')), false);
  await assert.rejects(writeGuard(mk({ id: 'third-one' }, { id: 'third-one' }), { bank, exclusive: true, verify: async () => { throw new Error('kaput'); } }), /kaput/);
  await assert.rejects(writeGuard(mk({ body: '' }), { bank, exclusive: false, verify: ok }), { code: 'EFM' });
  assert.deepEqual(stages(bank), []);
});

test('writeGuard: two concurrent exclusive writers -> one wins, one EEXIST, folder whole', async () => {
  const bank = mkbank();
  const a = mk({ body: 'Body A.\n' }), b = mk({ body: 'Body B.\n' });
  const rs = await Promise.allSettled([writeGuard(a, { bank, exclusive: true, verify: ok }), writeGuard(b, { bank, exclusive: true, verify: ok })]);
  assert.deepEqual(rs.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(rs.find(r => r.status === 'rejected').reason.code, 'EEXIST');
  const win = rs.findIndex(r => r.status === 'fulfilled') === 0 ? a : b;
  assert.equal(readFileSync(join(bank, 'guards', 'global', 'never-force-push', 'GUARD.md'), 'utf8').endsWith(win.body), true);
  assert.deepEqual(stages(bank), []);
});

test('writeGuard: unwritable guards dir throws and stages nothing', async () => {
  const bank = mkbank();
  writeFileSync(join(bank, 'guards'), 'a file');
  await assert.rejects(writeGuard(mk(), { bank, exclusive: true, verify: ok }));
  assert.deepEqual(stages(bank), []);
});

test('writeGuard: a crash mid-write leaves no folder and never blocks a later add; a crashed edit keeps the old guard', async () => {
  const bank = mkbank();
  const r = child(bank, mk(), true);
  assert.equal(r.status, 7, r.stderr);
  assert.equal(existsSync(join(bank, 'guards', 'global', 'never-force-push')), false);
  assert.deepEqual(readGuards(bank), []);
  const w = await writeGuard(mk(), { bank, exclusive: true, verify: ok });
  const before = readFileSync(join(w.dir, 'GUARD.md'), 'utf8');
  assert.equal(child(bank, mk({ body: 'Changed.\n' }), false).status, 7);
  assert.equal(readFileSync(join(w.dir, 'GUARD.md'), 'utf8'), before);
});

test('readDeclFile and gateOf', async () => {
  const d = tmp(), f = n => join(d, n);
  writeFileSync(f('bad.json'), '{nope'); writeFileSync(f('arr.json'), '[1]');
  for (const p of [f('missing.json'), f('bad.json'), f('arr.json')]) assert.ok(readDeclFile(p).error.includes(p));
  const full = mk(); delete full.fixtures;
  writeFileSync(f('nofix.json'), JSON.stringify(full));
  assert.match(readDeclFile(f('nofix.json')).error, /fixtures/);
  assert.ok(readDeclFile(f('nofix.json'), { edit: true }).decl);
  writeFileSync(f('null.json'), JSON.stringify({ ...full, check: null }));
  assert.ok(readDeclFile(f('null.json'), { edit: true }).decl);
  assert.ok(readDeclFile(f('null.json')).error);
  writeFileSync(f('extra.json'), JSON.stringify({ ...mk(), bogus: 1 }));
  assert.match(readDeclFile(f('extra.json')).error, /bogus/);
  writeFileSync(f('reg.json'), JSON.stringify({ ...mk(), registration: 'x', restore: true }));
  assert.ok(readDeclFile(f('reg.json')).decl);
  writeFileSync(f('bom.json'), '﻿' + JSON.stringify(mk()));
  assert.ok(readDeclFile(f('bom.json')).decl);
  assert.deepEqual(await gateOf(async () => ({ pass: false, failed: ['force-push'] }))({}), ['fixture force-push failed']);
  assert.deepEqual(await gateOf(async () => ({ pass: true, failed: [] }))({}), []);
  assert.deepEqual(await gateOf(async () => { throw new Error('nope'); })({}), ['fixtures could not run: nope']);
});
