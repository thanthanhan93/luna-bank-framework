import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, realpathSync, symlinkSync, readdirSync, unlinkSync, chmodSync, utimesSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, relative, dirname } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkProtocolRefs, lintLog } from './bank.mjs';

const SCRIPT = new URL('./bank.mjs', import.meta.url).pathname;
const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'bank-t-')));
const put = (root, rel, s) => { const f = join(root, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); };
const run = (bank, cwd, ...a) => spawnSync('node', [SCRIPT, ...a], { env: { ...process.env, MEMORY_BANK: bank }, cwd, encoding: 'utf8' });
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' });
const mkrepo = name => { const r = join(tmp(), name); mkdirSync(r); g(r, 'init', '-q'); g(r, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'i'); return r; };
const note = (s, extra = '') => `---\nsource: src/a.ts\ncreated: 2026-01-01\nsummary: ${s}\n${extra}---\nbody\n`;

test('project identity: repo, worktree, non-git', () => {
  const bank = tmp(), repo = mkrepo('myproj');
  put(bank, 'rules/myproj/r.md', 'PROJECT RULE\n');
  put(bank, 'rules/other/r.md', 'OTHER RULE\n');
  const wt = join(tmp(), 'wt'); g(repo, 'worktree', 'add', '-q', wt, '-b', 'x');
  for (const cwd of [repo, wt]) assert.match(run(bank, cwd, 'context', 'rules').stdout, /PROJECT RULE/);
  const plain = tmp(), r = run(bank, plain, 'context', 'rules');
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /RULE/);
});

test('protocol: printed first, exactly once, empty bank, with or without --global, non-git', () => {
  const bank = tmp(), repo = mkrepo('pp');
  put(bank, 'rules/global/g.md', 'GLOBAL RULE\n');
  for (const [cwd, ...a] of [[repo], [repo, '--global'], [tmp()]]) {
    const o = run(bank, cwd, 'context', 'rules', ...a).stdout;
    assert.ok(o.startsWith('# Memory bank protocol'), o.slice(0, 80));
    assert.equal(o.split('# Memory bank protocol').length, 2);
  }
});

test('skills, agents, and protocol independent of repo docs and ADRs', () => {
  const root = new URL('..', import.meta.url).pathname;
  const re = /\bADR \d|docs\/spec\/memory|README\.md#/;
  const files = [
    ...readdirSync(join(root, 'agent-skills'), { recursive: true }).filter(f => f.endsWith('.md')).map(f => join('agent-skills', f)),
    ...readdirSync(join(root, 'agents')).filter(f => f.endsWith('.md')).map(f => join('agents', f)),
    ...readdirSync(join(root, 'protocol')).filter(f => f.endsWith('.md')).map(f => join('protocol', f)),
  ];
  const hits = [];
  for (const rel of files) {
    const lines = readFileSync(join(root, rel), 'utf8').split('\n');
    lines.forEach((l, i) => { if (re.test(l)) hits.push(`${rel}:${i + 1}: ${l.trim()}`); });
  }
  assert.equal(hits.length, 0, `repo doc / ADR references found:\n${hits.join('\n')}`);
});

test('missing bank: rules warns once, index silent, exit 0', () => {
  const none = join(tmp(), 'nobank'), cwd = tmp();
  const r = run(none, cwd, 'context', 'rules'), i = run(none, cwd, 'context', 'index');
  assert.equal(r.status, 0); assert.match(r.stdout, /no bank at .*nobank/);
  assert.equal(i.status, 0); assert.equal(i.stdout, '');
});

test('rules output: backlog, nudge, paths excluded', () => {
  const bank = tmp(), repo = mkrepo('p1');
  put(bank, 'rules/p1/a.md', 'PLAIN\n');
  put(bank, 'rules/p1/b.md', '---\npaths: [src/**]\nsource: x\n---\nCONDITIONAL\n');
  put(bank, 'work/p1/backlog/item.md', '# BACKLOG_ITEM\n');
  put(bank, 'work/p1/log/2026-03-02-a.md', 'x'); put(bank, 'work/p1/log/2026-02-01-b.md', 'x');
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.match(o, /node "\/[^"]+" search <terms>/);
  assert.match(o, /PLAIN/); assert.match(o, /BACKLOG_ITEM/); assert.doesNotMatch(o, /CONDITIONAL/);
  assert.match(o, /2 session logs not curated \(oldest 2026-02-01\) → user can run \/curate/);
});

test('paths mirror: atomic dir, read-only, header, exclude once', () => {
  const bank = tmp(), repo = mkrepo('p2');
  put(bank, 'rules/p2/b.md', '---\npaths: [src/**, lib/*.ts]\nsource: ci\ncreated: 2026-01-01\n---\nCOND\n');
  run(bank, repo, 'context', 'rules'); run(bank, repo, 'context', 'rules');
  const f = join(repo, '.claude/rules/bank/b.md'), t = readFileSync(f, 'utf8');
  assert.match(t, /^---\npaths: \[src\/\*\*, lib\/\*\.ts\]/); assert.match(t, /generated from \$MEMORY_BANK/);
  assert.equal(statSync(f).mode & 0o222, 0);
  const ex = readFileSync(join(repo, '.git/info/exclude'), 'utf8');
  assert.equal(ex.split('\n').filter(l => l === '.claude/rules/bank/').length, 1);
  assert.deepEqual(execFileSync('ls', ['-A', join(repo, '.claude/rules')], { encoding: 'utf8' }).trim().split('\n'), ['bank']);
  const plain = tmp(); run(bank, plain, 'context', 'rules'); assert.ok(!existsSync(join(plain, '.claude')));
});

test('index: skips invalid_at, includes global + project only', () => {
  const bank = tmp(), repo = mkrepo('p3');
  put(bank, 'knowledge/global/g.md', note('global fact'));
  put(bank, 'knowledge/p3/old.md', note('stale', 'invalid_at: 2026-02-01\n'));
  put(bank, 'knowledge/p3/new.md', note('x'.repeat(200)));
  put(bank, 'knowledge/zzz/o.md', note('other project'));
  const o = run(bank, repo, 'context', 'index').stdout.trimEnd().split('\n');
  assert.match(o[0], new RegExp(`^# INDEX: knowledge notes under ${bank}/knowledge \\(search: node "/[^"]+" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "${bank}/knowledge"\\)$`));
  assert.equal(o.length, 5); assert.equal(o[1], '## p3'); assert.match(o[2], /new:/);
  assert.equal(o[3], '## global'); assert.match(o[4], /global fact/);
  assert.ok(o.slice(1).every(l => l.length <= 80)); assert.ok(!o.join().includes('stale'));
});

test('index: collapses over 120 lines', () => {
  const bank = tmp(), repo = mkrepo('p4');
  for (let i = 0; i < 70; i++) { put(bank, `knowledge/global/n${i}.md`, note('s')); put(bank, `knowledge/p4/m${i}.md`, note('s')); }
  const o = run(bank, repo, 'context', 'index').stdout.trimEnd().split('\n');
  assert.equal(o.length, 3); assert.match(o[1], /knowledge\/p4: 70 notes/); assert.match(o[2], /knowledge\/global: 70 notes/); assert.ok(o.slice(1).every(l => l.length <= 80));
  assert.equal(run(tmp(), repo, 'context', 'index').stdout, ''); // no notes: no header
});

test('check: clean bank passes, item warns only', () => {
  const bank = tmp();
  put(bank, 'knowledge/p/a.md', note('ok'));
  put(bank, 'work/p/backlog/item.md', 'l\n'.repeat(25));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0); assert.match(r.stdout, /warn: work\/p\/backlog\/item\.md over 20 lines/);
  put(bank, 'work/p/backlog/done-item.md', '# Item\nTodo:\n' + '- [x] done\n'.repeat(20) + '- [ ] open\n');
  assert.doesNotMatch(run(bank, tmp(), 'check').stdout, /done-item\.md/);
});

test('lintLog: valid log clean; markdown heading, missing or out-of-order heading warn', () => {
  const ok = 'Done:\n- x\n\nFailures:\nnone\n\nLessons:\nnone\n\nFacts:\n- f\n\nOpen:\n- none\n';
  assert.deepEqual(lintLog(ok, 'r'), []);
  assert.deepEqual(lintLog(ok.replace('Done:', '## Done:'), 'r'), ["warn: r markdown heading: use plain 'Done:' lines"]);
  assert.match(lintLog(ok.replace(/Lessons:\nnone\n\n/, ''), 'r')[0], /^warn: r headings: need Done:/);
  assert.match(lintLog(ok.replace('Facts:', 'Fact:').replace('Failures:', 'Facts:'), 'r')[0], /headings/);
});

test('check: budget, frontmatter, url source failures', () => {
  const bank = tmp();
  put(bank, 'rules/global/big.md', 'l\n'.repeat(101));
  put(bank, 'knowledge/p/nofm.md', 'bare\n');
  put(bank, 'knowledge/p/partial.md', '---\nsource: x\n---\n');
  put(bank, 'rules/p/lesson.md', '---\nsource: https://example.com/x\ncreated: 2026-01-01\n---\nL\n');
  const r = run(bank, tmp(), 'check');
  assert.notEqual(r.status, 0);
  for (const re of [/warn: rules\/.*\/curate trims/, /nofm\.md: missing frontmatter/, /partial\.md: missing frontmatter field 'created'/, /lesson\.md: lesson source .*not a url/]) assert.match(r.stdout, re);
});

test('check: rules budget counts body lines, not frontmatter', () => {
  const bank = tmp();
  const longFm = '---\ncreated: 2026-01-01\nsource:\n' + '  - ref\n'.repeat(120) + '---\n';
  put(bank, 'rules/global/r.md', longFm + 'short body\n');
  let r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /curate trims/);
  put(bank, 'rules/global/r.md', longFm + 'line\n'.repeat(100));
  r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /curate trims/);
  put(bank, 'rules/global/r.md', longFm + 'line\n'.repeat(101));
  r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0); assert.match(r.stdout, /warn: rules\/global: 101\/100 lines; \/curate trims/);
});

test('context rules: resolves BANK_REF and ref files exist on disk', () => {
  const bank = tmp(), repo = mkrepo('p-ref');
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.doesNotMatch(o, /\$\{BANK_REF\}/);
  const protoDir = fileURLToPath(new URL('../protocol', import.meta.url));
  assert.match(o, new RegExp(join(protoDir, 'log\\.md')));
  const matches = [...o.matchAll(new RegExp(`${protoDir}/[a-zA-Z0-9._-]+\\.md`, 'g'))];
  assert.ok(matches.length >= 3);
  for (const [p] of matches) assert.ok(existsSync(p), `ref path must exist: ${p}`);
});

test('check: protocol refs named both ways', () => {
  const d = tmp();
  for (const f of ['protocol.md', 'log.md', 'orphan.md']) put(d, f, 'x\n');
  assert.deepEqual(checkProtocolRefs('Read ${BANK_REF}/missing-ref.md and ${BANK_REF}/log.md', d), [
    'protocol/protocol.md: ref ${BANK_REF}/missing-ref.md missing',
    'protocol/orphan.md: not named in protocol.md; add a "Read ${BANK_REF}/orphan.md" trigger',
  ]);
  const real = fileURLToPath(new URL('../protocol/', import.meta.url));
  assert.deepEqual(checkProtocolRefs(readFileSync(join(real, 'protocol.md'), 'utf8'), real), []);
});

