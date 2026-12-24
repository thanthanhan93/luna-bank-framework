import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, existsSync, symlinkSync, cpSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { lintLog, checkProtocolRefs, checkRoleSections, formatCheck, globalInstructionWarns } from './check.mjs';
import { ROLE_SECTIONS } from '../../entity/role-prompt.mjs';
import { cfgDefault } from '../../infra/config.mjs';
const SLICE_MAX = cfgDefault('context.slice_max_chars');
const RULES_WARN = cfgDefault('context.rules_warn_chars');
const TOTAL_WARN = cfgDefault('context.total_warn_chars');
import { tmp, mkput, run as runBank, spawnBank, mkrepo, note, g, mkEnv, runEnv, stub } from '../../testkit.mjs';
import { today } from '../../infra/time.mjs';

process.env.HOME = tmp(); delete process.env.CLAUDE_CONFIG_DIR;
const SIGNAL_DAYS_FOR_FIXED_DATE_FIXTURES = '36500';
process.env.BANK_SIGNAL_DAYS = SIGNAL_DAYS_FOR_FIXED_DATE_FIXTURES;

const FRAMEWORK_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const run = (/** @type {string} */ bank, /** @type {string} */ cwd, /** @type {string[]} */ ...a) => {
  if (existsSync(join(bank, 'guards'))) for (const s of readdirSync(join(FRAMEWORK_ROOT, 'guards'))) cpSync(join(FRAMEWORK_ROOT, 'guards', s), join(bank, 'guards', s), { recursive: true, force: false });
  return runBank(bank, cwd, ...a);
};

const FM = '---\nsource: s\ncreated: 2026-01-01\n---\n';
const put = mkput(0);

test('check: clean bank passes, long backlog item is fine', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  put(bank, 'work/p/backlog/item.md', 'l\n'.repeat(25));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /backlog\/item\.md/);
});

test('check: invalid_at knowledge notes are not path-linted, live notes are', () => {
  const bank = tmp(), repo = mkrepo('p');
  put(bank, 'knowledge/p/dead.md', note('stale', 'invalid_at: 2026-02-01\n').replace('src/a.ts', 'src/gone.ts'));
  put(bank, 'knowledge/p/live.md', note('live').replace('src/a.ts', 'src/gone.ts'));
  const r = run(bank, repo, 'check');
  assert.doesNotMatch(r.stdout, /dead\.md.*missing path/);
  assert.match(r.stdout, /live\.md.*missing path/);
});

test('check: a source log that curate moved to log/archive/ resolves, a truly missing log still warns', () => {
  const bank = join(/** @type {string} */ (process.env.HOME), 'bank-archive-check'), repo = mkrepo('p'), log = (/** @type {string} */ n) => `~/bank-archive-check/work/p/log/${n}`;
  put(bank, 'work/p/log/archive/2026-10-28-2131-moved.md', 'x\n');
  put(bank, 'knowledge/global/moved.md', `---\nsource: ${log('2026-10-28-2131-moved.md')}\ncreated: 2026-01-01\nsummary: x\n---\nbody\n`);
  put(bank, 'knowledge/global/gone.md', `---\nsource: ${log('2026-10-28-2132-gone.md')}\ncreated: 2026-01-01\nsummary: x\n---\nbody\n`);
  const r = run(bank, repo, 'check');
  assert.doesNotMatch(r.stdout, /moved\.md \(missing path/);
  assert.match(r.stdout, /gone\.md \(missing path/);
});

test('check: scopes to the cwd repo project, global still checked', () => {
  const bank = tmp(), repo = mkrepo('p');
  put(bank, 'knowledge/p/a.md', note('ok'));
  put(bank, 'knowledge/q/broken.md', 'no frontmatter');
  const r = run(bank, repo, 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /q\/broken\.md/);
  assert.doesNotMatch(r.stdout, /^ {2}q /m);
  assert.match(r.stdout, /^ {2}global /m); assert.match(r.stdout, /^ {2}p /m);
});

test('check: SIZE table has a row per scope and shared sizes once, exit 0', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^bank check: /m);
  assert.match(r.stdout, /^SIZE \(chars\)$/m);
  assert.match(r.stdout, /^ {2}scope +rules +index +lines +skills +session \/ limit$/m);
  assert.match(r.stdout, new RegExp(`^  global +\\d+ +\\d+ +\\d+ +\\d+ +\\d+ \\/ ${TOTAL_WARN} +\\(\\d+%\\)$`, 'm'));
  assert.equal(r.stdout.match(/^ {2}glossary \d+, protocol \d+$/gm)?.length, 1, 'shared sizes printed exactly once');
  assert.doesNotMatch(r.stdout, /warn: opencode context/);
});

test('formatCheck: ok line, ERROR/WARN sections flush left with indented hint, over-limit row marked', () => {
  const sizes = [{ scope: 'p', rules: 1, index: 3, lines: 4, skills: 5, session: TOTAL_WARN + 1 }], shared = { glossary: 6, protocol: 7 };
  assert.match(formatCheck({ bad: [], warn: [], sizes, shared }), /^bank check: ok$/m);
  const out = formatCheck({ bad: ['k/a.md: unreadable'], warn: ['warn: skills: too big\nraise the budget'], sizes, shared });
  assert.match(out, /^bank check: 1 error, 1 warn$/m);
  assert.match(out, /^ERROR\nk\/a\.md: unreadable$/m);
  assert.match(out, /^WARN\n\[Skills\] 1\nwarn: skills: too big\n {2}raise the budget$/m);
  assert.match(out, new RegExp(`^  p +1 +3 +4 +5 +${TOTAL_WARN + 1} \\/ ${TOTAL_WARN} +\\(100%\\) !$`, 'm'));
});

test('check: `protocol` size equals the chars `context protocol` prints for the same bank', () => {
  const bank = tmp(), c = run(bank, tmp(), 'check'), p = run(bank, tmp(), 'context', 'protocol');
  assert.equal(+c.stdout.match(/^ {2}glossary \d+, protocol (\d+)$/m)[1], [...p.stdout].length);
});

