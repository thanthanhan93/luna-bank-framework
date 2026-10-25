import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmp, mkput, g, run, mkrepo, note } from './testkit.mjs';


const put = mkput(0); // put with no age: mtime = now (as in the old bank.test)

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

test('budget: --global rules above 10k not truncated; CC and opencode rules shed to `not loaded` instead of failing; no opencode warn', () => {
  const bank = tmp(), repo = mkrepo('p6');
  const base = run(bank, repo, 'context', 'rules', '--global').stdout.length;
  const chk = () => run(bank, repo, 'check').stdout;
  put(bank, 'knowledge/p6/a.md', note('ok'));
  put(bank, 'rules/global/big.md', 'x'.repeat(11000 - base) + '\n'); // global-only: plain `rules` stays small
  const g = run(bank, repo, 'context', 'rules', '--global').stdout;
  assert.ok(g.length > 10000 && g.length < 20000); assert.doesNotMatch(g, /truncated/);
  assert.doesNotMatch(chk(), /^(warn: )?context rules|^opencode context/m);
  put(bank, 'rules/global/big.md', 'x'.repeat(16000 - base) + '\n');
  assert.doesNotMatch(chk(), /opencode context/); // OC_WARN removed: no warn below OC_MAX
  put(bank, 'rules/global/big.md', 'x'.repeat(20000 - base) + '\n');
  const r = run(bank, repo, 'check'); assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /limit 20000/); // D18: rules shed to a `not loaded` line, total stays under OC_MAX
  const gs = run(bank, repo, 'context', 'rules', '--global').stdout, ix = run(bank, repo, 'context', 'index').stdout;
  assert.ok(gs.includes(`not loaded (budget): ${join(bank, 'rules/global/big.md')} - Read it when relevant`)); assert.ok(gs.length + ix.length < 20000); assert.doesNotMatch(gs, /truncated/);
  put(bank, 'rules/global/big.md', 'ok\n');
  const pb = run(bank, repo, 'context', 'rules').stdout.length;
  put(bank, 'rules/p6/w.md', 'x'.repeat(9100 - pb) + '\n');
  const w = run(bank, repo, 'context', 'rules').stdout; assert.ok(w.length < 9000); assert.ok(w.includes(`not loaded (budget): ${join(bank, 'rules/p6/w.md')}`)); // D18: sheds instead of passing OUT_WARN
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