test('output cap: context truncated, check flags it', () => {
  const bank = tmp(), repo = mkrepo('p5'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/p5/backlog/big.md', 'x'.repeat(15000));
  put(bank, 'work/p5/backlog/big.claim', `${br}\n`);
  const r = run(bank, repo, 'context', 'rules');
  assert.equal(r.status, 0); assert.ok(r.stdout.length <= 10000);
  put(bank, 'knowledge/p5/a.md', note('ok'));
  assert.match(run(bank, repo, 'check').stdout, /context rules \(p5\): \d+ chars, limit 10000/);
});

test('project identity: bare repo and submodule', () => {
  const bank = tmp(), bare = join(tmp(), 'proj.git'); mkdirSync(bare);
  const src = mkrepo('src'); g(tmp(), 'clone', '-q', '--bare', src, bare);
  put(bank, 'rules/proj/r.md', 'BARE RULE\n');
  const wt = join(tmp(), 'wt'); g(bare, 'worktree', 'add', '-q', wt, 'HEAD', '--detach');
  assert.match(run(bank, wt, 'context', 'rules').stdout, /BARE RULE/);
  const sub = mkrepo('subsrc'), sup = mkrepo('super'); put(bank, 'rules/subsrc/r.md', 'SUB RULE\n');
  g(sup, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'mysub');
  const name = join(sup, 'mysub'); assert.ok(g(name, 'rev-parse', '--git-common-dir').includes('modules/mysub'));
  put(bank, 'rules/mysub/r.md', 'MYSUB RULE\n');
  assert.match(run(bank, name, 'context', 'rules').stdout, /MYSUB RULE/);
});

test('frontmatter: block lists and quoted items', () => {
  const bank = tmp(), repo = mkrepo('p6');
  put(bank, 'rules/p6/b.md', '---\npaths:\n  - "src/**"\n  - \'lib/*.ts\'\nsource: ci\ncreated: 2026-01-01\n---\nCOND\n');
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.match(o, /node "\/[^"]+" search <terms>/);
  assert.doesNotMatch(o, /COND/);
  assert.ok(existsSync(join(repo, '.claude/rules/bank/b.md')));
});

test('bad file is skipped, rest still printed', () => {
  const bank = tmp(), repo = mkrepo('p7');
  put(bank, 'rules/p7/good.md', 'GOOD\n'); mkdirSync(join(bank, 'rules/p7/x.md'));
  mkdirSync(join(bank, 'knowledge/p7/y.md', '..'), { recursive: true }); mkdirSync(join(bank, 'knowledge/p7/y.md'));
  const r = run(bank, repo, 'context', 'rules');
  assert.equal(r.status, 0); assert.match(r.stdout, /GOOD/); assert.match(r.stderr, /bank: skipped .*x\.md/);
  assert.equal(run(bank, repo, 'context', 'index').status, 0);
});

test('no mirror dir without paths lessons; CRLF exclude not duplicated', () => {
  const bank = tmp(), repo = mkrepo('p8');
  put(bank, 'rules/p8/a.md', 'PLAIN\n');
  run(bank, repo, 'context', 'rules');
  assert.ok(!existsSync(join(repo, '.claude/rules')));
  put(bank, 'rules/p8/b.md', '---\npaths: [a]\nsource: x\n---\nC\n');
  const ex = join(repo, '.git/info/exclude'); writeFileSync(ex, '.claude/rules/bank/\r\n');
  run(bank, repo, 'context', 'rules');
  assert.equal(readFileSync(ex, 'utf8'), '.claude/rules/bank/\r\n');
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

test('budget: --global rules above 10k not truncated; CC and opencode rules shed to `not loaded` instead of failing; opencode total warn', () => {
  const bank = tmp(), repo = mkrepo('p6');
  const base = run(bank, repo, 'context', 'rules', '--global').stdout.length;
  const chk = () => run(bank, repo, 'check').stdout;
  put(bank, 'knowledge/p6/a.md', note('ok'));
  put(bank, 'rules/global/big.md', 'x'.repeat(11000 - base) + '\n'); // global-only: plain `rules` stays small
  const g = run(bank, repo, 'context', 'rules', '--global').stdout;
  assert.ok(g.length > 10000 && g.length < 20000); assert.doesNotMatch(g, /truncated/);
  assert.doesNotMatch(chk(), /context rules|opencode context/);
  put(bank, 'rules/global/big.md', 'x'.repeat(16000 - base) + '\n');
  assert.match(chk(), /warn: opencode context \(p6\): .* warn at 16000/);
  put(bank, 'rules/global/big.md', 'x'.repeat(20000 - base) + '\n');
  const r = run(bank, repo, 'check'); assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /limit 20000/); // D18: rules shed to a `not loaded` line, total stays under OC_MAX
  const gs = run(bank, repo, 'context', 'rules', '--global').stdout, ix = run(bank, repo, 'context', 'index').stdout;
  assert.ok(gs.includes(`not loaded (budget): ${join(bank, 'rules/global/big.md')} - Read it when relevant`)); assert.ok(gs.length + ix.length < 20000); assert.doesNotMatch(gs, /truncated/);
  put(bank, 'rules/global/big.md', 'ok\n');
  const pb = run(bank, repo, 'context', 'rules').stdout.length;
  put(bank, 'rules/p6/w.md', 'x'.repeat(9100 - pb) + '\n');
  const w = run(bank, repo, 'context', 'rules').stdout; assert.ok(w.length < 9000); assert.ok(w.includes(`not loaded (budget): ${join(bank, 'rules/p6/w.md')}`)); // D18: sheds instead of passing OUT_WARN
});

test('check: rules over 100 lines warns, exit 0', () => {
  const bank = tmp();
  put(bank, 'rules/global/big.md', 'l\n'.repeat(101));
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0); assert.match(r.stdout, /warn: rules\/global: 101\/100 lines; \/curate trims/);
});

test('D18: context rules sheds recent, backlog list, then rules; protocol full; under budget nothing shed', () => {
  const bank = tmp(), repo = mkrepo('pb'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim(), proto = run(bank, repo, 'context', 'rules').stdout.trim(); // no rules yet: protocol only
  assert.ok(proto.length > 500);
  put(bank, 'work/pb/backlog/a1.md', '---\ntitle: item a\n---\nbody\n');
  put(bank, 'work/pb/backlog/mine.md', '---\ntitle: item mine\n---\nCLAIMED-BODY\n'); put(bank, 'work/pb/backlog/mine.claim', `${br}\n`);
  put(bank, 'work/pb/log/2026-10-21-0900-alpha.md', 'x\n');
  const rem = 9000 - run(bank, repo, 'context', 'rules').stdout.length, each = Math.max(100, Math.floor(rem / 2));
  put(bank, 'rules/pb/a.md', 'RULE-A\n' + 'x'.repeat(each) + '\n');
  const small = run(bank, repo, 'context', 'rules').stdout;
  assert.doesNotMatch(small, /^(?:\d+ rules )?not loaded \(budget\)/m); assert.match(small, /RULE-A/); assert.match(small, /Backlog \(work\/pb\/backlog/);
  assert.match(small, /^recent \(2d\): pb: alpha/m); assert.match(small, /CLAIMED-BODY/);
  put(bank, 'rules/pb/b.md', 'RULE-B\n' + 'y'.repeat(each) + '\n');
  put(bank, 'rules/pb/c.md', 'RULE-C\n' + 'z'.repeat(each) + '\n');
  put(bank, 'rules/pb/d.md', 'RULE-D\n' + 'w'.repeat(each) + '\n');
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0); assert.ok(o.length < 9000);
  assert.ok(o.startsWith(proto)); // protocol always full
  assert.ok(o.includes(`not loaded (budget): ${join(bank, 'rules/pb/')}`));
  assert.doesNotMatch(o, /Backlog \(work\/pb/); // list shed before any rule
  assert.doesNotMatch(o, /^recent \(/m); // recent shed first
  assert.match(o, /CLAIMED-BODY/); // claimed item never shed
  assert.match(o, /RULE-A/); assert.ok(!o.includes(`not loaded (budget): ${join(bank, 'rules/pb/a.md')}`)); // rules kept in order while they fit: first loaded
  assert.ok(o.includes(`not loaded (budget): ${join(bank, 'rules/pb/d.md')} - Read it when relevant`)); assert.doesNotMatch(o, /RULE-D/); // later rule replaced
});

test('D18: 70 plain project rules load first bodies in order, rest placeholder/collapsed, under OUT_WARN', () => {
  const bank = tmp(), repo = mkrepo('pd');
  for (let i = 0; i < 70; i++) put(bank, `rules/pd/r${String(i).padStart(3, '0')}.md`, `---\nsource: ci run ${1000 + i}\ncreated: 2026-01-11\n---\nLESSON-${i} run the formatter before pushing.\n(${i}) Context: seen in review.\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0); assert.ok(o.length < 9000);
  assert.match(o, /LESSON-0 /); assert.ok(!o.includes(`not loaded (budget): ${join(bank, 'rules/pd/r000.md')}`)); // first rule keeps its body
  const loaded = (o.match(/LESSON-\d+ /g) || []).length; assert.ok(loaded > 1 && loaded < 70);
  assert.ok(o.indexOf(`LESSON-${loaded - 1} `) > 0 && !o.includes(`LESSON-${loaded} `)); // loaded rules are a prefix in order
  assert.ok(o.includes(`rules not loaded (budget): ${join(bank, 'rules/pd')}/`) || o.includes(`not loaded (budget): ${join(bank, 'rules/pd/r0')}`)); // shed rules referenced
  const shed = (o.match(/^not loaded \(budget\)/gm) || []).length + Number(o.match(/^(\d+) rules not loaded \(budget\)/m)?.[1] || 0);
  assert.equal(loaded + shed, 70); // every rule loaded or referenced
});

test('D18: 160 one-line rules collapse to one line; claimed item, nudge and protocol survive; check warns', () => {
  const bank = tmp(), repo = mkrepo('pc'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim(), proto = run(bank, repo, 'context', 'rules').stdout.trim();
  put(bank, 'work/pc/backlog/mine.md', '---\ntitle: item mine\n---\nCLAIMED-BODY\n'); put(bank, 'work/pc/backlog/mine.claim', `${br}\n`);
  for (let i = 0; i < 6; i++) put(bank, `work/pc/log/2026-10-2${i}-0900-s${i}.md`, 'x\n');
  for (let i = 0; i < 161; i++) put(bank, `rules/pc/r${String(i).padStart(3, '0')}.md`, `Rule number ${i} one line.\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0); assert.ok(o.length < 9000); assert.doesNotMatch(o, /\[truncated/);
  assert.ok(o.startsWith(proto)); assert.match(o, /CLAIMED-BODY/); assert.match(o, /Run curate now/);
  assert.match(o, /\d+ rules not loaded \(budget\): .*\/rules\/pc\/ - Read the ones relevant/);
  const c = run(bank, repo, 'check');
  assert.match(c.stdout, /warn: context rules \(pc\): \d+ rules not loaded \(budget\); \/curate trims/);
});

test('cap: under 10000 chars, no split surrogate', () => {
  const bank = tmp(), repo = mkrepo('p9');
  put(bank, 'rules/p9/cap.md', 'x'.repeat(9959) + '😀'.repeat(50));
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.match(o, /node "\/[^"]+" search <terms>/);
  assert.ok(o.length < 10000); assert.doesNotMatch(o, /[\ud800-\udbff](?![\udc00-\udfff])/);
});

test('opencode: --global adds global rules, --no-mirror, context paths matches globs', () => {
  const bank = tmp(), repo = mkrepo('p2');
  put(bank, 'rules/global/g.md', 'GLOBAL RULE\n');
  put(bank, 'rules/p2/b.md', '---\npaths: [src/**/*.ts]\nsource: x\ncreated: 2026-01-01\n---\nTS LESSON\n');
  put(bank, 'rules/global/c.md', '---\npaths:\n  - "**/*.go"\nsource: x\ncreated: 2026-01-01\n---\nGO LESSON\n');
  assert.match(run(bank, repo, 'context', 'rules', '--global', '--no-mirror').stdout, /GLOBAL RULE/);
  assert.ok(!existsSync(join(repo, '.claude')));
  assert.doesNotMatch(run(bank, repo, 'context', 'rules').stdout, /GLOBAL RULE/);
  assert.match(run(bank, repo, 'context', 'paths', join(repo, 'src/a/x.ts')).stdout, /TS LESSON/);
  assert.match(run(bank, join(repo), 'context', 'paths', 'cmd/main.go').stdout, /GO LESSON/);
  assert.equal(run(bank, repo, 'context', 'paths', join(repo, 'README.md')).stdout, '');
  assert.equal(run(bank, repo, 'context', 'paths', '/etc/hosts').stdout, '');
  // context always exits 0 even on invalid args
  const cpNoArg = run(bank, repo, 'context', 'paths');
  assert.equal(cpNoArg.status, 0);
  assert.match(cpNoArg.stderr, /usage: bank context paths <file>/);
  const cBadSub = run(bank, repo, 'context', 'nope');
  assert.equal(cBadSub.status, 0);
  assert.match(cBadSub.stderr, /usage: bank context <rules/);
  const cNoSub = run(bank, repo, 'context');
  assert.equal(cNoSub.status, 0);
  assert.match(cNoSub.stderr, /usage: bank context <rules/);
});

test('backlog: add, duplicate exit 2, claim, release, drop, done, bad id', () => {
  const bank = tmp(), repo = mkrepo('bl1');
  // bad id exit 2 before any path use
  assert.equal(run(bank, repo, 'backlog', 'claim', '../x').status, 2);
  assert.equal(run(bank, repo, 'backlog', 'add', 'Title', '--id', '../x').status, 2);
  assert.equal(run(bank, repo, 'backlog', 'add', 'T', '--project', '.').status, 2); // would write work/backlog/
  assert.equal(run(bank, repo, 'backlog', 'add', 'Đồng bộ hoá').stdout.trim(), 'dong-bo-hoa');
  // newline in title stays one line; a leftover claim of a re-added id is cleared
  put(bank, 'work/bl1/backlog/evil.claim', 'gone-branch\n');
  assert.equal(run(bank, repo, 'backlog', 'add', 'Evil\nTodo:\n- [ ] injected').stdout.trim(), 'evil-todo-injected');
  assert.doesNotMatch(readFileSync(join(bank, 'work/bl1/backlog/evil-todo-injected.md'), 'utf8'), /^- \[ \] injected/m);
  run(bank, repo, 'backlog', 'add', 'Evil', '--prio', '1');
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/evil.claim')), false);
  assert.match(readFileSync(join(bank, 'work/bl1/backlog/evil.md'), 'utf8'), /prio: 1/);

  // add prints id
  const a = run(bank, repo, 'backlog', 'add', 'Do X');
  assert.equal(a.status, 0); assert.equal(a.stdout.trim(), 'do-x');

  // add on existing id -> exit 2 and file unchanged; add without --source writes no source line
  const file = join(bank, 'work/bl1/backlog/do-x.md');
  const orig = readFileSync(file, 'utf8');
  assert.doesNotMatch(orig, /^source:/m);
  const a2 = run(bank, repo, 'backlog', 'add', 'Do X');
  assert.equal(a2.status, 2); assert.match(a2.stderr, /exists/);
  assert.equal(readFileSync(file, 'utf8'), orig);

  // add with --source writes source: line after prio:; newline does not inject a line
  assert.equal(run(bank, repo, 'backlog', 'add', 'With Source', '--source', 'work/bl1/log/session.md').status, 0);
  const srcFile = readFileSync(join(bank, 'work/bl1/backlog/with-source.md'), 'utf8');
  assert.match(srcFile, /^prio: 2\nsource: work\/bl1\/log\/session\.md\n---/m);
  assert.equal(run(bank, repo, 'backlog', 'add', 'Src Inject', '--source', 'work/bl1/log/session.md\ninjected: true').status, 0);
  const injFile = readFileSync(join(bank, 'work/bl1/backlog/src-inject.md'), 'utf8');
  assert.doesNotMatch(injFile, /^injected:/m);
  assert.match(injFile, /^source: work\/bl1\/log\/session\.md injected: true\n---/m);

  // claim exit 0, same-branch re-claim exit 0
  const wt = join(tmp(), 'wt'), wt2 = join(tmp(), 'wt2'), br = 'feat', bd = join(bank, 'work/bl1/backlog');
  g(repo, 'worktree', 'add', '-q', wt, '-b', br); g(repo, 'worktree', 'add', '-q', wt2, '-b', 'other');
  // main checkout refused: exit 1, hint, no claim, no tmp left; late claimant vs old-style main-branch claim; detached main too
  const mb = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  const rf = run(bank, repo, 'backlog', 'claim', 'do-x');
  assert.equal(rf.status, 1); assert.match(rf.stderr, /do-x.*worktree.*then claim do-x/);
  assert.equal(existsSync(join(bd, 'do-x.claim')), false);
  assert.deepEqual(readdirSync(bd).filter(n => n.startsWith('.tmp-')), []);
  put(bank, 'work/bl1/backlog/do-x.claim', mb + '\n');
  assert.equal(run(bank, repo, 'backlog', 'claim', 'do-x').status, 1);
  unlinkSync(join(bd, 'do-x.claim'));
  const dm = join(tmp(), 'dm'); mkdirSync(dm); g(dm, 'init', '-q'); g(dm, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'i'); g(dm, 'checkout', '-q', '--detach');
  assert.equal(run(bank, dm, 'backlog', 'claim', 'do-x', '--project', 'bl1').status, 1);
  assert.equal(run(bank, wt, 'backlog', 'claim', 'do-x').status, 0);
  assert.equal(run(bank, wt, 'backlog', 'claim', 'do-x').status, 0);

  // LATE claimant from another branch (after claim exists) exit 1 with owner
  const late = run(bank, wt2, 'backlog', 'claim', 'do-x');
  assert.equal(late.status, 1); assert.match(late.stdout, new RegExp(`do-x taken by ${br}`));

  // release/drop/done of another branch's claim: refused without --force
  assert.equal(run(bank, wt2, 'backlog', 'release', 'do-x').status, 1);
  assert.equal(run(bank, wt2, 'backlog', 'drop', 'do-x').status, 1);
  assert.equal(run(bank, wt2, 'backlog', 'done', 'do-x').status, 1);
  const dr = run(bank, wt2, 'backlog', 'release', 'do-x', '--force');
  assert.equal(dr.status, 0); assert.match(dr.stdout, /released do-x/);
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.claim')), false);
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.md')), true);
  // drop deletes item, claim, handoff; guard applies
  run(bank, wt, 'backlog', 'claim', 'do-x');
  put(bank, `work/bl1/handoff/${br}.md`, 'h\n');
  assert.equal(run(bank, wt2, 'backlog', 'drop', 'do-x').status, 1);
  const dd = run(bank, wt, 'backlog', 'drop', 'do-x');
  assert.equal(dd.status, 0); assert.match(dd.stdout, /dropped do-x/);
  for (const f of ['backlog/do-x.md', 'backlog/do-x.claim', `handoff/${br}.md`]) assert.equal(existsSync(join(bank, 'work/bl1', f)), false);
  put(bank, 'work/bl1/backlog/do-x.md', '# do x\n');

  // done moves to dated file and removes claim
  run(bank, wt, 'backlog', 'claim', 'do-x');
  const cur = br;
  put(bank, `work/bl1/handoff/${cur}.md`, 'h\n'); put(bank, 'work/bl1/handoff/keep-me.md', 'k\n');
  const utc = () => new Date().toISOString().slice(0, 10), today = utc();
  const dn = run(bank, wt, 'backlog', 'done', 'do-x');
  const sameDay = utc() === today; // UTC date rolled between calls: skip date-dependent assertions (flake)
  assert.equal(dn.status, 0); if (sameDay) assert.match(dn.stdout, new RegExp(`done do-x -> done/do-x-${today}\\.md`));
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.claim')), false);
  if (sameDay) assert.equal(existsSync(join(bank, 'work/bl1/backlog/done', `do-x-${today}.md`)), true);
  assert.equal(existsSync(join(bank, `work/bl1/handoff/${cur}.md`)), false); // owner's handoff removed
  assert.equal(existsSync(join(bank, 'work/bl1/handoff/keep-me.md')), true); // others survive

  // slash-branch claim: --force removes that branch's handoff
  run(bank, repo, 'backlog', 'add', 'Sl'); put(bank, 'work/bl1/backlog/sl.claim', 'feat/x');
  put(bank, 'work/bl1/handoff/feat/x.md', 'h\n');
  assert.equal(run(bank, repo, 'backlog', 'done', 'sl', '--force').status, 0);
  assert.equal(existsSync(join(bank, 'work/bl1/handoff/feat/x.md')), false);

  // Handoff: line wins over claim-branch name (done and drop); outside handoff dir deletes nothing; no line falls back to branch
  const hf = (id, line) => { put(bank, `work/bl1/backlog/${id}.md`, `# ${id}\n${line}\n`); run(bank, wt, 'backlog', 'claim', id); };
  hf('hd-a', 'Handoff: work/bl1/handoff/other-name.md'); put(bank, 'work/bl1/handoff/other-name.md', 'h\n'); put(bank, `work/bl1/handoff/${br}.md`, 'b\n');
  const hdn = run(bank, wt, 'backlog', 'done', 'hd-a');
  assert.equal(hdn.status, 0); assert.match(hdn.stdout, /\(handoff removed\)/);
  assert.equal(existsSync(join(bank, 'work/bl1/handoff/other-name.md')), false);
  assert.equal(existsSync(join(bank, `work/bl1/handoff/${br}.md`)), true); // branch-named doc untouched when line names another
  hf('hd-b', 'Handoff: work/bl1/handoff/drop-name.md'); put(bank, 'work/bl1/handoff/drop-name.md', 'h\n');
  assert.equal(run(bank, wt, 'backlog', 'drop', 'hd-b').status, 0);
  assert.equal(existsSync(join(bank, 'work/bl1/handoff/drop-name.md')), false);
  for (const bad of ['knowledge/x.md', 'work/other/handoff/x.md', 'work/bl1/handoff/../x.md', 'work/bl1/handoff/sub/x.md']) {
    put(bank, 'knowledge/x.md', 'k\n'); put(bank, 'work/other/handoff/x.md', 'o\n'); put(bank, 'work/bl1/x.md', 'p\n'); put(bank, 'work/bl1/handoff/sub/x.md', 's\n');
    hf('hd-c', `Handoff: ${bad}`);
    assert.equal(run(bank, wt, 'backlog', 'done', 'hd-c').status, 0);
    for (const k of ['knowledge/x.md', 'work/other/handoff/x.md', 'work/bl1/x.md', 'work/bl1/handoff/sub/x.md']) assert.equal(existsSync(join(bank, k)), true, `${bad} deleted ${k}`);
    assert.equal(existsSync(join(bank, `work/bl1/handoff/${br}.md`)), false); // fell back to branch name
    put(bank, `work/bl1/handoff/${br}.md`, 'b\n'); rmSync(join(bank, `work/bl1/backlog/done/hd-c-${today}.md`), { force: true }); // reset
  }
  hf('hd-d', 'no handoff line'); // fallback: branch name
  assert.equal(run(bank, wt, 'backlog', 'done', 'hd-d').status, 0);
  assert.equal(existsSync(join(bank, `work/bl1/handoff/${br}.md`)), false);

  // done again same day same id -> exit 2 no overwrite
  put(bank, 'work/bl1/backlog/do-x.md', 're-created\n');
  const dn2 = run(bank, wt, 'backlog', 'done', 'do-x');
  if (sameDay && utc() === today) { assert.equal(dn2.status, 2); assert.match(dn2.stderr, /already marked done/); } // same UTC date for both calls, else the target name differs
});

test('backlog clean: merged -> done, worktree -> keep, orphan -> drop; dry run vs apply, fake gh failure', () => {
  const bank = tmp(), repo = mkrepo('blclean');
  const ghDir = tmp();
  const ghScript = join(ghDir, 'gh');
  writeFileSync(ghScript, `#!/bin/sh\nif [ "$GH_FAIL" = "1" ]; then echo "gh fail" >&2; exit 1; fi\ncat << 'EOF'\n[{"headRefName":"br-merged","number":42,"mergedAt":"2099-01-01T00:00:00Z"},{"headRefName":"br-orphan","number":10,"mergedAt":"2020-01-01T00:00:00Z"}]\nEOF\n`);
  chmodSync(ghScript, 0o755);

  const runWithGh = (cwd, envExtra, ...a) => spawnSync('node', [SCRIPT, ...a], {
    env: { ...process.env, MEMORY_BANK: bank, PATH: `${ghDir}:${process.env.PATH}`, ...envExtra },
    cwd,
    encoding: 'utf8',
  });

  // 3 claims: merged, has worktree, orphan no worktree
  put(bank, 'work/blclean/backlog/m-item.md', '# Merged Item\n');
  put(bank, 'work/blclean/backlog/m-item.claim', 'br-merged\n');
  put(bank, 'work/blclean/handoff/br-merged.md', 'handoff\n');

  put(bank, 'work/blclean/backlog/wt-item.md', '# WT Item\n');
  put(bank, 'work/blclean/backlog/wt-item.claim', 'br-wt\n');
  const wt = join(tmp(), 'wt-br');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'br-wt');

  put(bank, 'work/blclean/backlog/drop-item.md', '# Drop Item\n');
  put(bank, 'work/blclean/backlog/drop-item.claim', 'br-orphan\n');

  // Dry run: changes nothing, prints one line per action
  const dry = runWithGh(repo, {}, 'backlog', 'clean');
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /would done m-item \(PR #42\)/);
  assert.match(dry.stdout, /would release drop-item \(no worktree: br-orphan\)/);
  assert.match(dry.stdout, /dry run; rerun with --apply/);
  assert.doesNotMatch(dry.stdout, /wt-item/);
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/m-item.claim')));
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/m-item.md')));
  assert.ok(existsSync(join(bank, 'work/blclean/handoff/br-merged.md')));
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/wt-item.claim')));
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/drop-item.claim')));
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/drop-item.md')));

  // gh failing -> exit 1, no change
  const fail = runWithGh(repo, { GH_FAIL: '1' }, 'backlog', 'clean', '--apply');
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /gh failed/);
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/m-item.claim')));
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/drop-item.claim')));

  // --apply: performs them
  const app = runWithGh(repo, {}, 'backlog', 'clean', '--apply');
  assert.equal(app.status, 0);
  assert.match(app.stdout, /done m-item -> done\/m-item-/);
  assert.match(app.stdout, /released drop-item \(br-orphan\)/);
  assert.doesNotMatch(app.stdout, /dry run; rerun with --apply/);
  const today = new Date().toISOString().slice(0, 10);
  assert.ok(!existsSync(join(bank, 'work/blclean/backlog/m-item.claim')));
  assert.ok(!existsSync(join(bank, 'work/blclean/backlog/m-item.md')));
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/done', `m-item-${today}.md`)));
  assert.ok(!existsSync(join(bank, 'work/blclean/handoff/br-merged.md')));
  assert.ok(!existsSync(join(bank, 'work/blclean/backlog/drop-item.claim')));
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/drop-item.md')));
  assert.ok(existsSync(join(bank, 'work/blclean/backlog/wt-item.claim')));

  // Second run: nothing to do
  const again = runWithGh(repo, {}, 'backlog', 'clean', '--apply');
  assert.equal(again.status, 0);
  assert.match(again.stdout, /clean: all claims active/);

  // Non-matching project exits 0 without changes
  const skipped = runWithGh(repo, {}, 'backlog', 'clean', '--project', 'other');
  assert.equal(skipped.status, 0);
  assert.match(skipped.stdout, /clean: skipped/);
});

test('backlog: concurrent claimants, context output, sort, tags, cap, detached HEAD, unavailable', () => {
  const bank = tmp(), repo = mkrepo('bl2');

  // concurrent claimants: 8 processes started at once (one shell, `&` + wait), different non-git cwds -> keys dir:<cwd> differ
  put(bank, 'work/bl2/backlog/race-item.md', '# Race\n');
  const cwds = Array.from({ length: 8 }, () => tmp());
  const sh = cwds.map(cwd => `(cd '${cwd}' && node '${SCRIPT}' backlog claim race-item --project bl2 > '${cwd}/out' 2>&1; echo $? > '${cwd}/rc') &`).join(' ') + ' wait';
  execFileSync('sh', ['-c', sh], { env: { ...process.env, MEMORY_BANK: bank } });
  const procs = cwds.map(cwd => ({ status: Number(readFileSync(join(cwd, 'rc'), 'utf8')), stdout: readFileSync(join(cwd, 'out'), 'utf8') }));
  assert.equal(procs.filter(p => p.status === 0).length, 1);
  const lost = procs.filter(p => p.status === 1);
  assert.equal(lost.length, 7);
  for (const l of lost) assert.match(l.stdout, /race-item taken by dir:/);
  // late claimant after a claim exists (per rule race-test-late-claimant)
  const late = run(bank, tmp(), 'backlog', 'claim', 'race-item', '--project', 'bl2');
  assert.equal(late.status, 1);
  assert.match(late.stdout, /race-item taken by dir:/);

  // unreadable backlog dir -> backlog: unavailable, exit 0
  const unbank = tmp(), unrepo = mkrepo('unreadable');
  put(unbank, 'work/unreadable/backlog/item.md', '# Item\n');
  execFileSync('chmod', ['000', join(unbank, 'work/unreadable/backlog')]);
  const rUn = run(unbank, unrepo, 'context', 'rules');
  execFileSync('chmod', ['755', join(unbank, 'work/unreadable/backlog')]);
  assert.equal(rUn.status, 0); assert.match(rUn.stdout, /backlog: unavailable/);

  // context: own claimed item in full, others sorted taken-first/prio/id with tags
  const br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/bl2/backlog/own-task.md', '---\nprio: 2\n---\n# Own Task\nIntent: finish it\nTodo:\n- [ ] do step 1\n');
  put(bank, 'work/bl2/backlog/own-task.claim', `${br}\n`);
  put(bank, 'work/bl2/backlog/taken-item.md', '---\nprio: 3\n---\n# Taken Item\n');
  put(bank, 'work/bl2/backlog/taken-item.claim', 'feat/other\n');
  put(bank, 'work/bl2/backlog/blocked-item.md', '---\nprio: 1\n---\n# Blocked Item\nTodo:\n- [ ] wait for user (blocked: user)\n');
  put(bank, 'work/bl2/backlog/parked-item.md', '---\nprio: 2\n---\n# Parked Item\nTodo:\n- [ ] run deploy when CI is green\n');
  put(bank, 'work/bl2/backlog/open-item.md', '---\nprio: 2\n---\n# Open Item\n');

  const ctx = run(bank, repo, 'context', 'rules').stdout;
  assert.match(ctx, /Claimed by this branch: work\/bl2\/backlog\/own-task\.md\n# Own Task\nIntent: finish it\nTodo:\n- \[ \] do step 1/);
  assert.match(ctx, /\[taken: feat\/other\]/);
  assert.match(ctx, /\[blocked\]/);
  assert.match(ctx, /\[parked: when CI is green\]/);

  // sort check: taken-item comes before blocked-item (prio 1), which comes before open-item (prio 2)
  const posTaken = ctx.indexOf('- taken-item');
  const posBlocked = ctx.indexOf('- blocked-item');
  const posOpen = ctx.indexOf('- open-item');
  assert.ok(posTaken >= 0 && posBlocked >= 0 && posOpen >= 0);
  assert.ok(posTaken < posBlocked, 'taken item before open items');
  assert.ok(posBlocked < posOpen, 'prio 1 item before prio 2 item');

  // cap: 35 items -> 30 lines + …5 more
  const capBank = tmp(), capRepo = mkrepo('blcap');
  for (let i = 0; i < 35; i++) put(capBank, `work/blcap/backlog/item-${String(i).padStart(2, '0')}.md`, `# Item ${i}\n`);
  const capCtx = run(capBank, capRepo, 'context', 'rules').stdout;
  assert.match(capCtx, /…5 more \(backlog list\)/);
  const capLines = capCtx.split('\n').filter(l => l.startsWith('- item-'));
  assert.equal(capLines.length, 30);

  // detached HEAD session sees its own dir:<cwd> claim in full, not as taken
  const dheadRepo = mkrepo('bldhead');
  const dwt = join(tmp(), 'dwt'); g(dheadRepo, 'worktree', 'add', '-q', '--detach', dwt);
  run(bank, dheadRepo, 'backlog', 'add', 'DHead Task', '--project', 'bldhead');
  assert.equal(run(bank, dwt, 'backlog', 'claim', 'dhead-task', '--project', 'bldhead').status, 0);
  const dheadCtx = run(bank, dwt, 'context', 'rules').stdout;
  assert.match(dheadCtx, /Claimed by this branch: work\/bldhead\/backlog\/dhead-task\.md/);
  assert.doesNotMatch(dheadCtx, /\[taken: dir:/);
});

test('context: claimed item filters out [x] lines', () => {
  const bank = tmp(), repo = mkrepo('blfilter');
  const br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/blfilter/backlog/task.md', '---\nprio: 2\n---\n# Task\nTodo:\n- [x] done thing\n- [ ] next\n');
  put(bank, 'work/blfilter/backlog/task.claim', `${br}\n`);
  const ctx = run(bank, repo, 'context', 'rules').stdout;
  assert.match(ctx, /next/);
  assert.doesNotMatch(ctx, /done thing/);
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

test('log-stub: Bash log dir spelled ~, $HOME, $VAR; only this project, writes only', () => {
  const home = tmp(), bank = join(home, 'bank'), repo = mkrepo('p10'), dir = join(bank, 'work/p10/log'), tr = join(tmp(), 't.jsonl'); mkdirSync(bank);
  const say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const stubbed = cmd => {
    writeFileSync(tr, say + JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id: 'u', name: 'Bash', input: { command: cmd } }] } }) + '\n');
    spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: repo, input: JSON.stringify({ session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' }), encoding: 'utf8' });
    const r = existsSync(dir) && readdirSync(dir).length > 0; rmSync(dir, { recursive: true, force: true }); return r;
  };
  for (const c of [`cat > ${dir}/2026-10-18-1200-x.md`, 'cat > ~/bank/work/p10/log/2026-10-18-1200-x.md', 'cat > $HOME/bank/work/p10/log/x.md', 'cat > ${MEMORY_BANK}/work/p10/log/x.md',
    'B=~/bank/work/p10; cat > $B/log/$(date +%F)-$(date +%H%M)-x.md', 'B="$HOME/bank/work/p10" && cat > "$B/log/$(date +%F-%H%M)-x.md"', 'tee -a ~/bank/work/p10/log/x.md']) assert.equal(stubbed(c), false, c);
  for (const c of ['ls ~/bank/work/p10/log/', 'cat ~/bank/work/p10/log/a.md', 'cat > /tmp/log/a.md', 'cat > ~/repo/docs/log/notes.md', 'cat > ~/bank/work/other/log/a.md', 'echo x > $TMPDIR/log/a.md', 'cat > "$B/log/x.md"', 'B=/tmp/x; cat > $B/log/x.md', 'cat > /tmp/work/p10/log/x.md', 'cat > ~/bank/work/p10/log/2026-10-18-1200-stub-abcdef12.md']) assert.equal(stubbed(c), true, c);
});

test('log-stub: once per session, uses hook cwd, Write/Edit/Bash log, stale stub removed, signals, never fails', () => {
  const bank = tmp(), repo = mkrepo('p10'), dir = join(bank, 'work/p10/log'), elsewhere = tmp();
  const tr = join(tmp(), 't.jsonl'), say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  writeFileSync(tr, say);
  const stub = (h, input = JSON.stringify(h), env = {}) => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, ...env }, cwd: elsewhere, input, encoding: 'utf8' });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [], isStubF = f => /-stub-/.test(f);
  const h = { session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: 'PreCompact' };
  assert.equal(stub(h).status, 0); assert.equal(stub(h).status, 0);
  assert.equal(ls().length, 1); assert.match(ls()[0], /-stub-abcdef12\.md$/);
  assert.match(readFileSync(join(dir, ls()[0]), 'utf8'), new RegExp(`transcript: ${tr}`));
  // transcript lines in Claude Code JSONL shape
  const use = (name, input, id = 'u') => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (id, min, text) => JSON.stringify({ timestamp: `2026-01-01T00:0${min}:00Z`, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: text }] } });
  // a Read of a log is not a write
  writeFileSync(tr, say + use('Read', { file_path: `${dir}/2026-01-01-0000-old.md` }) + '\n');
  stub({ ...h, session_id: '77777777-bbbb' }); assert.equal(ls().length, 2);
  // the session later writes its log: SessionEnd removes the PreCompact stub
  writeFileSync(tr, say + use('Write', { file_path: `${dir}/2026-01-01-0000-real.md` }) + '\n');
  stub({ ...h, hook_event_name: 'SessionEnd' }); assert.equal(ls().length, 1); assert.match(ls()[0], /-stub-77777777\.md$/);
  // a Bash read with a redirect elsewhere is not a write; a log written via Bash counts as a log
  writeFileSync(tr, say + use('Bash', { command: `cat ${dir}/2026-01-01-0000-old.md 2>/dev/null > /tmp/x.md` }) + '\n');
  stub({ ...h, session_id: '77777777-bbbb', hook_event_name: 'SessionEnd' }); assert.equal(ls().length, 1);
  writeFileSync(tr, say + use('Bash', { command: `cat > ${dir}/2026-01-01-0000-b.md <<'EOF'` }) + '\n');
  stub({ ...h, session_id: '77777777-bbbb', hook_event_name: 'SessionEnd' }); assert.equal(ls().length, 0);
  // no user text or missing transcript (empty / /clear session): no stub
  writeFileSync(tr, use('Read', { file_path: '/x' }) + '\n');
  stub({ ...h, session_id: '99999999-dddd' }); stub({ ...h, session_id: '99999999-eeee', transcript_path: join(dir, 'gone.jsonl') });
  assert.equal(ls().length, 0);
  // log written via a variable path + $(date): matched by its heading line in the command; another log only read is not
  put(bank, 'work/p10/log/2026-01-01-0000-v.md', '# vlog heading\n- done\n');
  writeFileSync(tr, say + use('Bash', { command: `cat ${dir}/2026-01-01-0000-v.md` }) + '\n');
  stub({ ...h, session_id: '99999999-ffff' }); assert.equal(ls().filter(isStubF).length, 1);
  writeFileSync(tr, say + use('Bash', { command: `B=~/bank/work/p10; cat > $B/log/2026-01-01-$(date +%H%M)-v.md <<'EOF'\n# vlog heading\n- done\nEOF` }) + '\n');
  stub({ ...h, session_id: '99999999-ffff', hook_event_name: 'SessionEnd' }); assert.equal(ls().filter(isStubF).length, 0);
  rmSync(join(dir, '2026-01-01-0000-v.md'));
  // signals over threshold at SessionEnd only: stub kept next to the log, header says signals only
  const deny = 'Permission for this action was denied by the Claude Code auto mode classifier.';
  writeFileSync(tr, say + [use('Bash', { command: `cat > ${dir}/2026-01-01-0000-c.md` }), ...[1, 2, 3].flatMap(i => [use('Bash', { command: 'git status' }, `g${i}`), res(`g${i}`, i, deny)])].join('\n') + '\n');
  stub(h); assert.equal(ls().length, 0);
  stub({ ...h, hook_event_name: 'SessionEnd' }); assert.equal(ls().length, 1);
  const sigs = readFileSync(join(dir, ls()[0]), 'utf8');
  for (const re of [/transcript for signals only/, /repeated 3x: `git status`/, /denials: 3/, /longest tool wait: 180s/]) assert.match(sigs, re);
  // bad input: never fails, writes nothing
  assert.equal(stub(h, 'not json').status, 0);
  assert.equal(stub({ ...h, session_id: '../../x' }).status, 0); assert.equal(ls().length, 1);
  assert.equal(stub({ ...h, session_id: '88888888-cccc' }, undefined, { MEMORY_BANK: join(bank, 'missing') }).status, 0);
  assert.equal(existsSync(join(bank, 'missing')), false);
  // ses_ id: stub file ends with last 8 chars, transcript is opencode session export command
  const sesId = 'ses_123456789012abcdefgh';
  stub({ session_id: sesId, cwd: repo, hook_event_name: 'opencode' });
  const sesStub = ls().find(f => f.endsWith('-stub-abcdefgh.md'));
  assert.ok(sesStub);
  assert.match(readFileSync(join(dir, sesStub), 'utf8'), new RegExp(`transcript: opencode session export ${sesId}`));
});