test('check: oversized protocol is a bad line, exit 1 (temp framework copy, real protocol untouched)', () => {
  const fw = tmp(), bank = tmp(), binDir = new URL('../..', import.meta.url).pathname;
  cpSync(binDir, join(fw, 'bin'), { recursive: true });
  cpSync(new URL('../../../config', import.meta.url).pathname, join(fw, 'config'), { recursive: true });
  mkdirSync(join(fw, 'prompts/protocol'), { recursive: true });
  writeFileSync(join(fw, 'prompts/protocol/protocol.md'), 'p'.repeat(SLICE_MAX + 10) + '\n');
  const r = spawnSync('node', [join(fw, 'bin/bank.mjs'), 'check'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, new RegExp(`^context protocol --part 1: ${SLICE_MAX + 11} chars, limit 10000$`, 'm'));
  assert.match(r.stdout, new RegExp(`^context protocol: ${SLICE_MAX + 11} chars, limit ${SLICE_MAX}$`, 'm'));
  assert.equal(r.stdout.match(/^ {2}glossary \d+, protocol \d+$/gm)?.length, 1);
});

test('check: a protocol part over the Claude 10,000 cap fails even when the protocol fits the slice cap', () => {
  const fw = tmp(), bank = tmp(), binDir = new URL('../..', import.meta.url).pathname;
  cpSync(binDir, join(fw, 'bin'), { recursive: true });
  cpSync(new URL('../../../config', import.meta.url).pathname, join(fw, 'config'), { recursive: true });
  mkdirSync(join(fw, 'prompts/protocol'), { recursive: true });
  const body = '## A\n' + 'a'.repeat(11000) + '\n## B\n' + 'b'.repeat(200) + '\n';
  writeFileSync(join(fw, 'prompts/protocol/protocol.md'), body);
  const cut = body.indexOf('## B');
  assert.ok(body.length + 1 < SLICE_MAX, `total ${body.length + 1}`);
  const r = spawnSync('node', [join(fw, 'bin/bank.mjs'), 'check'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, new RegExp(`^context protocol --part 1: ${cut} chars, limit 10000$`, 'm'));
  assert.doesNotMatch(r.stdout, /^context protocol: /m);
});

test('lintLog: valid logs clean; markdown heading, missing or out-of-order heading warn', () => {
  const ok = 'Done:\n- x\n\nFailures:\nnone\n\nLessons:\nnone\n\nFacts:\n- f\n\nOpen:\n- none\n';
  const plain = 'Done:\n- x\n\nOpen:\n- none\n';
  const mdWarn = "warn: r markdown heading: use plain 'Done:', 'Open:', 'Handoff:' (historical 'Failures:', 'Lessons:', 'Facts:')";
  assert.deepEqual(lintLog(ok, 'r'), []);
  assert.deepEqual(lintLog(ok + 'Handoff:\n- next\n', 'r'), []);
  assert.deepEqual(lintLog(plain, 'r'), []);
  assert.deepEqual(lintLog(plain + '\nHandoff:\n- next\n', 'r'), []);
  assert.deepEqual(lintLog(plain.replace('Done:', '## Done:'), 'r'), [mdWarn]);
  assert.deepEqual(lintLog(ok.replace('Done:', '## Done:'), 'r'), [mdWarn]);
  assert.deepEqual(lintLog(ok.replace('Done:', '# Done:'), 'r'), [mdWarn]);
  assert.deepEqual(lintLog(plain + '\n## Handoff:\n- next\n', 'r'), [mdWarn]);
  assert.match(lintLog(ok.replace(/Lessons:\nnone\n\n/, ''), 'r')[0], /^warn: r headings: need Done:/);
  assert.match(lintLog(ok.replace('Facts:', 'Fact:').replace('Failures:', 'Facts:'), 'r')[0], /headings/);
  assert.match(lintLog(plain.replace(/Open:\n- none\n/, ''), 'r')[0], /headings/);
  assert.match(lintLog('Open:\n- none\n\nDone:\n- x\n', 'r')[0], /headings/);
  assert.match(lintLog('Done:\n- x\n\nHandoff:\n- next\n\nOpen:\n- none\n', 'r')[0], /headings/);
});

test('check: budget, frontmatter, url source failures', () => {
  const bank = tmp();
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(RULES_WARN + 1));
  put(bank, 'knowledge/p/nofm.md', 'bare\n');
  put(bank, 'knowledge/p/partial.md', '---\nsource: x\n---\n');
  put(bank, 'rules/p/lesson.md', '---\nsource: https://example.com/x\ncreated: 2026-01-01\n---\nL\n');
  put(bank, 'rules/p/nosource.md', '---\ncreated: 2026-01-01\n---\nL\n');
  put(bank, 'rules/p/scoped.md', '---\nsource: s\ncreated: 2026-01-01\npaths: src/**\n---\nL\n');
  const r = run(bank, tmp(), 'check');
  assert.notEqual(r.status, 0);
  for (const re of [new RegExp(`warn: rules\\/global: \\d+ chars, warn at ${RULES_WARN}`), /nofm\.md: missing frontmatter/, /partial\.md: missing frontmatter field 'created'/, /lesson\.md: lesson source .*not a url/]) assert.match(r.stdout, re);
  const errors = r.stdout.split('\nWARN\n')[0];
  assert.match(errors, /^rules\/p\/nosource\.md: missing frontmatter field 'source'$/m);
  assert.match(errors, /^rules\/p\/scoped\.md: frontmatter 'paths:' is not supported/m);
});

test('check: a rule file without frontmatter is reported, exit 1', () => {
  const bank = tmp();
  put(bank, 'rules/global/plain.md', 'just text\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /rules\/global\/plain\.md: rule needs frontmatter \(source:, created:\)/);
});

test('check: rules warn counts body chars after frontmatter, global and project separately', () => {
  const longFm = '---\ncreated: 2026-01-01\nsource:\n' + '  - ref\n'.repeat(120) + '---\n';
  const bank = tmp();
  put(bank, 'rules/global/r.md', longFm + 'x'.repeat(RULES_WARN) + '\n');
  let r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /warn: rules\//);
  put(bank, 'rules/global/r.md', longFm + 'x'.repeat(RULES_WARN + 1) + '\n');
  r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0); assert.match(r.stdout, new RegExp(`^warn: rules\\/global: ${RULES_WARN + 1} chars, warn at ${RULES_WARN}$`, 'm'));
  const b2 = tmp();
  put(b2, 'rules/global/g.md', FM + 'small\n');
  put(b2, 'rules/p/a.md', FM + 'x'.repeat(RULES_WARN + 1) + '\n');
  r = run(b2, mkrepo('p'), 'check');
  assert.match(r.stdout, new RegExp(`^warn: rules\\/p: ${RULES_WARN + 1} chars, warn at ${RULES_WARN}$`, 'm')); assert.doesNotMatch(r.stdout, /warn: rules\/global/);
  const b3 = tmp();
  put(b3, 'rules/global/g.md', FM + 'x'.repeat(Math.floor(RULES_WARN * 0.6)) + '\n');
  put(b3, 'rules/p/a.md', FM + 'x'.repeat(Math.floor(RULES_WARN * 0.6)) + '\n');
  r = run(b3, mkrepo('p'), 'check');
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /warn: rules\//);
  const b4 = tmp();
  put(b4, 'rules/global/g.md', FM + 'x'.repeat(RULES_WARN + 1) + '\n');
  put(b4, 'rules/p/a.md', FM + 'small\n'); put(b4, 'rules/q/a.md', FM + 'small\n');
  r = run(b4, tmp(), 'check');
  assert.equal(r.status, 0); assert.equal(r.stdout.match(/warn: rules\/global/g).length, 1);
});

test('check: protocol refs named both ways', () => {
  const d = tmp();
  for (const f of ['protocol.md', 'glossary.md', 'log.md', 'orphan.md']) put(d, f, 'x\n');
  assert.deepEqual(checkProtocolRefs('Read ${BANK_REF}/missing-ref.md and ${BANK_REF}/log.md', d), [
    'prompts/protocol/protocol.md: ref ${BANK_REF}/missing-ref.md missing',
    'prompts/protocol/orphan.md: not named in protocol.md; add a "Read ${BANK_REF}/orphan.md" trigger',
  ]);
  const real = fileURLToPath(new URL('../../../prompts/protocol', import.meta.url));
  assert.deepEqual(checkProtocolRefs(readFileSync(join(real, 'protocol.md'), 'utf8'), real), []);
});

test('check survives broken symlink; rejects any scheme and www source', () => {
  const bank = tmp();
  mkdirSync(join(bank, 'knowledge'), { recursive: true });
  symlinkSync('/nonexistent-zzz', join(bank, 'knowledge/dangling'));
  put(bank, 'rules/p/a.md', '---\nsource: ftp://x/y\ncreated: 2026-01-01\n---\nL\n');
  put(bank, 'rules/p/b.md', '---\nsource: www.x.com/y\ncreated: 2026-01-01\n---\nL\n');
  const r = run(bank, tmp(), 'check');
  assert.doesNotMatch(r.stderr, /ENOENT|TypeError/);
  assert.match(r.stdout, /a\.md: lesson source/); assert.match(r.stdout, /b\.md: lesson source/);
});

test('check: rule frontmatter paths: is a bad line (inline, block, empty)', () => {
  const bad = (/** @type {string} */ rel) => new RegExp(`${rel.replace(/[./]/g, m => '\\' + m)}: frontmatter 'paths:' is not supported; state when the rule applies in its text`);
  const bank = tmp();
  put(bank, 'rules/p/inline.md', '---\ncreated: 2026-01-01\nsource: x\npaths: ["**/README.md"]\n---\nL\n');
  put(bank, 'rules/global/block.md', '---\ncreated: 2026-01-01\nsource: x\npaths:\n  - a/**\n---\nL\n');
  put(bank, 'rules/p/empty.md', '---\ncreated: 2026-01-01\nsource: x\npaths:\n---\nL\n');
  put(bank, 'rules/p/ok.md', '---\ncreated: 2026-01-01\nsource: x\n---\nL\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, bad('rules/p/inline.md'));
  assert.match(r.stdout, bad('rules/global/block.md'));
  assert.match(r.stdout, bad('rules/p/empty.md'));
  assert.doesNotMatch(r.stdout, /rules\/p\/ok\.md: frontmatter/);
});

test('check: rule without frontmatter or without paths key has no paths: line', () => {
  const bank = tmp();
  put(bank, 'rules/p/plain.md', 'plain rule, no frontmatter\n');
  put(bank, 'rules/p/fm.md', '---\ncreated: 2026-01-01\nsource: x\n---\nL\n');
  const r = run(bank, tmp(), 'check');
  assert.doesNotMatch(r.stdout, /frontmatter 'paths:'/);
});

test('check: secret scan covers bank docs/', () => {
  const bank = tmp();
  put(bank, 'docs/proj/reports/x.md', 'aws AKIA' + 'ABCDEFGHIJKLMNOP\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.equal(r.stdout.match(/possible secret/g).length, 1, r.stdout);
  assert.match(r.stdout, /docs\/proj\/reports\/x\.md:1: possible secret \(aws key\)/);
});

test('check: bank without docs/ passes', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  const r = run(bank, tmp(), 'check');
  assert.doesNotMatch(r.stdout, /docs/);
});

test('check: flags secrets without echoing them', () => {
  const bank = tmp(), key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  put(bank, 'knowledge/p/a.md', note('ok') + `aws ${key}\n`);
  put(bank, 'work/p/log/2026-01-01-x.md', 'password: hunter2hunter2xx\n');
  put(bank, 'knowledge/p/b.md', note('clean') + 'token budget is 5000 tokens; see password policy\npassword: process.env.DB_PASSWORD\ntoken=$SOME_ENV_VAR_NAME\napi_key: <your-key-goes-here>\n');
  const shapes = ['AIza' + 'a'.repeat(35), 'sk_live_' + 'a1'.repeat(12), 'npm_' + 'a'.repeat(36), 'postgres://admin:s3cretpw@db.example.com/x', 'redis://:s3cretpw@cache.example.com:6379', 'Authorization: Bearer ' + 'abcDEF123456'.repeat(2)];
  put(bank, 'knowledge/p/c.md', note('shapes') + shapes.join('\n') + '\n');
  put(bank, 'knowledge/p/d.md', note('near') + 'see https://github.com/org/repo\nssh://git@host/x\nhttps://user@host\npostgres://user:<password>@host/db\nurl://u:${PASS}@h/x\nAuthorization: Bearer <token>\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  for (const n of ['gcp api key', 'stripe key', 'npm token', 'url credentials', 'bearer token']) assert.match(r.stdout, new RegExp(`c\\.md:\\d+: possible secret \\(${n}\\)`));
  assert.doesNotMatch(r.stdout, /d\.md|s3cretpw/);
  assert.match(r.stdout, /knowledge\/p\/a\.md:7: possible secret \(aws key\)/);
  assert.match(r.stdout, /work\/p\/log\/2026-01-01-x\.md:1: possible secret \(assignment\)/);
  assert.doesNotMatch(r.stdout, /b\.md|AKIAABCD|hunter2/);
});

test('missing bank: check exits 1, backlog exits 2 and creates nothing', () => {
  const bank = join(tmp(), 'nope'), cwd = tmp();
  const c = run(bank, cwd, 'check');
  assert.equal(c.status, 1); assert.ok(c.stderr.includes(bank)); assert.match(c.stderr, /^bank: no bank at /);
  const b = run(bank, cwd, 'backlog', 'add', '--kind', 'fix', 'z', '--project', 'p', '--intent', 'x done');
  assert.equal(b.status, 2); assert.equal(existsSync(bank), false);
});

test('check: stale refs in knowledge warn, exit stays 0', () => {
  const bank = tmp(), repo = mkrepo('proj'), other = mkrepo('other');
  g(bank, 'init', '-q'); g(bank, 'commit', '-q', '--allow-empty', '-m', 'bank-only');
  const bankHash = g(bank, 'rev-parse', 'HEAD').toString().trim();
  assert.notEqual(spawnSync('git', ['cat-file', '-e', `${bankHash}^{commit}`], { cwd: repo }).status, 0, 'hash absent from code repo');
  put(repo, 'src/real.ts', 'x\n');
  const body = (/** @type {string} */ s, /** @type {string} */ extra) => `---\nsource: ${s}\ncreated: 2026-01-01\nsummary: x\n---\n${extra}\n`;
  put(bank, 'knowledge/proj/a.md', body('src/real.ts src/src-missing.ts /etc/nonexistent-src/s.md 0bdfebc:docs/pinned-missing.md', [
    'line ref src/real.ts:7,30 and bin/x.mjs:76-86,517-518',
    'gone /Users/nonexistent-zz/file.txt and ~/nonexistent-zz/f.md.',
    `ok ${repo}/src/real.ts and src/real.ts and src/missing.ts`,
    'url https://example.com/a.js:3 host 127.0.0.1:20128 at 12:30 <file>:12',
    'commit deadbee0000',
    `bank commit ${bankHash}`,
    '${BANK_FRAMEWORK:-~/x}/bin/bank.mjs /api/health /tmp/zz/a.md ./serve.mjs src/body-missing.ts',
    '```', 'fenced src/q.ts:9', '```'].join('\n')));
  put(bank, 'knowledge/third/b.md', body('src/a.ts', 'src/missing.ts commit deadbee0000'));
  const r = run(bank, repo, 'check');
  assert.equal(r.status, 0);
  for (const re of [/a\.md:6: src\/real\.ts:7,30 \(line ref/, /a\.md:6: bin\/x\.mjs:76-86,517-518 \(line ref/, /\/etc\/nonexistent-src\/s\.md \(missing path/, /deadbee0000 \(unknown commit/, /a\.md:2: src\/src-missing\.ts \(missing path/]) assert.match(r.stdout, re);
  for (const re of [/nonexistent-zz/, /pinned-missing/, /example\.com/, /20128/, /12:30/, /<file>/, /q\.ts/, /\/bin\/bank\.mjs \(missing/, /api\/health/, /tmp\/zz/, /serve\.mjs/, /body-missing/, /real\.ts \(missing/, /b\.md.*(missing path|unknown commit)/]) assert.doesNotMatch(r.stdout, re);
  assert.doesNotMatch(r.stdout, new RegExp(`${bankHash.slice(0, 7)}\\w* \\(unknown commit`));
  assert.equal(run(bank, other, 'check').stdout.includes('src/missing.ts (missing'), false);
});

test('K7 check: log heading warnings, warn only (no length cap)', () => {
  const bank = tmp();
  const good = ['Done:', '- a', 'Open:', '- none'].join('\n') + '\n';
  const legacy = ['Done:', '- a', 'Failures:', '- none', 'Lessons:', '- none', 'Facts:', '- none', 'Open:', '- none'].join('\n') + '\n';
  put(bank, 'work/k7/log/2026-01-01-0100-good.md', good);
  put(bank, 'work/k7/log/2026-01-01-0150-handoff.md', good + 'Handoff:\n- stopped after tests (backlog my-item)\n');
  put(bank, 'work/k7/log/2026-01-01-0160-legacy.md', legacy);
  put(bank, 'work/k7/log/2026-01-01-0170-legacy-handoff.md', legacy + 'Handoff:\n- stopped after tests (backlog my-item)\n');
  put(bank, 'work/k7/log/2026-01-01-0200-long.md', good + Array.from({ length: 30 }, (_, i) => `- l${i}`).join('\n') + '\n');
  put(bank, 'work/k7/log/2026-01-01-0300-order.md', ['Open:', '- none', 'Done:', '- a'].join('\n') + '\n');
  put(bank, 'work/k7/log/2026-01-01-0400-md.md', '---\nclosed: 2026-01-01T00:00:00Z\n---\n' + good.split('\n').map(l => /:$/.test(l) ? `## ${l}` : l).join('\n'));
  put(bank, 'work/k7/log/2026-01-01-0500-stub-abcdefgh.md', 'nothing\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /0100-good|0150-handoff|0160-legacy|0170-legacy-handoff|0500-stub/);
  assert.doesNotMatch(r.stdout, /0200-long/);
  assert.match(r.stdout, /warn: work\/k7\/log\/2026-01-01-0300-order\.md headings/);
  assert.match(r.stdout, /warn: work\/k7\/log\/2026-01-01-0400-md\.md markdown heading/);
  assert.doesNotMatch(r.stdout, /0400-md\.md headings/);
});

test('protocol: ## headings present and in order (Bank, Rules, Knowledge, Skills, Work > Log, Backlog item, Work doc)', () => {
  const lines = readFileSync(fileURLToPath(new URL('../../../prompts/protocol/protocol.md', import.meta.url)), 'utf8').split('\n');
  const want = ['## Bank', '## Rules', '## Knowledge', '## Skills', '## Work', '### Log', '### Backlog item', '### Work doc'];
  const pos = want.map(h => { const i = lines.indexOf(h); assert.ok(i >= 0, `missing heading line: ${h}`); return i; });
  assert.deepEqual(pos, [...pos].sort((a, b) => a - b), 'headings out of order');
});

test('protocol: knowledge.md has ## Note format before ## Overview note', () => {
  const lines = readFileSync(fileURLToPath(new URL('../../../prompts/protocol/knowledge.md', import.meta.url)), 'utf8').split('\n');
  const note = lines.indexOf('## Note format');
  const overview = lines.indexOf('## Overview note');
  assert.ok(note >= 0, 'missing heading line: ## Note format');
  assert.ok(overview >= 0, 'missing heading line: ## Overview note');
  assert.ok(note < overview, '## Note format must come before ## Overview note');
});

test('protocol: glossary.md headings follow original layering without tables', () => {
  const text = readFileSync(fileURLToPath(new URL('../../../prompts/protocol/glossary.md', import.meta.url)), 'utf8');
  const lines = text.split('\n');

  assert.ok(!lines.some(l => l.startsWith('|')), 'tables must be gone: no line should start with |');

  const groups = [
    { heading: '## Places', level: '###', terms: ['Bank', 'Project', 'Scope', 'Repo docs', 'Transcript'] },
    { heading: '## Layers', terms: [] },
    { heading: '### Rules: `rules/<scope>/`', prefix: '### Rules: ', level: '####', terms: ['Rule', 'Lesson'] },
    { heading: '### Knowledge: `knowledge/<scope>/`', prefix: '### Knowledge: ', level: '####', terms: ['Knowledge note', 'Explaining fact', 'Overview note', 'Pointer', 'INDEX', 'Invalidate'] },
    { heading: '### Work: `work/<project>/`', prefix: '### Work: ', level: '####', terms: ['Log', 'Fact', 'Stub', 'Backlog item', 'Item link', 'Item status', 'Work doc'] },
    { heading: '### Skills: `skills/<scope>/`', prefix: '### Skills: ', level: '####', terms: ['Learned skill', 'Skill: outside the bank'] },
    { heading: '### Guards: `guards/<scope>/`', prefix: '### Guards: ', level: '####', terms: ['Guard'] },
    { heading: '## Orchestration', level: '###', terms: ['Item lead', 'Worker', 'Role', 'Preset', 'Status mover'] },
    { heading: '## Shared fields', level: '###', terms: ['Slug', '`summary:`', '`source:` on a rule'] },
    { heading: '## Writers', level: '###', terms: ['Overview rewrite'] },
  ];

  let prevIdx = -1;
  const groupIndices = /** @type {number[]} */ ([]);
  for (const g of groups) {
    const idx = lines.findIndex((l, i) => i > prevIdx && (g.prefix ? l.startsWith(g.prefix) : l === g.heading));
    assert.ok(idx > prevIdx, `missing or out-of-order group heading: ${g.heading}`);
    groupIndices.push(idx);
    prevIdx = idx;
  }

  const allTermHeadings = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    if (!g.terms || g.terms.length === 0) continue;
    const startIdx = groupIndices[gi];
    const endIdx = gi + 1 < groupIndices.length ? groupIndices[gi + 1] : lines.length;

    let termPrevIdx = startIdx;
    for (const term of g.terms) {
      const expectedHeading = `${g.level} ${term}`;
      allTermHeadings.push(expectedHeading);
      const tIdx = lines.findIndex((l, i) => i > termPrevIdx && i < endIdx && l === expectedHeading);
      assert.ok(tIdx > termPrevIdx && tIdx < endIdx, `missing heading line: ${expectedHeading}`);
      termPrevIdx = tIdx;
    }
  }

  const uniqueHeadings = new Set(allTermHeadings);
  assert.strictEqual(uniqueHeadings.size, allTermHeadings.length, 'term headings must be unique');
});

test('check: ROLE_SECTIONS heading anchors validation', () => {
  const d = tmp();
  put(d, 'protocol/doc.md', '### H3Only\nsome body\n```\n## InFence\n```\n# Top\ntop body\n');

  const missingRoleSections = {
    testRole: [{ file: 'protocol/doc.md', headings: ['H3Only', 'MissingHeading', 'InFence'] }],
  };
  assert.deepEqual(checkRoleSections(missingRoleSections, d), [
    "protocol/doc.md: role testRole heading 'MissingHeading' missing",
    "protocol/doc.md: role testRole heading 'InFence' missing",
  ]);

  const missingFileRoleSections = {
    testRole: [{ file: 'protocol/nonexistent.md', headings: ['AnyHeading'] }],
  };
  assert.deepEqual(checkRoleSections(missingFileRoleSections, d), [
    "protocol/nonexistent.md: role testRole heading 'AnyHeading' missing",
  ]);

  const okRoleSections = {
    testRole: [{ file: 'protocol/doc.md', headings: ['H3Only', 'Top'] }],
  };
  assert.deepEqual(checkRoleSections(okRoleSections, d), []);

  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  assert.deepEqual(checkRoleSections(ROLE_SECTIONS, repoRoot), []);
});


const ledLine = (o = {}) => JSON.stringify({ layer: 'rule', target: 'rules/p/x.md', kind: 'new', summary: 's', reason: 'nope', claims: ['a:1:1'], src: 'work/p/log/x.md', run: '20260101-120000-p', date: '2026-10-30', ...o });

test('check: valid curate/decisions.jsonl passes', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  put(bank, 'curate/decisions.jsonl', ledLine() + '\n' + ledLine({ kind: 'skip', skip: 'no-evidence', summary: '', reason: 'no evidence', claims: [] }) + '\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0, r.stdout);
  assert.doesNotMatch(r.stdout, /curate\/decisions\.jsonl/);
});

test('check: covered drafter skip in curate/decisions.jsonl passes', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  put(bank, 'curate/decisions.jsonl', ledLine({ kind: 'skip', skip: 'covered', summary: '', reason: 'covered by rules/p/y.md', claims: [] }) + '\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0, r.stdout);
  assert.doesNotMatch(r.stdout, /curate\/decisions\.jsonl/);
});

test('check: bad ledger lines are reported with line numbers', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  put(bank, 'curate/decisions.jsonl', [ledLine(), '{not json', '{}'].join('\n') + '\n');
  const r = run(bank, tmp(), 'check');
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /curate\/decisions\.jsonl:2: invalid JSON/);
  assert.match(r.stdout, /curate\/decisions\.jsonl:3: /);
});

test('check: secret in the ledger is flagged', () => {
  const bank = tmp(), key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  put(bank, 'curate/decisions.jsonl', ledLine({ reason: `aws ${key}` }) + '\n');
  const r = run(bank, tmp(), 'check');
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /curate\/decisions\.jsonl:1: possible secret \(aws key\)/);
  assert.doesNotMatch(r.stdout, /AKIAABCDEFGHIJKLMNOP/);
});

test('check reports a skill missing source', () => {
  const bank = tmp();
  put(bank, 'skills/global/x/SKILL.md', '---\nname: x\ndescription: "d"\ncreated: 2026-10-31\n---\nbody\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /skills\/global\/x\/SKILL\.md: missing frontmatter field 'source'/);
});

test('check scans skills/ for secrets', () => {
  const bank = tmp(), key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  put(bank, 'skills/global/x/SKILL.md', `---\nname: x\ndescription: "d"\nsource: commit abc1234\ncreated: 2026-10-31\n---\n${key}\n`);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /skills\/global\/x\/SKILL\.md:\d+: possible secret \(aws key\)/);
  assert.doesNotMatch(r.stdout, /AKIAABCD/);
});

test('check ok with no skills dir', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /skills\//);
});

test('check lints project skills of the current project only', () => {
  const bank = tmp(), repo = mkrepo('p');
  put(bank, 'knowledge/p/a.md', note('ok'));
  put(bank, 'knowledge/q/a.md', note('ok'));
  put(bank, 'skills/p/x/SKILL.md', 'no fm\n');
  put(bank, 'skills/q/y/SKILL.md', 'no fm\n');
  const r = run(bank, repo, 'check');
  assert.match(r.stdout, /skills\/p\/x\/SKILL\.md: missing frontmatter/);
  assert.doesNotMatch(r.stdout, /skills\/q\//);
});

test('check prints the skills budget warning and still exits 0', () => {
  const home = tmp(), bank = tmp(), cfg = join(bank, 'cfg');
  for (const n of ['a', 'b']) put(cfg, `skills/${n}/SKILL.md`, `---\nname: ${n}\ndescription: ${'x'.repeat(10001)}\n---\nbody\n`);
  put(cfg, 'settings.json', JSON.stringify({ env: { SLASH_COMMAND_TOOL_CHAR_BUDGET: '20000' } }));
  const r = runEnv(mkEnv(home, { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfg }), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /skills: listed skills total \d+ chars .* > budget 20000 \(SLASH_COMMAND_TOOL_CHAR_BUDGET in the Claude settings env\)/);
  assert.match(r.stdout, /set SLASH_COMMAND_TOOL_CHAR_BUDGET in the settings env to at least/);
});

const skillsBank = (/** @type {boolean} */ withSkills) => {
  const bank = tmp();
  for (let i = 0; i < 100; i++) put(bank, `knowledge/p/n${i}.md`, note('s'.repeat(70) + i));
  if (withSkills) for (let i = 0; i < 40; i++) put(bank, `skills/p/s${i}/SKILL.md`, `---\nname: s${i}\ndescription: "${'d'.repeat(200)}"\nsource: commit abc1234\ncreated: 2026-10-31\n---\nbody\n`);
  return bank;
};
const checkIn = (/** @type {string} */ bank, /** @type {string} */ repo) => spawnBank(['check'], { env: mkEnv(tmp(), { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: tmp() }), cwd: repo });

test(`check warns, never fails, when the whole session-start load passes ${TOTAL_WARN}`, () => {
  const over = tmp(), under = tmp();
  put(over, 'rules/global/big.md', FM + 'x'.repeat(TOTAL_WARN + 1));
  put(under, 'rules/global/mid.md', FM + 'x'.repeat(15000));
  const r = checkIn(over, tmp());
  assert.equal(r.status, 0);
  assert.match(r.stdout, new RegExp(`^warn: context session \\(global\\): session-start load \\d+ chars, warn at ${TOTAL_WARN}$`, 'm'));
  assert.doesNotMatch(r.stdout, /^(?!warn: ).*context session/m);
  const u = checkIn(under, tmp());
  assert.equal(u.status, 0);
  assert.doesNotMatch(u.stdout, /context session/);
});

test('check: the ceiling counts glossary and protocol, not only rules and skills', () => {
  const bank = tmp(), repo = mkrepo('p');
  const sh = checkIn(bank, repo).stdout.match(/glossary (\d+), protocol (\d+)/);
  assert.ok(sh);
  const load = +sh[1] + +sh[2];
  put(bank, 'rules/global/g.md', FM + 'x'.repeat(TOTAL_WARN - load - 1000));
  put(bank, 'rules/p/r.md', FM + 'r'.repeat(7000));
  const r = checkIn(bank, repo), p = +r.stdout.match(new RegExp(`^  p +\\d+ +\\d+ +\\d+ +\\d+ +(\\d+) \\/ ${TOTAL_WARN} `, 'm'))[1];
  assert.ok(p > TOTAL_WARN, `session ${p}`);
  assert.match(r.stdout, new RegExp(`^warn: context session \\(p\\): session-start load \\d+ chars, warn at ${TOTAL_WARN}$`, 'm'));
  assert.doesNotMatch(r.stdout, /^warn: context session \(global\)/m, 'global scope stays under');
});

test('check session skips the project rules switched off, keeps global rules', () => {
  const bank = tmp(), repo = mkrepo('p');
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(45001));
  put(bank, 'rules/p/mine.md', FM + 'y'.repeat(500));
  const total = (/** @type {string} */ out) => +/** @type {RegExpMatchArray} */ (out.match(/context session \(p\): session-start load (\d+) chars/))[1];
  const on = total(checkIn(bank, repo).stdout);
  const rulesCol = +checkIn(bank, repo).stdout.match(/^ {2}p +(\d+) /m)[1];
  put(bank, '.cache/context-off', 'rules\n');
  const off = total(checkIn(bank, repo).stdout);
  assert.equal(on - off, rulesCol);
  assert.ok(on - off > 500);
});

test('check session is glossary + protocol + global rule bodies + printed project rules and skills', () => {
  const bank = tmp();
  put(bank, 'rules/global/g.md', FM + 'x'.repeat(1000));
  put(bank, 'rules/p/r.md', FM + 'x'.repeat(500));
    const r = checkIn(bank, mkrepo('p'));
  const m = r.stdout.match(new RegExp(`^  p +(\\d+) +\\d+ +\\d+ +(\\d+) +(\\d+) \\/ ${TOTAL_WARN} `, 'm')), sh = r.stdout.match(/glossary (\d+), protocol (\d+)/);
  assert.ok(m && sh);
  assert.equal(+m[3], +sh[1] + +sh[2] + 1000 + +m[1] + +m[2]);
});

/** @param {string} bank @param {string} repo @returns {import('./check.mjs').CheckResult} */
const checkDataIn = (bank, repo) => {
  const r = spawnSync('node', ['--input-type=module', '-e', `import(${JSON.stringify(new URL('./check.mjs', import.meta.url).href)}).then(m => console.log(JSON.stringify(m.checkData())))`], { env: mkEnv(tmp(), { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: tmp() }), cwd: repo, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('checkData: sizes carry parts and session that agree with total, switches zero the parts', () => {
  const bank = tmp(), repo = mkrepo('p'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'rules/global/g.md', FM + 'x'.repeat(1000));
  put(bank, 'rules/p/r.md', FM + 'y'.repeat(500));
  put(bank, 'work/p/backlog/item.md', 'b'.repeat(3000));
  put(bank, 'work/p/backlog/item.claim', `${br}\n`);
  for (let i = 0; i < 5; i++) put(bank, `knowledge/p/n${i}.md`, note('s'.repeat(70) + i));
  for (let i = 0; i < 3; i++) put(bank, `skills/p/s${i}/SKILL.md`, `---\nname: s${i}\ndescription: "${'d'.repeat(200)}"\nsource: commit abc1234\ncreated: 2026-10-31\n---\nbody\n`);
  const sum = (/** @type {import('./check.mjs').CheckResult} */ d, /** @type {import('./check.mjs').CheckSize} */ s) => d.shared.glossary + d.shared.protocol + d.shared.globalRules + d.shared.globalSkills + s.parts.rules + s.parts.skills;
  const on = checkDataIn(bank, repo), p = /** @type {import('./check.mjs').CheckSize} */ (on.sizes.find(s => s.scope === 'p')), gl = /** @type {import('./check.mjs').CheckSize} */ (on.sizes.find(s => s.scope === 'global'));
  assert.ok(p.parts && gl.parts, 'sizes rows carry parts');
  assert.equal(on.limit, TOTAL_WARN);
  assert.equal(p.session, sum(on, p));
  assert.equal(p.parts.rules, p.rules);
  assert.ok(p.parts.rules > 500 && p.parts.skills > 0);
  assert.equal(gl.parts.rules, 0);
  put(bank, '.cache/context-off', 'rules\n');
  const off = checkDataIn(bank, repo), q = /** @type {import('./check.mjs').CheckSize} */ (off.sizes.find(s => s.scope === 'p'));
  assert.equal(q.parts.rules, 0);
  assert.equal(p.session - q.session, p.rules);
  assert.equal(q.session, sum(off, q));
  assert.equal(q.rules, p.rules);
});

test('check session grows by exactly the skills chars when skills exist', () => {
  const repo = mkrepo('p');
  const total = (/** @type {{ stdout: string }} */ r) => Number(/** @type {RegExpMatchArray} */ (r.stdout.match(new RegExp(`^  p +(\\d+) +(\\d+) +\\d+ +(\\d+) +(\\d+) \\/ ${TOTAL_WARN}`, 'm')))[4]);
  const without = checkIn(skillsBank(false), repo), withS = checkIn(skillsBank(true), repo);
  assert.equal(without.status, 0); assert.equal(withS.status, 0);
  const sk = Number(withS.stdout.match(new RegExp(`^  p +(\\d+) +(\\d+) +\\d+ +(\\d+) +(\\d+) \\/ ${TOTAL_WARN}`, 'm'))[3]);
  assert.ok(sk > 0);
  assert.equal(total(withS) - total(without), sk);
});

test('check: learned-skill descriptions over the warn limit warn, exit 0', () => {
  const mkSkills = (/** @type {number} */ n, /** @type {number} */ budget) => {
    const bank = tmp(), cd = tmp();
    mkdirSync(join(cd, 'skills'), { recursive: true });
    put(cd, 'settings.json', JSON.stringify({ env: { SLASH_COMMAND_TOOL_CHAR_BUDGET: String(budget) } }));
    for (let i = 0; i < n; i++) {
      put(bank, `skills/global/s${i}/SKILL.md`, `---\nname: s${i}\ndescription: "${'d'.repeat(250)}"\nsource: commit abc1234\ncreated: 2026-10-31\n---\nbody\n`);
      symlinkSync(join(bank, `skills/global/s${i}`), join(cd, `skills/s${i}`));
    }
    return spawnBank(['check'], { env: mkEnv(tmp(), { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cd }), cwd: tmp() });
  };
  const over = mkSkills(5, 1000);
  assert.equal(over.status, 0);
  assert.match(over.stdout, /^warn: skills: listed skills total \d+ chars .* > budget 1000 /m);
  const under = mkSkills(5, 10000000);
  assert.equal(under.status, 0);
  assert.doesNotMatch(under.stdout, /listed skills total/);
});

const DECL = (id = 'g1', body = 'Do not force push.\n') => `---\nid: ${id}\nbehaviour: no force push\nfact: push command\nparent: bug\nsource: user order\ncreated: ${today()}\nevent: before-tool\neffect: block\nmatch-command: git push .*--force\n---\n${body}`;
const BAD_CELL_DECL = `---\nid: g1\nbehaviour: no force push\nfact: push command\nparent: bug\nsource: user order\ncreated: ${today()}\nevent: before-tool\neffect: inject\nmatch-command: git push .*--force\n---\nDo not force push.\n`;
const guardRaw = (/** @type {string} */ bank, /** @type {string} */ scope, /** @type {string} */ id, /** @type {string} */ text) => put(bank, `guards/${scope}/${id}/GUARD.md`, text);
const guard = (/** @type {string} */ bank, /** @type {string} */ scope, /** @type {string} */ id, /** @type {string} */ text) => {
  guardRaw(bank, scope, id, text);
  if (!/^match-(command|content):/m.test(text)) return;
  const ev = (/** @type {string} */ command) => JSON.stringify({ tool_name: 'Bash', tool_input: { command, content: command === 'ls' ? 'y' : 'x' } });
  put(bank, `guards/${scope}/${id}/fixtures/fire.json`, JSON.stringify({ expect: 'fire', event: JSON.parse(ev('git push --force')) }));
  put(bank, `guards/${scope}/${id}/fixtures/pass.json`, JSON.stringify({ expect: 'pass', event: JSON.parse(ev('ls')) }));
};

test('check: a valid guard passes and the context size loop ignores the guards layer', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', DECL());
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^bank check: (ok|0 error)/);
  assert.doesNotMatch(r.stdout, /undefined/);
});

test('check: GUARD.md without frontmatter is a bad line under guards/<scope>/<id>, exit 1', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', 'no fm\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g1: /m);
});

test('check: a guard missing a field is named by id, other guards stay clean', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', DECL('g1'));
  guard(bank, 'global', 'g2', DECL('g2').replace('fact: push command\n', ''));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g2: /m);
  assert.doesNotMatch(r.stdout, /guards\/global\/g1:/);
});

test('check: message with quotes, newline and unicode in the body lints clean', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', DECL('g1', 'Ne pas "écraser" ce fichier\nsecond ligne é\n'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
});

test('check: empty GUARD.md is reported, no crash', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', '');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g1: /m);
});

test('check: a pair outside CELLS prints as an error line and exits 1', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', BAD_CELL_DECL);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g1: before-tool inject is not a routed cell/m);
});

