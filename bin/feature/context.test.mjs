import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, existsSync, readdirSync, cpSync, writeFileSync, chmodSync, realpathSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp, mkput, g, run, mkrepo, note, SCRIPT, mkEnv, BASE, spawnBank } from '../testkit.mjs';
import * as ctx from './context.mjs';
import { today } from '../infra/time.mjs';
const SKILLS_MAX = ctx.SKILLS_MAX;


const put = mkput(0); // put with no age: mtime = now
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
  cpSync(new URL('../../config', import.meta.url).pathname, join(fw, 'config'), { recursive: true });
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
    ...readdirSync(join(root, 'commands'), { recursive: true }).filter(f => f.endsWith('.md')).map(f => join('commands', f)),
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
  assert.equal(r.status, 0); assert.equal(r.stdout, '', 'no bank text on stdout: Claude Code adds hook stdout to the model context'); assert.match(r.stderr, /no bank at .*nobank/);
  assert.equal(i.status, 0); assert.equal(i.stdout, '');
  const w = run(none, cwd, 'context', 'works');
  assert.equal(w.status, 0); assert.equal(w.stdout, '');
});

test('rules and works split: rules carry rules only, works carry claimed item and nudge; no backlog list or recent logs', () => {
  const bank = tmp(), repo = mkrepo('p1'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'rules/p1/a.md', 'PLAIN\n');
  put(bank, 'rules/p1/b.md', '---\npaths: [src/**]\nsource: x\n---\nCONDITIONAL\n');
  put(bank, 'work/p1/backlog/item.md', '# BACKLOG_ITEM\n');
  put(bank, 'work/p1/backlog/mine.md', '---\ntitle: item mine\n---\nCLAIMED-BODY\n'); put(bank, 'work/p1/backlog/mine.claim', `${br}\n`);
  const day = today();
  put(bank, 'work/p1/log/2026-03-02-a.md', 'x'); put(bank, 'work/p1/log/2026-02-01-b.md', 'x'); put(bank, `work/p1/log/${day}-0900-recent.md`, 'x');
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.match(o, /PLAIN/); assert.match(o, /CONDITIONAL/); assert.match(o, /# Bank rules/);
  assert.doesNotMatch(o, /BACKLOG_ITEM/); assert.doesNotMatch(o, /session logs not curated/); assert.doesNotMatch(o, /Claimed by this branch/); assert.doesNotMatch(o, /^Recent session logs \(/m);
  const w = run(bank, repo, 'context', 'works').stdout;
  assert.equal(w.split('# Bank works').length, 2);
  assert.doesNotMatch(w, /BACKLOG_ITEM/); assert.doesNotMatch(w, /Backlog \(/);
  assert.match(w, /\d+ session logs not curated \(oldest 2026-02-01\) → user can run \/curate/);
  assert.doesNotMatch(w, /Recent session logs/);
  const [c, n] = ['Claimed by this branch', 'session logs not curated'].map(s => w.indexOf(s));
  assert.ok(c >= 0 && c < n, `order ${[c, n]}`);
});

test('works drops backlog list; backlog list CLI stays one line per item', () => {
  const bank = tmp(), repo = mkrepo('pi');
  const long = 'L'.repeat(150), exact = 'E'.repeat(100);
  put(bank, 'work/pi/backlog/feat-long.md', `# Long item\n\nIntent: ${long}\n`);
  put(bank, 'work/pi/backlog/feat-empty.md', '# Empty item\n\nIntent:\n');
  put(bank, 'work/pi/backlog/feat-exact.md', `# Exact item\n\nIntent: ${exact}   \n`);
  const w = run(bank, repo, 'context', 'works').stdout;
  assert.equal(w, '');
  const cli = run(bank, repo, 'backlog', 'list').stdout;
  assert.match(cli, /- feat-long: Long item/);
  assert.doesNotMatch(cli, /intent:/);
});

test('works: nudge counts non-noise stubs only', () => {
  const bank = tmp(), repo = mkrepo('pn');
  put(bank, 'work/pn/log/2026-10-20-0900-stub-aaaa1111.md', '# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: a\n');
  assert.doesNotMatch(run(bank, repo, 'context', 'works').stdout, /session logs not curated/);
  put(bank, 'work/pn/log/2026-10-20-0901-stub-bbbb2222.md', '# Log stub (SessionEnd): session left no log\n\nsession: b\nuser turns: 3\ntool uses: 2\n');
  assert.match(run(bank, repo, 'context', 'works').stdout, /0 session logs not curated, 1 stubs → user can run \/curate/);
});

test('works: non-git cwd prints nothing, exit 0', () => {
  const bank = tmp(), day = today();
  put(bank, 'work/wp/backlog/item.md', '# ITEM\n');
  put(bank, 'work/wp/log/2026-03-02-a.md', 'x'); put(bank, 'work/wp/log/2026-02-01-b.md', 'x'); put(bank, `work/wp/log/${day}-0900-recent.md`, 'x');
  const r = run(bank, tmp(), 'context', 'works');
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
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
  assert.ok(o.slice(1).every(l => l.length <= 80)); assert.ok(!o.slice(1).join().includes('stale'), 'invalid_at note has no row'); // o[0] holds the bank.mjs path, which may contain 'stale'
});

test('index: collapses over 120 lines', () => {
  const bank = tmp(), repo = mkrepo('p4');
  for (let i = 0; i < 70; i++) { put(bank, `knowledge/global/n${i}.md`, note('s')); put(bank, `knowledge/p4/m${i}.md`, note('s')); }
  const o = run(bank, repo, 'context', 'index').stdout.trimEnd().split('\n');
  assert.equal(o.length, 73); assert.equal(o[1], '## p4'); assert.equal(o.filter(l => /^- m\d+:/.test(l)).length, 70, 'project rows in full');
  assert.match(o[72], /^- knowledge\/global: 70 notes/); assert.ok(o.slice(1).every(l => l.length <= 80)); assert.ok(!o.includes('## global'), 'global collapsed to one line');
  assert.equal(run(tmp(), repo, 'context', 'index').stdout, ''); // no notes: no header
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

test('work doc write rule routes durable docs via knowledge search without requiring overview', () => {
  const bank = tmp(), repo = mkrepo('acme-svc');
  const proto = run(bank, repo, 'context', 'protocol').stdout;
  const workDoc = proto.slice(proto.indexOf('### Work doc'));
  const iAsk = workDoc.indexOf('needed after the PR merges?');
  const iYes = workDoc.indexOf('Yes (proposal, report, spec, ADR)');
  const iWork = workDoc.indexOf('work/<p>/docs/<item-id>/');
  assert.ok(iAsk >= 0 && iYes > iAsk && iWork > iYes, 'protocol asks post-merge need and routes durable docs before work/<p>/docs/');
  assert.match(workDoc, /`bank search <p> docs`.*owner decisions.*no overview needed/);
  assert.match(workDoc, /repo `docs\/` when it accepts docs PRs, else bank `docs\/<p>\/`/);
  assert.doesNotMatch(workDoc, /overview\.md/);
  // Real search check: without any overview.md, `bank search <p> docs` discovers an owner decision note from another scope.
  put(bank, 'knowledge/global/no-repo-docs-prs.md', '---\nsource: user 2026-11-15 "no docs PRs"\ncreated: 2026-11-15\nsummary: Owner: no repo-docs PRs to acme-svc\n---\nOwner decision: acme-svc takes no repo-docs PRs; durable docs go to bank docs/acme-svc/.\n');
  const sr = run(bank, repo, 'search', '--fts-only', 'acme-svc', 'docs');
  assert.equal(sr.status, 0, sr.stderr);
  assert.match(sr.stdout, /knowledge\/global\/no-repo-docs-prs\.md/);
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const km = readFileSync(join(root, 'protocol/knowledge.md'), 'utf8');
  assert.match(km, /declared docless or taking no docs PRs \(in a knowledge note or overview\)/);
  const wr = readFileSync(join(root, 'commands/curate/agents/curate-writer.md'), 'utf8');
  assert.match(wr, /neither the overview nor any knowledge note \(check `index=`\) says the repo takes no docs or no docs PRs/);
  const ak = readFileSync(join(root, 'agent-skills/audit/audit-knowledge/SKILL.md'), 'utf8');
  assert.match(ak, /`bank search <p> docs`.*owner decisions/);
  const cr = readFileSync(join(root, 'agent-skills/audit/clean-rules/SKILL.md'), 'utf8');
  assert.match(cr, /bank `docs\/<project>\/proposals\/<date>-<slug>\.md` when the repo takes no docs PRs/);
  const gl = run(bank, repo, 'context', 'glossary').stdout;
  const glWork = gl.slice(gl.indexOf('#### Work doc'), gl.indexOf('#### Bank docs'));
  const typeLine = glWork.match(/`<type>` is `([^`]+)`/)?.[1] || '';
  assert.equal(typeLine, 'plan|draft|eval|audit');
  assert.match(gl, /^#### Bank docs[\s\S]*takes no docs PRs/m);
});

test('curate agents: extractor has no in-repo reason; dedup agent is removed', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const ext = readFileSync(join(root, 'commands/curate/agents/curate-extractor.md'), 'utf8');
  assert.ok(!ext.includes('in-repo'), 'curate-extractor.md must not carry the `in-repo` drop reason (repo-grep pre-step owns in-repo evidence)');
  assert.ok(!ext.includes('protocol/knowledge.md'), 'extractor does not receive the knowledge slice: no clause pre-judging');
  assert.ok(!ext.includes("keep"), "extractor has no keep field: stub signals are not curated");
  const dr = readFileSync(join(root, 'commands/curate/agents/curate-drafter.md'), 'utf8');
  assert.match(dr, /"skip": "not-rule"/, 'drafter membership fail skips with not-rule');
  assert.ok(!/Membership[^\n]*no-evidence/.test(dr), 'membership bullet no longer uses no-evidence');
  assert.ok(!existsSync(join(root, 'commands/curate/agents/curate-dedup.md')), 'curate-dedup.md must be gone (dedup role removed from the funnel)');
});

test('curate agents: extractor emits an optional quote; drafter lessons= line documents it', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const ext = readFileSync(join(root, 'commands/curate/agents/curate-extractor.md'), 'utf8');
  assert.match(ext, /\{line, section, claim, label, scope, quote\?\}/, 'candidate schema lists quote?');
  assert.match(ext, /- `quote`[^\n]*user <YYYY-MM-DD> "<text>"/, 'a quote bullet names the shape');
  assert.match(ext, /"label": "lesson"[^\n]*"quote": "user /, 'the example carries one quote');
  const dr = readFileSync(join(root, 'commands/curate/agents/curate-drafter.md'), 'utf8');
  const l = dr.split('\n').find(x => x.startsWith('- `lessons=`'));
  assert.match(l, /quote/, 'lessons= line documents quote');
});

test('curate-drafter: evidence takes a user quote from the claim and an untagged Failures line; curator.md matches', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dr = readFileSync(join(root, 'commands/curate/agents/curate-drafter.md'), 'utf8');
  const ev = dr.split('\n').find(l => l.startsWith('   - Evidence:'));
  assert.ok(ev, 'Evidence bullet exists');
  assert.match(ev, /claim's `quote`/);
  assert.match(ev, /`Failures:` line that cites a file:line or a user quote/);
  assert.match(ev, /no `\(source:/);
  const cur = readFileSync(join(root, 'docs/spec/memory/curator.md'), 'utf8').split('\n').find(l => l.startsWith('- Evidence:'));
  assert.match(cur, /claim's `quote`/);
  assert.match(cur, /carries `\(source: \.\.\.\)`/);
});

test('curate-drafter: an already-covered lesson skips as covered, never no-evidence', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dr = readFileSync(join(root, 'commands/curate/agents/curate-drafter.md'), 'utf8');
  const bullet = n => dr.split('\n').find(l => l.startsWith(`   - ${n}:`));
  assert.match(bullet('Worth'), /"skip": "covered"/);
  assert.match(bullet('Worth'), /a path you did not read is not a cover/, 'drafter reads the covering path before citing it');
  assert.match(bullet('Which skill'), /"skip": "covered"/);
  assert.doesNotMatch(dr, /"skip": "no-evidence", "reason": "covered/);
  assert.doesNotMatch(bullet('Worth'), /no-evidence/);
  assert.match(dr, /\{"target": "rules\/<scope>\/<slug>\.md", "claims": \[[^\]]*\], "skip": "covered", "reason": "covered by <path>"/, 'Output example has a covered entry');
});

test('curate-drafter: a situation that recurs by its nature meets rule condition 1 with one witness (Destination)', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dr = readFileSync(join(root, 'commands/curate/agents/curate-drafter.md'), 'utf8');
  const dest = dr.split('\n').find(l => l.startsWith('   - Destination:'));
  assert.match(dest, /recurs by (its|the) nature[^.]*one witness/, 'Destination bullet carries the recurrence reading');
  const mem = dr.split('\n').find(l => l.startsWith('   - Membership:'));
  assert.doesNotMatch(mem, /recurs by its nature/, 'Membership bullet does not repeat the recurrence sentence');
});

test('curate agents: do-not-capture exclusions in extractor and drafter', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const ext = readFileSync(join(root, 'commands/curate/agents/curate-extractor.md'), 'utf8');
  assert.match(ext, /unresolved failures.*fact/i);
  assert.match(ext, /negative claims about a tool/i);
  assert.ok(!ext.includes('keep'), 'extractor still has no keep field');
  const dr = readFileSync(join(root, 'commands/curate/agents/curate-drafter.md'), 'utf8');
  assert.match(dr, /Do not capture:.*"skip": "not-rule"/);
  assert.match(dr, /unresolved failures/i);
  assert.match(dr, /negative claims about tools/i);
  assert.match(dr, /transient errors/i);
  assert.match(dr, /one-off task narratives/i);
  assert.match(dr, /loaded_skills/);
  assert.match(dr, /prefer an EDIT of that loaded skill/i);
});

test('curate-writer: single session, no overview writes, pointer skip, manifest output', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const wr = readFileSync(join(root, 'commands/curate/agents/curate-writer.md'), 'utf8');
  const sk = readFileSync(join(root, 'commands/curate/SKILL.md'), 'utf8');
  const rf = readFileSync(join(root, 'commands/curate/references/report-format.md'), 'utf8');
  assert.match(wr, /^model: sonnet$/m, 'writer is one sonnet session (commit a3e8bce)');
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
  assert.match(wr, /all facts about one subject/, 'subject notes (knowledge clause 3)');
  assert.match(wr, /never the log path itself/, 'source from the Fact line, not the log');
  assert.match(wr, /write\/manifest\.json/, 'manifest output path');
  assert.match(wr, /status.*new\|updated\|skip/, 'manifest statuses new | updated | skip');
});

test('curate-drafter: reads decisions= slice, not the ledger', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dr = readFileSync(join(root, 'commands/curate/agents/curate-drafter.md'), 'utf8');
  const sk = readFileSync(join(root, 'commands/curate/SKILL.md'), 'utf8');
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
  put(bank, 'work/p5/backlog/big.md', 'Intent: ' + 'x'.repeat(15000));
  put(bank, 'work/p5/backlog/big.claim', `${br}\n`);
  const r = run(bank, repo, 'context', 'works');
  assert.equal(r.status, 0); assert.ok(r.stdout.length <= 10000);
  assert.match(run(bank, repo, 'check').stdout, /context works \(p5\): \d+ chars, limit 10000/);
});

test('check: works output over OUT_WARN warns', () => {
  const bank = tmp(), repo = mkrepo('p6'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/p6/backlog/big.md', 'Intent: ' + 'x'.repeat(9200));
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

test('rules --global loads every rule uncapped', () => {
  const bank = tmp(), repo = mkrepo('p6');
  put(bank, 'rules/global/big.md', FM + 'x'.repeat(30000) + '\nTAIL MARK\n');
  put(bank, 'rules/global/small.md', FM + 'SMALL RULE BODY\n');
  const r = run(bank, repo, 'context', 'rules', '--global'), o = r.stdout;
  assert.equal(r.status, 0);
  assert.match(o, /TAIL MARK/); assert.match(o, /SMALL RULE BODY/);
  assert.doesNotMatch(o, /not loaded/); assert.doesNotMatch(o, /truncated/);
  assert.ok(o.length > 30000, `length ${o.length}`);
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
  assert.ok(!('OC_MAX' in ctx) && !('CONTEXT_MAX' in ctx));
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

test('context rules loads all rules', () => {
  const bank = tmp(), repo = mkrepo('pb'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/pb/backlog/a1.md', '---\ntitle: item a\n---\nbody\n');
  put(bank, 'work/pb/backlog/mine.md', '---\ntitle: item mine\n---\nIntent: CLAIMED-BODY\n'); put(bank, 'work/pb/backlog/mine.claim', `${br}\n`);
  put(bank, 'work/pb/log/2026-10-21-0900-alpha.md', 'x\n');
  const each = Math.floor(9500 / 4); // rules total ~9500: below the 10000 cap
  for (const [n, c] of [['a', 'x'], ['b', 'y'], ['c', 'z'], ['d', 'w']]) put(bank, `rules/pb/${n}.md`, `RULE-${n.toUpperCase()}\n` + c.repeat(each) + '\n');
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0);
  for (const m of ['RULE-A', 'RULE-B', 'RULE-C', 'RULE-D']) assert.ok(o.includes(m), `missing ${m}`);
  assert.doesNotMatch(o, /not loaded/);
  assert.doesNotMatch(o, /CLAIMED-BODY|Backlog \(|^Recent session logs \(|session logs not curated/m); // work state is in `context works`, never in rules
  assert.ok(o.length > 9000 && o.length < 10000, `length ${o.length}`);
  const w = run(bank, repo, 'context', 'works'); // works is independent of rules pressure
  assert.equal(w.status, 0);
  assert.ok(w.stdout.includes('CLAIMED-BODY'), 'works missing CLAIMED-BODY');
  assert.doesNotMatch(w.stdout, /RULE-|not loaded|Backlog \(|item a/);
});

test('context rules loads 340 one-line rules', () => {
  const bank = tmp(), repo = mkrepo('pc'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/pc/backlog/mine.md', '---\ntitle: item mine\n---\nIntent: CLAIMED-BODY\n'); put(bank, 'work/pc/backlog/mine.claim', `${br}\n`);
  for (let i = 0; i < 6; i++) put(bank, `work/pc/log/2026-10-2${i}-0900-s${i}.md`, 'x\n');
  for (let i = 0; i < 340; i++) put(bank, `rules/pc/r${String(i).padStart(3, '0')}.md`, `Rule number ${i} one line.\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0);
  for (let i = 0; i < 340; i++) assert.ok(o.includes(`Rule number ${i} one line.`), `missing rule ${i}`);
  assert.doesNotMatch(o, /not loaded/); assert.doesNotMatch(o, /CLAIMED-BODY|Run curate now/); // work state is in `context works`
  assert.ok(o.length > 8000 && o.length < 10000, `length ${o.length}`);
  const w = run(bank, repo, 'context', 'works').stdout;
  assert.match(w, /CLAIMED-BODY/); assert.doesNotMatch(w, /Run curate now/);
});

test('context rules loads 125 plain rules', () => {
  const bank = tmp(), repo = mkrepo('pd');
  for (let i = 0; i < 125; i++) put(bank, `rules/pd/r${String(i).padStart(3, '0')}.md`, `---\nsource: ci run ${1000 + i}\ncreated: 2026-01-11\n---\nLESSON-${i} run the formatter before pushing.\n(${i}) Context: seen in review.\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0);
  assert.ok(o.length > 9000 && o.length < 10000, `length ${o.length}`);
  let at = -1;
  for (let i = 0; i < 125; i++) { const x = o.indexOf(`LESSON-${i} `); assert.ok(x > at, `LESSON-${i} missing or out of order`); at = x; }
  assert.doesNotMatch(o, /not loaded/);
});

test('cap: under 10000 chars, marker, no split surrogate', async () => {
  const { cap } = await import('../infra/fs.mjs');
  const o = cap('x'.repeat(9912) + '😀'.repeat(50));
  assert.ok(o.length < 10000); assert.match(o, /\[truncated to output cap\]/);
  assert.doesNotMatch(o, /[\ud800-\udbff](?![\udc00-\udfff])/);
});

test('rules over the output cap: never cut mid-rule; each rule past the cap is named by path to Read', () => {
  const bank = tmp(), repo = mkrepo('p9');
  for (let i = 0; i < 12; i++) put(bank, `rules/p9/r${String(i).padStart(2, '0')}.md`, FM + `RULE-${i}-START ${'x'.repeat(1000)} RULE-${i}-END\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0); assert.ok(o.length < 10000, `length ${o.length}`);
  assert.doesNotMatch(o, /\[truncated to output cap\]/);
  for (let i = 0; i < 12; i++) {
    const shown = o.includes(`RULE-${i}-START`), listed = o.includes(join(bank, 'rules', 'p9', `r${String(i).padStart(2, '0')}.md`));
    assert.ok(shown !== listed, `rule ${i}: shown ${shown}, listed ${listed}`);
    if (shown) assert.ok(o.includes(`RULE-${i}-END`), `rule ${i} cut mid-rule`);
  }
});

test('a rule with an empty body prints no blank block', () => {
  const bank = tmp(), repo = mkrepo('pe');
  put(bank, 'rules/pe/e.md', FM); put(bank, 'rules/pe/g.md', FM + 'GOOD\n');
  const o = run(bank, repo, 'context', 'rules').stdout;
  assert.match(o, /GOOD/); assert.ok(!o.includes('\n\n\n'), JSON.stringify(o));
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
    assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.match(r.stderr, /usage: bank context <rules \[--global\] \| works \| index \| skills \| glossary \| protocol \| agent <role>/);
  }
});

test('context: guards is not a context sub', () => {
  const r = run(tmp(), mkrepo('p'), 'context', 'guards');
  assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.match(r.stderr, /usage: bank context </);
});

test('decision ledger: no stale rules/declined.jsonl references', () => {
  const bank = tmp(), repo = mkrepo('p-ledger');
  const gl = run(bank, repo, 'context', 'glossary').stdout;
  assert.doesNotMatch(gl, /Declined ledger/);
  const pr = run(bank, repo, 'context', 'protocol').stdout;
  assert.doesNotMatch(pr, /rules\/declined\.jsonl/);
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const paths = ['protocol', 'agent-skills', 'commands', 'docs/spec', 'docs/map.md', 'bin/*.mjs', 'eval',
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
  assert.match(wr.stdout, /## Where behaviour facts live/);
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
  assert.match(dr.stdout, /<!-- protocol\/rule-skill\.md -->/);
  assert.match(dr.stdout, /## File boundaries/, 'drafter slice carries the rule-skill body section');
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

test('context off/on/status: switch gates rules, works, index, skills; glossary and protocol stay on', () => {
  const bank = tmp(), repo = mkrepo('swp');
  put(bank, 'rules/swp/r.md', 'PROJECT RULE\n');
  put(bank, 'knowledge/swp/n.md', note('a note'));
  const out = sub => run(bank, repo, 'context', sub).stdout, ctl = (...a) => run(bank, repo, 'context', ...a);
  assert.match(out('index'), /a note/);
  assert.match(ctl('status').stdout, /off: none; on: rules, index, skills, works/);
  const r = ctl('off', 'index', 'works');
  assert.equal(r.status, 0); assert.match(r.stdout, /off: index, works; on: rules, skills; applies at the next/);
  assert.equal(out('index'), ''); assert.equal(out('works'), '');
  assert.match(out('rules'), /PROJECT RULE/); // rules still on
  assert.match(out('glossary'), /# Bank glossary/); assert.match(out('protocol'), /# Memory bank protocol/);
  assert.match(ctl('on', 'index').stdout, /off: works; on: rules, index, skills/);
  assert.match(out('index'), /a note/); assert.equal(out('works') === '', true);
  ctl('off'); for (const s of ['rules', 'works', 'index', 'skills']) assert.equal(out(s), '', s);
  assert.match(out('glossary'), /# Bank glossary/);
  ctl('on'); assert.match(out('index'), /a note/);
  const bad = ctl('off', 'protocol'); assert.equal(bad.status, 0); assert.match(bad.stderr, /unknown context name protocol/);
  assert.match(out('protocol'), /# Memory bank protocol/);
});

// works cleanup block: fixtures for Task 9. Repo `rp` on branch feat-me; worktrees are siblings under one tmp dir.
const wtAdd = (repo, name, ...a) => { const p = join(tmp(), name); g(repo, 'worktree', 'add', '-q', ...a.map(x => x === '@' ? p : x)); return p; };
const fakeGhLog = () => {
  const bin = join(tmp(), 'bin'), log = join(tmp(), 'gh.log');
  mkdirSync(bin); writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho called >> "$GH_LOG"\nexit 1\n'); chmodSync(join(bin, 'gh'), 0o755);
  return { bin, log };
};
const worksIn = (bank, repo, extra = {}) => spawnSync('node', [SCRIPT, 'context', 'works'], { env: mkEnv(tmp(), { MEMORY_BANK: bank, ...extra }), cwd: repo, encoding: 'utf8' });
const cacheEntry = (pr, prState) => ({ pr, prState, base: 'main', at: '2026-11-08T10:00:00.000Z', ghOk: true });

test('works: worktree cleanup lines (done item, without item); no backlog list, no idle link, no gh call', () => {
  const bank = tmp(), repo = mkrepo('rp', 'main'), cd = realpathSync(join(repo, '.git')), gh = fakeGhLog();
  g(repo, 'checkout', '-q', '-b', 'feat-me');
  const link = (id, br, co = cd) => put(bank, `work/rp/backlog/${id}.claim`, `${br}\ncheckout: ${co}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/rp/backlog/r.md', '# r\n'); link('r', 'feat-r'); wtAdd(repo, 'wt-r', '-b', 'feat-r', '@');
  put(bank, 'work/rp/backlog/i.md', '# i\n'); link('i', 'feat-old', '/nonexistent');
  put(bank, 'work/rp/backlog/f.md', '# f\n');
  put(bank, 'work/rp/backlog/l.md', '# l\n'); link('l', 'feat-l'); wtAdd(repo, 'wt-l', '-b', 'feat-l', '@');
  put(bank, '.cache/backlog-sync.json', JSON.stringify({ 'rp/r': cacheEntry(7, 'OPEN') }));
  const orphan = wtAdd(repo, 'wt-orphan', '-b', 'feat-orphan', '@'), wtDone = wtAdd(repo, 'wt-done', '-b', 'feat-d', '@'), det = wtAdd(repo, 'wt-det', '--detach', '@');
  put(bank, 'work/rp/backlog/done/d-2026-11-05.md', '# d\nDone: PR 3 merged 2026-11-05, branch feat-d\n');
  put(bank, 'work/rp/backlog/done/old-2026-10-01.md', '# old\nDone: closed by hand\n'); // legacy: no branch tail
  put(bank, 'work/rp/backlog/done/l0-2026-11-01.md', '# l0\nDone: PR 1 merged 2026-11-01, branch feat-l\n'); // branch now used by live item l
  const r = worksIn(bank, repo, { PATH: gh.bin + ':' + BASE, GH_LOG: gh.log }), w = r.stdout;
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(w, /Backlog \(|^- r |^- i |^- f$|^- l /m);
  assert.doesNotMatch(w, /idle link:/);
  assert.match(w, /^Cleanup \(commands in the protocol\):$/m);
  assert.match(w, new RegExp(`^worktree without item: ${orphan} \\(feat-orphan\\)$`, 'm'));
  assert.match(w, new RegExp(`^worktree of done item: ${wtDone} \\(d\\)$`, 'm'));
  assert.equal(w.split(wtDone).length, 2, 'matching both rules: listed once');
  assert.doesNotMatch(w, /without item: [^\n]*wt-done/);
  assert.doesNotMatch(w, /of done item: [^\n]*(wt-det|wt-l|wt-r)/); // detached never matches; live-linked done branch skipped
  assert.doesNotMatch(w, /of done item: [^\n]*\((old|l0)\)/);
  assert.match(w, new RegExp(`^worktree without item: ${det} \\(detached\\)$`, 'm'));
  assert.doesNotMatch(w, /wt-l|wt-r|feat-me\)/); // linked worktrees and the current branch never listed
  assert.doesNotMatch(w, new RegExp(`worktree [a-z ]+: ${repo}`)); // main worktree never listed
  assert.equal(existsSync(gh.log), false);
});

test('works: no cleanup header without cleanup lines; non-git cwd gives none', () => {
  const bank = tmp(), repo = mkrepo('rs', 'main');
  put(bank, 'work/rs/backlog/x.md', '# x\n');
  assert.doesNotMatch(worksIn(bank, repo).stdout, /Cleanup/);
});

test('works: unreadable backlog dir prints backlog: unavailable', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const bank = tmp(), repo = mkrepo('rt', 'main'), d = join(bank, 'work/rt/backlog');
  put(bank, 'work/rt/backlog/x.md', '# x\n');
  chmodSync(d, 0o000);
  try { assert.match(worksIn(bank, repo).stdout, /backlog: unavailable/); } finally { chmodSync(d, 0o755); }
});

const dayName = n => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('works: omits done-parent and done-Todo cleanup lines', () => {
  const bank = tmp(), repo = mkrepo('ru', 'main'), today = dayName(0);
  g(repo, 'checkout', '-q', '-b', 'feat-me');
  put(bank, 'work/ru/backlog/par.md', '# P\n');
  put(bank, 'work/ru/backlog/done/c1-2026-11-05.md', '# c1\nParent: par\nDone: x\n');
  put(bank, `work/ru/backlog/done/x-${today}.md`, '# x\nDone: PR 1 merged\nTodo:\n- [ ] merge step\n');
  const w = worksIn(bank, repo).stdout;
  assert.doesNotMatch(w, /all children done|has open Todo:|Cleanup/);
});

test('works: cleanup block has its own limit of 10 lines', () => {
  const bank = tmp(), repo = mkrepo('rx', 'main');
  g(repo, 'checkout', '-q', '-b', 'feat-me');
  put(bank, 'work/rx/backlog/x.md', '# x\n');
  for (let n = 0; n < 12; n++) wtAdd(repo, `o${n}`, '-b', `feat-o${n}`, '@');
  const block = worksIn(bank, repo).stdout.split('Cleanup (commands in the protocol):\n')[1].split('\n\n')[0].trim().split('\n');
  assert.equal(block.length, 11); assert.equal(block.at(-1), '…2 more cleanup lines');
});

test('works: explicit status lanes, assignee, waits-on and drift on claimed item only; other items omitted', () => {
  const bank = tmp(), repo = mkrepo('stx', 'main'), cd = realpathSync(join(repo, '.git'));
  const wt = wtAdd(repo, 'wt-me', '-b', 'feat-me', '@');
  put(bank, 'work/stx/backlog/mine.md', '---\nkind: feat\nstatus: ready\nassignee: antigravity\n---\n# Mine\nIntent: ship mine\n');
  put(bank, 'work/stx/backlog/mine.claim', `feat-me\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/stx/backlog/run-bad.md', '---\nkind: fix\nstatus: running\nassignee: claude\n---\n# Run Bad\nIntent: fix it\n');
  put(bank, 'work/stx/backlog/wait-item.md', '---\nkind: feat\nstatus: todo\nwaits-on: other\n---\n# Wait Item\nIntent: later\n');
  put(bank, 'work/stx/backlog/rdy-item.md', '---\nkind: feat\nstatus: ready\nassignee: opencode\n---\n# Rdy Item\nIntent: go\nTodo:\n- [ ] wait (blocked: false)\n- [ ] run when green\n');
  const w = worksIn(bank, wt).stdout;
  assert.match(w, /Claimed by this branch: work\/stx\/backlog\/mine\.md\n# Mine\nStatus: ready @antigravity \[drift: in worktree\]\nIntent: ship mine/);
  assert.doesNotMatch(w, /Backlog \(|run-bad|rdy-item|wait-item|\[blocked\]|\[parked/);
});

test('works: review-fix loop on claimed item has no drift; other items omitted', () => {
  const bank = tmp(), repo = mkrepo('sty', 'main'), cd = realpathSync(join(repo, '.git'));
  const wtFix = wtAdd(repo, 'wt-fix', '-b', 'feat-fix', '@');
  wtAdd(repo, 'wt-rev', '-b', 'feat-rev', '@');
  put(bank, 'work/sty/backlog/fix-loop.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# Fix Loop\nIntent: finish fix\n');
  put(bank, 'work/sty/backlog/fix-loop.claim', `feat-fix\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/sty/backlog/rev-closed.md', '---\nkind: fix\nstatus: review\nassignee: claude\n---\n# Rev Closed\nIntent: close check\n');
  put(bank, 'work/sty/backlog/rev-closed.claim', `feat-rev\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/sty/backlog/run-nowt.md', '---\nkind: feat\nstatus: running\nassignee: opencode\n---\n# Run Nowt\nIntent: missing wt\n');
  put(bank, 'work/sty/backlog/run-nowt.claim', `feat-nowt\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, '.cache/backlog-sync.json', JSON.stringify({
    'sty/fix-loop': cacheEntry(15, 'OPEN'),
    'sty/rev-closed': cacheEntry(12, 'CLOSED'),
    'sty/run-nowt': cacheEntry(16, 'OPEN'),
  }));
  const w = worksIn(bank, wtFix).stdout;
  assert.match(w, /Claimed by this branch: work\/sty\/backlog\/fix-loop\.md\n# Fix Loop\nStatus: running @antigravity\nIntent: finish fix/);
  assert.doesNotMatch(w, /rev-closed|run-nowt|Backlog \(/);
});

test('works: claimed item prints only title, Intent, open todos and pointer; Notes and done todos omitted', () => {
  const bank = tmp(), repo = mkrepo('ry', 'main');
  g(repo, 'checkout', '-q', '-b', 'feat-me');
  put(bank, 'work/ry/backlog/big.md', '# big\nIntent: finish big item\nTodo:\n- [ ] open step 1\n- [x] done step 2\n- [ ] open step 3\n## Notes\nNOTE_LATE\n');
  put(bank, 'work/ry/backlog/big.claim', 'feat-me\n');
  const w = worksIn(bank, repo).stdout;
  assert.match(w, /Claimed by this branch: work\/ry\/backlog\/big\.md\n# big\nIntent: finish big item\n- \[ \] open step 1\n- \[ \] open step 3\nNotes: read ## Notes in work\/ry\/backlog\/big\.md for item context; read Handoff: in the previous session log \(bank recent\) when you need the last handoff\./);
  assert.doesNotMatch(w, /done step 2/);
  assert.doesNotMatch(w, /NOTE_LATE/);
});

test('works: claimed item edge cases - no Todo section, no Intent, empty body', () => {
  const bank = tmp(), repo = mkrepo('rye', 'main');
  g(repo, 'checkout', '-q', '-b', 'feat-edge');
  put(bank, 'work/rye/backlog/notodo.md', '# No Todo\nIntent: just intent\n');
  put(bank, 'work/rye/backlog/notodo.claim', 'feat-edge\n');
  let w = worksIn(bank, repo).stdout;
  assert.match(w, /Claimed by this branch: work\/rye\/backlog\/notodo\.md\n# No Todo\nIntent: just intent\nNotes: read ## Notes in work\/rye\/backlog\/notodo\.md for item context; read Handoff: in the previous session log \(bank recent\) when you need the last handoff\./);
  assert.doesNotMatch(w, /- \[ \]/);

  put(bank, 'work/rye/backlog/nointent.md', '# No Intent\nTodo:\n- [ ] only step\n');
  put(bank, 'work/rye/backlog/nointent.claim', 'feat-edge\n');
  rmSync(join(bank, 'work/rye/backlog/notodo.claim'), { force: true });
  w = worksIn(bank, repo).stdout;
  assert.match(w, /Claimed by this branch: work\/rye\/backlog\/nointent\.md\n# No Intent\n- \[ \] only step\nNotes: read ## Notes in work\/rye\/backlog\/nointent\.md for item context; read Handoff: in the previous session log \(bank recent\) when you need the last handoff\./);
  assert.doesNotMatch(w, /Intent:/);

  put(bank, 'work/rye/backlog/empty.md', '');
  put(bank, 'work/rye/backlog/empty.claim', 'feat-edge\n');
  rmSync(join(bank, 'work/rye/backlog/nointent.claim'), { force: true });
  w = worksIn(bank, repo).stdout;
  assert.match(w, /Claimed by this branch: work\/rye\/backlog\/empty\.md\nNotes: read ## Notes in work\/rye\/backlog\/empty\.md for item context; read Handoff: in the previous session log \(bank recent\) when you need the last handoff\./);
  assert.doesNotMatch(w, /Claimed by this branch:.*\n\n.*Notes:/);
});

test('works: cleanup failure drops only the cleanup block, claimed item stays', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const bank = tmp(), repo = mkrepo('rz', 'main'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim(), d = join(bank, 'work/rz/backlog/done');
  put(bank, 'work/rz/backlog/x.md', '# x\n');
  put(bank, 'work/rz/backlog/x.claim', `${br}\n`);
  put(bank, 'work/rz/backlog/done/a-2026-11-05.md', '# a\n');
  chmodSync(d, 0o000);
  try {
    const w = worksIn(bank, repo).stdout;
    assert.match(w, /Claimed by this branch: work\/rz\/backlog\/x\.md/);
    assert.doesNotMatch(w, /backlog: unavailable/);
    assert.doesNotMatch(w, /Cleanup/);
  } finally { chmodSync(d, 0o755); }
});

// subagent group: second state file context-off-subagent; `context subagent --cli claude|opencode` owns the policy
test('context subagent: own switch, independent of the main switch; works is rejected; status shows both lines', () => {
  const bank = tmp(), repo = mkrepo('sub1');
  put(bank, 'rules/sub1/r.md', 'PROJECT RULE\n');
  const ctl = (...a) => run(bank, repo, 'context', ...a), sub = () => ctl('subagent', '--cli', 'opencode').stdout;
  assert.match(sub(), /PROJECT RULE/);
  const st = ctl('status').stdout;
  assert.match(st, /off: none; on: rules, index, skills, works/); assert.match(st, /subagent off: none; on: rules, skills/);
  const r = ctl('off', '--subagent', 'rules');
  assert.match(r.stdout, /subagent off: rules; on: skills; applies at the next subagent start/);
  assert.equal(sub(), ''); assert.match(ctl('rules').stdout, /PROJECT RULE/);
  assert.match(ctl('status').stdout, /subagent off: rules; on: skills/);
  assert.match(ctl('on', 'rules', '--subagent').stdout, /subagent off: none; on: rules, skills/);
  assert.match(sub(), /PROJECT RULE/);
  ctl('off', 'rules'); assert.match(sub(), /PROJECT RULE/, 'main off does not hide from subagent'); ctl('on');
  const w = ctl('off', '--subagent', 'works'); assert.equal(w.status, 0); assert.match(w.stderr, /bank: works never goes to subagents/);
  const u = ctl('off', '--subagent', 'index'); assert.match(u.stderr, /unknown context name index; use rules \| skills/);
  assert.match(ctl('off', '--subagent').stdout, /subagent off: rules, skills; on: none/); // no names = all subagent parts
  assert.equal(sub(), ''); assert.match(ctl('status').stdout, /^main off: none; on: rules, index, skills, works/m);
  assert.equal(readFileSync(join(bank, '.cache/context-off-subagent'), 'utf8'), 'rules\nskills\n');
  assert.equal(readFileSync(join(bank, '.cache/context-off'), 'utf8'), '', 'main file untouched by subagent writes');
});

test('context subagent --cli claude: JSON, project rules only; opencode: plain text with global rules; JSON round-trips', () => {
  const bank = tmp(), repo = mkrepo('sub2'), body = 'PROJECT RULE "quotes"\nline two đ\n';
  put(bank, 'rules/sub2/r.md', body); put(bank, 'rules/global/g.md', 'GLOBAL RULE\n');
  const c = run(bank, repo, 'context', 'subagent', '--cli', 'claude');
  assert.equal(c.status, 0);
  const j = JSON.parse(c.stdout);
  assert.equal(j.hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.ok(j.hookSpecificOutput.additionalContext.includes('PROJECT RULE "quotes"\nline two đ'));
  assert.doesNotMatch(c.stdout, /GLOBAL RULE/);
  const o = run(bank, repo, 'context', 'subagent', '--cli', 'opencode').stdout;
  assert.match(o, /PROJECT RULE/); assert.match(o, /GLOBAL RULE/); assert.doesNotMatch(o, /^\{/);
  const np = run(bank, tmp(), 'context', 'subagent', '--cli', 'opencode').stdout; // no project: skills empty, project rule absent, global rule stays
  assert.match(np, /GLOBAL RULE/); assert.doesNotMatch(np, /PROJECT RULE|# SKILLS:/);
  const nb = run(join(tmp(), 'nobank'), repo, 'context', 'subagent', '--cli', 'claude');
  assert.equal(nb.status, 0); assert.equal(nb.stdout, '');
});

test('context subagent --cli claude: over the cap drops skills first, one stderr warning; skills ride along when it fits', () => {
  const bank = tmp(), repo = mkrepo('sub3');
  put(bank, 'skills/sub3/a-skill/SKILL.md', skill('a-skill', 'first one'));
  put(bank, 'rules/sub3/r.md', 'SHORT RULE\n');
  const ok = run(bank, repo, 'context', 'subagent', '--cli', 'claude');
  assert.match(JSON.parse(ok.stdout).hookSpecificOutput.additionalContext, /SHORT RULE[\s\S]*# SKILLS:[\s\S]*a-skill/); assert.equal(ok.stderr, '');
  put(bank, 'rules/sub3/r.md', 'BIG RULE ' + 'x'.repeat(9800) + '\n');
  const r = run(bank, repo, 'context', 'subagent', '--cli', 'claude'), t = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.ok(t.length < 10000, String(t.length)); assert.match(t, /BIG RULE/); assert.doesNotMatch(t, /# SKILLS:/);
  assert.equal(r.stderr.trim().split('\n').length, 1); assert.match(r.stderr, /bank: /);
});

test('context subagent: all parts off prints nothing; missing --cli prints usage on stderr', () => {
  const bank = tmp(), repo = mkrepo('sub4');
  put(bank, 'rules/sub4/r.md', 'PROJECT RULE\n');
  run(bank, repo, 'context', 'off', '--subagent');
  for (const cli of ['claude', 'opencode']) assert.equal(run(bank, repo, 'context', 'subagent', '--cli', cli).stdout, '');
  const m = run(bank, repo, 'context', 'subagent'); assert.equal(m.status, 0); assert.equal(m.stdout, ''); assert.match(m.stderr, /usage: bank context subagent --cli <claude\|opencode\|agy>/);
  const b = run(bank, repo, 'context', 'subagent', '--cli', 'vim'); assert.match(b.stderr, /usage: bank context subagent/);
});

// Curate notice in `context works`: seam = CLI `context works` on a fixture bank (status.json / bg-skip.json under .cache/curate).
const DAY = 864e5;
const curateFx = (proj = 'cn') => {
  const bank = tmp(), repo = mkrepo(proj), cache = join(bank, '.cache/curate');
  const status = (run, s) => put(bank, `.cache/curate/${run}/status.json`, JSON.stringify({ project: proj, ...s }));
  const skip = (s, at = Date.now()) => put(bank, '.cache/curate/bg-skip.json', JSON.stringify({ project: proj, at, ...s }));
  const works = () => { const r = run(bank, repo, 'context', 'works'); assert.equal(r.status, 0); return r.stdout; };
  return { bank, cache, status, skip, works };
};
const AGO3D = () => Date.now() - 3 * DAY - 36e5;

test('works notice: ready run shows id and age in days and paused clause', () => {
  const f = curateFx(); f.status('20261105-100000-cn', { state: 'ready', at: AGO3D() });
  assert.match(f.works(), /curate run 20261105-100000-cn ready \(3d\) - run \/curate review - background curate paused/);
});
test('works notice: failed run shows step and age', () => {
  const f = curateFx(); f.status('20261108-100000-cn', { state: 'failed', step: 'extract', at: Date.now() - 2 * 36e5 - 6e4 });
  assert.match(f.works(), /bg curate failed: extract \(2h ago\)/);
});
test('works notice: skip record shows reason and age', () => {
  const f = curateFx(); f.skip({ reason: 'no-key' }, Date.now() - 40 * 6e4 - 6e3);
  assert.match(f.works(), /bg curate skipped: no-key \(40m ago\)/);
});
test('works notice: ready plus skip shows only ready', () => {
  const f = curateFx(); f.status('20261105-100000-cn', { state: 'ready', at: AGO3D() }); f.skip({ reason: 'no-key' });
  const o = f.works(); assert.match(o, /ready \(3d\)/); assert.doesNotMatch(o, /skipped/);
});
test('works notice: corrupt status.json shows nothing, exit 0', () => {
  const f = curateFx(); put(f.bank, '.cache/curate/20261105-100000-cn/status.json', '{nope');
  assert.doesNotMatch(f.works(), /curate run|bg curate/);
});
test('works notice: another project\'s failed run or skip shows with its project', () => {
  const f = curateFx(); f.status('20261105-100000-zz', { state: 'failed', step: 'x', at: Date.now() - 6e4, project: 'zz' });
  assert.match(f.works(), /bg curate failed: x \(1m ago\) \(project zz\)/);
  const g = curateFx(); g.skip({ reason: 'no-key', project: 'zz' }, Date.now() - 40 * 6e4 - 6e3);
  assert.match(g.works(), /bg curate skipped: no-key \(40m ago\) \(project zz\)/);
  const h = curateFx(); h.skip({ reason: 'no-key', project: null }, Date.now() - 40 * 6e4 - 6e3);
  assert.match(h.works(), /bg curate skipped: no-key \(40m ago\)$/m);
});
test('works notice: a ready run of another project or a manual run shows with its project', () => {
  const f = curateFx(); f.status('20261105-100000-zz', { state: 'ready', at: AGO3D(), project: 'zz' });
  assert.match(f.works(), /curate run 20261105-100000-zz ready \(3d\) - run \/curate review - background curate paused \(project zz\)/);
  const g = curateFx(); g.status('20261105-100000-cn', { state: 'ready', at: AGO3D(), manual: true });
  assert.match(g.works(), /curate run 20261105-100000-cn ready \(3d\) - run \/curate review - background curate paused$/m);
});
test('works notice: non-git cwd shows the global ready notice with its project; no run shows nothing', () => {
  const f = curateFx(); f.status('20261105-100000-zz', { state: 'ready', at: AGO3D(), project: 'zz' });
  const r = run(f.bank, tmp(), 'context', 'works');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /curate run 20261105-100000-zz ready \(3d\) - run \/curate review - background curate paused \(project zz\)/);
  const e = run(curateFx().bank, tmp(), 'context', 'works');
  assert.equal(e.status, 0); assert.equal(e.stdout, '');
});
test('works notice: 2+ ready runs show one count line with the projects and paused clause; 1 has single line', () => {
  const f = curateFx('cn'); f.status('20261105-100000-aa', { state: 'ready', at: AGO3D(), project: 'my-a' });
  assert.match(f.works(), /curate run 20261105-100000-aa ready \(3d\) - run \/curate review - background curate paused \(project my-a\)/);
  f.status('20261106-100000-bb', { state: 'ready', at: AGO3D(), project: 'b' });
  const two = f.works();
  assert.match(two, /^2 curate runs ready \(projects my-a, b\) - run \/curate review - background curate paused$/m);
  f.status('20261107-100000-cc', { state: 'ready', at: AGO3D(), project: 'cn' });
  f.status('20261107-110000-dd', { state: 'ready', at: AGO3D(), project: 'dn' });
  f.status('20261107-120000-ee', { state: 'ready', at: AGO3D(), project: 'en' });
  assert.match(f.works(), /^5 curate runs ready \(projects my-a, b, cn, dn, en\) - run \/curate review - background curate paused$/m);
  const g = run(f.bank, tmp(), 'context', 'works');
  assert.equal(g.status, 0);
  assert.match(g.stdout, /^5 curate runs ready \(projects my-a, b, cn, dn, en\) - run \/curate review - background curate paused$/m);
});
test('works notice: skip older than 24 h shows nothing', () => {
  const f = curateFx(); f.skip({ reason: 'no-key' }, Date.now() - DAY - 6e4);
  assert.doesNotMatch(f.works(), /bg curate/);
});

test('context commands with missing bank: every block is absent and exits 0', () => {
  const missing = join(tmp(), 'nobank'), repo = mkrepo('mb');
  for (const args of [['glossary'], ['protocol'], ['index'], ['rules'], ['rules', '--global'], ['works'], ['skills']]) {
    const r = run(missing, repo, 'context', ...args);
    assert.equal(r.status, 0, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
  const bank = tmp();
  put(bank, 'rules/global/g.md', FM + 'GLOBAL\n');
  assert.match(run(bank, repo, 'context', 'rules', '--global').stdout, /GLOBAL/);
});

test('context subagent with missing bank: prints nothing for claude and opencode, exits 0', () => {
  const missing = join(tmp(), 'nobank'), repo = mkrepo('mb-sub');
  for (const cli of ['claude', 'opencode']) {
    const r = run(missing, repo, 'context', 'subagent', '--cli', cli);
    assert.equal(r.status, 0, cli);
    assert.equal(r.stdout, '', cli);
    assert.equal(r.stderr, '', cli);
  }
});

test('context: unknown or missing sub prints usage to stderr and exits 0 with empty stdout', () => {
  const bank = tmp(), repo = mkrepo('csub');
  for (const args of [[], ['bogus']]) {
    const r = run(bank, repo, 'context', ...args);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^usage: bank context </);
  }
});

test('context: exception inside sub prints failed line on stdout and exits 0', () => {
  const bank = tmp(), repo = mkrepo('cexc');
  put(bank, 'rules/global', 'not a directory\n');
  put(bank, 'knowledge/cexc', 'not a directory\n');
  const rr = run(bank, repo, 'context', 'rules', '--global');
  assert.equal(rr.status, 0);
  assert.equal(rr.stderr, '');
  assert.match(rr.stdout, /^bank: context rules failed: /);
  const ri = run(bank, repo, 'context', 'index');
  assert.equal(ri.status, 0);
  assert.equal(ri.stderr, '');
  assert.match(ri.stdout, /^bank: context index failed: /);
});

test('context off/on: unknown name prints valid names on stderr, exits 0, and leaves list unchanged', () => {
  const bank = tmp(), repo = mkrepo('cunk');
  assert.equal(run(bank, repo, 'context', 'off', 'works').status, 0);
  const before = readFileSync(join(bank, '.cache/context-off'), 'utf8');
  for (const verb of ['off', 'on']) {
    const r = run(bank, repo, 'context', verb, 'bogus');
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /unknown context name bogus; use rules \| index \| skills \| works/);
    assert.equal(readFileSync(join(bank, '.cache/context-off'), 'utf8'), before);
  }
});

test('context off/on/status: missing bank prints NO_BANK on stdout and exits 0', () => {
  const missing = join(tmp(), 'nobank-sw'), repo = mkrepo('cnb');
  for (const args of [['status'], ['off', 'works'], ['on', 'works']]) {
    const r = run(missing, repo, 'context', ...args);
    assert.equal(r.status, 0, args.join(' '));
    assert.equal(r.stderr, '', args.join(' '));
    assert.match(r.stdout, /^bank: no bank at /, args.join(' '));
  }
});

test('context off/on: write failure prints failed line on stdout, exits 0, and keeps previous list', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const bank = tmp(), repo = mkrepo('cwf');
  assert.equal(run(bank, repo, 'context', 'off', 'works').status, 0);
  const offFile = join(bank, '.cache/context-off');
  chmodSync(offFile, 0o444);
  try {
    const r = run(bank, repo, 'context', 'off', 'rules');
    assert.equal(r.status, 0);
    assert.match(r.stdout, /^bank: context off failed: /);
    assert.equal(readFileSync(offFile, 'utf8'), 'works\n');
  } finally { chmodSync(offFile, 0o644); }
});

test('context: ORCA_TERMINAL_HANDLE trims worker roles to subagent group, keeps lead full, and fails open on miss', () => {
  const bank = tmp(), repo = mkrepo('role-ctx'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'rules/role-ctx/r.md', FM + 'PROJECT RULE\n');
  put(bank, 'knowledge/role-ctx/n.md', note('NOTE SUMMARY'));
  put(bank, 'work/role-ctx/backlog/item.md', '# BACKLOG ITEM\nIntent: ship\n');
  put(bank, 'work/role-ctx/backlog/item.claim', `${br}\n`);
  put(bank, 'skills/role-ctx/sk/SKILL.md', skill('sk', 'PROJECT SKILL'));

  const runWith = (args, extraEnv = {}) => spawnBank(args, { env: { ...process.env, MEMORY_BANK: bank, ...extraEnv }, cwd: repo });

  assert.equal(runWith(['role-register', '--terminal', 'term_lead', '--role', 'lead']).status, 0);
  for (const [sub, re] of [['glossary', /# Bank glossary/], ['protocol', /# Memory bank protocol/], ['index', /NOTE SUMMARY/], ['rules', /PROJECT RULE/], ['works', /BACKLOG ITEM/], ['skills', /PROJECT SKILL/]]) {
    const r = runWith(['context', sub], { ORCA_TERMINAL_HANDLE: 'term_lead' });
    assert.equal(r.status, 0, sub);
    assert.match(r.stdout, re, `lead ${sub}`);
  }

  for (const role of ['reviewer', 'implementer', 'researcher']) {
    const handle = `term_${role}`;
    assert.equal(runWith(['role-register', '--terminal', handle, '--role', role]).status, 0);
    for (const sub of ['glossary', 'protocol', 'index', 'works']) {
      const r = runWith(['context', sub], { ORCA_TERMINAL_HANDLE: handle });
      assert.equal(r.status, 0, `${role} ${sub}`);
      assert.equal(r.stdout, '', `${role} must omit ${sub}`);
    }
    assert.match(runWith(['context', 'rules'], { ORCA_TERMINAL_HANDLE: handle }).stdout, /PROJECT RULE/);
    assert.match(runWith(['context', 'skills'], { ORCA_TERMINAL_HANDLE: handle }).stdout, /PROJECT SKILL/);
  }

  // Worker roles follow the subagent switch independently of the main switch.
  assert.equal(runWith(['context', 'off', 'rules']).status, 0);
  assert.match(runWith(['context', 'rules'], { ORCA_TERMINAL_HANDLE: 'term_reviewer' }).stdout, /PROJECT RULE/);
  assert.equal(runWith(['context', 'on', 'rules']).status, 0);
  assert.equal(runWith(['context', 'off', '--subagent', 'rules']).status, 0);
  assert.equal(runWith(['context', 'rules'], { ORCA_TERMINAL_HANDLE: 'term_reviewer' }).stdout, '');
  assert.match(runWith(['context', 'rules'], { ORCA_TERMINAL_HANDLE: 'term_lead' }).stdout, /PROJECT RULE/);
  assert.equal(runWith(['context', 'on', '--subagent', 'rules']).status, 0);

  // Interactive Orca terminal (no ORCA_AGENT_LAUNCH) skips polling and miss logging, returning full main context immediately.
  const t0 = Date.now();
  const interactive = runWith(['context', 'glossary'], { ORCA_TERMINAL_HANDLE: 'term_interactive', BANK_ROLE_MAP_WAIT_MS: '5000' });
  assert.equal(interactive.status, 0);
  assert.match(interactive.stdout, /# Bank glossary/);
  assert.ok(Date.now() - t0 < 2000, 'interactive Orca session must not poll 5s');
  assert.equal(existsSync(join(bank, '.cache/role-map-misses.jsonl')), false);

  // Dispatched absent handle (ORCA_AGENT_LAUNCH set) polls BANK_ROLE_MAP_WAIT_MS, logs a miss, and fails open to full main context.
  const miss = runWith(['context', 'glossary'], { ORCA_TERMINAL_HANDLE: 'term_unregistered', ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '60', BANK_ROLE_MAP_POLL_MS: '15' });
  assert.equal(miss.status, 0);
  assert.match(miss.stdout, /# Bank glossary/);
  assert.match(miss.stderr, /role-map: miss for term_unregistered/);
  assert.match(readFileSync(join(bank, '.cache/role-map-misses.jsonl'), 'utf8'), /term_unregistered/);
});

test('context role: resolves handle with delayed registration and marks worker sessions', async () => {
  const bank = tmp(), repo = mkrepo('role-cmd');
  const { spawn } = await import('node:child_process');
  const runAsync = (args, extraEnv = {}) => new Promise(resolve => {
    const c = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env, MEMORY_BANK: bank, ...extraEnv }, cwd: repo, encoding: 'utf8' });
    let out = '', err = '';
    c.stdout.on('data', d => (out += d));
    c.stderr.on('data', d => (err += d));
    c.on('close', status => resolve({ status, stdout: out, stderr: err }));
  });

  setTimeout(() => {
    run(bank, repo, 'role-register', '--terminal', 'term_late', '--role', 'implementer');
  }, 60);
  const res = await runAsync(['context', 'role', '--session', 'ses_late1'], { ORCA_TERMINAL_HANDLE: 'term_late', ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '3000', BANK_ROLE_MAP_POLL_MS: '15' });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout), { hit: true, role: 'implementer', mode: 'worker' });
  assert.match(readFileSync(join(bank, '.cache/role-map-worker-sessions'), 'utf8'), /^ses_late1$/m);

  const miss = await runAsync(['context', 'role'], { ORCA_TERMINAL_HANDLE: 'term_none', ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '40', BANK_ROLE_MAP_POLL_MS: '10' });
  assert.equal(miss.status, 0);
  assert.deepEqual(JSON.parse(miss.stdout), { hit: false, role: null, mode: 'main' });
});