test('log-stub: mid-session user turns and bounded final-assistant excerpt; plain session unchanged', () => {
  const bank = tmp(), repo = mkrepo('p10a'), dir = join(bank, 'work/p10a/log'), elsewhere = tmp();
  const stub = h => spawnSync(process.execPath, [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify(h), encoding: 'utf8' });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [];
  const read = id => { const f = ls().find(f => f.endsWith(`-stub-${id.slice(0, 8)}.md`)); return f ? readFileSync(join(dir, f), 'utf8') : ''; };
  const user = text => JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'text', text }] } }) + '\n';
  const asst = text => JSON.stringify({ type: 'assistant', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'text', text }] } }) + '\n';
  const tr = join(tmp(), 'ta.jsonl');
  const h = id => ({ session_id: id, transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' });

  // final assistant message: 12 lines (cap 10), one clipped at the 160-char snip, a superseded earlier answer stays out
  const long = 'x'.repeat(200);
  writeFileSync(tr, user('turn one: hãy phân tích stub format nhé') + asst('superseded first answer') + user('[Request interrupted by user]') + user('làm tiếp phần curate guard') + user('vẫn làm tiếp phần guard') + user('mid turn: xem lại delete guard') + asst(`final line 1\nfinal line 2\n` + [3, 4, 5, 6, 7, 8, 9, 10].map(i => `final line ${i}`).join('\n') + `\n${long}\nfinal line 11`));
  assert.equal(stub(h('aabbccdd-1234')).status, 0);
  let s = read('aabbccdd-1234');
  assert.match(s, /user turns: 4/);
  assert.match(s, /user:\n- L1: turn one: hãy phân tích stub format nhé/);
  assert.match(s, /- L4 after interrupt: làm tiếp phần curate guard/);
  assert.match(s, /- L5 after interrupt: vẫn làm tiếp phần guard/);
  assert.match(s, /- L6 mid: mid turn: xem lại delete guard/);
  assert.doesNotMatch(s, /superseded first answer/);
  assert.match(s, /assistant final:\n- L7: final line 3\n/);
  const asstLines = s.split('assistant final:\n')[1].split('\n').filter(l => l.startsWith('- L7:'));
  assert.equal(asstLines.length, 10, 'assistant excerpt capped at 10 lines');
  assert.ok(!asstLines.some(l => /final line [12]$/.test(l)), 'first 2 lines out (tail kept)');
  assert.ok(asstLines.at(-1).endsWith('final line 11'), 'last line kept');
  const clipped = asstLines.find(l => l.includes('xxx'));
  assert.ok(clipped, 'long line kept');
  assert.ok(clipped.endsWith('…') && clipped.length <= 160 + '- L7: '.length, 'long line clipped with ellipsis');
    assert.doesNotMatch(s, /signals:/);

  // user-turn cap: 12 content turns -> turn 1 + the latest 7 lines
  writeFileSync(tr, [asst('q'), ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(i => user(`user turn ${i}`))].join(''));
  assert.equal(stub(h('ddeeff00-1234')).status, 0);
  s = read('ddeeff00-1234');
  const userLines = s.split('user:\n')[1].split('\nassistant final:')[0].split('\n').filter(l => l.startsWith('- '));
  assert.equal(userLines.length, 9, 'turn 1 + omitted marker + latest 7');
  assert.equal(userLines[1], '- (+4 omitted)');
  assert.match(userLines[0], /- L2: user turn 1$/, 'turn 1 kept');
  assert.match(userLines.at(-1), /- L13 mid: user turn 12$/, 'latest turn kept');
  assert.ok(!userLines.some(l => /user turn 2$/.test(l)), 'middle turns dropped');

  // plain session (one short turn, short answer): stub created as before, no mid/assistant surprises
  writeFileSync(tr, user('hi') + asst('Hello! How can I help you today?'));
  assert.equal(stub(h('ffeedd00-1234')).status, 0);
  s = read('ffeedd00-1234');
  assert.match(s, /user turns: 1/);
  assert.match(s, /user:\n- L1: hi\n/);
  assert.match(s, /assistant final:\n- L2: Hello! How can I help you today\?\n/);
  assert.doesNotMatch(s, /mid:|after interrupt:/);
  // plain noise stub still droppable by curate prep (guard test below): no signals keep it here
  assert.doesNotMatch(s, /signals:/);
});

test('log-stub: frontmatter log and subagent-written log never make a false no-log stub', () => {
  const bank = tmp(), repo = mkrepo('p10f'), dir = join(bank, 'work/p10f/log'), elsewhere = tmp();
  const say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const use = (name, input, id = 'u') => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const stub = (h, input = JSON.stringify(h)) => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input, encoding: 'utf8' });
  const stubs = () => (existsSync(dir) ? readdirSync(dir) : []).filter(f => /-stub-/.test(f));
  const mkSess = stem => { const d = tmp(); return { tr: join(d, `${stem}.jsonl`), putSub: (f, s) => put(d, `${stem}/subagents/${f}`, s) }; }; // Claude Code subagent transcripts: <stem>/subagents/agent-*.jsonl

  // (1) subagent composes and Writes a frontmatter log itself: its Write counts as this session's -> no stub, log closed as the session's
  const s1 = mkSess('11112222-3333-4444-5555666677778888');
  writeFileSync(s1.tr, say + use('Agent', { description: 'log writer', prompt: 'write the session log' }) + '\n');
  s1.putSub('agent-bbbb11112222.jsonl',
    JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'write the session log' } }) + '\n' +
    use('Write', { file_path: `${dir}/2026-01-01-0000-sub.md`, content: '---\ncreated: 2026-01-01\n---\n# subagent-written log\nDone:\n- x\n' }) + '\n');
  put(bank, 'work/p10f/log/2026-01-01-0000-sub.md', '---\ncreated: 2026-01-01\n---\n# subagent-written log\nDone:\n- x\n'); // the subagent's Write really created it
  stub({ session_id: '11112222-3333-4444-5555666677778888', transcript_path: s1.tr, cwd: repo, hook_event_name: 'SessionEnd' });
  assert.equal(stubs().length, 0);
  assert.match(readFileSync(join(dir, '2026-01-01-0000-sub.md'), 'utf8'), /session: 11112222-3333-4444-5555666677778888/);
  assert.doesNotMatch(readFileSync(join(dir, '2026-01-01-0000-sub.md'), 'utf8'), /stub/);

  // (2) subagent told the log content (Agent prompt quotes it), filename via $(date): heading fallback must skip the frontmatter
  const s2 = mkSess('22223333-4444-5555-6666777788889999');
  put(bank, 'work/p10f/log/2026-01-01-0000-fm.md', '---\ncreated: 2026-01-01\n---\n# quoted frontmatter log\n- done\n');
  writeFileSync(s2.tr, say + use('Agent', { description: 'log writer', prompt: `Create ${dir}/2026-01-01-$(date +%H%M)-fm.md with this content:\n---\ncreated: 2026-01-01\n---\n# quoted frontmatter log\n- done\n` }) + '\n');
  stub({ session_id: '22223333-4444-5555-6666777788889999', transcript_path: s2.tr, cwd: repo, hook_event_name: 'SessionEnd' });
  assert.equal(stubs().length, 0);

  // (3) a frontmatter log this session never touched still gets its stub (frontmatter skip must not over-match)
  const s3 = mkSess('33334444-5555-6666-7777888899990000aa');
  put(bank, 'work/p10f/log/2026-01-01-0000-other.md', '---\ncreated: 2026-01-01\n---\n# untouched frontmatter log\n- done\n');
  writeFileSync(s3.tr, say + use('Read', { file_path: '/x' }) + '\n');
  stub({ session_id: '33334444-5555-6666-7777888899990000aa', transcript_path: s3.tr, cwd: repo, hook_event_name: 'SessionEnd' });
  assert.equal(stubs().length, 1);
  assert.match(readFileSync(join(dir, stubs()[0]), 'utf8'), /session left no log/);

  // (4) the same Bash command repeated only in a subagent transcript is not a main-session "repeated" signal
  const s4 = mkSess('44445555-6666-7777-8888999900001111');
  writeFileSync(s4.tr, say + use('Read', { file_path: '/x' }) + '\n');
  s4.putSub('agent-cccc11112222.jsonl', [1, 2, 3, 4, 5].map(n => use('Bash', { command: 'npm test' }, `r${n}`)).join('\n') + '\n');
  stub({ session_id: '44445555-6666-7777-8888999900001111', transcript_path: s4.tr, cwd: repo, hook_event_name: 'SessionEnd' });
  const f4 = stubs().map(f => readFileSync(join(dir, f), 'utf8')).find(c => c.includes('session: 44445555-6666-7777-8888999900001111'));
  assert.ok(f4);
  assert.doesNotMatch(f4, /repeated \d+x/);
});