test('check: .removed folders are not linted', () => {
  const bank = tmp();
  put(bank, 'guards/global/.removed/g1/abc1234/GUARD.md', 'no fm\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /\.removed/);
});

test('check: lints guards of the current project and global only', () => {
  const bank = tmp(), repo = mkrepo('p');
  guard(bank, 'p', 'x', 'no fm\n');
  guard(bank, 'q', 'y', 'no fm\n');
  const r = run(bank, repo, 'check');
  assert.match(r.stdout, /guards\/p\/x/);
  assert.doesNotMatch(r.stdout, /guards\/q\//);
});

test('check: a guard aimed at an unrouted cell prints a warn line and keeps exit 0', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', DECL('g1').replace('event: before-tool', 'event: pre-compact'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^warn: guards\/global\/g1: pre-compact block is not routed on opencode$/m);
});

test('check: flags a secret in GUARD.md without echoing it', () => {
  const bank = tmp(), key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  guard(bank, 'global', 'g1', DECL('g1', `${key}\n`));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /guards\/global\/g1\/GUARD\.md:\d+: possible secret \(aws key\)/);
  assert.doesNotMatch(r.stdout, /AKIAABCD/);
});

test('check: flags a secret in a guard check.mjs without echoing it', () => {
  const bank = tmp(), key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  guard(bank, 'global', 'g1', DECL('g1'));
  put(bank, 'guards/global/g1/check.mjs', `export default () => '${key}';\n`);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /guards\/global\/g1\/check\.mjs:1: possible secret \(aws key\)/);
  assert.doesNotMatch(r.stdout, /AKIAABCD/);
});

