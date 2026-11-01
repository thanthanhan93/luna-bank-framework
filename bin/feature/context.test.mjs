import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, existsSync, readdirSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp, mkput, g, run, mkrepo, note } from '../testkit.mjs';
import * as ctx from './context.mjs';
const { OC_MAX } = ctx, SKILLS_MAX = ctx.SKILLS_MAX;


const put = mkput(0); // put with no age: mtime = now (as in the old bank.test)
const FM = '---\nsource: s\ncreated: 2026-01-01\n---\n'; // frontmatter every rule file needs

test('project identity: repo, worktree, non-git', () => {
  const bank = tmp(), repo = mkrepo('myproj');
  put(bank, 'rules/myproj/r.md', 'PROJECT RULE\n');
  put(bank, 'rules/other/r.md', 'OTHER RULE\n');
  const wt = join(tmp(), 'wt'); g(repo, 'worktree', 'add', '-q', wt, '-b', 'x');
  for (const cwd of [repo, wt]) assert.match(run(bank, cwd, 'context', 'rules').stdout, /PROJECT RULE/);
  const plain = tmp(), r = run(bank, plain, 'context', 'rules');
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /RULE/);
});

test('protocol: `context protocol` prints it once, alone; rules and rules --global carry none', () => {
  const bank = tmp(), repo = mkrepo('pp');
  put(bank, 'rules/global/g.md', 'GLOBAL RULE\n');
  for (const cwd of [repo, tmp()]) {
    const r = run(bank, cwd, 'context', 'protocol'), o = r.stdout;
    assert.equal(r.status, 0); assert.equal(r.stderr, '');
    assert.ok(o.startsWith('# Memory bank protocol'), o.slice(0, 80)); assert.equal(o.split('# Memory bank protocol').length, 2);
    assert.ok(o.endsWith('\n') && o.length > 500 && o.length < 10000); assert.doesNotMatch(o, /GLOBAL RULE/);
  }
  for (const [cwd, ...a] of [[repo], [repo, '--global'], [tmp()]]) {
    const o = run(bank, cwd, 'context', 'rules', ...a).stdout;
    assert.doesNotMatch(o, /# Memory bank protocol/); assert.doesNotMatch(o, /bank: protocol\.md missing/);
  }
  assert.equal(run(bank, tmp(), 'context', 'rules').stdout.trim(), '', 'empty bank, non-git: rules prints nothing'); // protocol left rules
});

test('glossary: `context glossary` prints protocol/glossary.md once, alone; no bank prints nothing, exit 0', () => {
  const bank = tmp(), repo = mkrepo('pg'), src = readFileSync(fileURLToPath(new URL('../../protocol/glossary.md', import.meta.url)), 'utf8');
  put(bank, 'rules/global/g.md', 'GLOBAL RULE\n');
  for (const cwd of [repo, tmp()]) {
    const r = run(bank, cwd, 'context', 'glossary'), o = r.stdout;
    assert.equal(r.status, 0); assert.equal(r.stderr, '');
    assert.ok(o.startsWith('# Bank glossary'), o.slice(0, 80)); assert.equal(o.split('# Bank glossary').length, 2);
    assert.equal(o, src.trim() + '\n'); assert.doesNotMatch(o, /GLOBAL RULE|# Memory bank protocol/);
  }
  const n = run(join(tmp(), 'nobank'), tmp(), 'context', 'glossary');
  assert.equal(n.status, 0); assert.equal(n.stdout, '');
});

test('protocol: missing protocol.md prints the missing message, exit 0; no bank prints nothing, exit 0', () => {
  const fw = tmp(), bank = tmp(); cpSync(new URL('..', import.meta.url).pathname, join(fw, 'bin'), { recursive: true }); // framework copy without protocol/
  const r = spawnSync('node', [join(fw, 'bin/bank.mjs'), 'context', 'protocol'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 0); assert.equal(r.stdout, `bank: protocol.md missing at ${join(fw, 'protocol/protocol.md')}\n`);
  const n = run(join(tmp(), 'nobank'), tmp(), 'context', 'protocol');
  assert.equal(n.status, 0); assert.equal(n.stdout, '');
});

test('skills, agents, and protocol independent of repo docs and ADRs', () => {
  const root = new URL('../..', import.meta.url).pathname;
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
  const w = run(none, cwd, 'context', 'works');
  assert.equal(w.status, 0); assert.equal(w.stdout, '');
});

test('rules and works split: rules carry rules only, works carry claimed item, nudge, list, recent', () => {
  const bank = tmp(), repo = mkrepo('p1'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'rules/p1/a.md', 'PLAIN\n');
  put(bank, 'rules/p1/b.md', '---\npaths: [src/**]\nsource: x\n---\nCONDITIONAL\n');
  put(bank, 'work/p1/backlog/item.md', '# BACKLOG_ITEM\n');
  put(bank, 'work/p1/backlog/mine.md', '---\ntitle: item mine\n---\nCLAIMED-BODY\n'); put(bank, 'work/p1/backlog/mine.claim', `${br}\n`);
  const day = new Date().toISOString().slice(0, 10);
  put(bank, 'work/p1/log/2026-03-02-a.md', 'x'); put(bank, 'work/p1/log/2026-02-01-b.md', 'x'); put(bank, `work/p1/log/${day}-0900-recent.md`, 'x');
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.match(o, /PLAIN/); assert.match(o, /CONDITIONAL/); assert.match(o, /# Bank rules/);
  assert.doesNotMatch(o, /BACKLOG_ITEM/); assert.doesNotMatch(o, /session logs not curated/); assert.doesNotMatch(o, /Claimed by this branch/); assert.doesNotMatch(o, /^recent \(/m);
  const w = run(bank, repo, 'context', 'works').stdout;
  assert.equal(w.split('# Bank works').length, 2); assert.match(w, /BACKLOG_ITEM/);
  assert.match(w, /\d+ session logs not curated \(oldest 2026-02-01\) → user can run \/curate/);
  const [c, n, l, r] = ['Claimed by this branch', 'session logs not curated', 'Backlog (', 'recent (2d)'].map(s => w.indexOf(s));
  assert.ok(c >= 0 && c < n && n < l && l < r, `order ${[c, n, l, r]}`);
});

test('works: non-git cwd prints the recent line only, exit 0', () => {
  const bank = tmp(), day = new Date().toISOString().slice(0, 10);
  put(bank, 'work/wp/backlog/item.md', '# ITEM\n');
  put(bank, 'work/wp/log/2026-03-02-a.md', 'x'); put(bank, 'work/wp/log/2026-02-01-b.md', 'x'); put(bank, `work/wp/log/${day}-0900-recent.md`, 'x');
  const r = run(bank, tmp(), 'context', 'works');
  assert.equal(r.status, 0); assert.match(r.stdout, /^recent \(/m); assert.match(r.stdout, /# Bank works/);
  assert.doesNotMatch(r.stdout, /Backlog \(/); assert.doesNotMatch(r.stdout, /session logs not curated/); assert.doesNotMatch(r.stdout, /Claimed by this branch/);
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

test('index: 118 notes + scope header + head fit the 120-line cap and show every row', () => {
  const bank = tmp(), repo = mkrepo('p5');
  for (let i = 0; i < 118; i++) put(bank, `knowledge/p5/n${String(i).padStart(3, '0')}.md`, note('s'));
  const o = run(bank, repo, 'context', 'index').stdout.trimEnd().split('\n');
  assert.equal(o.length, 120); assert.equal(o.filter(l => l.startsWith('- n')).length, 118); assert.match(o[o.length - 1], /n117:/);
});

test('index: over the 120-line cap (header counts) collapses visibly, never drops a row silently', () => {
  for (const n of [119, 121]) { // 119 notes + scope header + head = 121 lines
    const bank = tmp(), repo = mkrepo('p6');
    for (let i = 0; i < n; i++) put(bank, `knowledge/p6/n${String(i).padStart(3, '0')}.md`, note('s'));
    const o = run(bank, repo, 'context', 'index').stdout.trimEnd().split('\n');
    assert.ok(o.length <= 120, `${n} notes: ${o.length} lines`);
    assert.match(o.join('\n'), new RegExp(`knowledge/p6: ${n} notes`), `${n} notes: collapse line states the count`);
  }
});

test('index: boundary at 119/120/121 total lines (header + rows): 119 and 120 list every row, 121 collapses', () => {
  // indexOver: rows (scope headers + note rows) > INDEX_MAX - 1 = 119 collapses; output = 1 head line + rows
  const at = (total) => {
    const bank = tmp(), repo = mkrepo('p7'), n = total - 2; // n notes + '## p7' header + head = total
    for (let i = 0; i < n; i++) put(bank, `knowledge/p7/n${String(i).padStart(3, '0')}.md`, note('s'));
    return run(bank, repo, 'context', 'index').stdout.trimEnd().split('\n');
  };
  let o = at(119);
  assert.equal(o.length, 119); assert.equal(o.filter(l => l.startsWith('- n')).length, 117); assert.match(o[o.length - 1], /n116:/);
  o = at(120);
  assert.equal(o.length, 120); assert.equal(o.filter(l => l.startsWith('- n')).length, 118); assert.match(o[o.length - 1], /n117:/);
  o = at(121);
  assert.equal(o.length, 2); assert.match(o[1], /^- knowledge\/p7: 119 notes \(n000, n001, /);
});

test('context protocol: resolves BANK_REF and ref files exist on disk', () => {
  const bank = tmp(), repo = mkrepo('p-ref');
  const o = run(bank, repo, 'context', 'protocol').stdout;
  assert.doesNotMatch(o, /\$\{BANK_REF\}|\$\{BANK_BIN\}|\$\{MEMORY_BANK/);
  const protoDir = fileURLToPath(new URL('../../protocol', import.meta.url));
  assert.match(o, new RegExp(join(protoDir, 'log\\.md')));
  const matches = [...o.matchAll(new RegExp(`${protoDir}/[a-zA-Z0-9._-]+\\.md`, 'g'))];
  assert.ok(matches.length >= 3);
  for (const [p] of matches) assert.ok(existsSync(p), `ref path must exist: ${p}`);
});

test('overview quality protocol and knowledge.md template', () => {
  const bank = tmp(), repo = mkrepo('p-ov');
  const o = run(bank, repo, 'context', 'protocol').stdout;
  const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
  const norm = o.split(root).join('<framework>').split(bank).join('<bank>');
  assert.ok(norm.length < 9000, `protocol normalised length ${norm.length} >= 9000 (raw ${o.length})`);
  assert.ok(o.includes(`${bank}/work/<project>/docs/`), 'protocol docs lookup must include bank work/<project>/docs/');
  assert.match(o, /rg -i <terms> docs\//);
  assert.match(o, /or replace one there verified wrong/);
  assert.match(o, /Pointer: add it to `knowledge\/<p>\/overview\.md`/);
  const gl = run(bank, repo, 'context', 'glossary').stdout;
  assert.match(gl, /^#### Pointer\n\nOne line in an overview note: an alias, a repo path, a docs location, an entry point, or a cross-project Related\./m);
  assert.match(gl, /^#### Explaining fact\n\nA knowledge note about how or why, a number, undocumented behaviour, or history\./m);
  assert.doesNotMatch(o, /^\s*- (Pointer|Explaining fact) \(/m, 'definitions live in glossary.md only');
  const km = readFileSync(fileURLToPath(new URL('../../protocol/knowledge.md', import.meta.url)), 'utf8');
  for (const h of ['## Purpose', '## Aliases', '## Repo path', '## Docs', '## Entry points', '## Related']) {
    assert.ok(km.includes(h), `knowledge.md missing ${h}`);
  }
  assert.match(km, /Aliases:.*Repo:.*Entry points:/);
  assert.doesNotMatch(km, /^- (Pointer|Explaining fact)\b/m, 'pointer/explaining-fact definitions live in glossary.md only');
  assert.match(km, /pointers are exempt/);
  assert.match(gl, /Holds Purpose and pointers only/);
  assert.match(km, /pointer edit leaves `source` unchanged/);
  assert.match(km, /never add a duplicate heading/);
  assert.match(km, /every line.*old value/);
  const lg = readFileSync(fileURLToPath(new URL('../../protocol/log.md', import.meta.url)), 'utf8'); // CORRECTS / (bank: ) formats now live in log.md; knowledge.md points to it
  assert.match(lg, /CORRECTS <path>: <wrong> -> <right> \(<source>\)/);
  assert.match(lg, /\(bank: <path>\)/);
});

test('curate agents: extractor has no in-repo reason; dedup agent is removed', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const ext = readFileSync(join(root, 'agent-skills/curate/agents/curate-extractor.md'), 'utf8');
  assert.ok(!ext.includes('in-repo'), 'curate-extractor.md must not carry the `in-repo` drop reason (repo-grep pre-step owns in-repo evidence)');
  assert.ok(!ext.includes('protocol/knowledge.md'), 'extractor does not receive the knowledge slice: no clause pre-judging');
  assert.match(ext, /`keep: false` only for a stub `signals:` line/, 'keep:false limited to circumstantial stub signals');
  const dr = readFileSync(join(root, 'agent-skills/curate/agents/curate-drafter.md'), 'utf8');
  assert.match(dr, /"skip": "not-rule"/, 'drafter membership fail skips with not-rule');
  assert.ok(!/Membership[^\n]*no-evidence/.test(dr), 'membership bullet no longer uses no-evidence');
  assert.ok(!existsSync(join(root, 'agent-skills/curate/agents/curate-dedup.md')), 'curate-dedup.md must be gone (dedup role removed from the funnel)');
});

test('curate-writer: single session, no overview writes, pointer skip, manifest output', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const wr = readFileSync(join(root, 'agent-skills/curate/agents/curate-writer.md'), 'utf8');
  const sk = readFileSync(join(root, 'agent-skills/curate/SKILL.md'), 'utf8');
  const rf = readFileSync(join(root, 'agent-skills/curate/references/report-format.md'), 'utf8');
  assert.match(wr, /^model: haiku$/m, 'writer is one haiku session (user order 2026-10-28: all 3 curate agents on haiku)');
  assert.ok(!wr.includes('curate-dedup'), 'writer must not reference the removed dedup role');
  assert.ok(!wr.includes('overview.md'), 'writer never creates knowledge/<p>/overview.md (pointer-routing cut)');
  assert.ok(!wr.includes('First step: Read'), 'no Read mandates: protocol slices arrive with the task prompt');
  assert.match(wr, /facts=.*claims-fact-grepped\.json/, 'facts= input is claims-fact-grepped.json');
  assert.match(wr, /index=/, 'index= input: INDEX rows');
  assert.match(wr, /decisions=.*decisions-note\.txt/, 'decisions= input is the note-layer decisions slice');
  assert.match(sk, /decisions-note\.txt/, 'SKILL.md writer line lists decisions-note.txt');
  assert.match(wr, /skipped_before/, 'manifest gains skipped_before (weighed past skip)');
  assert.match(rf, /skipped_before/, 'report-format manifest field list gains skipped_before');
  assert.match(rf, /Skipped before <date>: <reason>/, 'report block note lines gain the optional Skipped before line');
  assert.match(wr, /grep: \{hits, count, generic\}/, 'grep hits arrive attached per claim inside facts=');
  assert.match(wr, /states the fact itself/, 'in-repo reject only when a hit states the fact itself (word overlap is not enough)');
  assert.match(wr, /`in-repo`[\s\S]*`dup-note`[\s\S]*`thin`[\s\S]*`pointer`/, 'skip reasons in-repo | dup-note | thin | pointer');
  assert.match(wr, /`unstable`[\s\S]*`procedure`/, 'skip reasons unstable | procedure');
  assert.match(wr, /one durable fact per note/, 'atomic notes (knowledge clause 3)');
  assert.match(wr, /never the log path itself/, 'source from the Fact line, not the log');
  assert.match(wr, /writer\/manifest\.json/, 'manifest output path');
  assert.match(wr, /status.*new\|updated\|skip/, 'manifest statuses new | updated | skip');
});

test('curate-drafter: reads decisions= slice, not the ledger', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dr = readFileSync(join(root, 'agent-skills/curate/agents/curate-drafter.md'), 'utf8');
  const sk = readFileSync(join(root, 'agent-skills/curate/SKILL.md'), 'utf8');
  assert.match(dr, /decisions=.*decisions-rule\.txt/, 'decisions= input is decisions-rule.txt');
  assert.ok(!dr.includes('rules/declined.jsonl'), 'drafter never reads the ledger itself');
  assert.match(dr, /declined_before/, 'declined_before mechanism kept');
  assert.match(sk, /decisions-rule\.txt/, 'SKILL.md lists decisions-rule.txt');
  assert.ok(!sk.includes('rules/declined.jsonl'), 'SKILL.md no longer routes the drafter to the ledger');
  const desc = dr.split('\n').find(l => l.startsWith('description:'));
  assert.ok(desc && !desc.includes('declined ledger'), 'description line drops the declined ledger');
});

test('output cap: context works truncated', () => {
  const bank = tmp(), repo = mkrepo('p5'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/p5/backlog/big.md', 'x'.repeat(15000));
  put(bank, 'work/p5/backlog/big.claim', `${br}\n`);
  const r = run(bank, repo, 'context', 'works');
  assert.equal(r.status, 0); assert.ok(r.stdout.length <= 10000);
  assert.match(run(bank, repo, 'check').stdout, /context works \(p5\): \d+ chars, limit 10000/);
});

test('check: works output over OUT_WARN warns', () => {
  const bank = tmp(), repo = mkrepo('p6'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/p6/backlog/big.md', 'x'.repeat(9500));
  put(bank, 'work/p6/backlog/big.claim', `${br}\n`);
  const r = run(bank, repo, 'check');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /warn: context works \(p6\): \d+ chars, warn at 9000/);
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
  assert.match(o, /COND/);
  assert.ok(!existsSync(join(repo, '.claude')));
});

test('bad file is skipped, rest still printed', () => {
  const bank = tmp(), repo = mkrepo('p7');
  put(bank, 'rules/p7/good.md', 'GOOD\n'); mkdirSync(join(bank, 'rules/p7/x.md'));
  mkdirSync(join(bank, 'knowledge/p7/y.md', '..'), { recursive: true }); mkdirSync(join(bank, 'knowledge/p7/y.md'));
  const r = run(bank, repo, 'context', 'rules');
  assert.equal(r.status, 0); assert.match(r.stdout, /GOOD/); assert.match(r.stderr, /bank: skipped .*x\.md/);
  assert.equal(run(bank, repo, 'context', 'index').status, 0);
});

test('budget: --global rules above 10k not truncated; CC and opencode rules shed to `not loaded` instead of failing; no opencode warn', () => {
  assert.equal(OC_MAX, 28000);
  const bank = tmp(), repo = mkrepo('p6');
  const base = run(bank, repo, 'context', 'rules', '--global').stdout.length;
  const chk = () => run(bank, repo, 'check').stdout;
  put(bank, 'knowledge/p6/a.md', note('ok'));
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(11000 - base) + '\n'); // global-only: plain `rules` stays small
  const g = run(bank, repo, 'context', 'rules', '--global').stdout;
  assert.ok(g.length > 10000 && g.length < OC_MAX); assert.doesNotMatch(g, /truncated/);
  assert.doesNotMatch(chk(), /^(warn: )?context rules|^opencode context/m);
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(16000 - base) + '\n');
  assert.doesNotMatch(chk(), /opencode context/); // OC_WARN removed: no warn below OC_MAX
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(OC_MAX - base) + '\n');
  const r = run(bank, repo, 'check'); assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, new RegExp(`limit ${OC_MAX}`)); // D18: rules shed to a `not loaded` line, total stays under OC_MAX
  const gs = run(bank, repo, 'context', 'rules', '--global').stdout, ix = run(bank, repo, 'context', 'index').stdout, pr = run(bank, repo, 'context', 'protocol').stdout + run(bank, repo, 'context', 'glossary').stdout;
  assert.ok(gs.includes(`not loaded (budget): ${join(bank, 'rules/global/big.md')} - Read it when relevant`)); assert.ok(gs.length + ix.length + pr.length < OC_MAX); assert.doesNotMatch(gs, /truncated/); // glossary + protocol + rules --global + index
  // opencode budget counts the glossary and protocol: a rule that fits only if they were free is shed; one that fits with them stays loaded
  const room = OC_MAX - ix.length - pr.length;
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(room - 100) + '\n');
  const fit = run(bank, repo, 'context', 'rules', '--global').stdout; assert.doesNotMatch(fit, /not loaded/); assert.ok(fit.length + ix.length + pr.length < OC_MAX);
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(room + 100) + '\n');
  const over = run(bank, repo, 'context', 'rules', '--global').stdout; assert.match(over, /not loaded \(budget\)/); assert.ok(over.length + ix.length + pr.length < OC_MAX);
  put(bank, 'rules/global/big.md', 'ok\n');
  const pb = run(bank, repo, 'context', 'rules').stdout.length;
  put(bank, 'rules/p6/w.md', 'x'.repeat(9100 - pb) + '\n');
  const w = run(bank, repo, 'context', 'rules').stdout; assert.ok(w.length < 9000); assert.ok(w.includes(`not loaded (budget): ${join(bank, 'rules/p6/w.md')}`)); // D18: sheds instead of passing OUT_WARN
});

const skill = (d, desc = 'does a thing') => `---\nname: ${d}\ndescription: ${desc}\nsource: commit abc1234\ncreated: 2026-10-31\n---\nbody\n`;

test('context skills lists project skills with name, description, absolute path', () => {
  const bank = tmp(), repo = mkrepo('sk1');
  put(bank, 'skills/sk1/b-skill/SKILL.md', skill('b-skill', 'second one'));
  put(bank, 'skills/sk1/a-skill/SKILL.md', skill('a-skill', 'first one'));
  put(bank, 'skills/sk1/no-desc/SKILL.md', '---\nname: no-desc\n---\nbody\n');
  mkdirSync(join(bank, 'skills/sk1/empty-dir'), { recursive: true });
  const r = run(bank, repo, 'context', 'skills'), o = r.stdout.trimEnd().split('\n');
  assert.equal(r.status, 0); assert.equal(r.stderr, '');
  assert.equal(o[0], `# SKILLS: project skills under ${bank}/skills/sk1 (read the SKILL.md when a trigger matches)`);
  assert.deepEqual(o.slice(1), [`- a-skill: first one (${bank}/skills/sk1/a-skill/SKILL.md)`, `- b-skill: second one (${bank}/skills/sk1/b-skill/SKILL.md)`]);
});

test('context skills keeps a 200-char description unclipped', () => {
  const bank = tmp(), repo = mkrepo('sk2'), d = 'd'.repeat(200);
  put(bank, 'skills/sk2/long/SKILL.md', skill('long', d));
  const r = run(bank, repo, 'context', 'skills');
  assert.ok(r.stdout.includes(`- long: ${d} (`), r.stdout);
});

test('context skills shows the real text of a block-scalar (>) description, not the marker', () => {
  const bank = tmp(), repo = mkrepo('sk2b');
  put(bank, 'skills/sk2b/blk/SKILL.md', skill('blk', '>\n  folded first.\n  folded second.'));
  put(bank, 'skills/sk2b/one/SKILL.md', skill('one', 'single line'));
  const o = run(bank, repo, 'context', 'skills').stdout.trimEnd().split('\n');
  assert.deepEqual(o.slice(1), [`- blk: folded first. folded second. (${bank}/skills/sk2b/blk/SKILL.md)`, `- one: single line (${bank}/skills/sk2b/one/SKILL.md)`]);
});

test('context skills ignores global skills', () => {
  const bank = tmp(), repo = mkrepo('sk2');
  put(bank, 'skills/global/g-skill/SKILL.md', skill('g-skill'));
  put(bank, 'skills/other/o-skill/SKILL.md', skill('o-skill'));
  const r = run(bank, repo, 'context', 'skills');
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
});

test('context skills prints nothing and exits 0 without skills', () => {
  const bank = tmp(), repo = mkrepo('sk3');
  for (const [b, cwd] of [[bank, repo], [bank, tmp()], [join(tmp(), 'nobank'), repo]]) {
    const r = run(b, cwd, 'context', 'skills');
    assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.equal(r.stderr, '');
  }
});

test('context skills exits 0 on an unreadable skill file', () => {
  const bank = tmp(), repo = mkrepo('sk4');
  put(bank, 'skills/sk4/good/SKILL.md', skill('good', 'fine'));
  mkdirSync(join(bank, 'skills/sk4/bad/SKILL.md'), { recursive: true }); // a directory where the file should be
  const r = run(bank, repo, 'context', 'skills');
  assert.equal(r.status, 0); assert.match(r.stdout, /^- good: fine \(/m); assert.doesNotMatch(r.stdout, /- bad:/);
});

test('context skills caps at SKILLS_MAX lines', () => {
  assert.equal(SKILLS_MAX, 40);
  const bank = tmp(), repo = mkrepo('sk5');
  for (let i = 0; i < 60; i++) put(bank, `skills/sk5/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`));
  const o = run(bank, repo, 'context', 'skills').stdout.trimEnd().split('\n');
  assert.equal(o.length, SKILLS_MAX); assert.match(o[0], /^# SKILLS:/); assert.match(o[1], /^- s00:/); assert.match(o.at(-2), /^- s37:/);
});

test('context skills over the cap ends with a not-listed count line', () => {
  const bank = tmp(), repo = mkrepo('sk5b');
  for (let i = 0; i < 60; i++) put(bank, `skills/sk5b/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`));
  const o = run(bank, repo, 'context', 'skills').stdout.trimEnd().split('\n');
  assert.equal(o.length, SKILLS_MAX); assert.match(o.at(-2), /^- s37:/); assert.equal(o.at(-1), '- (+22 more not listed)');
});

test('context skills with 250-char descriptions stays under OUT_WARN and ends with a not-listed line', () => {
  const bank = tmp(), repo = mkrepo('sk5d');
  for (let i = 0; i < 40; i++) put(bank, `skills/sk5d/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`, 'd'.repeat(250)));
  const out = run(bank, repo, 'context', 'skills').stdout, o = out.trimEnd().split('\n');
  assert.ok(out.length < ctx.OUT_WARN, `length ${out.length}`);
  assert.match(o.at(-1), /^- \(\+\d+ more not listed\)$/);
  assert.ok(o.slice(1, -1).every(l => /^- s\d+: d{250} \(.*SKILL\.md\)$/.test(l)), 'a skill line was cut');
});

test('context skills at 39 items lists all and prints no not-listed line', () => {
  const bank = tmp(), repo = mkrepo('sk5c');
  for (let i = 0; i < 39; i++) put(bank, `skills/sk5c/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`));
  const out = run(bank, repo, 'context', 'skills').stdout;
  assert.doesNotMatch(out, /more not listed/);
  assert.equal(out.split('\n').filter(l => l.startsWith('- s')).length, 39);
});

test('context skills keeps the whole absolute path for a long description', () => {
  const bank = tmp(), repo = mkrepo('sk6'), name = 'a-rather-long-skill-folder-name';
  put(bank, `skills/sk6/${name}/SKILL.md`, skill(name, 'd'.repeat(300)));
  const l = run(bank, repo, 'context', 'skills').stdout.trimEnd().split('\n')[1], path = `${bank}/skills/sk6/${name}/SKILL.md`;
  assert.ok(path.length > 60); assert.ok(l.endsWith(` (${path})`), l);
  assert.equal(l, `- ${name}: ${'d'.repeat(249)}… (${path})`);
});

test('rules --global leaves room for the skills section', () => {
  const bank = tmp(), repo = mkrepo('sk7');
  for (let i = 0; i < 60; i++) put(bank, `skills/sk7/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`, 'x'.repeat(200)));
  put(bank, 'knowledge/sk7/a.md', note('ok'));
  const sk = run(bank, repo, 'context', 'skills').stdout, ix = run(bank, repo, 'context', 'index').stdout, pr = run(bank, repo, 'context', 'protocol').stdout + run(bank, repo, 'context', 'glossary').stdout;
  assert.ok(sk.length > 3000, `skills output ${sk.length}`);
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(OC_MAX) + '\n');
  const gs = run(bank, repo, 'context', 'rules', '--global').stdout;
  assert.match(gs, /not loaded \(budget\)/);
  assert.ok(gs.length + ix.length + pr.length + sk.length <= OC_MAX, `total ${gs.length + ix.length + pr.length + sk.length}`);
});

const pbFixture = () => { // project pb: claimed item, an unclaimed item, one log, rules sized to overflow OUT_WARN
  const bank = tmp(), repo = mkrepo('pb'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/pb/backlog/a1.md', '---\ntitle: item a\n---\nbody\n');
  put(bank, 'work/pb/backlog/mine.md', '---\ntitle: item mine\n---\nCLAIMED-BODY\n'); put(bank, 'work/pb/backlog/mine.claim', `${br}\n`);
  put(bank, 'work/pb/log/2026-10-21-0900-alpha.md', 'x\n');
  return { bank, repo };
};

test('rules --global leaves room for works', () => {
  const bank = tmp(), repo = mkrepo('sk8'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  for (let i = 0; i < 60; i++) put(bank, `skills/sk8/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`, 'x'.repeat(200)));
  put(bank, 'knowledge/sk8/a.md', note('ok'));
  put(bank, 'work/sk8/backlog/mine.md', `---\ntitle: mine\n---\n${'w'.repeat(3000)}\n`); put(bank, 'work/sk8/backlog/mine.claim', `${br}\n`);
  const out = (...a) => run(bank, repo, 'context', ...a).stdout;
  const wk = out('works'), sk = out('skills'), ix = out('index'), pr = out('protocol') + out('glossary');
  assert.ok(wk.length > 3000, `works output ${wk.length}`);
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(OC_MAX) + '\n');
  const gs = out('rules', '--global');
  assert.match(gs, /not loaded \(budget\)/);
  const total = gs.length + wk.length + ix.length + pr.length + sk.length;
  assert.ok(total <= OC_MAX, `total ${total}`);
});

test('D18: context rules sheds rules in order; backlog parts never appear in rules', () => {
  const { bank, repo } = pbFixture(), base0 = run(bank, repo, 'context', 'rules').stdout.trim();
  assert.equal(base0, ''); // no rules yet: protocol and works are not in rules
  const each = Math.floor(9000 / 2);
  put(bank, 'rules/pb/a.md', 'RULE-A\n' + 'x'.repeat(each - 500) + '\n');
  const small = run(bank, repo, 'context', 'rules').stdout;
  assert.doesNotMatch(small, /^(?:\d+ rules )?not loaded \(budget\)/m); assert.match(small, /RULE-A/);
  put(bank, 'rules/pb/b.md', 'RULE-B\n' + 'y'.repeat(each) + '\n');
  put(bank, 'rules/pb/c.md', 'RULE-C\n' + 'z'.repeat(each) + '\n');
  put(bank, 'rules/pb/d.md', 'RULE-D\n' + 'w'.repeat(each) + '\n');
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0); assert.ok(o.length < 9000);
  assert.doesNotMatch(o, /# Memory bank protocol/);
  assert.ok(o.includes(`not loaded (budget): ${join(bank, 'rules/pb/')}`));
  assert.match(o, /RULE-A/); assert.ok(!o.includes(`not loaded (budget): ${join(bank, 'rules/pb/a.md')}`)); // rules kept in order while they fit: first loaded
  assert.ok(o.includes(`not loaded (budget): ${join(bank, 'rules/pb/d.md')} - Read it when relevant`)); assert.doesNotMatch(o, /RULE-D/); // later rule replaced
  assert.doesNotMatch(o, /CLAIMED-BODY|Backlog \(|^recent \(|session logs not curated/m); // backlog parts never in rules
});

test('works are independent of rules pressure', () => {
  const { bank, repo } = pbFixture(), each = Math.floor(9000 / 2);
  for (const [n, c] of [['a', 'x'], ['b', 'y'], ['c', 'z'], ['d', 'w']]) put(bank, `rules/pb/${n}.md`, `RULE-${n.toUpperCase()}\n` + c.repeat(each) + '\n');
  assert.match(run(bank, repo, 'context', 'rules').stdout, /not loaded \(budget\)/);
  const w = run(bank, repo, 'context', 'works');
  assert.equal(w.status, 0);
  assert.match(w.stdout, /CLAIMED-BODY/); assert.match(w.stdout, /Backlog \(work\/pb\/backlog/); assert.match(w.stdout, /^recent \(2d\): pb: alpha/m);
  assert.doesNotMatch(w.stdout, /not loaded/);
});

test('D18: 140 plain project rules load first bodies in order, rest placeholder/collapsed, under OUT_WARN', () => {
  const bank = tmp(), repo = mkrepo('pd');
  for (let i = 0; i < 140; i++) put(bank, `rules/pd/r${String(i).padStart(3, '0')}.md`, `---\nsource: ci run ${1000 + i}\ncreated: 2026-01-11\n---\nLESSON-${i} run the formatter before pushing.\n(${i}) Context: seen in review.\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0); assert.ok(o.length < 9000);
  assert.match(o, /LESSON-0 /); assert.ok(!o.includes(`not loaded (budget): ${join(bank, 'rules/pd/r000.md')}`)); // first rule keeps its body
  const loaded = (o.match(/LESSON-\d+ /g) || []).length; assert.ok(loaded > 1 && loaded < 140);
  assert.ok(o.indexOf(`LESSON-${loaded - 1} `) > 0 && !o.includes(`LESSON-${loaded} `)); // loaded rules are a prefix in order
  assert.ok(o.includes(`rules not loaded (budget): ${join(bank, 'rules/pd')}/`) || o.includes(`not loaded (budget): ${join(bank, 'rules/pd/r0')}`)); // shed rules referenced
  const shed = (o.match(/^not loaded \(budget\)/gm) || []).length + Number(o.match(/^(\d+) rules not loaded \(budget\)/m)?.[1] || 0);
  assert.equal(loaded + shed, 140); // every rule loaded or referenced
});

test('D18: 360 one-line rules collapse to one line; check warns', () => {
  const bank = tmp(), repo = mkrepo('pc'), proto = run(bank, repo, 'context', 'protocol').stdout.trim();
  for (let i = 0; i < 361; i++) put(bank, `rules/pc/r${String(i).padStart(3, '0')}.md`, `Rule number ${i} one line.\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0); assert.ok(o.length < 9000); assert.doesNotMatch(o, /\[truncated/);
  assert.doesNotMatch(o, /# Memory bank protocol/); assert.ok(proto.length > 500);
  assert.match(o, /\d+ rules not loaded \(budget\): .*\/rules\/pc\/ - Read the ones relevant/);
  const c = run(bank, repo, 'check');
  assert.match(c.stdout, /warn: context rules \(pc\): \d+ rules not loaded \(budget\)/);
});

test('cap: under 10000 chars, no split surrogate', () => {
  const bank = tmp(), repo = mkrepo('p9');
  put(bank, 'rules/p9/cap.md', 'x'.repeat(9959) + '😀'.repeat(50));
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.match(o, /not loaded \(budget\): .*cap\.md/); // 9959+ chars rule sheds to a placeholder
  assert.ok(o.length < 10000); assert.doesNotMatch(o, /[\ud800-\udbff](?![\udc00-\udfff])/);
});

test('opencode: --global adds global rules; old --no-mirror flag ignored; context paths removed', () => {
  const bank = tmp(), repo = mkrepo('p2');
  put(bank, 'rules/global/g.md', 'GLOBAL RULE\n');
  put(bank, 'rules/p2/b.md', '---\npaths: [src/**/*.ts]\nsource: x\ncreated: 2026-01-01\n---\nTS LESSON\n');
  const g1 = run(bank, repo, 'context', 'rules', '--global'), g2 = run(bank, repo, 'context', 'rules', '--global', '--no-mirror');
  assert.match(g1.stdout, /GLOBAL RULE/); assert.match(g1.stdout, /TS LESSON/);
  assert.equal(g2.status, 0); assert.equal(g2.stdout, g1.stdout); assert.equal(g2.stderr, '');
  const r1 = run(bank, repo, 'context', 'rules'), r2 = run(bank, repo, 'context', 'rules', '--no-mirror');
  assert.equal(r2.status, 0); assert.equal(r2.stdout, r1.stdout);
  assert.ok(!existsSync(join(repo, '.claude/rules/bank')));
  assert.doesNotMatch(r1.stdout, /GLOBAL RULE/);
  // context always exits 0; removed `paths` sub prints usage, no stdout
  for (const args of [['paths', 'src/a/x.ts'], ['paths'], ['nope'], []]) {
    const r = run(bank, repo, 'context', ...args);
    assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.match(r.stderr, /usage: bank context <rules \[--global\] \| works \| index \| skills \| glossary \| protocol \| agent <role>>/);
  }
});

test('decision ledger: glossary names curate/decisions.jsonl; no stale rules/declined.jsonl references', () => {
  const bank = tmp(), repo = mkrepo('p-ledger');
  const gl = run(bank, repo, 'context', 'glossary').stdout;
  assert.match(gl, /^#### Decision ledger\n\n`curate\/decisions\.jsonl`\./m);
  assert.doesNotMatch(gl, /Declined ledger/);
  const pr = run(bank, repo, 'context', 'protocol').stdout;
  assert.doesNotMatch(pr, /rules\/declined\.jsonl/);
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const paths = ['protocol', 'agent-skills', 'docs/spec', 'docs/map.md', 'bin/*.mjs', 'eval',
    ':(exclude)bin/entity/ledger.mjs', ':(exclude)**/*.test.mjs', ':(exclude)*.test.mjs'];
  const grep = spawnSync('git', ['grep', '-n', 'rules/declined.jsonl', '--', ...paths], { cwd: root, encoding: 'utf8' });
  assert.equal(grep.status, 1, `stale rules/declined.jsonl references:\n${grep.stdout}`);
});

test('context agent: prints role prompt, exits 0, under OUT_MAX, validates roles and bank', () => {
  const bank = tmp(), repo = mkrepo('pa');

  // writer role
  const wr = run(bank, repo, 'context', 'agent', 'writer');
  assert.equal(wr.status, 0);
  assert.equal(wr.stderr, '');
  assert.match(wr.stdout, /<!-- protocol\/knowledge\.md -->/);
  assert.match(wr.stdout, /<!-- protocol\/glossary\.md -->/);
  assert.match(wr.stdout, /## Note format/);
  assert.match(wr.stdout, /#### Knowledge note/);
  assert.ok(wr.stdout.length < 10000);
  assert.doesNotMatch(wr.stdout, /rest in the file/);
  assert.doesNotMatch(wr.stdout, /\[truncated to output cap\]/);

  // extractor role
  const ex = run(bank, repo, 'context', 'agent', 'extractor');
  assert.equal(ex.status, 0);
  assert.equal(ex.stderr, '');
  assert.match(ex.stdout, /<!-- protocol\/log\.md -->/);
  assert.match(ex.stdout, /<!-- protocol\/glossary\.md -->/);
  assert.match(ex.stdout, /### Scope/);
  assert.match(ex.stdout, /#### Fact/);
  assert.ok(ex.stdout.length < 10000);
  assert.doesNotMatch(ex.stdout, /rest in the file/);
  assert.doesNotMatch(ex.stdout, /\[truncated to output cap\]/);

  // drafter role
  const dr = run(bank, repo, 'context', 'agent', 'drafter');
  assert.equal(dr.status, 0);
  assert.equal(dr.stderr, '');
  assert.match(dr.stdout, /<!-- protocol\/protocol\.md -->/);
  assert.match(dr.stdout, /<!-- protocol\/glossary\.md -->/);
  assert.match(dr.stdout, /## Rules/);
  assert.match(dr.stdout, /### `source:` on a rule/);
  assert.ok(dr.stdout.length < 10000);
  assert.doesNotMatch(dr.stdout, /rest in the file/);
  assert.doesNotMatch(dr.stdout, /\[truncated to output cap\]/);

  // unknown or missing role prints usage to stderr, empty stdout, exit 0
  const bogus = run(bank, repo, 'context', 'agent', 'bogus');
  assert.equal(bogus.status, 0);
  assert.equal(bogus.stdout, '');
  assert.equal(bogus.stderr.trim(), 'usage: bank context agent <extractor|writer|drafter>');

  const missing = run(bank, repo, 'context', 'agent');
  assert.equal(missing.status, 0);
  assert.equal(missing.stdout, '');
  assert.equal(missing.stderr.trim(), 'usage: bank context agent <extractor|writer|drafter>');

  // no bank prints nothing, exit 0
  const nobank = run(join(tmp(), 'nobank'), tmp(), 'context', 'agent', 'writer');
  assert.equal(nobank.status, 0);
  assert.equal(nobank.stdout, '');
  assert.equal(nobank.stderr, '');
});