test('log-stub signals: outage, tool errors, ERROR_AT trigger, dedupe, cap 3, 100-char cut', () => {
  const bank = tmp(), repo = mkrepo('p10e'), dir = join(bank, 'work/p10e/log'), elsewhere = tmp();
  const tr = join(tmp(), 'te.jsonl');
  const say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const stub = (h, input = JSON.stringify(h)) => spawnSync(process.execPath, [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input, encoding: 'utf8' });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [];
  const use = (name, input, id = 'u') => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (id, sec, text) => JSON.stringify({ timestamp: `2026-01-01T00:00:0${sec}Z`, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: text }] } });

  // (1) Below ERROR_AT (2 tool errors, wrote log) -> no stub kept
  const h1 = { session_id: '11111111-2222', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  writeFileSync(tr, say + [
    use('Write', { file_path: `${dir}/2026-01-01-0000-log.md` }),
    use('Bash', { command: 'git status' }, 'b1'), res('b1', 1, 'Exit code 128\nfatal: Needed a single revision'),
    use('Bash', { command: 'git diff' }, 'b2'), res('b2', 2, 'Exit code 128\nfatal: ambiguous argument'),
  ].join('\n') + '\n');
  stub(h1);
  assert.equal(ls().length, 0);

  // (2) ERROR_AT triggered by tool errors; exit 1 skipped; exit 128 kept; dedupe; cap 3; 100-char cut
  const longErr = 'Exit code 128\n' + 'a'.repeat(150);
  const h2 = { session_id: '22222222-3333', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  writeFileSync(tr, say + [
    use('Write', { file_path: `${dir}/2026-01-01-0000-log.md` }),
    use('Bash', { command: 'git grep x' }, 'b0'), res('b0', 1, 'Exit code 1\nno matches'),
    use('Bash', { command: 'git checkout a' }, 'b1'), res('b1', 2, 'Exit code 128\nfatal: Needed a single revision'),
    use('Bash', { command: 'git checkout a' }, 'b2'), res('b2', 3, 'Exit code 128\nfatal: Needed a single revision'),
    use('Read', { file_path: '/nonexistent' }, 'r1'), res('r1', 4, 'File does not exist. Note: your current directory is /path/to/repo'),
    use('Bash', { command: 'git checkout b' }, 'b3'), res('b3', 5, longErr),
    use('Bash', { command: 'git branch' }, 'b4'), res('b4', 6, 'Exit code 2\ngrep: error'),
  ].join('\n') + '\n');
  stub(h2);
  assert.equal(ls().length, 1);
  const s2 = readFileSync(join(dir, ls()[0]), 'utf8');
  assert.match(s2, /signals:/);
  assert.match(s2, /classifier outage: 0/);
  assert.match(s2, /denials: 0/);
  assert.match(s2, /tool errors: 5/);
  assert.match(s2, /  - Exit code 128 \| fatal: Needed a single revision/);
  assert.match(s2, /  - File does not exist\. Note: your current directory is \/path\/to\/repo/);
  assert.match(s2, new RegExp('  - Exit code 128 \\| a{84}'));
  assert.doesNotMatch(s2, /Exit code 2/);
  assert.equal((s2.match(/Needed a single revision/g) || []).length, 1);

  // (3) Classifier outage counted and triggers ERROR_AT
  rmSync(join(dir, ls()[0]));
  const h3 = { session_id: '33333333-4444', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  const outageMsg = 'tier-3 is temporarily unavailable, so auto mode cannot determine the safety of Bash right now. Wait a moment and then try this action again.';
  writeFileSync(tr, say + [
    use('Write', { file_path: `${dir}/2026-01-01-0000-log.md` }),
    use('Bash', { command: 'cmd1' }, 'o1'), res('o1', 1, outageMsg),
    use('Bash', { command: 'cmd2' }, 'o2'), res('o2', 2, outageMsg),
    use('Bash', { command: 'cmd3' }, 'o3'), res('o3', 3, outageMsg),
  ].join('\n') + '\n');
  stub(h3);
  assert.equal(ls().length, 1);
  const s3 = readFileSync(join(dir, ls()[0]), 'utf8');
  assert.match(s3, /signals:/);
  assert.match(s3, /classifier outage: 3/);
  assert.match(s3, /tool errors: 0/);
});

test('log-stub opencode export: no truncation, write/patch detection, signals, fallback, user text check', () => {
  const bank = tmp(), repo = mkrepo('p11'), dir = join(bank, 'work/p11/log');
  const fakeBin = tmp(), fixPath = join(fakeBin, 'fix.json');
  writeFileSync(join(fakeBin, 'opencode'), `#!/bin/sh\ncat "${fixPath}"\n`, { mode: 0o755 });
  const pad = 'x'.repeat(1200000); // >1MB padding to prove no pipe truncation
  const setFix = obj => writeFileSync(fixPath, JSON.stringify({ ...obj, pad }));
  const stub = (h, env = { PATH: `${fakeBin}:${process.env.PATH}` }) =>
    spawnSync(process.execPath, [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, ...env }, cwd: repo, input: JSON.stringify(h), encoding: 'utf8' });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [];

  // (a) ses_ session whose export has a write to <bank>/work/<proj>/log/x.md -> no stub (and pre-existing stub removed)
  const sidA = 'ses_aaaaaaaa11111111';
  put(bank, 'work/p11/log/2026-01-01-0000-stub-11111111.md', 'stub\n');
  assert.ok(ls().some(f => f.includes('11111111')));
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'log it' },
    { type: 'assistant', time: { created: 1100 }, content: [{ type: 'tool', id: 't1', name: 'write', state: { status: 'completed', input: { path: join(dir, '2026-01-01-0000-real.md') } } }] }
  ] });
  stub({ session_id: sidA, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  assert.equal(ls().some(f => f.includes('11111111')), false);

  // (b) apply_patch with a RELATIVE *** Add File: path into the log dir resolved from cwd -> wrote
  const sidB = 'ses_aaaaaaaa22222222';
  const relPath = relative(repo, join(dir, '2026-01-01-0000-patch.md'));
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'patch it' },
    { type: 'assistant', time: { created: 1100 }, content: [{ type: 'tool', id: 't2', name: 'apply_patch', state: { status: 'completed', input: { patchText: `*** Add File: ${relPath}\n+ # heading\n` } } }] }
  ] });
  stub({ session_id: sidB, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  assert.equal(ls().some(f => f.includes('22222222')), false);

  // (c) 3x permission.rejected, 3x aborted, same command 3x, a shell waiting 200s from created (incl. approval) to completed -> signals
  const sidC = 'ses_aaaaaaaa33333333';
  const sh = (id, error, time) => ({ type: 'tool', id, name: 'shell', time, state: { status: 'error', input: { command: 'make x' }, error: { type: error } } });
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'try commands' },
    { type: 'assistant', time: { created: 1100 }, content: [1, 2, 3].map(i => sh(`t${i}`, 'permission.rejected')).concat([4, 5, 6].map(i => sh(`t${i}`, 'aborted')),
      { type: 'tool', id: 'w', name: 'shell', time: { created: 2000, ran: 199000, completed: 202000 }, state: { status: 'completed', input: { command: 'sleep' } } }) }
  ] });
  stub({ session_id: sidC, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  const s3 = ls().find(f => f.includes('33333333'));
  assert.ok(s3);
  const s3Body = readFileSync(join(dir, s3), 'utf8');
  assert.match(s3Body, /signals:/);
  assert.match(s3Body, /denials: 3/);
  assert.match(s3Body, /interrupts: 3/);
  assert.match(s3Body, /repeated 6x: `make x`/);
  assert.match(s3Body, /longest tool wait: 200s/);

  // (d) opencode missing from PATH / export fails -> pointer stub as today
  const sidD = 'ses_aaaaaaaa44444444';
  stub({ session_id: sidD, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' }, { PATH: '/usr/bin:/bin' });
  const s4 = ls().find(f => f.includes('44444444'));
  assert.ok(s4);
  const s4Body = readFileSync(join(dir, s4), 'utf8');
  assert.match(s4Body, /session left no log/);
  assert.doesNotMatch(s4Body, /signals:/);
  assert.match(s4Body, new RegExp(`transcript: opencode session export ${sidD}`));

  // (e) export with no user text -> no stub
  const sidE = 'ses_aaaaaaaa55555555';
  setFix({ messages: [
    { type: 'assistant', time: { created: 1000 }, content: [{ type: 'tool', id: 't5', name: 'shell', state: { status: 'completed', input: { command: 'echo hi' } } }] }
  ] });
  stub({ session_id: sidE, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  assert.equal(ls().some(f => f.includes('55555555')), false);

  // export fails with non-zero exit -> pointer stub as today
  const sidD2 = 'ses_aaaaaaaa44444445';
  writeFileSync(join(fakeBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  stub({ session_id: sidD2, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  const s42 = ls().find(f => f.includes('44444445'));
  assert.ok(s42);
  assert.match(readFileSync(join(dir, s42), 'utf8'), /session left no log/);

  // (f) assistant text in the export maps into the stub's assistant final excerpt
  const sidF = 'ses_aaaaaaaa66666666';
  writeFileSync(join(fakeBin, 'opencode'), `#!/bin/sh\ncat "${fixPath}"\n`, { mode: 0o755 });
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'what is the verdict' },
    { type: 'assistant', time: { created: 1100 }, text: 'verdict: keep engram, adopt 3 ideas', content: [{ type: 'tool', id: 't6', name: 'shell', state: { status: 'completed', input: { command: 'echo done' } } }] }
  ] });
  stub({ session_id: sidF, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  const s6 = ls().find(f => f.includes('66666666'));
  assert.ok(s6);
  assert.match(readFileSync(join(dir, s6), 'utf8'), /assistant final:\n- L2: verdict: keep engram, adopt 3 ideas\n/);
});

test('curate prep: noise stubs are never deleted or committed', () => {
  const bank = tmp(), repo = mkrepo('pg');
  g(bank, 'init', '-q');
  g(bank, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'i');
  const now = Date.now() / 1000, oldTime = now - 2 * 3600;
  const mkStub = (id, asst, text) => {
    const f = `work/pg/log/2026-01-01-0100-stub-${id}.md`;
    put(bank, f, `# Log stub (SessionEnd): session left no log\n\nsession: ${id}\ntranscript: /tmp/missing-${id}.jsonl\ncwd: ${repo}\nbranch: main\nuser turns: 1\ntool uses: 0\nuser:\n- L1: hỏi nhanh về ${text}\n${asst ? `assistant final:\n- L2: ${text}\n` : ''}Curator: triage from user/assistant/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.\n`);
    utimesSync(join(bank, f), oldTime, oldTime);
    return f;
  };
  const uniqText = 'quyết định: giữ archify skill và html export, overview viết cho human đọc';
  const captText = '5 cách load rules của opencode ngoài AGENTS.md: settings, plugin, agent frontmatter, skill, symlink';
  const uniq = mkStub('uniq1234', true, uniqText);   // assistant excerpt appears nowhere else in the bank
  const captured = mkStub('capt1234', true, captText); // same text already in a knowledge note
  const plain = mkStub('plain1234', false, 'noise');  // old-format noise stub: no assistant section
  put(bank, 'knowledge/pg/decisions.md', `---\nsource: work/pg/log/old.md\ncreated: 2026-01-01\nsummary: decisions\n---\n${captText}\n`);

  // stubs with `assistant final:` follow the same path as any noise stub: skipped as noise, kept on disk (/curate marks them `curated:`)
  const rDry = run(bank, repo, 'curate', 'prep', '--dry');
  assert.equal(rDry.status, 0);
  assert.doesNotMatch(rDry.stdout, /unique content not in bank/);
  assert.doesNotMatch(rDry.stdout, /\bdrop /);
  assert.match(rDry.stdout, /pg: nothing to read, 3 skipped \(3 noise\)/);

  const r1 = run(bank, repo, 'curate', 'prep');
  assert.equal(r1.status, 0);
  for (const f of [uniq, captured, plain]) assert.equal(existsSync(join(bank, f)), true, 'noise stub kept');
  assert.equal(g(bank, 'log', '--oneline').trim().split('\n').length, 1, 'prep makes no commit');
});

test('curate prompt only at threshold', () => {
  const bank = tmp(), repo = mkrepo('p2');
  for (let i = 1; i <= 4; i++) put(bank, `work/p2/log/2026-01-0${i}-a.md`, 'x');
  assert.doesNotMatch(run(bank, repo, 'context', 'rules').stdout, /Run curate now/);
  // stubs are counted apart and never trigger the prompt (curate waits 1h on them)
  for (let i = 1; i <= 3; i++) put(bank, `work/p2/log/2026-01-0${i}-0000-stub-abcdef1${i}.md`, 'x');
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.match(o, /node "\/[^"]+" search <terms>/);
  assert.doesNotMatch(o, /Run curate now/); assert.match(o, /4 session logs not curated \(oldest 2026-01-01\), 3 stubs →/);
  put(bank, 'work/p2/log/2026-01-05-a.md', 'x');
  assert.match(run(bank, repo, 'context', 'rules').stdout, /Run curate now\? \(y\/n\)/);
});

test('stub name is anchored: a real log with "-stub-" in its slug is a log, not a stub', () => {
  const bank = tmp(), repo = mkrepo('p3');
  put(bank, 'work/p3/log/2026-10-18-0615-opencode-log-stub-export.md', 'x');
  put(bank, 'work/p3/log/2026-10-18-0616-stub-abcdef12.md', 'x');
  assert.match(run(bank, repo, 'context', 'rules').stdout, /1 session logs not curated \(oldest 2026-10-18\), 1 stubs →/);
});

test('context-guard: warns at 150k on main thread only, Stop only in a hook loop once, never fails', () => {
  const d = tmp(), f = join(d, 't.jsonl');
  const a = (tok, side = false) => JSON.stringify({ type: 'assistant', isSidechain: side, message: { usage: { input_tokens: 10, cache_read_input_tokens: tok - 10, cache_creation_input_tokens: 0 } } });
  const cg = input => spawnSync('node', [SCRIPT, 'context-guard'], { input, encoding: 'utf8' });
  const guard = (lines, h = {}) => { writeFileSync(f, lines.join('\n') + '\n'); const r = cg(JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: f, session_id: `s${Math.random()}`.replace('.', ''), ...h })); assert.equal(r.status, 0); return r.stdout; };
  assert.match(JSON.parse(guard([a(40000), a(160000)])).hookSpecificOutput.additionalContext, /Context 160k tokens/);
  assert.equal(guard([a(160000), a(40000)]), '');
  assert.equal(guard([a(40000), a(160000, true), '{bad']), '', 'sidechain and junk ignored');
  assert.equal(guard([a(160000)], { hook_event_name: 'Stop' }), '', 'Stop outside a hook loop would force a continue');
  const sid = `loop${process.pid}`;
  assert.equal(JSON.parse(guard([a(160000)], { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid })).hookSpecificOutput.hookEventName, 'Stop');
  assert.equal(guard([a(160000)], { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid }), '', 'Stop warns once per session');
  rmSync(join(tmpdir(), `bank-ctx-guard-${sid}`));
  assert.match(guard([a(160000), a(0)]), /160k/, 'zero-usage synthetic message skipped');
  assert.match(JSON.parse(cg(JSON.stringify({ tokens: 160000 })).stdout).hookSpecificOutput.additionalContext, /Context 160k tokens/);
  assert.equal(cg(JSON.stringify({ tokens: 1000 })).stdout, '');
  assert.equal(cg('{"transcript_path":"/nope"}').status, 0);
});

test('context-guard: stops at compact boundary, PreCompact resets Stop-loop marker', () => {
  const d = tmp(), f = join(d, 't.jsonl');
  const a = tok => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: tok - 10, cache_creation_input_tokens: 0 } } });
  const cb = postTokens => JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { postTokens } });
  const cg = input => spawnSync('node', [SCRIPT, 'context-guard'], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });
  const guard = (lines, h = {}) => { writeFileSync(f, lines.join('\n') + '\n'); const r = cg(JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: f, session_id: `s${Math.random()}`.replace('.', ''), ...h })); assert.equal(r.status, 0); return r.stdout; };
  assert.equal(guard([a(160000), cb(10000)]), '');
  assert.match(JSON.parse(guard([a(160000), cb(10000), a(155000)])).hookSpecificOutput.additionalContext, /Context 155k tokens/);
  const sid = `loop-compact-${process.pid}`;
  const stopH = { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid };
  assert.match(JSON.parse(guard([a(160000)], stopH)).hookSpecificOutput.additionalContext, /Context 160k tokens/);
  assert.equal(guard([a(160000)], stopH), '', 'second Stop is silent');
  const pc = cg({ hook_event_name: 'PreCompact', session_id: sid });
  assert.equal(pc.status, 0);
  assert.equal(pc.stdout, '');
  assert.match(JSON.parse(guard([a(160000), cb(10000), a(155000)], stopH)).hookSpecificOutput.additionalContext, /Context 155k tokens/);
  rmSync(join(tmpdir(), `bank-ctx-guard-${sid}`), { force: true });
});

test('backlog list: long title clipped, status tags whole; missing title says why', () => {
  const bank = tmp(), repo = mkrepo('bl9');
  put(bank, 'work/bl9/backlog/long-one.md', `---\nprio: 2\n---\n# ${'long title '.repeat(20)}\n\nTodo:\n- [ ] x (blocked: y)\n`);
  put(bank, 'work/bl9/backlog/long-one.claim', 'some-branch-name\n');
  put(bank, 'work/bl9/backlog/pk.md', `---\nprio: 2\n---\n# ${'park title '.repeat(20)}\n\nTodo:\n- [ ] x when the trigger fires soon\n`);
  const out = run(bank, repo, 'backlog', 'list').stdout.trim().split('\n');
  assert.ok(out.every(l => l.length <= 110), out.join('\n'));
  assert.ok(out.some(l => l.endsWith('[taken: some-branch-name] [blocked]')), out.join('\n'));
  assert.ok(out.some(l => l.endsWith('[parked: when the trigger fires soon]')), out.join('\n'));
  for (const a of [['add'], ['add', '--weird']]) {
    const r = run(bank, repo, 'backlog', ...a);
    assert.equal(r.status, 2); assert.match(r.stderr, /missing <id\|title>/);
  }
});

test('git-guard: co-author rule is env-gated off; allows human co-author and plain commit', () => {
  const gg = command => spawnSync('node', [SCRIPT, 'git-guard'], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: tmp() }), encoding: 'utf8' });
  assert.equal(gg('git commit -m "fix"').stdout, '');
  assert.equal(gg('git commit -m "fix\n\nCo-Authored-By: Alice <a@x>"').stdout, '');
  assert.equal(gg('git commit -m "fix\\n\\nCo-Authored-By: Claude <noreply@anthropic.com>"').stdout, '');
});

test('git-guard: blocks checkout/switch away from main in main checkout, allows in worktrees, file restore, self-switch; blocks merged PR push', () => {
  const repo = join(tmp(), 'r'); mkdirSync(repo);
  g(repo, 'init', '-q', '-b', 'main');
  g(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'i');
  const wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat');
  const gg = input => spawnSync('node', [SCRIPT, 'git-guard'], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });
  const hook = (command, cwd = repo, tool_name = 'Bash') => {
    const r = gg({ hook_event_name: 'PreToolUse', tool_name, tool_input: { command }, cwd });
    assert.equal(r.status, 0);
    return r.stdout;
  };
  const isDeny = (stdout, pat) => {
    const o = JSON.parse(stdout);
    assert.equal(o.hookSpecificOutput?.hookEventName, 'PreToolUse');
    assert.equal(o.hookSpecificOutput?.permissionDecision, 'deny');
    if (pat) assert.match(o.hookSpecificOutput?.permissionDecisionReason, pat);
  };
  assert.equal(hook('git checkout feat', repo, 'Edit'), '');
  isDeny(hook('git checkout feat', repo), /main checkout stays on main/);
  assert.equal(hook('git checkout -- f.txt', repo), '');
  assert.equal(hook('git switch main', repo), '');
  isDeny(hook('git checkout -b x', repo), /main checkout stays on main/);
  assert.equal(hook('git checkout other', wt), '');
  assert.equal(hook('ls', repo), '');
  const bad = gg('{bad json');
  assert.equal(bad.status, 0); assert.equal(bad.stdout, '');
  assert.equal(hook('git push', repo), '');
  assert.equal(hook('git push', wt), '');
  isDeny(hook('echo hi && git switch feat', repo), /main checkout stays on main/);
});