test('check: flags a secret in a guard fixture without echoing it', () => {
  const bank = tmp(), key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  guard(bank, 'global', 'g1', DECL('g1'));
  put(bank, 'guards/global/g1/fixtures/f.json', `{"expect":"fire","event":{"x":"${key}"}}\n`);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /guards\/global\/g1\/fixtures\/f\.json:1: possible secret \(aws key\)/);
  assert.doesNotMatch(r.stdout, /AKIAABCD/);
});

test('check ok with no guards dir', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /guards\//);
});

/** @param {{ created?: string, event?: string, effect?: string, cli?: string }} [o] */
const gtext = (o = {}) => ['---', 'id: g1', 'behaviour: b', 'fact: f', 'parent: bug', 'source: user order', `created: ${o.created ?? '2026-11-01'}`, `event: ${o.event ?? 'before-tool'}`, 'match-content: x', `effect: ${o.effect ?? 'block'}`, ...(o.cli ? [`cli: ${o.cli}`] : []), '---', 'body', ''].join('\n');
const sess = (/** @type {string} */ bank, /** @type {string} */ p, /** @type {string} */ name, /** @type {string} */ id) => put(bank, `work/${p}/log/${name}.md`, `---\nsession: ${id}\ncwd: /x\n---\nDone: x\n`);
const sig = (/** @type {string} */ bank, /** @type {string} */ p, /** @type {string} */ date, /** @type {string} */ sid8) => put(bank, `work/${p}/guards/${date}-${sid8}.jsonl`, '{"ts":"2026-11-02T10:00:00.000Z","guard":"g1","version":"0a1b2c3d","kind":"run"}\n');
const sigCache = (/** @type {string} */ bank, /** @type {string} */ p, /** @type {string} */ date, /** @type {string} */ sid8) => put(bank, `.cache/guards/${p}/${date}-${sid8}.jsonl`, '{"ts":"2026-11-02T10:00:00.000Z","guard":"g1","version":"0a1b2c3d","kind":"run"}\n');
const settings = (/** @type {string} */ home, /** @type {string} */ rel, /** @type {unknown} */ obj) => put(home, rel, JSON.stringify(obj));
const ABSENT = /^warn: guards\/global\/g1: no dispatcher record in 1 session\(s\) since 2026-11-01 \(latest abcd1234\)$/m;

test('check: missing dispatcher line is reported', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext());
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-ffff');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, ABSENT);
});

test('check: a session that ran no tool call is not reported; one that ran tools still is', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext());
  put(bank, 'work/p/log/2026-11-02-0900-stub-a.md', `---\nclosed: 2026-11-02T09:00:00.000Z\n---\n${stub('ses_e3e077985ffe', 1, 0)}`);
  put(bank, 'work/p/log/2026-11-02-0901-stub-b.md', `---\nclosed: 2026-11-02T09:01:00.000Z\n---\n${stub('abcd1234-ffff', 1, 2)}`);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, ABSENT);
});

test('check: a toolless session still counts for a prompt-submit guard', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext({ event: 'prompt-submit', effect: 'inject' }));
  put(bank, 'work/p/log/2026-11-02-0900-stub-a.md', `---\nclosed: 2026-11-02T09:00:00.000Z\n---\n${stub('abcd1234-ffff', 1, 0)}`);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, ABSENT);
});

test('check: a toolless session is not reported for a list-event guard on tool moments', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext({ event: '[after-tool, subagent-start]', effect: 'inject' }));
  put(bank, 'work/p/log/2026-11-02-0900-stub-a.md', `---\nclosed: 2026-11-02T09:00:00.000Z\n---\n${stub('abcd1234-ffff', 1, 0)}`);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /no dispatcher record/);
});