test('missing bank: check exits 1, backlog exits 2 and creates nothing', () => {
  const bank = join(tmp(), 'nope'), cwd = tmp();
  const c = run(bank, cwd, 'check');
  assert.equal(c.status, 1); assert.ok(c.stderr.includes(bank));
  const b = run(bank, cwd, 'backlog', 'add', 'z', '--project', 'p');
  assert.equal(b.status, 2); assert.equal(existsSync(bank), false);
});

test('curate prep: skip fresh, stub kinds, no commit, noise kept, dry run, --all no-repo, idempotent repeat', () => {
  const bank = tmp(), repo1 = mkrepo('p1'), repo2 = mkrepo('p2');
  g(bank, 'init', '-q');
  g(bank, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'i');

  const now = Date.now() / 1000;
  const oldTime = now - 2 * 3600; // 2h ago
  const freshTime = now - 10 * 60; // 10m ago
  const fresh44Time = now - 44.6 * 60; // 44.6m ago (<45m threshold)
  const liveTranscriptTime = now - 20 * 60; // 20m ago

  // 18 logs with 2 fresh (<45 min) in p1 -> 16 listed, 2 skip lines
  for (let i = 1; i <= 18; i++) {
    const f = `work/p1/log/2026-01-01-00${String(i).padStart(2, '0')}.md`;
    put(bank, f, `# Log ${i}\n`);
    const t = i === 1 ? fresh44Time : i === 2 ? freshTime : oldTime;
    utimesSync(join(bank, f), t, t);
  }

  // Plain stub with live transcript (<1h ago) -> skipped
  const trLive = join(tmp(), 'live.jsonl');
  writeFileSync(trLive, '{"type":"user","message":{"content":"hi"}}\n');
  utimesSync(trLive, liveTranscriptTime, liveTranscriptTime);
  const stubLive = 'work/p1/log/2026-01-01-0100-stub-live1234.md';
  put(bank, stubLive, `# Log stub (SessionEnd): session left no log\n\nsession: live1234\ntranscript: ${trLive}\ncwd: ${repo1}\nbranch: main\nCurator: read the transcript (fallback), /curate marks this stub curated.\n`);
  utimesSync(join(bank, stubLive), oldTime, oldTime);

  // Plain stub with gone transcript and local cwd, no signals -> skipped as noise, kept on disk
  const stubGone = 'work/p1/log/2026-01-01-0200-stub-gone1234.md';
  put(bank, stubGone, `# Log stub (SessionEnd): session left no log\n\nsession: gone1234\ntranscript: /tmp/missing-transcript-file-${Date.now()}.jsonl\ncwd: ${repo1}\nbranch: main\nCurator: read the transcript (fallback), /curate marks this stub curated.\n`);
  utimesSync(join(bank, stubGone), oldTime, oldTime);

  // Plain stub with gone transcript and missing cwd, no signals -> skipped as noise, kept on disk
  const stubGoneMissing = 'work/p1/log/2026-01-01-0201-stub-missingcwd.md';
  put(bank, stubGoneMissing, `# Log stub (SessionEnd): session left no log\n\nsession: gonemissing1234\ntranscript: /tmp/missing-transcript-file-2-${Date.now()}.jsonl\ncwd: /tmp/missing-cwd-dir-${Date.now()}\nbranch: main\nCurator: read the transcript (fallback), /curate marks this stub curated.\n`);
  utimesSync(join(bank, stubGoneMissing), oldTime, oldTime);

  // Wrote-log stub with signals -> inline signals line
  const stubSignals = 'work/p1/log/2026-01-01-0300-stub-sig12345.md';
  put(bank, stubSignals, `# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: sig12345\ntranscript: -\ncwd: ${repo1}\nbranch: main\nsignals:\n- repeated 3x: \`make test\`\n- auto-mode denials: 0\n- interrupts: 0\n- longest tool wait: 0s\nCurator: the log covers this session; read only the signals, /curate marks this stub curated.\n`);
  utimesSync(join(bank, stubSignals), oldTime, oldTime);

  // Wrote-log stub without signals -> ignored/kept
  const stubWroteLogNoSig = 'work/p1/log/2026-01-01-0301-stub-nosig.md';
  put(bank, stubWroteLogNoSig, `# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: nosig123\ntranscript: -\ncwd: ${repo1}\nbranch: main\nCurator: the log covers this session; read only the signals, /curate marks this stub curated.\n`);
  utimesSync(join(bank, stubWroteLogNoSig), oldTime, oldTime);

  // No-log stub with signals -> inlined signals line (signals-first)
  const trNoLog = join(tmp(), 'nolog.jsonl');
  writeFileSync(trNoLog, '{"type":"user","message":{"content":"fallback"}}\n');
  utimesSync(trNoLog, oldTime, oldTime);
  const stubNoLogSignals = 'work/p1/log/2026-01-01-0400-stub-nologsig.md';
  put(bank, stubNoLogSignals, `# Log stub (SessionEnd): session left no log\n\nsession: nologsig123\ntranscript: ${trNoLog}\ncwd: ${repo1}\nbranch: main\nsignals:\n- auto-mode denials: 0\n- interrupts: 4\n- longest tool wait: 2s\nCurator: read only the signals, /curate marks this stub curated.\n`);
  utimesSync(join(bank, stubNoLogSignals), oldTime, oldTime);

  // Stub with signals and missing transcript -> kept, signals printed (signals-first fix)
  const stubSigMissingTr = 'work/p1/log/2026-01-01-0500-stub-sigmissing.md';
  put(bank, stubSigMissingTr, `# Log stub (SessionEnd): session left no log\n\nsession: sigmissing123\ntranscript: /tmp/missing-tr-${Date.now()}.jsonl\ncwd: ${repo1}\nbranch: main\nsignals:\n- tool failure: git push\nCurator: read only the signals, /curate marks this stub curated.\n`);
  utimesSync(join(bank, stubSigMissingTr), oldTime, oldTime);

  // Unrelated staged file in bank repo
  put(bank, 'unrelated.txt', 'do not commit me\n');
  g(bank, 'add', 'unrelated.txt');

  // --dry makes no commit; neither does a live run
  const rDry = run(bank, repo1, 'curate', 'prep', '--dry');
  assert.equal(rDry.status, 0);
  assert.match(rDry.stdout, /p1: 19 to read, 5 skipped \(2 fresh, 1 live-transcript, 2 noise\)/);
  assert.equal(existsSync(join(bank, stubGone)), true, '--dry deletes nothing');
  assert.equal(existsSync(join(bank, stubGoneMissing)), true);
  assert.doesNotMatch(rDry.stdout, /\bdrop /);
  assert.equal(g(bank, 'log', '--oneline').trim().split('\n').length, 1);

  // Live run: lists files, writes nothing to git
  const r1 = run(bank, repo1, 'curate', 'prep');
  assert.equal(r1.status, 0);
  const out1 = r1.stdout.trim().split('\n');

  // 16 logs (out of 18; 2 fresh skipped) + 1 signals-only stub + 2 no-log signals stubs = 19 to read
  assert.equal(out1.filter(l => l.startsWith('read ')).length, 16);
  assert.ok(out1.some(l => l === 'signals 2026-01-01-0300-stub-sig12345.md: repeated 3x: `make test`; auto-mode denials: 0; interrupts: 0; longest tool wait: 0s'));
  assert.ok(out1.some(l => l === 'signals 2026-01-01-0400-stub-nologsig.md: auto-mode denials: 0; interrupts: 4; longest tool wait: 2s' || l === '  user: L1: fallback'));
  assert.ok(out1.some(l => l === 'signals 2026-01-01-0500-stub-sigmissing.md: tool failure: git push'));
  assert.ok(!out1.some(l => l.startsWith('transcript ')), 'no transcript lines in prep output');
  assert.equal(out1.filter(l => l.startsWith('drop ')).length, 0, 'no drop lines');
  assert.equal(out1.filter(l => l.startsWith('skip ')).length, 0, 'no per-file skip lines');

  // Noise stubs, live stub and kept stubs all remain on disk; prep makes no commit
  assert.equal(existsSync(join(bank, stubGone)), true, 'local cwd gone stub kept');
  assert.equal(existsSync(join(bank, stubGoneMissing)), true, 'missing cwd gone stub kept');
  assert.equal(existsSync(join(bank, stubLive)), true, 'live stub kept');
  assert.equal(existsSync(join(bank, stubSigMissingTr)), true, 'stub with signals kept');
  assert.equal(existsSync(join(bank, stubWroteLogNoSig)), true, 'wrote-log stub without signals kept');
  assert.equal(g(bank, 'log', '--oneline').trim().split('\n').length, 1, 'no snapshot or drop commit');
  assert.match(g(bank, 'status', '--porcelain'), /A\s+unrelated\.txt/, 'unrelated staged file untouched');

  // Idempotent: run prep again (same output, no commit)
  const r2 = run(bank, repo1, 'curate', 'prep');
  assert.equal(r2.status, 0);
  assert.match(r2.stdout, /p1: 19 to read, 5 skipped \(2 fresh, 1 live-transcript, 2 noise\)/);
  const shaAfterR1 = g(bank, 'rev-parse', 'HEAD');
  const r3 = run(bank, repo1, 'curate', 'prep');
  assert.equal(g(bank, 'rev-parse', 'HEAD'), shaAfterR1, 'no new commit created on repeat');

  // --all with one project lacking repo -> skip <p> no-repo
  put(bank, 'knowledge/p2/overview.md', `---\nsource: ${repo2}/README.md:1\ncreated: 2026-01-01\nsummary: P2 Overview\n---\noverview body\n`);
  const p2Log = 'work/p2/log/2026-01-01-0001.md';
  put(bank, p2Log, '# P2 Log\n');
  utimesSync(join(bank, p2Log), oldTime, oldTime);

  const p3Log = 'work/p3/log/2026-01-01-0001.md';
  put(bank, p3Log, '# P3 Log\n');
  utimesSync(join(bank, p3Log), oldTime, oldTime);

  const rAll = run(bank, tmp(), 'curate', 'prep', '--all', '--dry');
  assert.equal(rAll.status, 0);
  assert.match(rAll.stdout, new RegExp(`project p1 ${repo1}`));
  assert.match(rAll.stdout, new RegExp(`project p2 ${repo2}`));
  assert.match(rAll.stdout, /skip p3 no-repo/);
  assert.doesNotMatch(rAll.stdout, /project p3/);

  // curate prep usage string has no --enable-transcript
  const rUsage = run(bank, repo1, 'curate', 'invalid');
  assert.equal(rUsage.status, 2);
  assert.doesNotMatch(rUsage.stderr, /--enable-transcript/);
});

function mkSyncRepos() {
  const root = tmp();
  const remote = join(root, 'remote.git');
  const bank = join(root, 'bank');
  const peer = join(root, 'peer');

  mkdirSync(bank);
  g(bank, 'init', '-q', '-b', 'main');
  g(bank, 'config', 'user.name', 'bank');
  g(bank, 'config', 'user.email', 'bank@example.com');
  put(bank, 'rules/global/init.md', '# Init\n');
  g(bank, 'add', '.');
  g(bank, 'commit', '-q', '-m', 'initial');

  mkdirSync(remote);
  g(remote, 'init', '--bare', '-q', '-b', 'main');
  g(bank, 'remote', 'add', 'origin', remote);
  g(bank, 'push', '-q', '-u', 'origin', 'main');

  g(root, 'clone', '-q', remote, peer);
  g(peer, 'config', 'user.name', 'peer');
  g(peer, 'config', 'user.email', 'peer@example.com');

  return {
    root, remote, bank, peer,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test('bank sync: up to date', () => {
  const env = mkSyncRepos();
  try {
    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: up to date');
  } finally {
    env.cleanup();
  }
});

test('bank sync: behind only', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/remote1.md', '# R1\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'r1');
    put(env.peer, 'rules/global/remote2.md', '# R2\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'r2');
    g(env.peer, 'push', '-q', 'origin', 'main');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: pulled 2, pushed 0');
    assert.ok(existsSync(join(env.bank, 'rules/global/remote2.md')));
  } finally {
    env.cleanup();
  }
});

test('bank sync: ahead only', () => {
  const env = mkSyncRepos();
  try {
    put(env.bank, 'rules/global/local1.md', '# L1\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'l1');
    put(env.bank, 'rules/global/local2.md', '# L2\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'l2');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: pulled 0, pushed 2');
    g(env.peer, 'fetch', '-q', 'origin', 'main');
    const behind = g(env.peer, 'rev-list', '--count', 'HEAD..origin/main').trim();
    assert.equal(behind, '2');
  } finally {
    env.cleanup();
  }
});

test('bank sync: diverged', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/local.md', '# Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local commit');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: pulled 1, pushed 1');
    assert.ok(existsSync(join(env.bank, 'rules/global/remote.md')));
    assert.ok(existsSync(join(env.bank, 'rules/global/local.md')));
    g(env.peer, 'fetch', '-q', 'origin', 'main');
    const behind = g(env.peer, 'rev-list', '--count', 'HEAD..origin/main').trim();
    assert.equal(behind, '1');

    const r2 = run(env.bank, env.bank, 'sync');
    assert.equal(r2.status, 0);
    assert.equal(r2.stdout.trim(), 'bank sync: up to date');
  } finally {
    env.cleanup();
  }
});

test('bank sync: conflict', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/init.md', '# Conflict Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote conflict');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/init.md', '# Conflict Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local conflict');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /bank sync: conflict in /);
    assert.match(r.stderr, /rules\/global\/init\.md/);
    assert.match(r.stderr, /bank sync: conflict in rules\/global\/init\.md, aborted \(resolve by hand\)/);
    assert.equal(g(env.bank, 'status', '--porcelain').trim(), '');
    assert.equal(readFileSync(join(env.bank, 'rules/global/init.md'), 'utf8'), '# Conflict Local\n');
    assert.ok(!existsSync(join(env.bank, '.git/rebase-merge')));
    assert.ok(!existsSync(join(env.bank, '.git/rebase-apply')));
  } finally {
    env.cleanup();
  }
});

test('bank sync: untracked file blocks rebase', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'knowledge/n.md', '# Remote n\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote n');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/local.md', '# Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local commit');
    put(env.bank, 'knowledge/n.md', '# Local n ghp_' + 'a'.repeat(36) + '\n'); // untracked, held back as a secret, collides with remote's file

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /untracked files block rebase: knowledge\/n\.md/);
    assert.match(readFileSync(join(env.bank, 'knowledge/n.md'), 'utf8'), /^# Local n ghp_/);
    assert.ok(!existsSync(join(env.bank, '.git/rebase-merge')));
    assert.ok(!existsSync(join(env.bank, '.git/rebase-apply')));
  } finally {
    env.cleanup();
  }
});

test('bank sync: rebase conflict on a dirty tree restores local edits', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/init.md', '# Conflict Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote conflict');
    g(env.peer, 'push', '-q', 'origin', 'main');
    const peerHead = g(env.peer, 'rev-parse', 'HEAD').trim();

    put(env.bank, 'knowledge/k.md', 'k base\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local k base');
    put(env.bank, 'rules/global/init.md', '# Conflict Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local conflict');
    put(env.bank, 'knowledge/k.md', 'k base\nlocal edit\n'); // tracked + unstaged: autostash must stash it

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /bank sync: conflict in rules\/global\/init\.md, aborted/);
    assert.equal(readFileSync(join(env.bank, 'knowledge/k.md'), 'utf8'), 'k base\nlocal edit\n');
    assert.equal(g(env.bank, 'stash', 'list').trim(), '');
    assert.equal(readFileSync(join(env.bank, 'rules/global/init.md'), 'utf8'), '# Conflict Local\n');
    assert.ok(!existsSync(join(env.bank, '.git/rebase-merge')));
    assert.ok(!existsSync(join(env.bank, '.git/rebase-apply')));
    assert.equal(g(env.remote, 'rev-parse', 'main').trim(), peerHead);
  } finally {
    env.cleanup();
  }
});

const basename = p => p.split('/').pop();
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const snapshots = (cwd, ref = 'HEAD') => g(cwd, 'log', ref, '--format=%H', '--grep=^bank: ').split(/\r?\n/).filter(Boolean);
const filesOf = (cwd, sha) => g(cwd, 'show', '--name-only', '--format=', sha).split(/\r?\n/).filter(Boolean).sort();

test('bank sync: whole-bank snapshot', () => {
  const env = mkSyncRepos();
  try {
    put(env.bank, 'work/myproj/mod.md', 'mod base\n');
    put(env.bank, 'work/myproj/del.md', 'del base\n');
    put(env.bank, 'rules/global/r.md', 'r base\n');
    put(env.bank, 'knowledge/k.md', 'k base\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'fixtures');
    g(env.bank, 'push', '-q', 'origin', 'main');
    g(env.peer, 'pull', '-q', 'origin', 'main');

    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'work/myproj/log/x.md', '# Log\n');
    put(env.bank, 'work/myproj/mod.md', 'mod base\nmod edit\n');
    rmSync(join(env.bank, 'work/myproj/del.md'));
    put(env.bank, 'rules/global/r.md', 'r base\nrules unstaged edit\n');
    put(env.bank, 'knowledge/k.md', 'k base\nknowledge staged edit\n');
    g(env.bank, 'add', 'knowledge/k.md');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    const snaps = snapshots(env.bank);
    assert.equal(snaps.length, 1);
    assert.equal(g(env.bank, 'show', '-s', '--format=%s', snaps[0]).trim(), `bank: ${basename(env.bank)} ${localDate()}`);
    assert.deepEqual(filesOf(env.bank, snaps[0]), ['knowledge/k.md', 'rules/global/r.md', 'work/myproj/del.md', 'work/myproj/log/x.md', 'work/myproj/mod.md']);
    assert.equal(g(env.bank, 'status', '--porcelain').trim(), '');
    assert.deepEqual(snapshots(env.remote, 'main'), snaps);
  } finally {
    env.cleanup();
  }
});

test('bank sync: secret work file held back', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    const token = 'ghp_' + 'a'.repeat(36);
    put(env.bank, 'work/myproj/secret.md', `token ${token}\n`);
    put(env.bank, 'work/myproj/clean.md', '# Clean\n');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /bank sync: held back work\/myproj\/secret\.md \(possible secret github token\)/);
    const snaps = snapshots(env.bank);
    assert.equal(snaps.length, 1);
    assert.deepEqual(filesOf(env.bank, snaps[0]), ['work/myproj/clean.md']);
    assert.equal(g(env.bank, 'diff', '--cached', '--name-only').trim(), '');
    assert.ok(!g(env.bank, 'log', '-p', '--format=%s').includes(token));
    assert.ok(existsSync(join(env.bank, 'work/myproj/secret.md')));
    assert.match(g(env.bank, 'status', '--porcelain', '-uall'), /\?\? work\/myproj\/secret\.md/);
  } finally {
    env.cleanup();
  }
});

test('bank sync: dirty bank autostash', () => {
  const env = mkSyncRepos();
  try {
    put(env.bank, 'knowledge/k.md', 'k base\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'add k');
    g(env.bank, 'push', '-q', 'origin', 'main');
    g(env.peer, 'pull', '-q', 'origin', 'main');

    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/init.md', '# Init\nunstaged local edit\n');
    put(env.bank, 'knowledge/k.md', 'k base\nstaged local edit\n');
    g(env.bank, 'add', 'knowledge/k.md');

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(env.bank, 'rules/global/remote.md')));
    assert.equal(readFileSync(join(env.bank, 'rules/global/init.md'), 'utf8'), '# Init\nunstaged local edit\n');
    assert.equal(readFileSync(join(env.bank, 'knowledge/k.md'), 'utf8'), 'k base\nstaged local edit\n');
    assert.equal(g(env.bank, 'status', '--porcelain').trim(), '');
    assert.equal(g(env.bank, 'stash', 'list').trim(), '');
    g(env.peer, 'fetch', '-q', 'origin', 'main');
    assert.equal(g(env.peer, 'rev-parse', 'origin/main').trim(), g(env.bank, 'rev-parse', 'HEAD').trim());
  } finally {
    env.cleanup();
  }
});