test('check: a session with no dispatcher record under a list-event tool-moment guard still warns', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext({ event: '[after-tool, subagent-start]', effect: 'inject' }));
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-ffff');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, ABSENT);
});

test('check: a toolless session still counts for a mixed-moment list-event guard', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext({ event: '[prompt-submit, after-tool]', effect: 'inject' }));
  put(bank, 'work/p/log/2026-11-02-0900-stub-a.md', `---\nclosed: 2026-11-02T09:00:00.000Z\n---\n${stub('abcd1234-ffff', 1, 0)}`);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, ABSENT);
});

const daysAgo = (/** @type {number} */ n) => today(new Date(Date.now() - n * 864e5));

test('check: a session older than the signal retention window is not reported', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext({ created: daysAgo(60) }));
  sess(bank, 'p', `${daysAgo(40)}-0900-a`, 'abcd1234-ffff');
  sess(bank, 'p', `${daysAgo(2)}-0900-b`, 'ffff0000-2');
  const r = spawnBank(['check'], { env: { ...process.env, MEMORY_BANK: bank, BANK_SIGNAL_DAYS: '30' }, cwd: tmp() });
  assert.match(r.stdout, new RegExp(`no dispatcher record in 1 session\\(s\\) since ${daysAgo(60)} \\(latest ffff0000\\)`));
});

test('check: legacy work/<p>/guards and work/global/guards are ignored', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext());
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-ffff');
  sig(bank, 'p', '2026-11-02', 'abcd1234');
  sig(bank, 'global', '2026-11-02', 'abcd1234');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, ABSENT);
});

test('check: a signal file under .cache/guards is recognized', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext());
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-ffff');
  sigCache(bank, 'p', '2026-11-02', 'abcd1234');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /no dispatcher record/);
});

test('check: a signal file under .cache/guards/global counts for a session of a project', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext());
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-ffff');
  sigCache(bank, 'global', '2026-11-02', 'abcd1234');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /no dispatcher record/);
});

test('check: two sessions, one with a record, count one missing', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext());
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-1');
  sess(bank, 'p', '2026-11-02-1000-b', 'ffff0000-2');
  sigCache(bank, 'p', '2026-11-02', 'abcd1234');
  const r = run(bank, tmp(), 'check');
  assert.match(r.stdout, /no dispatcher record in 1 session\(s\) since 2026-11-01 \(latest ffff0000\)/);
});

test('check: a before-tool guard is asked for a record even with a leftover cli key', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext({ cli: 'claude' }));
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-ffff');
  const r = run(bank, tmp(), 'check');
  assert.match(r.stdout, ABSENT);
});

test('check: a guard on any moment is asked for a record (the heartbeat is written on every moment)', () => {
  const bank = tmp();
  guard(bank, 'global', 'g2', gtext({ event: 'prompt-submit' }).replace('id: g1', 'id: g2'));
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-ffff');
  const r = run(bank, tmp(), 'check');
  assert.match(r.stdout, /guards\/global\/g2: no dispatcher record in 1 session/);
});

test('check: a session older than the guard is not reported', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext());
  sess(bank, 'p', '2026-10-30-0900-a', 'abcd1234-ffff');
  const r = run(bank, tmp(), 'check');
  assert.doesNotMatch(r.stdout, /no dispatcher record/);
});

test('check: a log without a session id is skipped and a stub counts', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', gtext());
  put(bank, 'work/p/log/2026-11-02-0800-plain.md', '---\ncwd: /x\n---\nDone: x\n');
  sess(bank, 'p', '2026-11-02-0900-stub-x', 'abcd1234-ffff');
  const r = run(bank, tmp(), 'check');
  assert.match(r.stdout, ABSENT);
});

test("check: a project guard is checked only against its own project's sessions", () => {
  const bank = tmp();
  guard(bank, 'p', 'g1', gtext());
  sess(bank, 'q', '2026-11-02-0900-a', 'abcd1234-ffff');
  const r = run(bank, tmp(), 'check');
  assert.doesNotMatch(r.stdout, /no dispatcher record/);
});

test('check: no guards means no dispatcher report', () => {
  const bank = tmp();
  sess(bank, 'p', '2026-11-02-0900-a', 'abcd1234-ffff');
  const r = run(bank, tmp(), 'check');
  assert.doesNotMatch(r.stdout, /dispatcher/);
});

const HOOK = (/** @type {string} */ command, matcher = 'Bash', event = 'PreToolUse') => ({ hooks: { [event]: [{ matcher, hooks: [{ type: 'command', command }] }] } });
const pluginFix = (/** @type {string} */ cfg, /** @type {string} */ copy, present = true) => {
  put(copy, 'hooks/hooks.json', readFileSync(new URL('../../../hooks/hooks.json', import.meta.url), 'utf8'));
  put(cfg, 'plugins/installed_plugins.json', JSON.stringify({ plugins: present ? { 'luna-bank@luna-bank': [{ scope: 'user', installPath: copy }] } : {} }));
};
const inHome = (/** @type {string} */ bank, /** @type {string} */ home, /** @type {string} */ cwd) => {
  pluginFix(join(home, '.claude'), tmp());
  return spawnBank(['check'], { env: mkEnv(home, { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: join(home, '.claude') }), cwd });
};

test('check: settings hooks are not listed', () => {
  const bank = tmp(), h = tmp();
  settings(h, '.claude/settings.json', HOOK('echo mine'));
  const r = inHome(bank, h, tmp());
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /echo mine/);
});

test('check: a missing luna-bank plugin install warns', () => {
  const bank = tmp(), cfg = tmp();
  const r = runEnv(mkEnv(tmp(), { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfg }), 'check');
  assert.match(r.stdout, /^warn: luna-bank plugin not installed/m);
});

test('check: a plugin copy without hooks warns', () => {
  const bank = tmp(), cfg = tmp(), copy = tmp();
  put(cfg, 'plugins/installed_plugins.json', JSON.stringify({ plugins: { 'luna-bank@luna-bank': [{ scope: 'user', installPath: copy }] } }));
  const r = runEnv(mkEnv(tmp(), { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfg }), 'check');
  assert.match(r.stdout, /^warn: luna-bank plugin copy has no hooks/m);
});

test('check: an installed plugin with hooks is silent', () => {
  const bank = tmp(), cfg = tmp();
  pluginFix(cfg, tmp());
  const r = runEnv(mkEnv(tmp(), { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfg }), 'check');
  assert.doesNotMatch(r.stdout, /luna-bank plugin/);
});

test('check: permission rules are counted, never printed', () => {
  const bank = tmp(), h = tmp();
  settings(h, '.claude/settings.json', { permissions: { allow: ['Bash(secret-tool:*)', 'Read'], deny: ['Bash(secret-tool:rm)'], ask: [] } });
  const r = inHome(bank, h, tmp());
  assert.match(r.stdout, /^warn: ~\/\.claude\/settings\.json: 3 permission rules \(count only\)$/m);
  assert.doesNotMatch(r.stdout, /secret-tool/);
});

test('check: unreadable settings JSON is a warn line, no crash', () => {
  const bank = tmp(), h = tmp();
  put(h, '.claude/settings.json', '{not json');
  const r = inHome(bank, h, tmp());
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^warn: ~\/\.claude\/settings\.json: unreadable JSON, settings not checked$/m);
});

test('check: settings files are never written', () => {
  const bank = tmp(), h = tmp(), f = join(h, '.claude/settings.json');
  settings(h, '.claude/settings.json', HOOK('echo mine'));
  const before = readFileSync(f);
  inHome(bank, h, tmp());
  assert.deepEqual(readFileSync(f), before);
});

test('check: no settings files gives no settings warns', () => {
  const bank = tmp(), h = tmp();
  const r = inHome(bank, h, tmp());
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /settings\.json/);
});

const CHECK = 'export default e => e.tool_input?.command === "x";\n';
const fx = (/** @type {string} */ expect, /** @type {string} */ command) => JSON.stringify({ expect, event: { tool_name: 'Bash', tool_input: { command } } });
const CHECK_DECL = () => DECL('g1').replace(/match-command: .*\n/, '');
const checkGuard = (/** @type {string} */ bank, scope = 'global') => {
  guard(bank, scope, 'g1', CHECK_DECL());
  put(bank, `guards/${scope}/g1/check.mjs`, CHECK);
};
test('check: a guard whose fixtures pass prints no fixtures failed and exits 0', () => {
  const bank = tmp();
  checkGuard(bank);
  put(bank, 'guards/global/g1/fixtures/fire.json', fx('fire', 'x'));
  put(bank, 'guards/global/g1/fixtures/pass.json', fx('pass', 'y'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /fixtures failed/);
});
test('check: a failing fixture prints an ERROR line naming it and exits 1', () => {
  const bank = tmp();
  checkGuard(bank);
  put(bank, 'guards/global/g1/fixtures/fire.json', fx('fire', 'y'));
  put(bank, 'guards/global/g1/fixtures/pass.json', fx('pass', 'y'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g1: fixtures failed: fire$/m);
  assert.match(r.stdout, /^bank check: 1 error/m);
});
test('check: a guard with check.mjs and no fixtures fails with no-fixtures', () => {
  const bank = tmp();
  checkGuard(bank);
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /fixtures failed: no-fixtures/);
});
test('check: a match-only guard with no fixtures fails with no-fixtures', () => {
  const bank = tmp();
  guardRaw(bank, 'global', 'g1', DECL('g1'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g1: fixtures failed: no-fixtures$/m);
});
test('check: a match-only guard whose regex misses its fire fixture is named', () => {
  const bank = tmp();
  guardRaw(bank, 'global', 'g1', DECL('g1'));
  put(bank, 'guards/global/g1/fixtures/fire.json', fx('fire', 'ls'));
  put(bank, 'guards/global/g1/fixtures/pass.json', fx('pass', 'ls'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g1: fixtures failed: fire$/m);
});
test('check: a match-only guard whose fixtures hold passes', () => {
  const bank = tmp();
  guardRaw(bank, 'global', 'g1', DECL('g1'));
  put(bank, 'guards/global/g1/fixtures/fire.json', fx('fire', 'git push --force'));
  put(bank, 'guards/global/g1/fixtures/pass.json', fx('pass', 'ls'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
});
test('check: an id used in two scopes is an error naming both folders', () => {
  const bank = tmp();
  guard(bank, 'global', 'g1', DECL('g1'));
  guard(bank, 'p', 'g1', DECL('g1'));
  const r = run(bank, mkrepo('p'), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g1: id also used by guards\/p\/g1/m);
});
test('check: a guard folder with no GUARD.md (misnamed declaration) is an error', () => {
  const bank = tmp();
  put(bank, 'guards/global/g1/GUARD.txt', DECL('g1'));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^guards\/global\/g1: no GUARD\.md/m);
});
test('check: fixtures of a guard in another project scope are not rerun', () => {
  const bank = tmp();
  checkGuard(bank, 'q');
  put(bank, 'guards/q/g1/fixtures/fire.json', fx('fire', 'y'));
  const r = run(bank, mkrepo('p'), 'check');
  assert.doesNotMatch(r.stdout, /fixtures failed/);
});

test('formatCheck: WARN lines group by message prefix, each keeps its flush-left warn: line', () => {
  const sizes = /** @type {Parameters<typeof formatCheck>[0]['sizes']} */ (/** @type {unknown} */ ([{ scope: 'p', rules: 1, index: 3, lines: 4, skills: 5, total: 100 }])), shared = { glossary: 6, protocol: 7 };
  const warn = ['warn: guards/global/x: no record', 'warn: skills: too big\nraise the budget', 'warn: context index (p): over cap', 'warn: odd thing', 'warn: guards/global/y: no record'];
  const out = formatCheck({ bad: [], warn, sizes, shared });
  assert.match(out, /^\[Guards\] 2\nwarn: guards\/global\/x: no record\nwarn: guards\/global\/y: no record$/m);
  assert.match(out, /^\[Context size\] 1\nwarn: context index \(p\): over cap$/m);
  assert.match(out, /^\[Skills\] 1\nwarn: skills: too big\n {2}raise the budget$/m);
  assert.match(out, /^\[Other\] 1\nwarn: odd thing$/m);
  assert.doesNotMatch(out, /\[Settings\]/);
  assert.equal(/** @type {RegExpMatchArray} */ (out.match(/^warn: /gm)).length, 5, 'every warn stays a flush-left line');
});

test('check: work docs layout warns on loose files and unknown folders', () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/foo.md', '# foo\n');
  put(bank, 'work/p/backlog/done/bar-2026-11-01.md', '# bar\nDone: x\n');
  put(bank, 'work/p/docs/foo/a-plan.md', 'x\n');
  put(bank, 'work/p/docs/bar/b-report.md', 'x\n');
  put(bank, 'work/p/docs/2026-11-01-some-session/c.py', 'x\n');
  put(bank, 'work/p/docs/loose-plan.md', 'x\n');
  put(bank, 'work/p/docs/misc/d.md', 'x\n');
  put(bank, 'work/p/docs/foo/c-gap-report.mjs.txt', 'x\n');
  put(bank, 'work/p/docs/bar/2026-12-01-x-audit.md', 'x\n');
  put(bank, 'work/p/docs/2026-12-06-sess/mock-spec.txt', 'x\n');
  put(bank, 'work/q/backlog/baz.md', '# baz\n');
  const r = run(bank, tmp(), 'check');
  const warns = r.stdout.split('\n').filter((/** @type {string} */ l) => /^warn: work\/\w+\/docs\//.test(l));
  assert.deepEqual(warns, [
    'warn: work/p/docs/loose-plan.md: loose file; move it into an item or session folder',
    'warn: work/p/docs/misc/: folder names no backlog item or session',
    'warn: work/p/docs/2026-12-06-sess/mock-spec.txt: durable type; a work doc type is plan|draft|eval|audit|decision (glossary `Work doc`)',
    'warn: work/p/docs/bar/b-report.md: durable type; a work doc type is plan|draft|eval|audit|decision (glossary `Work doc`)',
    'warn: work/p/docs/foo/c-gap-report.mjs.txt: durable type; a work doc type is plan|draft|eval|audit|decision (glossary `Work doc`)',
  ]);
  assert.equal(r.status, 0);
});

test('check: validates pstack/models.md registry and flags external model names', () => {
  const fw = tmp(), bank = tmp(), repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  for (const d of ['bin', 'config', 'prompts']) cpSync(join(repoRoot, d), join(fw, d), { recursive: true });
  const ok = spawnSync('node', [join(fw, 'bin/bank.mjs'), 'check'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  writeFileSync(join(fw, 'prompts/agents/implementer.md'), '# implementer\nuse sonnet here\n');
  const bad = spawnSync('node', [join(fw, 'bin/bank.mjs'), 'check'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^prompts\/agents\/implementer\.md:2 model name "sonnet" outside prompts\/pstack\/models\.md$/m);
});

test('check: flags empty model cell in pstack/models.md and empty pstack/version', () => {
  const fw = tmp(), bank = tmp(), repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  for (const d of ['bin', 'config', 'prompts']) cpSync(join(repoRoot, d), join(fw, d), { recursive: true });
  writeFileSync(join(fw, 'prompts/pstack/version'), '');
  const modelsPath = join(fw, 'prompts/pstack/models.md');
  writeFileSync(modelsPath, '## Models\n| pstack role | claude | opencode | agy |\n| --- | --- | --- | --- |\n| fixture | - |  | - |\n\n## Effort levels\n| cli | carry | levels |\n| --- | --- | --- |\n| claude | @level | low |\n');
  const bad = spawnSync('node', [join(fw, 'bin/bank.mjs'), 'check'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^prompts\/pstack\/models\.md: Models row "fixture" has empty opencode cell/m);
  assert.match(bad.stdout, /^prompts\/pstack\/version: empty$/m);
});

test('check: subject note with per-fact source passes, lints missing paths on live facts, skips invalid_at facts, and warns on oversized notes', () => {
  const bank = tmp(), repo = mkrepo('p');
  put(bank, 'knowledge/p/subj.md', '---\ncreated: 2026-11-22\nsummary: Subject\n---\n- Live ok (source: src/a.ts)\n- Live bad (source: src/missing.ts)\n- Dead fact (source: src/gone.ts; invalid_at: 2026-11-22)\n');
  const r = spawnBank(['check'], { env: { ...process.env, MEMORY_BANK: bank, BANK_NOTE_WARN_CHARS: '120' }, cwd: repo });
  assert.equal(r.status, 0, r.stdout);
  assert.doesNotMatch(r.stdout, /missing frontmatter field 'source'/);
  assert.match(r.stdout, /subj\.md:\d+: src\/missing\.ts \(missing path\)/);
  assert.doesNotMatch(r.stdout, /src\/gone\.ts/);
  assert.match(r.stdout, /warn: knowledge\/p\/subj\.md: \d+ chars, warn at 120/);
});

test('check: CONTEXT_WARN counts glossary, protocol, global rules and skills, plus enabled project parts, warning only', () => {
  const bank = tmp(), repo = mkrepo('cw');
  g(repo, 'symbolic-ref', '--short', 'HEAD');
  put(bank, 'rules/global/g.md', FM + 'g'.repeat(19000) + '\n');
  for (let i = 0; i < 20; i++) put(bank, `skills/global/gs${i}/SKILL.md`, `---\nname: gs${i}\ndescription: "${'d'.repeat(240)}"\nsource: commit abc1234\ncreated: 2026-10-31\n---\nbody\n`);
  put(bank, 'rules/cw/p.md', FM + 'p'.repeat(19000) + '\n');
  for (let i = 0; i < 10; i++) put(bank, `skills/cw/ps${i}/SKILL.md`, `---\nname: ps${i}\ndescription: "${'s'.repeat(200)}"\nsource: commit abc1234\ncreated: 2026-10-31\n---\nbody\n`);
  for (let i = 0; i < 10; i++) put(bank, `knowledge/cw/n${i}.md`, note('k'.repeat(70) + i));
  const d = checkDataIn(bank, repo), p = /** @type {import('./check.mjs').CheckSize} */ (d.sizes.find(s => s.scope === 'cw'));
  assert.ok(d.shared.glossary > 0 && d.shared.protocol > 0 && d.shared.globalRules >= 16000 && d.shared.globalSkills >= 4800);
  assert.ok(p.parts.rules > 4000 && p.parts.skills > 2000);
  assert.ok(p.session > TOTAL_WARN);
  const r = checkIn(bank, repo);
  assert.equal(r.status, 0);
  assert.match(r.stdout, new RegExp(`^warn: context session \\(cw\\): session-start load \\d+ chars, warn at ${TOTAL_WARN}$`, 'm'));
  assert.match(run(bank, repo, 'context', 'rules').stdout, /p{4000}/);
});

test('check: valid in-scope declarations and their fire and pass fixtures pass validation', () => {
  const bank = tmp(), repo = mkrepo('p');
  guard(bank, 'global', 'g1', DECL('g1'));
  guard(bank, 'p', 'g2', CHECK_DECL().replace('id: g1', 'id: g2'));
  put(bank, 'guards/p/g2/check.mjs', CHECK);
  put(bank, 'guards/p/g2/fixtures/fire.json', fx('fire', 'x'));
  put(bank, 'guards/p/g2/fixtures/pass.json', fx('pass', 'y'));
  guardRaw(bank, 'q', 'broken', 'no frontmatter\n');
  const r = run(bank, repo, 'check');
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^bank check: (ok|0 error)/m);
  assert.doesNotMatch(r.stdout, /guards\/q\//);
  assert.doesNotMatch(r.stdout, /fixtures failed/);
});

test('check: in-scope eligible session without dispatcher record warns', () => {
  const bank = tmp(), repo = mkrepo('p');
  guard(bank, 'p', 'g1', gtext());
  guard(bank, 'q', 'g2', gtext().replace('id: g1', 'id: g2'));
  put(bank, 'work/p/log/2026-11-02-0900-stub-a.md', `---\nclosed: 2026-11-02T09:00:00.000Z\n---\n${stub('abcd1234-ffff', 1, 2)}`);
  put(bank, 'work/q/log/2026-11-02-0900-stub-b.md', `---\nclosed: 2026-11-02T09:00:00.000Z\n---\n${stub('bbbb2222-ffff', 1, 2)}`);
  const r = run(bank, repo, 'check');
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^warn: guards\/p\/g1: no dispatcher record in 1 session\(s\) since 2026-11-01 \(latest abcd1234\)$/m);
  assert.doesNotMatch(r.stdout, /guards\/q\//);
});

test('check: warns when global instruction links are missing or point elsewhere, passes when linked', () => {
  const bank = tmp(), home = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  const env = { ...process.env, MEMORY_BANK: bank, HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude') };

  const missing = spawnBank(['check'], { env, cwd: tmp() });
  assert.equal(missing.status, 0, missing.stdout);
  assert.match(missing.stdout, /^warn: ~\/\.claude\/CLAUDE\.md: missing/m);
  assert.doesNotMatch(missing.stdout, /^warn: ~\/\.gemini\/GEMINI\.md/m);

  mkdirSync(join(home, '.gemini'), { recursive: true });
  const missingGemini = spawnBank(['check'], { env, cwd: tmp() });
  assert.equal(missingGemini.status, 0, missingGemini.stdout);
  assert.match(missingGemini.stdout, /^warn: ~\/\.gemini\/GEMINI\.md: missing/m);

  const foreign = join(tmp(), 'foreign.md');
  writeFileSync(foreign, 'x\n');
  mkdirSync(join(home, '.claude'), { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  symlinkSync(foreign, join(home, '.claude/CLAUDE.md'));
  writeFileSync(join(home, '.gemini/GEMINI.md'), 'real file\n');

  const wrong = spawnBank(['check'], { env, cwd: tmp() });
  assert.equal(wrong.status, 0, wrong.stdout);
  assert.match(wrong.stdout, /^warn: ~\/\.claude\/CLAUDE\.md: not a direct symlink to .*prompts\/global\/CLAUDE\.md/m);
  assert.match(wrong.stdout, /^warn: ~\/\.gemini\/GEMINI\.md: not a direct symlink to .*prompts\/global\/CLAUDE\.md/m);

  const home2 = tmp();
  const target = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'prompts', 'global', 'CLAUDE.md');
  mkdirSync(join(home2, '.claude'), { recursive: true });
  mkdirSync(join(home2, '.gemini'), { recursive: true });
  symlinkSync(target, join(home2, '.claude/CLAUDE.md'));
  symlinkSync(target, join(home2, '.gemini/GEMINI.md'));
  const ok = spawnBank(['check'], { env: { ...process.env, MEMORY_BANK: bank, HOME: home2, CLAUDE_CONFIG_DIR: join(home2, '.claude') }, cwd: tmp() });
  assert.equal(ok.status, 0, ok.stdout);
  assert.doesNotMatch(ok.stdout, /CLAUDE\.md|GEMINI\.md/);
});

test('check: globalInstructionWarns unit — silent when the repo file is absent, gemini gated on ~/.gemini', () => {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const target = join(repoRoot, 'prompts', 'global', 'CLAUDE.md');
  const home = tmp();

  assert.deepEqual(globalInstructionWarns(home, tmp()), []);

  mkdirSync(join(home, '.claude'), { recursive: true });
  assert.deepEqual(globalInstructionWarns(home, repoRoot), ['warn: ~/.claude/CLAUDE.md: missing (fix: bank setup)']);

  mkdirSync(join(home, '.gemini'), { recursive: true });
  assert.deepEqual(globalInstructionWarns(home, repoRoot), [
    'warn: ~/.claude/CLAUDE.md: missing (fix: bank setup)',
    'warn: ~/.gemini/GEMINI.md: missing (fix: bank setup)',
  ]);

  symlinkSync(target, join(home, '.claude/CLAUDE.md'));
  symlinkSync(target, join(home, '.gemini/GEMINI.md'));
  assert.deepEqual(globalInstructionWarns(home, repoRoot), []);
});

const homeDeployingFrom = (/** @type {string} */ checkout) => {
  const home = tmp();
  mkdirSync(join(home, '.config', 'luna-bank'), { recursive: true });
  symlinkSync(checkout, join(home, '.config', 'luna-bank', 'framework'));
  return home;
};
const checkWithHome = (/** @type {string} */ bank, /** @type {string} */ cwd, /** @type {string} */ home) =>
  spawnBank(['check'], { env: { ...process.env, MEMORY_BANK: bank, HOME: home }, cwd });

test('check: from the deploy checkout, a repo guard whose bank copy is missing or differs fails by name, a matching copy passes', () => {
  const bank = tmp(), repo = mkrepo('luna-bank-framework'), home = homeDeployingFrom(FRAMEWORK_ROOT);
  cpSync(join(FRAMEWORK_ROOT, 'guards'), join(bank, 'guards'), { recursive: true });
  const ok = checkWithHome(bank, repo, home);
  assert.doesNotMatch(ok.stdout, /bank copy/);
  writeFileSync(join(bank, 'guards/global/host-load-block/check.mjs'), '// changed\n');
  rmSync(join(bank, 'guards/global/tool-cap-warn'), { recursive: true });
  const r = checkWithHome(bank, repo, home);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /guards\/global\/host-load-block: bank copy differs/);
  assert.match(r.stdout, /guards\/global\/tool-cap-warn: bank copy missing/);
});

test('check: from a checkout that is not the deploy source, a differing or missing bank guard copy is not reported', () => {
  const bank = tmp(), repo = mkrepo('luna-bank-framework'), home = homeDeployingFrom(tmp());
  cpSync(join(FRAMEWORK_ROOT, 'guards'), join(bank, 'guards'), { recursive: true });
  writeFileSync(join(bank, 'guards/global/host-load-block/check.mjs'), '// changed\n');
  rmSync(join(bank, 'guards/global/tool-cap-warn'), { recursive: true });
  const r = checkWithHome(bank, repo, home);
  assert.doesNotMatch(r.stdout, /bank copy/);
});

test('check: summary over 80 chars warns with path and length for a note and a rule, 80 is fine', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/ok.md', `---\nsource: s\ncreated: 2026-01-01\nsummary: ${'a'.repeat(80)}\n---\nbody\n`);
  put(bank, 'knowledge/p/long.md', `---\nsource: s\ncreated: 2026-01-01\nsummary: ${'a'.repeat(81)}\n---\nbody\n`);
  put(bank, 'rules/p/ok.md', `---\nsource: s\ncreated: 2026-01-01\nsummary: ${'a'.repeat(80)}\n---\nL\n`);
  put(bank, 'rules/p/long.md', `---\nsource: s\ncreated: 2026-01-01\nsummary: ${'a'.repeat(81)}\n---\nL\n`);
  const r = run(bank, tmp(), 'check');
  assert.match(r.stdout, /warn: knowledge\/p\/long\.md: summary 81 chars, over 80/);
  assert.match(r.stdout, /warn: rules\/p\/long\.md: summary 81 chars, over 80/);
  assert.doesNotMatch(r.stdout, /\/ok\.md: summary/);
  assert.match(r.stdout, /\[Summaries\] 2/);
});