test('bank sync: autostash conflict', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/init.md', '# Init peer edit\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'peer edit');
    g(env.peer, 'push', '-q', 'origin', 'main');
    const remoteHead = g(env.peer, 'rev-parse', 'HEAD').trim();

    put(env.bank, 'rules/global/init.md', '# Init local edit ghp_' + 'a'.repeat(36) + '\n'); // secret: held back, stays dirty, autostash conflicts

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /init\.md/);
    const sha = r.stderr.match(/\b[0-9a-f]{40}\b/)?.[0];
    assert.ok(sha, r.stderr);
    assert.match(r.stderr, /rebased locally, not pushed/);
    assert.ok(r.stderr.includes(`git stash apply ${sha}; do not drop it`), r.stderr);
    assert.ok(g(env.bank, 'stash', 'list', '--format=%H').split(/\r?\n/).includes(sha));
    assert.equal(g(env.remote, 'rev-parse', 'main').trim(), remoteHead);
  } finally {
    env.cleanup();
  }
});

test('bank sync: unresolved conflict blocks snapshot', () => {
  const env = mkSyncRepos();
  try {
    put(env.bank, 'work/myproj/n.md', 'base\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'add n');
    put(env.bank, 'work/myproj/n.md', 'stashed\n');
    g(env.bank, 'stash', 'push', '-q', '-m', 'conflict-repro');
    put(env.bank, 'work/myproj/n.md', 'committed\n');
    g(env.bank, 'commit', '-q', '-am', 'edit n');
    assert.throws(() => g(env.bank, 'stash', 'apply', '-q'), /./); // autostash-style leftover: unmerged, no MERGE_HEAD
    assert.match(g(env.bank, 'status', '--porcelain'), /^UU work\/myproj\/n\.md/m);
    const head = g(env.bank, 'rev-parse', 'HEAD').trim();

    const r = run(env.bank, env.bank, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /bank sync: unresolved conflict in .*work\/myproj\/n\.md.*skipped \(resolve by hand\)/);
    assert.equal(g(env.bank, 'rev-parse', 'HEAD').trim(), head);
    assert.ok(!g(env.bank, 'log', '-p', '--all', '--format=%s').includes('<<<<<<<'));
  } finally {
    env.cleanup();
  }
});

test('bank sync: no remote', () => {
  const repo = mkrepo('noremote');
  try {
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: no remote, push skipped');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('bank sync: no remote still snapshots', () => {
  const repo = mkrepo('noremote-work');
  try {
    g(repo, 'config', 'user.name', 't'); g(repo, 'config', 'user.email', 't@t');
    put(repo, 'work/note.md', '# Note\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: no remote, push skipped');
    assert.match(g(repo, 'log', '-1', '--format=%s').trim(), /^bank: noremote-work \d{4}-\d\d-\d\d$/);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'work/').trim(), 'work/note.md');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

const bareSync = (name) => { const repo = mkrepo(name); g(repo, 'config', 'user.name', 't'); g(repo, 'config', 'user.email', 't@t'); return repo; };

test('bank sync: commits a dirty knowledge/ file', () => {
  const repo = bareSync('kn');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/k.md');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: --msg file is the commit message', () => {
  const repo = bareSync('msg');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const mf = join(tmp(), 'm.txt'); writeFileSync(mf, 'curate: custom msg\n\nbody line\n');
    const r = run(repo, repo, 'sync', '--msg', mf);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(g(repo, 'log', '-1', '--format=%B').trim(), 'curate: custom msg\n\nbody line');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: unreadable or missing --msg file exits 1, no commit', () => {
  const repo = bareSync('msgbad');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const n = g(repo, 'rev-list', '--count', 'HEAD').trim();
    for (const args of [['--msg', join(tmp(), 'nope.txt')], ['--msg']]) {
      const r = run(repo, repo, 'sync', ...args);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /bank sync: cannot read --msg file/);
    }
    assert.equal(g(repo, 'rev-list', '--count', 'HEAD').trim(), n);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: clean tree makes no commit', () => {
  const repo = bareSync('clean');
  try {
    const head = g(repo, 'rev-parse', 'HEAD').trim();
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(g(repo, 'rev-parse', 'HEAD').trim(), head);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: secret file anywhere stays unstaged and named; non-ASCII path ok', () => {
  const repo = bareSync('sec');
  try {
    const token = 'ghp_' + 'a'.repeat(36);
    put(repo, 'knowledge/s.md', `token ${token}\n`);
    put(repo, 'knowledge/caf\u00e9 \u00fc.md', '# ok\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /bank sync: held back knowledge\/s\.md \(possible secret github token\)/);
    assert.equal(g(repo, 'diff', '--cached', '--name-only').trim(), '');
    assert.match(g(repo, 'status', '--porcelain', '-uall'), /\?\? knowledge\/s\.md/);
    assert.ok(!g(repo, 'log', '-p', '--format=%s').includes(token));
    assert.ok(g(repo, 'ls-tree', '-r', '--name-only', '-z', 'HEAD').includes('caf'));
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: only a secret file dirty makes no commit', () => {
  const repo = bareSync('seconly');
  try {
    const head = g(repo, 'rev-parse', 'HEAD').trim();
    put(repo, 'knowledge/s.md', `token ghp_${'a'.repeat(36)}\n`);
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(g(repo, 'rev-parse', 'HEAD').trim(), head);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: unreachable remote exits 0 with one stderr line, local commit kept', () => {
  const repo = bareSync('offline');
  try {
    g(repo, 'remote', 'add', 'origin', join(tmp(), 'does-not-exist.git'));
    put(repo, 'knowledge/k.md', '# K\n');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
    assert.match(r.stderr, /^bank sync: /);
    assert.match(g(repo, 'log', '-1', '--format=%s').trim(), /^bank: offline /);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: staged-then-deleted file (AD) commits fine', () => {
  const repo = bareSync('ad');
  try {
    put(repo, 'knowledge/gone.md', '# G\n');
    put(repo, 'knowledge/keep.md', '# K\n');
    g(repo, 'add', 'knowledge/gone.md');
    rmSync(join(repo, 'knowledge/gone.md'));
    assert.match(g(repo, 'status', '--porcelain'), /^AD knowledge\/gone\.md/m);
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(g(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'knowledge/').trim(), 'knowledge/keep.md');
    assert.equal(g(repo, 'status', '--porcelain').trim(), '');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: index.lock exits 0 with a stderr line', () => {
  const repo = bareSync('lock');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    writeFileSync(join(repo, '.git/index.lock'), '');
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /^bank sync: /m);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: merge in progress exits 0 and skips', () => {
  const repo = bareSync('merging');
  try {
    writeFileSync(join(repo, '.git/MERGE_HEAD'), g(repo, 'rev-parse', 'HEAD'));
    put(repo, 'knowledge/k.md', '# K\n');
    const head = g(repo, 'rev-parse', 'HEAD').trim();
    const r = run(repo, repo, 'sync');
    assert.equal(r.status, 0);
    assert.match(r.stderr, /merge in progress, skipped/);
    assert.equal(g(repo, 'rev-parse', 'HEAD').trim(), head);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync: --dry flag', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');

    put(env.bank, 'rules/global/local.md', '# Local\n');
    g(env.bank, 'add', '.');
    g(env.bank, 'commit', '-q', '-m', 'local commit');

    const dry = run(env.bank, env.bank, 'sync', '--dry');
    assert.equal(dry.status, 0);
    assert.equal(dry.stdout.trim(), 'bank sync: would pull 1, push 1');
    assert.ok(!existsSync(join(env.bank, 'rules/global/remote.md')));

    const sync = run(env.bank, env.bank, 'sync');
    assert.equal(sync.status, 0);
    assert.equal(sync.stdout.trim(), 'bank sync: pulled 1, pushed 1');
    assert.ok(existsSync(join(env.bank, 'rules/global/remote.md')));
  } finally {
    env.cleanup();
  }
});

test('bank sync: --dry makes no snapshot', () => {
  const env = mkSyncRepos();
  try {
    put(env.peer, 'rules/global/remote.md', '# Remote\n');
    g(env.peer, 'add', '.');
    g(env.peer, 'commit', '-q', '-m', 'remote commit');
    g(env.peer, 'push', '-q', 'origin', 'main');
    put(env.bank, 'work/myproj/log/x.md', '# Log\n');
    const head = g(env.bank, 'rev-parse', 'HEAD').trim();

    const r = run(env.bank, env.bank, 'sync', '--dry');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), 'bank sync: would pull 1, push 0');
    assert.equal(g(env.bank, 'rev-parse', 'HEAD').trim(), head);
    assert.match(g(env.bank, 'status', '--porcelain', '-uall'), /\?\? work\/myproj\/log\/x\.md/);
  } finally {
    env.cleanup();
  }
});

test('bank sync: not a git repo or detached HEAD', () => {
  const plainDir = tmp();
  try {
    const r1 = run(plainDir, plainDir, 'sync');
    assert.equal(r1.status, 1);
    assert.equal(r1.stderr.trim(), 'bank sync: not a git repository');

    const repo = mkrepo('detached');
    try {
      g(repo, 'checkout', '-q', '--detach', 'HEAD');
      const r2 = run(repo, repo, 'sync');
      assert.equal(r2.status, 1);
      assert.equal(r2.stderr.trim(), 'bank sync: detached HEAD');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  } finally {
    rmSync(plainDir, { recursive: true, force: true });
  }
});

test('curate prep: closed log within tolerance skips wait, edited >5s falls back to 45m wait', () => {
  const bank = tmp(), repo = mkrepo('p_closed');
  g(bank, 'init', '-q');
  g(bank, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'i');

  const nowSec = Math.floor(Date.now() / 1000);
  const freshLogSec = nowSec - 60; // 1m ago (<45m threshold)
  const isoWithin = new Date((freshLogSec - 2) * 1000).toISOString(); // closed 2s before mtime (within 5s tolerance)
  const isoOld = new Date((freshLogSec - 10) * 1000).toISOString(); // closed 10s before mtime (>5s tolerance)

  // (a) fresh log with closed set and mtime within tolerance (mtime <= closed + 5s)
  const logA = 'work/p_closed/log/2026-01-01-0001.md';
  put(bank, logA, `---\nclosed: ${isoWithin}\n---\n# Log A\n`);
  utimesSync(join(bank, logA), freshLogSec, freshLogSec);

  // (b) fresh log edited >5s after closed (mtime > closed + 5s)
  const logB = 'work/p_closed/log/2026-01-01-0002.md';
  put(bank, logB, `---\nclosed: ${isoOld}\n---\n# Log B\n`);
  utimesSync(join(bank, logB), freshLogSec, freshLogSec);

  const r = run(bank, repo, 'curate', 'prep', '--dry');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /read 2026-01-01-0001\.md/);
  assert.doesNotMatch(r.stdout, /read 2026-01-01-0002\.md/);
  assert.match(r.stdout, /1 skipped \(1 fresh\)/);
});

test('curate prep: stub with closed skips transcript wait', () => {
  const bank = tmp(), repo = mkrepo('p_stub_closed');
  g(bank, 'init', '-q');
  g(bank, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'i');

  const nowSec = Math.floor(Date.now() / 1000);
  const oldSec = nowSec - 2 * 3600; // 2h ago
  const liveSec = nowSec - 10 * 60; // 10m ago (<1h TRANSCRIPT_FRESH)

  // Live transcript file
  const trLive = join(tmp(), 'live.jsonl');
  writeFileSync(trLive, '{"type":"user","message":{"content":"hi"}}\n');
  utimesSync(trLive, liveSec, liveSec);

  // Stub with closed within tolerance
  const isoClosed = new Date(liveSec * 1000).toISOString();
  const stubClosed = 'work/p_stub_closed/log/2026-01-01-0100-stub-cls1234.md';
  put(bank, stubClosed, `---\nclosed: ${isoClosed}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: cls1234\ntranscript: ${trLive}\ncwd: ${repo}\nbranch: main\nuser turns: 1\ntool uses: 0\nuser:\n- L1: hi\nCurator: read only the signals, not the transcript, /curate marks this stub curated.\n`);
  utimesSync(join(bank, stubClosed), liveSec, liveSec);

  const r = run(bank, repo, 'curate', 'prep', '--dry');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /nothing to read, 1 skipped \(1 noise\)/);
  assert.doesNotMatch(r.stdout, /live-transcript/);
});

test('log-stub: SessionEnd sets closed on session log, PreCompact does not', () => {
  const bank = tmp(), repo = mkrepo('p_end'), dir = join(bank, 'work/p_end/log'), elsewhere = tmp();
  const tr = join(tmp(), 't_end.jsonl');
  const say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const logFile = `${dir}/2026-01-01-0000-log.md`;
  const use = (name, input, id = 'u') => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
  writeFileSync(tr, say + use('Write', { file_path: logFile, content: 'Done: work' }) + '\n');
  put(bank, 'work/p_end/log/2026-01-01-0000-log.md', 'Done: work\n');

  const stub = h => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify(h), encoding: 'utf8' });

  // PreCompact: does not set closed
  const hPre = { session_id: 'aaaa1111-2222', transcript_path: tr, cwd: repo, hook_event_name: 'PreCompact' };
  assert.equal(stub(hPre).status, 0);
  assert.doesNotMatch(readFileSync(logFile, 'utf8'), /^closed:/m);

  // SessionEnd: sets closed on the log
  const hEnd = { session_id: 'aaaa1111-2222', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  assert.equal(stub(hEnd).status, 0);
  const contentAfter = readFileSync(logFile, 'utf8');
  assert.match(contentAfter, /^---\nclosed: \d{4}-\d\d-\d\dT/);
  assert.match(contentAfter, /Done: work/);

  // SessionEnd with no log: sets closed on the stub it writes
  const trNoLog = join(tmp(), 't_nolog.jsonl');
  writeFileSync(trNoLog, say);
  const hNoLog = { session_id: 'bbbb2222-3333', transcript_path: trNoLog, cwd: repo, hook_event_name: 'SessionEnd' };
  assert.equal(stub(hNoLog).status, 0);
  const stubFile = join(dir, readdirSync(dir).find(f => f.includes('bbbb2222')));
  assert.match(readFileSync(stubFile, 'utf8'), /^---\nclosed: \d{4}-\d\d-\d\dT/);
});

test('log-stub SessionEnd closes only logs this session wrote via Write/Edit', () => {
  const bank = tmp(), repo = mkrepo('p_own'), dir = join(bank, 'work/p_own/log'), elsewhere = tmp();
  const say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const use = (name, input, id = 'u') => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const end = (sid, lines) => {
    const tr = join(tmp(), 't.jsonl'); writeFileSync(tr, say + lines.join('\n') + '\n');
    const r = spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify({ session_id: sid, transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' }), encoding: 'utf8' });
    assert.equal(r.status, 0);
  };
  const f = n => join(dir, n), closed = n => /^closed:/m.test(readFileSync(f(n), 'utf8'));
  for (const n of ['a.md', 'b.md', 'other.md', 'bash.md']) put(bank, `work/p_own/log/2026-01-01-0000-${n}`, '# heading of a log\nDone: x\n');
  // two Write-logged logs both closed; a parallel session's log is untouched; a deleted path does not crash
  end('aaaa0001-1', [use('Write', { file_path: f('2026-01-01-0000-a.md') }, 'w1'), use('Edit', { file_path: f('2026-01-01-0000-b.md') }, 'w2'), use('Write', { file_path: f('2026-01-01-0000-gone.md') }, 'w3')]);
  assert.ok(closed('2026-01-01-0000-a.md')); assert.ok(closed('2026-01-01-0000-b.md')); assert.ok(!closed('2026-01-01-0000-other.md'));
  // written only via Bash: not closed
  end('aaaa0002-2', [use('Bash', { command: `cat > ${f('2026-01-01-0000-bash.md')} <<'EOF'` })]);
  assert.ok(!closed('2026-01-01-0000-bash.md'));
  // matched only by heading text in a Write content: stub suppressed, log not closed
  end('aaaa0003-3', [use('Write', { file_path: '/tmp/elsewhere.md', content: '# heading of a log\nDone: x\n' })]);
  assert.ok(!closed('2026-01-01-0000-other.md'));
  assert.equal(readdirSync(dir).filter(n => /-stub-/.test(n)).length, 0);
});

test('log-close: CLI sets marker idempotently without duplicate key', () => {
  const bank = tmp();
  const file = join(bank, 'log.md');
  put(bank, 'log.md', '# Head\nDone: test\n');

  // First call adds closed
  const r1 = run(bank, bank, 'log-close', file);
  assert.equal(r1.status, 0);
  const c1 = readFileSync(file, 'utf8');
  assert.match(c1, /^---\nclosed: \d{4}-\d\d-\d\dT/);
  assert.match(c1, /# Head\nDone: test/);

  // Second call updates closed, does not duplicate key or frontmatter
  const r2 = run(bank, bank, 'log-close', file);
  assert.equal(r2.status, 0);
  const c2 = readFileSync(file, 'utf8');
  const closedMatches = c2.match(/^closed:/gm);
  assert.equal(closedMatches.length, 1);
  const sepMatches = c2.match(/^---/gm);
  assert.equal(sepMatches.length, 2);

  // Missing file prints stderr, exits 0
  const r3 = run(bank, bank, 'log-close', join(bank, 'nonexistent.md'));
  assert.equal(r3.status, 0);
  assert.match(r3.stderr, /bank: log-close: file not found/);
});

test('check: stale refs in knowledge warn, exit stays 0', () => {
  const bank = tmp(), repo = mkrepo('proj'), other = mkrepo('other');
  put(repo, 'src/real.ts', 'x\n');
  const body = (s, extra) => `---\nsource: ${s}\ncreated: 2026-01-01\nsummary: x\n---\n${extra}\n`;
  put(bank, 'knowledge/proj/a.md', body('src/real.ts src/src-missing.ts /Users/nonexistent-src/s.md 0bdfebc:docs/pinned-missing.md', [
    'line ref src/real.ts:7,30 and bin/x.mjs:76-86,517-518',
    'gone /Users/nonexistent-zz/file.txt and ~/nonexistent-zz/f.md.',
    `ok ${repo}/src/real.ts and src/real.ts and src/missing.ts`,
    'url https://example.com/a.js:3 host 127.0.0.1:20128 at 12:30 <file>:12',
    'commit deadbee0000',
    '${BANK_FRAMEWORK:-~/x}/bin/bank.mjs /api/health /tmp/zz/a.md ./serve.mjs src/body-missing.ts',
    '```', 'fenced src/q.ts:9', '```'].join('\n')));
  put(bank, 'knowledge/third/b.md', body('src/a.ts', 'src/missing.ts commit deadbee0000'));
  const r = run(bank, repo, 'check');
  assert.equal(r.status, 0);
  for (const re of [/a\.md:6: src\/real\.ts:7,30 \(line ref/, /a\.md:6: bin\/x\.mjs:76-86,517-518 \(line ref/, /\/Users\/nonexistent-src\/s\.md \(missing path/, /deadbee0000 \(unknown commit/, /a\.md:2: src\/src-missing\.ts \(missing path/]) assert.match(r.stdout, re);
  for (const re of [/nonexistent-zz/, /pinned-missing/, /example\.com/, /20128/, /12:30/, /<file>/, /q\.ts/, /\/bin\/bank\.mjs \(missing/, /api\/health/, /tmp\/zz/, /serve\.mjs/, /body-missing/, /real\.ts \(missing/, /b\.md.*(missing path|unknown commit)/]) assert.doesNotMatch(r.stdout, re);
  assert.equal(run(bank, other, 'check').stdout.includes('src/missing.ts (missing'), false);
});

// recent: episodic timeline (read-only)
const gb = (bank, ...a) => g(bank, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a);
const ago = d => new Date(Date.now() - d * 864e5).toISOString();
const mkbank = () => { const b = tmp(); g(b, 'init', '-q'); return b; };
const rt = (bank, repo) => ({ bank, repo, rec: (...a) => run(bank, repo, 'recent', ...a) });

test('recent: window, closed vs mtime, stubs, current project first, read-only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  put(bank, 'work/cur/log/2026-01-01-0900-in-window.md', `---\nclosed: ${ago(0.5)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-20-0900-old-closed.md', `---\nclosed: ${ago(10)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0900-mtime-log.md', 'x\n');
  put(bank, 'work/cur/log/2026-10-21-0905-stub-abcd1234.md', 'pointer\n');
  put(bank, 'work/aaa/log/2026-10-21-0900-other-proj.md', 'x\n');
  gb(bank, 'add', '-A'); const before = g(bank, 'status', '--porcelain');
  const r = run(bank, repo, 'recent');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^ {2}\d\d-\d\d \d\d:\d\d in-window {2}\[uncurated\]/m);
  assert.doesNotMatch(r.stdout, /old-closed/);
  assert.match(r.stdout, /^ {2}~\d\d-\d\d \d\d:\d\d mtime-log/m);
  assert.match(r.stdout, /stubs \(pointer\): 1, newest .*stub-abcd1234/);
  assert.ok(r.stdout.indexOf('cur:') < r.stdout.indexOf('aaa:'));
  assert.match(r.stdout, /repo commits \(cur, last 2d\):\n {2}\w+ i/);
  assert.equal(g(bank, 'status', '--porcelain'), before); assert.throws(() => g(bank, 'log', '--oneline'));
  assert.equal(run(bank, repo, 'recent', '--days', '30').stdout.includes('old-closed'), true);
});

test('recent: snapshot-committed log shows sha and curate outcome; read-only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  const rel = 'work/cur/log/2026-10-21-0900-snap-me.md';
  put(bank, rel, `---\nclosed: ${ago(0.3)}\n---\nx\n`); put(bank, 'work/cur/log/2026-10-21-0901-stub-ffff0000.md', 's\n');
  gb(bank, 'add', '-A'); gb(bank, 'commit', '-q', '-m', 'logs: snapshot');
  const sha = g(bank, 'rev-parse', '--short', 'HEAD').trim();
  unlinkSync(join(bank, rel)); unlinkSync(join(bank, 'work/cur/log/2026-10-21-0901-stub-ffff0000.md'));
  gb(bank, 'commit', '-q', '-am', 'curate: x', '-m', '2026-10-21-0900-snap-me.md -> knowledge:foo\nother line');
  const log0 = g(bank, 'log', '--oneline');
  const r = run(bank, repo, 'recent');
  assert.match(r.stdout, new RegExp(`snap-me {2}\\[snapshot ${sha}\\] {2}git -C .* show ${sha}:${rel}`));
  assert.match(r.stdout, /curated: knowledge:foo/);
  assert.match(r.stdout, /stubs \(pointer\): 1, newest git -C .*stub-ffff0000/);
  assert.equal(g(bank, 'log', '--oneline'), log0); assert.equal(g(bank, 'status', '--porcelain'), '');
  const c = run(bank, repo, 'context', 'rules').stdout;
  assert.match(c, /^recent \(2d\): cur: snap-me; \+1 stubs \(bank recent\)$/m);
});

test('recent: context line format, stubs only counted, omitted when empty, bad --days', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  assert.doesNotMatch(run(bank, repo, 'context', 'rules').stdout, /^recent \(/m);
  put(bank, 'work/cur/log/2026-10-21-0900-alpha.md', 'x\n'); put(bank, 'work/cur/log/2026-10-21-1000-beta.md', 'x\n');
  put(bank, 'work/zzz/log/2026-10-21-1000-gamma.md', 'x\n'); put(bank, 'work/zzz/log/2026-10-21-1001-stub-aaaa1111.md', 'x\n');
  const c = run(bank, repo, 'context', 'rules').stdout;
  assert.match(c, /^recent \(2d\): cur: (alpha, beta|beta, alpha); zzz: gamma; \+1 stubs \(bank recent\)$/m);
  assert.doesNotMatch(c, /stub-aaaa1111/);
  for (let i = 0; i < 40; i++) put(bank, `work/cur/log/2026-10-21-1100-${'long'.repeat(8)}${i}.md`, 'x\n');
  const l = run(bank, repo, 'context', 'rules').stdout.match(/^recent \(2d\): .*$/m)[0];
  assert.ok(l.length < 420); assert.match(l, /zzz: gamma/); assert.match(l, /, \+\d+; /);
  for (const x of l.match(/(long)+\d*/g) || []) assert.match(x, /^(long){8}\d\d?$/);
  for (const bad of ['0', '-1', 'x', '1.5']) assert.equal(run(bank, repo, 'recent', '--days', bad).status, 2, bad);
  assert.equal(run(bank, repo, 'recent', '--days').status, 2);
});

test('recent: log in snapshot and on disk shows once (disk entry)', () => {
  const bank = mkbank(), repo = mkrepo('cur'), rel = 'work/cur/log/2026-10-21-0900-dup-me.md';
  put(bank, rel, 'x\n'); gb(bank, 'add', '-A'); gb(bank, 'commit', '-q', '-m', 'logs: snapshot');
  const o = run(bank, repo, 'recent').stdout;
  assert.equal(o.split('\n').filter(l => l.includes('dup-me ')).length, 1); assert.match(o, /dup-me {2}\[uncurated\]/);
});

test('recent: snapshot closed: outside window is absent from line and deep; line and recent agree', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  put(bank, 'work/cur/log/2026-10-20-0900-old-snap.md', `---\nclosed: ${ago(10)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0900-new-snap.md', `---\nclosed: ${ago(0.3)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0901-stub-eeee0000.md', 's\n');
  gb(bank, 'add', '-A'); gb(bank, 'commit', '-q', '-m', 'logs: snapshot');
  for (const f of readdirSync(join(bank, 'work/cur/log'))) unlinkSync(join(bank, 'work/cur/log', f));
  gb(bank, 'commit', '-q', '-am', 'curate: x');
  const c = run(bank, repo, 'context', 'rules').stdout.match(/^recent \(2d\): .*$/m)[0], r = run(bank, repo, 'recent').stdout;
  assert.doesNotMatch(c, /old-snap/); assert.doesNotMatch(r, /old-snap/);
  assert.match(c, /new-snap/); assert.match(r, /new-snap/);
  assert.equal((c.match(/new-snap/g) || []).length, 1); assert.equal(r.split('\n').filter(l => l.includes('new-snap ')).length, 1);
});

test('recent: line caps with +N more across projects', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  for (let p = 0; p < 12; p++) for (let i = 0; i < 3; i++) put(bank, `work/p${String(p).padStart(2, '0')}/log/2026-10-21-1100-${'slug'.repeat(6)}${i}.md`, 'x\n');
  const l = run(bank, repo, 'context', 'rules').stdout.match(/^recent \(2d\): .*$/m)[0];
  assert.ok(l.length < 420); assert.match(l, /; \+\d+ more \(bank recent\)$/);
});

test('recent: outcome regex accepts plain, dash-prefixed and arrow forms', async () => {
  const { OUTCOME_RE } = await import('./bank.mjs');
  for (const l of ['a.md -> x', '- a.md -> x', 'a.md → x']) assert.equal(l.match(OUTCOME_RE)?.[2], 'x', l);
  assert.equal('a.md x'.match(OUTCOME_RE), null);
});

// --- log/stub quality (K1-K7)
const jl = (...o) => o.map(x => JSON.stringify(x)).join('\n') + '\n';
const uMsg = (text, extra = {}) => ({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: typeof text === 'string' ? [{ type: 'text', text }] : text }, ...extra });
const tUse = (name, input, id) => ({ type: 'assistant', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
const tRes = (id, text) => ({ type: 'user', timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: text }] } });
const stubIn = (bank, cwd, h) => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), input: JSON.stringify({ cwd, ...h }), encoding: 'utf8' });

test('K1 stub: user turns, user text with L pointers, denied, bank writes, redaction, empty sections omitted', () => {
  const bank = tmp(), repo = mkrepo('k1'), dir = join(bank, 'work/k1/log'), tr = join(tmp(), 't.jsonl');
  const deny = 'Permission for this action was denied by the Claude Code auto mode classifier.';
  writeFileSync(tr, jl(
    uMsg('first prompt ' + 'x'.repeat(200)),
    uMsg('<system-reminder>skip me</system-reminder>'),
    uMsg([{ type: 'tool_result', tool_use_id: 'zz', content: 'not user text' }]),
    tUse('Bash', { command: 'rm -rf /important' }, 'd1'), tRes('d1', deny),
    uMsg('[Request interrupted by user]'),
    uMsg('redirect with token=abcdefghijklmnop1234 inside'),
    uMsg('later talk 1'), uMsg('later talk 2'),
    tUse('Write', { file_path: join(bank, 'knowledge/k1/n.md'), content: 'x' }, 'w1'),
    tUse('Bash', { command: `cat >> ${bank}/rules/k1/r.md <<'EOF'` }, 'b1'),
    tUse('Bash', { command: `B=${bank}; echo hi > $B/work/k1/handoff/h.md` }, 'b2'),
    tUse('Bash', { command: 'bank.mjs backlog add "Fix the thing" --prio 1; node x/bin/bank.mjs backlog done fix-it' }, 'b3'),
    tUse('Bash', { command: 'cat > /tmp/not-bank.md' }, 'b4'),
  ));
  stubIn(bank, repo, { session_id: 'k1k1k1k1-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const f = readdirSync(dir).find(n => /-stub-k1k1k1k1\.md$/.test(n)), t = readFileSync(join(dir, f), 'utf8');
  assert.match(t, /branch: .*\nuser turns: 4\ntool uses: 6\nuser:\n- L1: first prompt x+…\n- L7 after interrupt: redirect with \[redacted\] inside\n- L8 after interrupt: later talk 1\n- L9 mid: later talk 2\ndenied:\n- Bash: rm -rf \/important\nbank writes:\n- knowledge\/k1\/n\.md\n- rules\/k1\/r\.md\n- work\/k1\/handoff\/h\.md\n- backlog add Fix the thing\n- backlog done fix-it\n/);
  assert.doesNotMatch(t, /skip me|not-bank|abcdefghijklmnop1234/);
  assert.match(t, /Curator: triage from user\/assistant\/denied\/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log\./);
  assert.ok(t.split('\n').find(l => l.startsWith('- L1:')).length <= 170);
  // sections without content are omitted
  const tr2 = join(tmp(), 't2.jsonl'); writeFileSync(tr2, jl(uMsg('only prompt')));
  stubIn(bank, repo, { session_id: 'k1k1k1k2-2', transcript_path: tr2, hook_event_name: 'SessionEnd' });
  const t2 = readFileSync(join(dir, readdirSync(dir).find(n => /-stub-k1k1k1k2\.md$/.test(n))), 'utf8');
  assert.match(t2, /user turns: 1\ntool uses: 0\nuser:\n- L1: only prompt\n/); assert.doesNotMatch(t2, /denied:|bank writes:/);
});

test('K1 stub: opencode export gives user text and bank writes in the same shape', () => {
  const bank = tmp(), repo = mkrepo('k1oc'), dir = join(bank, 'work/k1oc/log'), bin = tmp();
  const json = { messages: [{ type: 'user', text: 'oc first', time: { created: 1 } }, { type: 'assistant', content: [{ type: 'tool', id: 'c1', name: 'shell', time: { created: 2, completed: 3 }, state: { input: { command: `echo x > ${bank}/knowledge/k1oc/a.md` }, status: 'completed' } }] }] };
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(json)}\nEOF\n`, { mode: 0o755 });
  spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, PATH: `${bin}:${process.env.PATH}` }, cwd: tmp(), input: JSON.stringify({ session_id: 'ses_123456789012ocococ12', cwd: repo, hook_event_name: 'opencode' }), encoding: 'utf8' });
  const t = readFileSync(join(dir, readdirSync(dir).find(n => /-stub-ocococ12\.md$/.test(n))), 'utf8');
  assert.match(t, /user turns: 1\ntool uses: 1\nuser:\n- L1: oc first\nbank writes:\n- knowledge\/k1oc\/a\.md\n/);
});

test('K2 stub: existing signal lines unchanged next to the new sections', () => {
  const bank = tmp(), repo = mkrepo('k2'), dir = join(bank, 'work/k2/log'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('go'), ...[1, 2, 3].map(i => uMsg('[Request interrupted by user]'))));
  stubIn(bank, repo, { session_id: 'k2k2k2k2-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  assert.match(t, /user:\n- L1: go\n\nsignals:\n- classifier outage: 0\n- denials: 0\n- tool errors: 0\n- interrupts: 3\n- longest tool wait: 0s\n/);
});

test('K3 prep: late log after stub closed re-scans; log found covers the session, no log refreshes the stub', () => {
  const bank = tmp(), repo = mkrepo('k3'), dir = join(bank, 'work/k3/log'), tr = join(tmp(), 't.jsonl');
  g(bank, 'init', '-q');
  writeFileSync(tr, jl(uMsg('hello there')));
  stubIn(bank, repo, { session_id: 'k3k3k3k3-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const sf = join(dir, readdirSync(dir)[0]);
  assert.match(readFileSync(sf, 'utf8'), /session left no log/);
  const old = new Date(Date.now() - 3 * 3600e3);
  utimesSync(sf, old, old); utimesSync(tr, old, old);
  // stub closed stamp must be older than the late transcript write
  writeFileSync(sf, readFileSync(sf, 'utf8').replace(/closed: .*/, `closed: ${new Date(Date.now() - 2 * 3600e3).toISOString()}`)); utimesSync(sf, old, old);
  // late: resumed session writes uncurated log + more turns, transcript mtime now > closed
  const logf = join(dir, '2026-01-01-0900-late.md'); put(bank, 'work/k3/log/2026-01-01-0900-late.md', '# late\nDone: x\n'); utimesSync(logf, old, old);
  writeFileSync(tr, jl(uMsg('hello there'), tUse('Write', { file_path: logf, content: 'x' }, 'w1')));
  const mt = new Date(Date.now() - 3600e3 * 1.5); utimesSync(tr, mt, mt);
  const r = run(bank, repo, 'curate', 'prep');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /drop|stub-k3k3k3k3/);
  assert.equal(readdirSync(dir).some(n => /stub-k3k3k3k3/.test(n)), false, 'stub removed: log covers the session');
  assert.match(r.stdout, /read 2026-01-01-0900-late\.md/);
});

test('K4 stub: none when cwd is under os.tmpdir() (symlink-resolved) and the bank is not temp', () => {
  const root = realpathSync(mkdtempSync(join(homedir(), '.k4-root-'))), bank = mkdtempSync(join(root, 'bank-')); // never under tmpdir, wherever the checkout lives
  try {
    g(root, 'init', '-q');
    const repo = mkrepo('k4'), tr = join(tmp(), 't.jsonl'); writeFileSync(tr, jl(uMsg('hi')));
    stubIn(bank, repo, { session_id: 'k4k4k4k4-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
    assert.equal(existsSync(join(bank, 'work')), false);
    // same session from a non-temp cwd writes a stub
    spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: root, input: JSON.stringify({ session_id: 'k4k4k4k5-2', transcript_path: tr, cwd: root, hook_event_name: 'SessionEnd' }), encoding: 'utf8' });
    assert.equal(readdirSync(join(bank, 'work')).length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('K5 SessionEnd stamps session+cwd on Bash-written logs; findRepoRoot uses log cwd and relative overview source', () => {
  const bank = tmp(), repo = mkrepo('k5'), dir = join(bank, 'work/k5/log'), tr = join(tmp(), 't.jsonl');
  const lw = join(dir, '2026-01-01-0900-w.md'), lb = join(dir, '2026-01-01-0901-b.md');
  put(bank, 'work/k5/log/2026-01-01-0900-w.md', '# w\nDone: x\n'); put(bank, 'work/k5/log/2026-01-01-0901-b.md', '# b\nDone: y\n');
  writeFileSync(tr, jl(uMsg('go'), tUse('Write', { file_path: lw, content: 'x' }, 'w1'), tUse('Bash', { command: `B=${bank}/work/k5; cat > $B/log/2026-01-01-0901-b.md <<'EOF'` }, 'b1')));
  stubIn(bank, repo, { session_id: 'k5k5k5k5-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  for (const f of [lw, lb]) assert.match(readFileSync(f, 'utf8'), new RegExp(`session: k5k5k5k5-2\\ncwd: ${repo}\\n`));
  assert.match(readFileSync(lw, 'utf8'), /closed: /); assert.doesNotMatch(readFileSync(lb, 'utf8'), /closed: /);
  // prep: no stub, log cwd: -> repo root used for the repo-existence check (log with cwd of a live repo is kept: "read")
  const home = tmp(); mkdirSync(join(home, 'workspace/ds/batch-x'), { recursive: true });
  g(join(home, 'workspace/ds/batch-x'), 'init', '-q');
  put(bank, 'knowledge/ov/overview.md', '---\nsource: ds/batch-x/README.md\ncreated: 2026-01-01\nsummary: x\n---\nb\n');
  put(bank, 'work/ov/log/2026-01-01-0000-a.md', '# a\n');
  // --all: relative overview source resolved under $HOME/workspace; k5 found through the cwd: stamped in its logs (no stub)
  const o = spawnSync('node', [SCRIPT, 'curate', 'prep', '--all', '--dry'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: repo, encoding: 'utf8' });
  assert.equal(o.status, 0);
  assert.match(o.stdout, new RegExp(`project ov ${realpathSync(join(home, 'workspace/ds/batch-x'))}\\n`));
  assert.match(o.stdout, new RegExp(`project k5 ${repo}\\n`));
});

test('K6 prep: stub lines show user/denied/bank writes; noise stub skipped, richer no-log stub listed', () => {
  const bank = tmp(); g(bank, 'init', '-q');
  const mk = (n, extra) => put(bank, `work/k6/log/2026-01-01-0${n}00-stub-k6k6k6k${n}.md`, `---\nclosed: ${new Date(Date.now() + 60000).toISOString()}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: k6k6k6k${n}-x\ntranscript: ?\ncwd: /nonexistent-zz\nbranch: main\n${extra}\nCurator: x\n`);
  mk(1, 'user turns: 1\ntool uses: 0\nuser:\n- L1: hi\n');
  mk(2, 'user turns: 4\nuser:\n- L1: do it\n- L9 after interrupt: no do that\ndenied:\n- Bash: rm x\nbank writes:\n- backlog add foo\n');
  mk(3, 'user turns: 1\nuser:\n- L1: hi\nbank writes:\n- knowledge/k6/a.md\n');
  const r = run(bank, tmp(), 'curate', 'prep', '--project', 'k6', '--dry');
  assert.doesNotMatch(r.stdout, /k6k6k6k1/);
  assert.match(r.stdout, /1 noise/);
  assert.match(r.stdout, /stub 2026-01-01-0200-stub-k6k6k6k2\.md: no log\n  user: L1: do it\n  user: L9 after interrupt: no do that\n  denied: Bash: rm x\n  bank writes: backlog add foo\n/);
  assert.match(r.stdout, /stub 2026-01-01-0300-stub-k6k6k6k3\.md: no log\n  user: L1: hi\n  bank writes: knowledge\/k6\/a\.md/);
  assert.doesNotMatch(r.stdout, /drop 2026-01-01-0[23]00/);
});

test('K7 check: log heading warnings, warn only (no length cap)', () => {
  const bank = tmp();
  const good = ['Done:', '- a', 'Failures:', '- none', 'Lessons:', '- none', 'Facts:', '- none', 'Open:', '- none'].join('\n') + '\n';
  put(bank, 'work/k7/log/2026-01-01-0100-good.md', good);
  put(bank, 'work/k7/log/2026-01-01-0200-long.md', good + Array.from({ length: 30 }, (_, i) => `- l${i}`).join('\n') + '\n');
  put(bank, 'work/k7/log/2026-01-01-0300-order.md', ['Failures:', 'Done:', 'Lessons:', 'Facts:', 'Open:'].join('\n') + '\n');
  put(bank, 'work/k7/log/2026-01-01-0400-md.md', '---\nclosed: 2026-01-01T00:00:00Z\n---\n' + good.split('\n').map(l => /:$/.test(l) ? `## ${l}` : l).join('\n'));
  put(bank, 'work/k7/log/2026-01-01-0500-stub-abcdefgh.md', 'nothing\n');
  const r = run(bank, tmp(), 'check');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /0100-good|stub/);
  assert.doesNotMatch(r.stdout, /0200-long/);
  assert.match(r.stdout, /warn: work\/k7\/log\/2026-01-01-0300-order\.md headings/);
  assert.match(r.stdout, /warn: work\/k7\/log\/2026-01-01-0400-md\.md markdown heading/);
  assert.doesNotMatch(r.stdout, /0400-md\.md headings/);
});

test('F1 findRepoRoot: relative overview source drops leading segments (group/repo -> $HOME/workspace/repo)', () => {
  const bank = tmp(), home = tmp(), repo = join(home, 'workspace/batch-y');
  mkdirSync(repo, { recursive: true }); g(repo, 'init', '-q');
  put(bank, 'knowledge/ov/overview.md', '---\nsource: data-platforms-users/batch-y/README.md\ncreated: 2026-01-01\nsummary: x\n---\nb\n');
  put(bank, 'work/ov/log/2026-01-01-0000-a.md', '# a\n');
  const o = spawnSync('node', [SCRIPT, 'curate', 'prep', '--all', '--dry'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(o.status, 0);
  assert.doesNotMatch(o.stdout, /skip ov no-repo/);
  assert.match(o.stdout, new RegExp(`project ov ${realpathSync(repo)}\\n`));
});

test('F2 prep: old-format stub (no user turns) is rescanned from its transcript', () => {
  const bank = tmp(), tr = join(tmp(), 't.jsonl'); g(bank, 'init', '-q');
  writeFileSync(tr, jl(uMsg('please fix the build'), uMsg('and also lint'), uMsg('third thing')));
  const old = new Date(Date.now() - 3 * 3600e3); utimesSync(tr, old, old);
  const sf = join(bank, 'work/f2/log/2026-01-01-0100-stub-f2f2f2f2.md');
  put(bank, 'work/f2/log/2026-01-01-0100-stub-f2f2f2f2.md', `---\nclosed: ${new Date(Date.now() - 2 * 3600e3).toISOString()}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: f2f2f2f2-x\ntranscript: ${tr}\ncwd: /nonexistent-zz\nbranch: main\n\nCurator: x\n`);
  utimesSync(sf, old, old);
  const r = run(bank, tmp(), 'curate', 'prep', '--project', 'f2', '--dry');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /no-log/);
  assert.match(r.stdout, /stub 2026-01-01-0100-stub-f2f2f2f2\.md: no log\n  user: L1: please fix the build/);
});

test('F2 prep: non-dry rescan of old-format closed stub keeps its closed: value', () => {
  const bank = tmp(), tr = join(tmp(), 't.jsonl'); g(bank, 'init', '-q');
  writeFileSync(tr, jl(uMsg('please fix the build'), uMsg('and also lint')));
  const old = new Date(Date.now() - 3 * 3600e3); utimesSync(tr, old, old);
  const closed = new Date(Date.now() - 2 * 3600e3).toISOString(), sf = join(bank, 'work/f2c/log/2026-01-01-0100-stub-f2c2f2c2.md');
  put(bank, 'work/f2c/log/2026-01-01-0100-stub-f2c2f2c2.md', `---\nclosed: ${closed}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: f2c2f2c2-x\ntranscript: ${tr}\ncwd: /nonexistent-zz\nbranch: main\n\nCurator: x\n`);
  utimesSync(sf, old, old);
  const r = run(bank, tmp(), 'curate', 'prep', '--project', 'f2c');
  assert.equal(r.status, 0);
  const t = readFileSync(sf, 'utf8');
  assert.match(t, /user turns: 2\n/, 'stub rescanned');
  assert.ok(t.includes(`closed: ${closed}\n`), 'closed kept');
  assert.equal(t.match(/^closed:/gm).length, 1);
});

test('F3 prep: closed stub with touched mtime (git/copy) is not hidden as fresh', () => {
  const bank = tmp(); g(bank, 'init', '-q');
  put(bank, 'work/f3/log/2026-01-01-0100-stub-f3f3f3f3.md', `---\nclosed: ${new Date(Date.now() - 3 * 3600e3).toISOString()}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: f3f3f3f3-x\ntranscript: ?\ncwd: /nonexistent-zz\nbranch: main\nuser turns: 3\nuser:\n- L1: hi\n\nCurator: x\n`);
  const r = run(bank, tmp(), 'curate', 'prep', '--project', 'f3', '--dry');
  assert.doesNotMatch(r.stdout, /fresh/);
  assert.match(r.stdout, /stub 2026-01-01-0100-stub-f3f3f3f3\.md: no log/);
});

test('B1 K5: Bash log named with $(date ...) is found by heading match and stamped', () => {
  const bank = tmp(), repo = mkrepo('b1'), dir = join(bank, 'work/b1/log'), tr = join(tmp(), 't.jsonl');
  put(bank, 'work/b1/log/2026-01-01-0900-dated.md', '# dated heading line\nDone: x\n');
  writeFileSync(tr, jl(uMsg('go'), tUse('Bash', { command: `B=${bank}/work/b1; cat > $B/log/$(date +%F-%H%M).md <<'EOF'\n# dated heading line\nDone: x\nEOF` }, 'b1')));
  stubIn(bank, repo, { session_id: 'b1b1b1b1-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(dir, '2026-01-01-0900-dated.md'), 'utf8');
  assert.match(t, new RegExp(`session: b1b1b1b1-2\\ncwd: ${repo}\\n`));
  assert.doesNotMatch(t, /closed: /);
});

test('B2 prep: late-log and old-format rescans skip a live/resumed session (transcript fresh)', () => {
  const bank = tmp(), dir = join(bank, 'work/b2/log'), tr = join(tmp(), 't.jsonl'); g(bank, 'init', '-q');
  const logf = join(dir, '2026-01-01-0900-x.md'); put(bank, 'work/b2/log/2026-01-01-0900-x.md', '# live log heading\nDone: y\n');
  writeFileSync(tr, jl(uMsg('go'), tUse('Write', { file_path: logf, content: 'x' }, 'w1')));
  const sf = join(dir, '2026-01-01-0100-stub-b2b2b2b2.md'), old = new Date(Date.now() - 3 * 3600e3);
  const mk = extra => { put(bank, 'work/b2/log/2026-01-01-0100-stub-b2b2b2b2.md', `---\nclosed: ${new Date(Date.now() - 2 * 3600e3).toISOString()}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: b2b2b2b2-x\ntranscript: ${tr}\ncwd: /nonexistent-zz\nbranch: main\n${extra}\nCurator: x\n`); utimesSync(sf, old, old); };
  utimesSync(logf, old, old);
  for (const extra of ['', 'user turns: 3\n']) { // old-format, then late-log
    mk(extra);
    const r = run(bank, tmp(), 'curate', 'prep', '--project', 'b2');
    assert.match(r.stdout, /1 live-transcript/);
    assert.doesNotMatch(readFileSync(logf, 'utf8'), /closed:/, 'log not closed by a fake SessionEnd');
    assert.equal(existsSync(sf), true);
  }
});

test('B3 prep: noise = turns<=1 and tool uses 0 and no bank writes; tool-using sessions kept', () => {
  const bank = tmp(); g(bank, 'init', '-q');
  const mk = (n, extra) => put(bank, `work/b3/log/2026-01-01-0${n}00-stub-b3b3b3b${n}.md`, `---\nclosed: ${new Date(Date.now() + 60000).toISOString()}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: b3b3b3b${n}-x\ntranscript: ?\ncwd: /nonexistent-zz\nbranch: main\n${extra}\nCurator: x\n`);
  mk(1, 'user turns: 1\ntool uses: 0\nuser:\n- L1: hi\n');
  mk(2, 'user turns: 1\ntool uses: 32\nuser:\n- L1: merge it\n');
  const r = run(bank, tmp(), 'curate', 'prep', '--project', 'b3', '--dry');
  assert.doesNotMatch(r.stdout, /b3b3b3b1/);
  assert.match(r.stdout, /1 noise/);
  assert.match(r.stdout, /stub 2026-01-01-0200-stub-b3b3b3b2\.md: no log/);
  const bank2 = tmp(), repo = mkrepo('b3s'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('hi'), tUse('Read', { file_path: '/x' }, 'r1'), tUse('Read', { file_path: '/y' }, 'r2')));
  stubIn(bank2, repo, { session_id: 'b3s3s3s3-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  assert.match(readFileSync(join(bank2, 'work/b3s/log', readdirSync(join(bank2, 'work/b3s/log'))[0]), 'utf8'), /user turns: 1\ntool uses: 2\n/);
});

test('B4 stub: slash-command prompt counts as a turn with /x args snippet, redacted', () => {
  const bank = tmp(), repo = mkrepo('b4'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('<command-name>/curate</command-name>\n<command-args>now token=abcdefghijklmnop1234</command-args>'), uMsg('second')));
  stubIn(bank, repo, { session_id: 'b4b4b4b4-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(bank, 'work/b4/log', readdirSync(join(bank, 'work/b4/log'))[0]), 'utf8');
  assert.match(t, /user turns: 2\n.*\nuser:\n- L1: \/curate now token=\[redacted\]|user turns: 2\ntool uses: 0\nuser:\n- L1: \/curate now \[redacted\]/);
  assert.doesNotMatch(t, /abcdefghijklmnop1234/);
});

test('B4 stub: session-control command (/clear) is no turn and not the user: snippet', () => {
  const bank = tmp(), repo = mkrepo('b4c'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('<command-name>/clear</command-name>\n<command-args></command-args>'), uMsg('real first prompt')));
  stubIn(bank, repo, { session_id: 'b4c4c4c4-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(bank, 'work/b4c/log', readdirSync(join(bank, 'work/b4c/log'))[0]), 'utf8');
  assert.match(t, /user turns: 1\n/);
  assert.match(t, /user:\n- L2: real first prompt/);
  assert.doesNotMatch(t, /\/clear/);
});

test('B4 stub: session-control command with args (/model sonnet) is no turn and not the user: snippet', () => {
  const bank = tmp(), repo = mkrepo('b4m'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('<command-name>/model</command-name>\n<command-args>sonnet</command-args>'), uMsg('real first prompt')));
  stubIn(bank, repo, { session_id: 'b4m4m4m4-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(bank, 'work/b4m/log', readdirSync(join(bank, 'work/b4m/log'))[0]), 'utf8');
  assert.match(t, /user turns: 1\n/);
  assert.match(t, /user:\n- L2: real first prompt/);
  assert.doesNotMatch(t, /\/model|sonnet/);
});

test('B5 prep: old-format stub with signals is rescanned so user lines show', () => {
  const bank = tmp(), tr = join(tmp(), 't.jsonl'); g(bank, 'init', '-q');
  writeFileSync(tr, jl(uMsg('please do the thing')));
  const old = new Date(Date.now() - 3 * 3600e3); utimesSync(tr, old, old);
  const sf = join(bank, 'work/b5/log/2026-01-01-0100-stub-b5b5b5b5.md');
  put(bank, 'work/b5/log/2026-01-01-0100-stub-b5b5b5b5.md', `---\nclosed: ${new Date(Date.now() - 2 * 3600e3).toISOString()}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: b5b5b5b5-x\ntranscript: ${tr}\ncwd: /nonexistent-zz\nbranch: main\nsignals:\n- interrupts: 4\n\nCurator: x\n`);
  utimesSync(sf, old, old);
  const r = run(bank, tmp(), 'curate', 'prep', '--project', 'b5', '--dry');
  assert.match(r.stdout, /signals 2026-01-01-0100-stub-b5b5b5b5\.md: interrupts: 4\n  user: L1: please do the thing/);
});

test('B6 stub: tool_result aborted arms after-interrupt capture (Claude and opencode shapes)', () => {
  const bank = tmp(), repo = mkrepo('b6'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('start'), tUse('Bash', { command: 'sleep 9' }, 'a1'), tRes('a1', 'aborted'), uMsg('redirect me')));
  stubIn(bank, repo, { session_id: 'b6b6b6b6-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  assert.match(readFileSync(join(bank, 'work/b6/log', readdirSync(join(bank, 'work/b6/log'))[0]), 'utf8'), /- L4 after interrupt: redirect me\n/);
  const bank2 = tmp(), repo2 = mkrepo('b6o'), bin = tmp();
  const json = { messages: [{ type: 'user', text: 'oc start', time: { created: 1 } }, { type: 'assistant', content: [{ type: 'tool', id: 'c1', name: 'shell', time: { created: 2, completed: 3 }, state: { input: { command: 'sleep 9' }, status: 'error', error: { type: 'aborted' } } }] }, { type: 'user', text: 'oc redirect', time: { created: 4 } }] };
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(json)}\nEOF\n`, { mode: 0o755 });
  spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank2, PATH: `${bin}:${process.env.PATH}` }, cwd: tmp(), input: JSON.stringify({ session_id: 'ses_123456789012b6b6b612', cwd: repo2, hook_event_name: 'opencode' }), encoding: 'utf8' });
  const d2 = join(bank2, 'work/b6o/log');
  assert.match(readFileSync(join(d2, readdirSync(d2)[0]), 'utf8'), /after interrupt: oc redirect\n/);
});

test('B7 stub: errLines redacted; tmp exclusion also covers /tmp', () => {
  const bank = tmp(), repo = mkrepo('b7'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('go'), ...[1, 2, 3, 4, 5].flatMap(i => [tUse('Bash', { command: `c${i}` }, `e${i}`), tRes(`e${i}`, `Exit code 2\nfail token=abcdefghijklmnop123${i}`)])));
  stubIn(bank, repo, { session_id: 'b7b7b7b7-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(bank, 'work/b7/log', readdirSync(join(bank, 'work/b7/log'))[0]), 'utf8');
  assert.match(t, /Exit code 2 \| fail \[redacted\]/); assert.doesNotMatch(t, /abcdefghijklmnop/);
  // cwd under /tmp (realpath /private/tmp), bank not under a temp dir: no stub
  const root = realpathSync(mkdtempSync(join(homedir(), '.b7-root-'))), bank2 = mkdtempSync(join(root, 'bank-')), cwd = mkdtempSync('/tmp/b7-cwd-');
  try {
    g(cwd, 'init', '-q');
    spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank2 }, cwd: root, input: JSON.stringify({ session_id: 'b7b7b7b8-2', transcript_path: tr, cwd, hook_event_name: 'SessionEnd' }), encoding: 'utf8' });
    assert.equal(existsSync(join(bank2, 'work')), false);
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(cwd, { recursive: true, force: true }); }
});

test('B9 prep: no-log rescan rewrites the stub; missing transcript keeps stub; redaction in denied and backlog arg', () => {
  const bank = tmp(), tr = join(tmp(), 't.jsonl'), dir = join(bank, 'work/b9/log'); g(bank, 'init', '-q');
  writeFileSync(tr, jl(uMsg('first'), uMsg('[Request interrupted by user]'), uMsg('second'), uMsg('third')));
  const old = new Date(Date.now() - 3 * 3600e3), sf = join(dir, '2026-01-01-0100-stub-b9b9b9b9.md');
  put(bank, 'work/b9/log/2026-01-01-0100-stub-b9b9b9b9.md', `---\nclosed: ${new Date(Date.now() - 2 * 3600e3).toISOString()}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: b9b9b9b9-x\ntranscript: ${tr}\ncwd: /nonexistent-zz\nbranch: main\nuser turns: 1\ntool uses: 0\nuser:\n- L1: first\n\nCurator: x\n`);
  utimesSync(sf, old, old); utimesSync(tr, new Date(Date.now() - 3600e3 * 1.5), new Date(Date.now() - 3600e3 * 1.5));
  const r = run(bank, tmp(), 'curate', 'prep', '--project', 'b9');
  assert.match(r.stdout, /stub 2026-01-01-0100-stub-b9b9b9b9\.md: no log/);
  assert.match(readFileSync(sf, 'utf8'), /user turns: 3\ntool uses: 0\nuser:\n- L1: first\n- L3 after interrupt: second\n/, 'stub rewritten');
  // missing transcript, old format: skipped as noise without crash
  put(bank, 'work/b9/log/2026-01-01-0200-stub-b9b9b9ba.md', `---\nclosed: ${new Date(Date.now() - 2 * 3600e3).toISOString()}\n---\n# Log stub (SessionEnd): session left no log\n\nsession: b9b9b9ba-x\ntranscript: /tmp/missing-b9-${Date.now()}.jsonl\ncwd: /nonexistent-zz\nbranch: main\n\nCurator: x\n`);
  const r2 = run(bank, tmp(), 'curate', 'prep', '--project', 'b9', '--dry');
  assert.equal(r2.status, 0); assert.doesNotMatch(r2.stdout, /b9b9b9ba/); assert.match(r2.stdout, /skipped \(1 noise\)/);
  // redaction
  const bank3 = tmp(), repo = mkrepo('b9r'), tr3 = join(tmp(), 't3.jsonl'), deny = 'Permission for this action was denied by the Claude Code auto mode classifier.';
  writeFileSync(tr3, jl(uMsg('go'), tUse('Bash', { command: 'curl -H "Authorization: Bearer abcdefghijklmnopqrstuvwxyz123"' }, 'd1'), tRes('d1', deny),
    tUse('Bash', { command: 'bank.mjs backlog add "fix token=abcdefghijklmnop1234"' }, 'b1')));
  stubIn(bank3, repo, { session_id: 'b9r9r9r9-2', transcript_path: tr3, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(bank3, 'work/b9r/log', readdirSync(join(bank3, 'work/b9r/log'))[0]), 'utf8');
  assert.match(t, /denied:\n- Bash: curl -H "Authorization: \[redacted\]/);
  assert.match(t, /backlog add fix \[redacted\]/);
  assert.doesNotMatch(t, /abcdefghijklmnop/);
});

test('bank sync --bg: returns fast, detached child commits', () => {
  const repo = bareSync('bg');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const t0 = Date.now(), r = run(repo, repo, 'sync', '--bg');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Date.now() - t0 < 1000, `took ${Date.now() - t0}ms`);
    const end = Date.now() + 10000;
    let ok = false;
    while (Date.now() < end && !ok) { ok = spawnSync('git', ['-C', repo, 'rev-parse', '-q', '--verify', 'HEAD']).status === 0 && g(repo, 'ls-tree', '-r', '--name-only', 'HEAD').includes('knowledge/k.md'); if (!ok) spawnSync('sleep', ['0.1']); }
    assert.ok(ok, 'background commit not made');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync --bg --msg: path with space and non-ASCII reaches child', () => {
  const repo = bareSync('bgmsg');
  try {
    put(repo, 'knowledge/k.md', '# K\n');
    const d = join(tmp(), 'sp ace é'); mkdirSync(d, { recursive: true });
    const mf = join(d, 'm.txt'); writeFileSync(mf, 'bg: custom\n');
    assert.equal(run(repo, repo, 'sync', '--bg', '--msg', mf).status, 0);
    const end = Date.now() + 10000;
    let m = '';
    while (Date.now() < end && m !== 'bg: custom') { const r = spawnSync('git', ['-C', repo, 'log', '-1', '--format=%s'], { encoding: 'utf8' }); m = r.status === 0 ? r.stdout.trim() : ''; if (m !== 'bg: custom') spawnSync('sleep', ['0.1']); }
    assert.equal(m, 'bg: custom');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('bank sync --bg: missing bank and --msg without path never fail the hook', () => {
  const r = run(join(tmp(), 'nope'), tmp(), 'sync', '--bg');
  assert.equal(r.status, 0);
  assert.equal(run(join(tmp(), 'nope'), tmp(), 'sync', '--bg', '--msg').status, 1); // existing missing-path check
});

test('hooks.json: SessionEnd runs log-stub then sync --bg', () => {
  const h = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8')).hooks.SessionEnd[0].hooks.map(x => x.command);
  assert.equal(h.length, 2);
  assert.ok(h[0].endsWith('bank.mjs" log-stub'));
  assert.ok(h[1].endsWith('bank.mjs" sync --bg'));
});
