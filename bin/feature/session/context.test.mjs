import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, existsSync, readdirSync, cpSync, writeFileSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { spawnProc } from '../../testkit/proc.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp, mkput, g, run, mkrepo, note, SCRIPT, spawnBank } from '../../testkit.mjs';
const { cfgDefault } = await import('../../infra/config.mjs');
const SLICE_MAX = cfgDefault('context.slice_max_chars'), SLICE_WARN = Math.floor(SLICE_MAX * cfgDefault('context.warn_percent') / 100);


const put = mkput(0);
const FM = '---\nsource: s\ncreated: 2026-01-01\n---\n';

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
    assert.ok(o.endsWith('\n') && o.length > 500 && o.length < SLICE_MAX); assert.doesNotMatch(o, /GLOBAL RULE/);
  }
  for (const [cwd, ...a] of [[repo], [repo, '--global'], [tmp()]]) {
    const o = run(bank, cwd, 'context', 'rules', ...a).stdout;
    assert.doesNotMatch(o, /# Memory bank protocol/); assert.doesNotMatch(o, /bank: protocol\.md missing/);
  }
  assert.equal(run(bank, tmp(), 'context', 'rules').stdout.trim(), '', 'empty bank, non-git: rules prints nothing');
});

test('glossary: `context glossary` prints protocol/glossary.md once, alone; no bank prints nothing, exit 0', () => {
  const bank = tmp(), repo = mkrepo('pg'), src = readFileSync(fileURLToPath(new URL('../../../prompts/protocol/glossary.md', import.meta.url)), 'utf8');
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
  const fw = tmp(), bank = tmp(); cpSync(new URL('../..', import.meta.url).pathname, join(fw, 'bin'), { recursive: true });
  cpSync(new URL('../../../config', import.meta.url).pathname, join(fw, 'config'), { recursive: true });
  const missing = `bank: protocol.md missing at ${join(fw, 'prompts/protocol/protocol.md')}\n`;
  const runFw = (/** @type {string[]} */ args) => spawnSync('node', [join(fw, 'bin/bank.mjs'), 'context', 'protocol', ...args], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  const r = runFw([]);
  assert.equal(r.status, 0); assert.equal(r.stdout, missing);
  const p1 = runFw(['--part', '1']), p2 = runFw(['--part', '2']);
  assert.equal(p1.status, 0); assert.equal(p1.stdout, missing);
  assert.equal(p2.status, 0); assert.equal(p2.stdout, '');
  const n = run(join(tmp(), 'nobank'), tmp(), 'context', 'protocol');
  assert.equal(n.status, 0); assert.equal(n.stdout, '');
  for (const part of ['1', '2']) {
    const np = run(join(tmp(), 'nobank'), tmp(), 'context', 'protocol', '--part', part);
    assert.equal(np.status, 0, part); assert.equal(np.stdout, '', part);
  }
});

test('protocol parts: --part 1 and --part 2 split at a ## section boundary and cover the full protocol under the Claude cap', () => {
  const bank = tmp(), repo = mkrepo('pparts');
  const full = /** @type {string} */ (run(bank, repo, 'context', 'protocol').stdout);
  const p1 = run(bank, repo, 'context', 'protocol', '--part', '1');
  const p2 = run(bank, repo, 'context', 'protocol', '--part', '2');
  for (const r of [p1, p2]) { assert.equal(r.status, 0); assert.equal(r.stderr, ''); }
  assert.ok(p1.stdout.length > 0 && p2.stdout.length > 0, 'both parts carry text');
  assert.equal(p1.stdout + p2.stdout, full, 'parts join to the whole resolved protocol');
  assert.ok(p1.stdout.length < 10000, `part 1: ${p1.stdout.length} chars`);
  assert.ok(p2.stdout.length < 10000, `part 2: ${p2.stdout.length} chars`);
  assert.ok(p1.stdout.startsWith('# Memory bank protocol'));
  assert.ok(p2.stdout.startsWith('## '), p2.stdout.slice(0, 40));
  const headings = /** @type {RegExpMatchArray[]} */ ([...full.matchAll(/^## .*$/gm)]);
  const inParts = [...full.matchAll(/^## .*$/gm)].filter(m => (m.index ?? 0) < p1.stdout.length);
  assert.ok(inParts.length > 0 && inParts.length < headings.length, 'split between ## sections');
  for (const m of headings) {
    const h = /** @type {string} */ (m[0]);
    assert.ok(p1.stdout.includes(h) !== p2.stdout.includes(h), `${h} belongs to exactly one part`);
  }
});

test('protocol parts: a ## line inside a fenced code block is not a split boundary', () => {
  const fw = tmp(), bank = tmp(), repo = mkrepo('ppfence');
  cpSync(new URL('../..', import.meta.url).pathname, join(fw, 'bin'), { recursive: true });
  cpSync(new URL('../../../config', import.meta.url).pathname, join(fw, 'config'), { recursive: true });
  mkdirSync(join(fw, 'prompts/protocol'), { recursive: true });
  const block = [
    '````markdown',
    '```',
    '## inside four-backtick fence',
    '```',
    '````',
    '',
    '   ~~~text',
    '## inside indented tilde fence',
    '   ~~~',
  ].join('\n');
  const text = `# Memory bank protocol\n\n## Alpha\n${'a'.repeat(200)}\n\n${block}\n\n## Beta\n${'b'.repeat(200)}\n`;
  writeFileSync(join(fw, 'prompts/protocol/protocol.md'), text);
  const runFw = (/** @type {string[]} */ args) => spawnSync('node', [join(fw, 'bin/bank.mjs'), 'context', 'protocol', ...args], { env: { ...process.env, MEMORY_BANK: bank }, cwd: repo, encoding: 'utf8' });
  const full = runFw([]), p1 = runFw(['--part', '1']), p2 = runFw(['--part', '2']);
  for (const r of [full, p1, p2]) { assert.equal(r.status, 0); assert.equal(r.stderr, ''); }
  assert.equal(full.stdout, text.trim() + '\n');
  assert.equal(p1.stdout + p2.stdout, full.stdout, 'parts join to the full protocol');
  assert.ok(p1.stdout.includes('## Alpha') && p1.stdout.includes('## inside four-backtick fence'));
  assert.ok(p2.stdout.startsWith('## Beta\n'), p2.stdout.slice(0, 80));
  assert.ok(!p1.stdout.includes('## Beta') && !p2.stdout.includes('## Alpha'));
});

test('protocol parts: invalid --part prints usage on stderr, exit 0, empty stdout', () => {
  const bank = tmp(), repo = mkrepo('ppartbad');
  for (const args of [['--part', '3'], ['--part', '0'], ['--part', 'x'], ['--part']]) {
    const r = run(bank, repo, 'context', 'protocol', ...args);
    assert.equal(r.status, 0, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
    assert.match(r.stderr, /usage: bank context protocol \[--part 1\|2\]/, args.join(' '));
  }
});

test('skills, agents, and protocol independent of repo docs and ADRs', () => {
  const root = new URL('../../..', import.meta.url).pathname;
  const re = /\bADR \d|docs\/spec\/memory|README\.md#/;
  const files = [
    .../** @type {string[]} */ (readdirSync(join(root, 'prompts'), { recursive: true })).filter(f => f.endsWith('.md')).map(f => join('prompts', f)),
  ];
  /** @type {string[]} */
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
});

test('index: skips invalid_at, includes global + project only', () => {
  const bank = tmp(), repo = mkrepo('p3');
  put(bank, 'knowledge/global/g.md', note('global fact'));
  put(bank, 'knowledge/p3/old.md', note('stale', 'invalid_at: 2026-02-01\n'));
  put(bank, 'knowledge/p3/new.md', note('x'.repeat(200)));
  put(bank, 'knowledge/zzz/o.md', note('other project'));
  const o = /** @type {string} */ (run(bank, repo, 'context', 'index').stdout).trimEnd().split('\n');
  assert.match(o[0], new RegExp(`^# INDEX: knowledge notes under ${bank}/knowledge \\(search: node "/[^"]+" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "${bank}/knowledge"\\)$`));
  assert.equal(o.length, 5); assert.equal(o[1], '## p3'); assert.match(o[2], /new:/);
  assert.equal(o[3], '## global'); assert.match(o[4], /global fact/);
  assert.ok(o.slice(1).every(l => l.length <= 80)); assert.ok(!o.slice(1).join().includes('stale'), 'invalid_at note has no row');
});

test('index: lists all rows without collapsing by line count', () => {
  const bank = tmp(), repo = mkrepo('p4');
  for (let i = 0; i < 65; i++) { put(bank, `knowledge/global/n${i}.md`, note('s')); put(bank, `knowledge/p4/m${i}.md`, note('s')); }
  const o = /** @type {string} */ (run(bank, repo, 'context', 'index').stdout).trimEnd().split('\n');
  assert.equal(o.length, 133);
  assert.equal(o[1], '## p4');
  assert.equal(o.filter(l => /^- m\d+:/.test(l)).length, 65);
  assert.equal(o.filter(l => /^- n\d+:/.test(l)).length, 65);
  assert.equal(run(tmp(), repo, 'context', 'index').stdout, '');
});

test('context protocol: resolves BANK_REF and ref files exist on disk', () => {
  const bank = tmp(), repo = mkrepo('p-ref');
  const o = run(bank, repo, 'context', 'protocol').stdout;
  assert.doesNotMatch(o, /\$\{BANK_REF\}|\$\{BANK_BIN\}|\$\{MEMORY_BANK/);
  const protoDir = fileURLToPath(new URL('../../../prompts/protocol', import.meta.url));
  assert.match(o, new RegExp(join(protoDir, 'log\\.md')));
  const matches = [...o.matchAll(new RegExp(`${protoDir}/[a-zA-Z0-9._-]+\\.md`, 'g'))];
  assert.ok(matches.length >= 3);
  for (const [p] of matches) assert.ok(existsSync(p), `ref path must exist: ${p}`);
});

test('overview quality protocol and knowledge.md template', () => {
  const bank = tmp(), repo = mkrepo('p-ov');
  const o = run(bank, repo, 'context', 'protocol').stdout;
  const root = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');
  const norm = o.split(root).join('<framework>').split(bank).join('<bank>');
  assert.ok(norm.length < SLICE_WARN, `protocol normalised length ${norm.length} >= ${SLICE_WARN} (raw ${o.length})`);
  assert.ok(o.includes(`${bank}/work/<project>/docs/`), 'protocol docs lookup must include bank work/<project>/docs/');
  assert.match(o, /rg -i <terms> docs\//);
  assert.match(o, /A pointer verified wrong: replace it and fix every line in that overview naming the old value \(Purpose included\)\./);
  assert.match(o, /`knowledge\/<p>\/overview\.md`[\s\S]*edit the pointer in the same step as the change; p = the project it is about/);
  const gl = run(bank, repo, 'context', 'glossary').stdout;
  assert.match(gl, /^#### Pointer\n\nOne line in an overview note: an alias, a repo path, a docs location, an entry point, or a cross-project Related\./m);
  assert.match(gl, /^#### Explaining fact\n\nA knowledge note about how or why, a number, undocumented behaviour, or history\./m);
  assert.doesNotMatch(o, /^\s*- (Pointer|Explaining fact) \(/m, 'definitions live in glossary.md only');
  const km = readFileSync(fileURLToPath(new URL('../../../prompts/protocol/knowledge.md', import.meta.url)), 'utf8');
  for (const h of ['## Purpose', '## Aliases', '## Repo path', '## Docs', '## Entry points', '## Related']) {
    assert.ok(km.includes(h), `knowledge.md missing ${h}`);
  }
  assert.match(km, /Aliases:.*Repo:.*Entry points:/);
  assert.doesNotMatch(km, /^- (Pointer|Explaining fact)\b/m, 'pointer/explaining-fact definitions live in glossary.md only');
  assert.match(km, /A cheap source exists: add a pointer to it in the owner project's overview instead/);
  assert.match(gl, /Holds Purpose and pointers only/);
  assert.match(km, /pointer edit leaves `source` unchanged/);
  assert.match(km, /never add a duplicate heading/);
  assert.match(km, /also fix every line in that overview naming the old value/);
  const lg = readFileSync(fileURLToPath(new URL('../../../prompts/protocol/log.md', import.meta.url)), 'utf8');
  assert.match(lg, /Headings `Done:`, `Open:` and, only when handing over, `Handoff:`, in that order/);
  assert.match(lg, /\(bank: <path>\)/);
});

test('work doc write rule routes durable docs via knowledge search without requiring overview', () => {
  const bank = tmp(), repo = mkrepo('acme-svc');
  const proto = run(bank, repo, 'context', 'protocol').stdout;
  const workDoc = proto.slice(proto.indexOf('### Work doc'));
  const iAsk = workDoc.indexOf('needed after the PR merges?');
  const iYes = workDoc.indexOf('Yes (proposal, report, spec, ADR)');
  const iWork = workDoc.indexOf('a glossary `Work doc`');
  assert.ok(iAsk >= 0 && iYes > iAsk && iWork > iYes, 'protocol asks post-merge need and routes durable docs before glossary Work doc');
  assert.match(workDoc, /`bank search <p> docs`.*owner decisions.*no overview needed/);
  assert.match(workDoc, /repo `docs\/` when it accepts docs PRs, else bank `docs\/<p>\/`/);
  assert.doesNotMatch(workDoc, /overview\.md/);
  put(bank, 'knowledge/global/no-repo-docs-prs.md', '---\nsource: user 2026-11-15 "no docs PRs"\ncreated: 2026-11-15\nsummary: Owner: no repo-docs PRs to acme-svc\n---\nOwner decision: acme-svc takes no repo-docs PRs; durable docs go to bank docs/acme-svc/.\n');
  const sr = run(bank, repo, 'search', '--fts-only', 'acme-svc', 'docs');
  assert.equal(sr.status, 0, sr.stderr);
  assert.match(sr.stdout, /knowledge\/global\/no-repo-docs-prs\.md/);
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const km = readFileSync(join(root, 'prompts/protocol/knowledge.md'), 'utf8');
  assert.match(km, /declared docless or taking no docs PRs \(in a knowledge note or overview\)/);
  const ak = readFileSync(join(root, 'prompts/skills/audit/audit-knowledge/SKILL.md'), 'utf8');
  assert.match(ak, /`bank search <p> docs`.*owner decisions/);
  const cr = readFileSync(join(root, 'prompts/skills/audit/clean-rules/SKILL.md'), 'utf8');
  assert.match(cr, /bank `docs\/<project>\/proposals\/<date>-<slug>\.md` when the repo takes no docs PRs/);
  const gl = run(bank, repo, 'context', 'glossary').stdout;
  const glWork = gl.slice(gl.indexOf('#### Work doc'), gl.indexOf('#### Bank docs'));
  const typeLine = glWork.match(/`<type>` is `([^`]+)`/)?.[1] || '';
  assert.equal(typeLine, 'plan|draft|eval|audit|decision');
  assert.match(gl, /^#### Bank docs[\s\S]*takes no docs PRs/m);
});

test('curate agents: extractor has no in-repo reason; dedup agent is removed', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const ext = readFileSync(join(root, 'prompts/commands/curate/agents/curate-extractor.md'), 'utf8');
  assert.ok(!ext.includes('in-repo'), 'curate-extractor.md must not carry the `in-repo` drop reason (repo-grep pre-step owns in-repo evidence)');
  assert.ok(!ext.includes('protocol/knowledge.md'), 'extractor does not receive the knowledge slice: no clause pre-judging');
  assert.ok(!ext.includes("keep"), "extractor has no keep field: stub signals are not curated");
  const dr = readFileSync(join(root, 'prompts/commands/curate/agents/curate-drafter.md'), 'utf8');
  assert.match(dr, /"skip": "not-rule"/, 'drafter membership fail skips with not-rule');
  assert.ok(!/Membership[^\n]*no-evidence/.test(dr), 'membership bullet no longer uses no-evidence');
  assert.ok(!existsSync(join(root, 'prompts/commands/curate/agents/curate-dedup.md')), 'curate-dedup.md must be gone (dedup role removed from the funnel)');
});

test('curate agents: extractor emits an optional quote; drafter lessons= line documents it', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const ext = readFileSync(join(root, 'prompts/commands/curate/agents/curate-extractor.md'), 'utf8');
  assert.match(ext, /\{line, section, claim, label, scope, quote\?\}/, 'candidate schema lists quote?');
  assert.match(ext, /- `quote`[^\n]*user <YYYY-MM-DD> "<text>"/, 'a quote bullet names the shape');
  assert.match(ext, /"label": "lesson"[^\n]*"quote": "user /, 'the example carries one quote');
  const dr = readFileSync(join(root, 'prompts/commands/curate/agents/curate-drafter.md'), 'utf8');
  const l = dr.split('\n').find(x => x.startsWith('- `lessons=`'));
  assert.ok(l);
  assert.match(l, /quote/, 'lessons= line documents quote');
});

test('curate-drafter: evidence takes a user quote from the claim and an untagged Failures line; curator.md matches', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const dr = readFileSync(join(root, 'prompts/commands/curate/agents/curate-drafter.md'), 'utf8');
  const ev = dr.split('\n').find(l => l.startsWith('   - Evidence:'));
  assert.ok(ev, 'Evidence bullet exists');
  assert.match(ev, /claim's `quote`/);
  assert.match(ev, /`Failures:` line that cites a file:line or a user quote/);
  assert.match(ev, /no `\(source:/);
  const cur = readFileSync(join(root, 'docs/spec/memory/curator.md'), 'utf8').split('\n').find(l => l.startsWith('- Evidence:'));
  assert.ok(cur);
  assert.match(cur, /claim's `quote`/);
  assert.match(cur, /carries `\(source: \.\.\.\)`/);
});

test('curate-drafter: an already-covered lesson skips as covered, never no-evidence', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const dr = readFileSync(join(root, 'prompts/commands/curate/agents/curate-drafter.md'), 'utf8');
  const bullet = (/** @type {string} */ n) => /** @type {string} */ (dr.split('\n').find(l => l.startsWith(`   - ${n}:`)));
  assert.match(bullet('Worth'), /"skip": "covered"/);
  assert.match(bullet('Worth'), /a path you did not read is not a cover/, 'drafter reads the covering path before citing it');
  assert.match(bullet('Which skill'), /"skip": "covered"/);
  assert.doesNotMatch(dr, /"skip": "no-evidence", "reason": "covered/);
  assert.doesNotMatch(bullet('Worth'), /no-evidence/);
  assert.match(dr, /\{"target": "rules\/<scope>\/<slug>\.md", "claims": \[[^\]]*\], "skip": "covered", "reason": "covered by <path>"/, 'Output example has a covered entry');
});

test('curate-drafter: a situation that recurs by its nature meets rule condition 1 with one witness (Destination)', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const dr = readFileSync(join(root, 'prompts/commands/curate/agents/curate-drafter.md'), 'utf8');
  const dest = dr.split('\n').find(l => l.startsWith('   - Destination:'));
  assert.ok(dest);
  assert.match(dest, /recurs by (its|the) nature[^.]*one witness/, 'Destination bullet carries the recurrence reading');
  const mem = dr.split('\n').find(l => l.startsWith('   - Membership:'));
  assert.ok(mem);
  assert.doesNotMatch(mem, /recurs by its nature/, 'Membership bullet does not repeat the recurrence sentence');
});

test('curate agents: do-not-capture exclusions in extractor and drafter', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const ext = readFileSync(join(root, 'prompts/commands/curate/agents/curate-extractor.md'), 'utf8');
  assert.match(ext, /unresolved failure with no working method/);
  assert.ok(!ext.includes('negative claims'), 'extractor no longer filters negative claims: the drafter judges evidence (plan Part 2)');
  assert.ok(!ext.includes('keep'), 'extractor still has no keep field');
  const dr = readFileSync(join(root, 'prompts/commands/curate/agents/curate-drafter.md'), 'utf8');
  assert.match(dr, /Do not capture:.*"skip": "not-rule"/);
  assert.match(dr, /unresolved failures/i);
  assert.match(dr, /negative claims about tools/i);
  assert.match(dr, /transient errors/i);
  assert.match(dr, /one-off task narratives/i);
  assert.match(dr, /loaded_skills/);
  assert.match(dr, /prefer an EDIT of that loaded skill/i);
});

test('curate-drafter: reads decisions= slice, not the ledger', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const dr = readFileSync(join(root, 'prompts/commands/curate/agents/curate-drafter.md'), 'utf8');
  const sk = readFileSync(join(root, 'prompts/commands/curate/SKILL.md'), 'utf8');
  assert.match(dr, /decisions=.*decisions-rule\.txt/, 'decisions= input is decisions-rule.txt');
  assert.ok(!dr.includes('rules/declined.jsonl'), 'drafter never reads the ledger itself');
  assert.match(dr, /declined_before/, 'declined_before mechanism kept');
  assert.match(sk, /decisions-rule\.txt/, 'SKILL.md lists decisions-rule.txt');
  assert.ok(!sk.includes('rules/declined.jsonl'), 'SKILL.md no longer routes the drafter to the ledger');
  const desc = dr.split('\n').find(l => l.startsWith('description:'));
  assert.ok(desc && !desc.includes('declined ledger'), 'description line drops the declined ledger');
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

/** @param {string} d @param {string} [desc] */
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
  mkdirSync(join(bank, 'skills/sk4/bad/SKILL.md'), { recursive: true });
  const r = run(bank, repo, 'context', 'skills');
  assert.equal(r.status, 0); assert.match(r.stdout, /^- good: fine \(/m); assert.doesNotMatch(r.stdout, /- bad:/);
});

test('context skills over the chars budget ends with a not-listed count line', () => {
  const bank = tmp(), repo = mkrepo('sk5b');
  for (let i = 0; i < 60; i++) put(bank, `skills/sk5b/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`, 'd'.repeat(250)));
  const out = /** @type {string} */ (run(bank, repo, 'context', 'skills').stdout), o = out.trimEnd().split('\n');
  assert.ok(out.length < SLICE_WARN, `length ${out.length}`);
  assert.match(/** @type {string} */ (o.at(-1)), /^- \(\+\d+ more not listed\)$/);
});

test('context skills with 250-char descriptions stays under SLICE_WARN and ends with a not-listed line', () => {
  const bank = tmp(), repo = mkrepo('sk5d');
  for (let i = 0; i < 60; i++) put(bank, `skills/sk5d/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`, 'd'.repeat(250)));
  const out = /** @type {string} */ (run(bank, repo, 'context', 'skills').stdout), o = out.trimEnd().split('\n');
  assert.ok(out.length < SLICE_WARN, `length ${out.length}`);
  assert.match(/** @type {string} */ (o.at(-1)), /^- \(\+\d+ more not listed\)$/);
  assert.ok(o.slice(1, -1).every(l => /^- s\d+: d{250} \(.*SKILL\.md\)$/.test(l)), 'a skill line was cut');
});

test('context skills at 39 items lists all and prints no not-listed line', () => {
  const bank = tmp(), repo = mkrepo('sk5c');
  for (let i = 0; i < 39; i++) put(bank, `skills/sk5c/s${String(i).padStart(2, '0')}/SKILL.md`, skill(`s${i}`));
  const out = /** @type {string} */ (run(bank, repo, 'context', 'skills').stdout);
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
  const each = Math.floor(9500 / 4);
  for (const [n, c] of [['a', 'x'], ['b', 'y'], ['c', 'z'], ['d', 'w']]) put(bank, `rules/pb/${n}.md`, `RULE-${n.toUpperCase()}\n` + c.repeat(each) + '\n');
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0);
  for (const m of ['RULE-A', 'RULE-B', 'RULE-C', 'RULE-D']) assert.ok(o.includes(m), `missing ${m}`);
  assert.doesNotMatch(o, /not loaded/);
  assert.doesNotMatch(o, /CLAIMED-BODY|Backlog \(|^Recent session logs \(|session logs not curated/m);
  assert.ok(o.length > 9000 && o.length < SLICE_MAX, `length ${o.length}`);
});

test('context rules loads 340 one-line rules', () => {
  const bank = tmp(), repo = mkrepo('pc'), br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/pc/backlog/mine.md', '---\ntitle: item mine\n---\nIntent: CLAIMED-BODY\n'); put(bank, 'work/pc/backlog/mine.claim', `${br}\n`);
  for (let i = 0; i < 6; i++) put(bank, `work/pc/log/2026-10-2${i}-0900-s${i}.md`, 'x\n');
  for (let i = 0; i < 340; i++) put(bank, `rules/pc/r${String(i).padStart(3, '0')}.md`, `Rule number ${i} one line.\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0);
  for (let i = 0; i < 340; i++) assert.ok(o.includes(`Rule number ${i} one line.`), `missing rule ${i}`);
  assert.doesNotMatch(o, /not loaded/); assert.doesNotMatch(o, /CLAIMED-BODY|Run curate now/);
  assert.ok(o.length > 8000 && o.length < SLICE_MAX, `length ${o.length}`);
});

test('context rules loads 125 plain rules', () => {
  const bank = tmp(), repo = mkrepo('pd');
  for (let i = 0; i < 125; i++) put(bank, `rules/pd/r${String(i).padStart(3, '0')}.md`, `---\nsource: ci run ${1000 + i}\ncreated: 2026-01-11\n---\nLESSON-${i} run the formatter before pushing.\n(${i}) Context: seen in review.\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0);
  assert.ok(o.length > 9000 && o.length < SLICE_MAX, `length ${o.length}`);
  let at = -1;
  for (let i = 0; i < 125; i++) { const x = o.indexOf(`LESSON-${i} `); assert.ok(x > at, `LESSON-${i} missing or out of order`); at = x; }
  assert.doesNotMatch(o, /not loaded/);
});

test('cap: under the cap, marker, no split surrogate', async () => {
  const { cap } = await import('../../infra/fs.mjs');
  const o = cap('x'.repeat(9912) + '😀'.repeat(50), 10000);
  assert.ok(o.length < 10000); assert.match(o, /\[truncated to output cap\]/);
  assert.doesNotMatch(o, /[\ud800-\udbff](?![\udc00-\udfff])/);
});

test('rules over the output cap: never cut mid-rule; each rule past the cap is named by path to Read', () => {
  const bank = tmp(), repo = mkrepo('p9');
  for (let i = 0; i < 12; i++) put(bank, `rules/p9/r${String(i).padStart(2, '0')}.md`, FM + `RULE-${i}-START ${'x'.repeat(1000)} RULE-${i}-END\n`);
  const r = run(bank, repo, 'context', 'rules'), o = r.stdout;
  assert.equal(r.status, 0); assert.ok(o.length < SLICE_MAX, `length ${o.length}`);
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
  for (const args of [['paths', 'src/a/x.ts'], ['paths'], ['nope'], []]) {
    const r = run(bank, repo, 'context', ...args);
    assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.match(r.stderr, /usage: bank context <rules \[--global\] \| index \| skills \| glossary \[--inbox\] \[--group\] \| protocol \[--part 1\|2\] \[--group\] \| lead \| agent <role>/);
  }
});

test('decision ledger: no stale rules/declined.jsonl references', () => {
  const bank = tmp(), repo = mkrepo('p-ledger');
  const gl = run(bank, repo, 'context', 'glossary').stdout;
  assert.doesNotMatch(gl, /Declined ledger/);
  const pr = run(bank, repo, 'context', 'protocol').stdout;
  assert.doesNotMatch(pr, /rules\/declined\.jsonl/);
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const paths = ['prompts', 'docs/spec', 'docs/map.md', 'bin/*.mjs', 'eval',
    ':(exclude)bin/entity/ledger.mjs', ':(exclude)**/*.test.mjs', ':(exclude)*.test.mjs'];
  const grep = spawnSync('git', ['grep', '-n', 'rules/declined.jsonl', '--', ...paths], { cwd: root, encoding: 'utf8' });
  assert.equal(grep.status, 1, `stale rules/declined.jsonl references:\n${grep.stdout}`);
});

test('context agent: prints role prompt, exits 0, under SLICE_MAX, validates roles and bank', () => {
  const bank = tmp(), repo = mkrepo('pa');

  const ex = run(bank, repo, 'context', 'agent', 'extractor');
  assert.equal(ex.status, 0);
  assert.equal(ex.stderr, '');
  assert.match(ex.stdout, /<!-- prompts\/commands\/curate\/references\/log-sections\.md -->/);
  assert.match(ex.stdout, /<!-- prompts\/protocol\/glossary\.md -->/);
  assert.match(ex.stdout, /### Scope/);
  assert.match(ex.stdout, /## Failures/);
  assert.match(ex.stdout, /## Lessons/);
  assert.ok(ex.stdout.length < SLICE_MAX);
  assert.doesNotMatch(ex.stdout, /rest in the file/);
  assert.doesNotMatch(ex.stdout, /\[truncated to output cap\]/);

  const dr = run(bank, repo, 'context', 'agent', 'drafter');
  assert.equal(dr.status, 0);
  assert.equal(dr.stderr, '');
  assert.match(dr.stdout, /<!-- prompts\/protocol\/protocol\.md -->/);
  assert.match(dr.stdout, /<!-- prompts\/protocol\/glossary\.md -->/);
  assert.match(dr.stdout, /## Rules/);
  assert.match(dr.stdout, /### `source:` on a rule/);
  assert.match(dr.stdout, /<!-- prompts\/protocol\/rule-skill\.md -->/);
  assert.match(dr.stdout, /## File boundaries/, 'drafter slice carries the rule-skill body section');
  assert.ok(dr.stdout.length < SLICE_MAX);
  assert.doesNotMatch(dr.stdout, /rest in the file/);
  assert.doesNotMatch(dr.stdout, /\[truncated to output cap\]/);

  const bogus = run(bank, repo, 'context', 'agent', 'bogus');
  assert.equal(bogus.status, 0);
  assert.equal(bogus.stdout, '');
  assert.equal(bogus.stderr.trim(), 'usage: bank context agent <extractor|drafter>');

  const missing = run(bank, repo, 'context', 'agent');
  assert.equal(missing.status, 0);
  assert.equal(missing.stdout, '');
  assert.equal(missing.stderr.trim(), 'usage: bank context agent <extractor|drafter>');

  const nobank = run(join(tmp(), 'nobank'), tmp(), 'context', 'agent', 'extractor');
  assert.equal(nobank.status, 0);
  assert.equal(nobank.stdout, '');
  assert.equal(nobank.stderr, '');
});

test('context off/on/status: switch gates rules, index, skills; glossary and protocol stay on', () => {
  const bank = tmp(), repo = mkrepo('swp');
  put(bank, 'rules/swp/r.md', 'PROJECT RULE\n');
  put(bank, 'knowledge/swp/n.md', note('a note'));
  put(bank, 'skills/swp/sk/SKILL.md', skill('sk', 'a skill'));
  /** @param {string} sub */
  const out = sub => run(bank, repo, 'context', sub).stdout;
  /** @param {...string} a */
  const ctl = (...a) => run(bank, repo, 'context', ...a);
  assert.match(out('index'), /a note/);
  assert.match(ctl('status').stdout, /off: none; on: rules, index, skills/);
  const r = ctl('off', 'index', 'skills');
  assert.equal(r.status, 0); assert.match(r.stdout, /off: index, skills; on: rules; applies at the next/);
  assert.equal(out('index'), ''); assert.equal(out('skills'), '');
  assert.match(out('rules'), /PROJECT RULE/);
  assert.match(out('glossary'), /# Bank glossary/); assert.match(out('protocol'), /# Memory bank protocol/);
  assert.match(ctl('on', 'index').stdout, /off: skills; on: rules, index/);
  assert.match(out('index'), /a note/); assert.equal(out('skills') === '', true);
  ctl('off'); for (const s of ['rules', 'index', 'skills']) assert.equal(out(s), '', s);
  assert.match(out('glossary'), /# Bank glossary/);
  ctl('on'); assert.match(out('index'), /a note/);
  const bad = ctl('off', 'protocol'); assert.equal(bad.status, 0); assert.match(bad.stderr, /unknown context name protocol/);
  assert.match(out('protocol'), /# Memory bank protocol/);
});

test('context subagent: own switch, independent of the main switch; status shows both lines', () => {
  const bank = tmp(), repo = mkrepo('sub1');
  put(bank, 'rules/sub1/r.md', 'PROJECT RULE\n');
  /** @param {...string} a */
  const ctl = (...a) => run(bank, repo, 'context', ...a);
  const sub = () => ctl('subagent', '--cli', 'opencode').stdout;
  assert.match(sub(), /PROJECT RULE/);
  const st = ctl('status').stdout;
  assert.match(st, /off: none; on: rules, index, skills/); assert.match(st, /subagent off: none; on: rules, skills/);
  const r = ctl('off', '--subagent', 'rules');
  assert.match(r.stdout, /subagent off: rules; on: skills; applies at the next subagent start/);
  assert.equal(sub(), ''); assert.match(ctl('rules').stdout, /PROJECT RULE/);
  assert.match(ctl('status').stdout, /subagent off: rules; on: skills/);
  assert.match(ctl('on', 'rules', '--subagent').stdout, /subagent off: none; on: rules, skills/);
  assert.match(sub(), /PROJECT RULE/);
  ctl('off', 'rules'); assert.match(sub(), /PROJECT RULE/, 'main off does not hide from subagent'); ctl('on');
  const u = ctl('off', '--subagent', 'index'); assert.match(u.stderr, /unknown context name index; use rules \| skills/);
  assert.match(ctl('off', '--subagent').stdout, /subagent off: rules, skills; on: none/);
  assert.equal(sub(), ''); assert.match(ctl('status').stdout, /^main off: none; on: rules, index, skills/m);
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
  const np = run(bank, tmp(), 'context', 'subagent', '--cli', 'opencode').stdout;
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
  const r = spawnBank(['context', 'subagent', '--cli', 'claude'], { env: { ...process.env, MEMORY_BANK: bank, BANK_CTX_SLICE_MAX_CHARS: '10000' }, cwd: repo }), t = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.ok(t.length < 10000, String(t.length)); assert.match(t, /BIG RULE/); assert.doesNotMatch(t, /# SKILLS:/);
  assert.equal(r.stderr.trim().split('\n').length, 1); assert.match(r.stderr, /bank: /);
});

test('context subagent with group memory drops me.md Replies/Decisions and fits realistic pages within 10000 chars', () => {
  const base = tmp('ctx-group-cap-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('gcap');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  /** @param {string} heading @param {string} marker @param {number} n @param {number} width */
  const section = (heading, marker, n, width) => `${heading}\n` + Array.from({ length: n }, (_, i) => `- ${marker} line ${i} ${'x'.repeat(width)}`).join('\n') + '\n';
  const meText = [
    section('## Replies', 'ME_REPLIES', 20, 70),
    section('## Decisions', 'ME_DECISIONS', 20, 70),
    section('## Before acting', 'ME_BEFORE', 12, 70),
    section('## Evidence', 'ME_EVIDENCE', 10, 70),
    section('## Delivery', 'ME_DELIVERY', 5, 70),
  ].join('\n');
  const guideText = section('## Guide', 'GUIDE_LINE', 75, 60);
  assert.ok(meText.length >= 5800 && meText.length <= 6600, `me ${meText.length}`);
  assert.ok(guideText.length >= 5800 && guideText.length <= 6600, `guide ${guideText.length}`);
  put(bank, 'me.md', meText);
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/cds/guide.md', guideText);
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  const r = spawnBank(['context', 'subagent', '--cli', 'claude'], { env, cwd: repo });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.length <= 10000, `stdout ${r.stdout.length}`);
  assert.equal(r.stderr, '');
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /# How I work \(me\.md\)/);
  assert.match(text, /# Group cds guide/);
  assert.match(text, /GUIDE_LINE line 0 /);
  assert.match(text, /GUIDE_LINE line 74 /);
  assert.match(text, /## Before acting/);
  assert.match(text, /ME_BEFORE line 11 /);
  assert.match(text, /ME_DELIVERY line 4 /);
  assert.doesNotMatch(text, /## Replies|ME_REPLIES/);
  assert.doesNotMatch(text, /## Decisions|ME_DECISIONS/);
  for (const cli of ['opencode', 'agy']) {
    const s = spawnBank(['context', 'subagent', '--cli', cli], { env, cwd: repo });
    assert.equal(s.status, 0, s.stderr);
    assert.match(s.stdout, /# Group cds guide/);
    assert.match(s.stdout, /GUIDE_LINE line 74 /);
    assert.match(s.stdout, /## Before acting/);
    assert.doesNotMatch(s.stdout, /## Replies|ME_REPLIES/);
    assert.doesNotMatch(s.stdout, /## Decisions|ME_DECISIONS/);
    const w = spawnBank(['context', 'subagent', '--cli', cli, '--worker'], { env, cwd: repo });
    assert.equal(w.status, 0, w.stderr);
    assert.match(w.stdout, /# How I work \(me\.md\)/);
    assert.doesNotMatch(w.stdout, /## Replies|ME_REPLIES/);
    assert.doesNotMatch(w.stdout, /## Decisions|ME_DECISIONS/);
    assert.doesNotMatch(w.stdout, /# Group memory protocol/);
    assert.match(w.stdout, /# Group cds guide/);
    assert.match(w.stdout, /GUIDE_LINE line 74 /);
  }
  const main = spawnBank(['context', 'glossary'], { env, cwd: repo });
  assert.equal(main.status, 0, main.stderr);
  assert.match(main.stdout, /## Replies/);
  assert.match(main.stdout, /ME_REPLIES line 0 /);
  assert.match(main.stdout, /## Decisions/);
  assert.match(main.stdout, /ME_DECISIONS line 0 /);
  assert.equal(spawnBank(['role-register', '--terminal', 'term_w', '--role', 'implementer'], { env, cwd: repo }).status, 0);
  const worker = spawnBank(['context', 'rules'], { env: { ...env, ORCA_TERMINAL_HANDLE: 'term_w' }, cwd: repo });
  assert.equal(worker.status, 0, worker.stderr);
  assert.doesNotMatch(worker.stdout, /## Replies|ME_REPLIES/);
  assert.doesNotMatch(worker.stdout, /## Decisions|ME_DECISIONS/);
  assert.match(worker.stdout, /## Before acting/);
  assert.doesNotMatch(worker.stdout, /GUIDE_LINE|# Group cds guide/);
  const workerGuide = spawnBank(['context', 'protocol', '--part', '2'], { env: { ...env, ORCA_TERMINAL_HANDLE: 'term_w' }, cwd: repo });
  assert.equal(workerGuide.status, 0, workerGuide.stderr);
  assert.match(workerGuide.stdout, /# Group cds guide/);
  assert.match(workerGuide.stdout, /GUIDE_LINE line 74 /);
});

test('context subagent with group memory: opencode --worker and subagent both get compact set without protocol', () => {
  const base = tmp('ctx-worker-proto-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('gwproto');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  put(bank, 'me.md', '## Replies\n- ME_REPLY_LINE\n\n## Before acting\n- ME_BEFORE_LINE\n');
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/cds/guide.md', '## Guide\n- GUIDE_LINE\n');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  for (const args of [['context', 'subagent', '--cli', 'opencode', '--worker'], ['context', 'subagent', '--cli', 'opencode']]) {
    const res = spawnBank(args, { env, cwd: repo });
    assert.equal(res.status, 0, res.stderr);
    assert.doesNotMatch(res.stdout, /# Group memory protocol/);
    assert.match(res.stdout, /# How I work \(me\.md\)/);
    assert.match(res.stdout, /ME_BEFORE_LINE/);
    assert.match(res.stdout, /# Group cds guide/);
    assert.match(res.stdout, /- GUIDE_LINE/);
    assert.doesNotMatch(res.stdout, /## Replies|ME_REPLY_LINE/);
  }
});

test('Claude worker group-memory hooks split compact me.md and guide under the 10000 cap, main me and inbox split', () => {
  const base = tmp('ctx-worker-split-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('wsplit');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  /** @param {string} heading @param {string} marker @param {number} n @param {number} width */
  const section = (heading, marker, n, width) => `${heading}\n` + Array.from({ length: n }, (_, i) => `- ${marker} line ${i} ${'x'.repeat(width)}`).join('\n') + '\n';
  const meText = [
    section('## Replies', 'ME_REPLIES', 20, 70),
    section('## Decisions', 'ME_DECISIONS', 20, 70),
    section('## Before acting', 'ME_BEFORE', 12, 70),
    section('## Evidence', 'ME_EVIDENCE', 10, 70),
    section('## Delivery', 'ME_DELIVERY', 5, 70),
  ].join('\n');
  const guideText = section('## Guide', 'GUIDE_LINE', 75, 60);
  assert.ok(meText.length >= 5800 && meText.length <= 6600, `me ${meText.length}`);
  assert.ok(guideText.length >= 5800 && guideText.length <= 6600, `guide ${guideText.length}`);
  put(bank, 'me.md', meText);
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/cds/guide.md', guideText);
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_OWNER_WORD' }) + '\n');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  const workerEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_w' };
  /** @param {string[]} args @param {Record<string, string>} [e] */
  const hook = (args, e = env) => spawnBank(args, { env: e, cwd: repo });
  assert.equal(spawnBank(['role-register', '--terminal', 'term_w', '--role', 'implementer'], { env, cwd: repo }).status, 0);
  const rules = hook(['context', 'rules'], workerEnv);
  assert.equal(rules.status, 0, rules.stderr);
  assert.ok(rules.stdout.length <= 10000, `rules stdout ${rules.stdout.length}`);
  assert.match(rules.stdout, /# How I work \(me\.md\)/);
  assert.doesNotMatch(rules.stdout, /## Replies|ME_REPLIES|## Decisions|ME_DECISIONS/);
  assert.match(rules.stdout, /ME_BEFORE line 0 /);
  assert.match(rules.stdout, /ME_DELIVERY line 4 /);
  assert.doesNotMatch(rules.stdout, /# Group cds guide|GUIDE_LINE|INBOX_OWNER_WORD/);
  const p1 = hook(['context', 'protocol', '--part', '1'], workerEnv);
  assert.equal(p1.status, 0, p1.stderr);
  assert.equal(p1.stdout, '');
  const p2 = hook(['context', 'protocol', '--part', '2'], workerEnv);
  assert.equal(p2.status, 0, p2.stderr);
  assert.ok(p2.stdout.length <= 10000, `part2 stdout ${p2.stdout.length}`);
  assert.match(p2.stdout, /# Group cds guide/);
  assert.match(p2.stdout, /GUIDE_LINE line 0 /);
  assert.match(p2.stdout, /GUIDE_LINE line 74 /);
  assert.doesNotMatch(p2.stdout, /# How I work|## Replies|INBOX_OWNER_WORD/);
  assert.equal(hook(['context', 'glossary'], workerEnv).stdout, '');
  assert.equal(hook(['context', 'glossary', '--inbox', '--group'], workerEnv).stdout, '');
  assert.equal(hook(['context', 'glossary', '--inbox'], workerEnv).stdout, '');
  for (const args of [['context', 'glossary'], ['context', 'glossary', '--inbox', '--group'], ['context', 'protocol', '--part', '1'], ['context', 'protocol', '--part', '2'], ['context', 'rules'], ['context', 'skills']]) {
    const r = hook(args, workerEnv);
    assert.equal(r.status, 0, args.join(' '));
    assert.ok(r.stdout.length <= 10000, `${args.join(' ')} stdout ${r.stdout.length}`);
  }
  const mainGloss = hook(['context', 'glossary']);
  assert.equal(mainGloss.status, 0, mainGloss.stderr);
  assert.match(mainGloss.stdout, /# How I work \(me\.md\)/);
  assert.match(mainGloss.stdout, /## Replies/);
  assert.match(mainGloss.stdout, /ME_REPLIES line 0 /);
  assert.match(mainGloss.stdout, /## Decisions/);
  assert.match(mainGloss.stdout, /ME_DELIVERY line 4 /);
  assert.doesNotMatch(mainGloss.stdout, /INBOX_OWNER_WORD|# Group cds guide|GUIDE_LINE/);
  const mainInbox = hook(['context', 'glossary', '--inbox', '--group']);
  assert.equal(mainInbox.status, 0, mainInbox.stderr);
  assert.match(mainInbox.stdout, /## Said today[\s\S]*INBOX_OWNER_WORD/);
  assert.doesNotMatch(mainInbox.stdout, /# How I work|ME_REPLIES|# Group cds guide|GUIDE_LINE/);
  const mainP1 = hook(['context', 'protocol', '--part', '1']);
  assert.match(mainP1.stdout, /# Group memory protocol/);
  const mainP2 = hook(['context', 'protocol', '--part', '2']);
  assert.match(mainP2.stdout, /# Group cds guide/);
  assert.match(mainP2.stdout, /GUIDE_LINE line 74 /);
  assert.doesNotMatch(mainP2.stdout, /# How I work|INBOX_OWNER_WORD/);
  assert.equal(hook(['context', 'rules']).stdout, '');
  for (const args of [['context', 'glossary'], ['context', 'glossary', '--inbox', '--group'], ['context', 'protocol', '--part', '1'], ['context', 'protocol', '--part', '2'], ['context', 'rules'], ['context', 'skills']]) {
    const r = hook(args);
    assert.equal(r.status, 0, args.join(' '));
    assert.ok(r.stdout.length <= 10000, `main ${args.join(' ')} stdout ${r.stdout.length}`);
  }
});

test('Claude SessionStart resume/fork with group memory delivers full me.md, protocol part 1 and full guide to main, me.md and guide to worker', () => {
  const base = tmp('ctx-resume-group-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('gresume');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  /** @param {string} heading @param {string} marker @param {number} n @param {number} width */
  const section = (heading, marker, n, width) => `${heading}\n` + Array.from({ length: n }, (_, i) => `- ${marker} line ${i} ${'x'.repeat(width)}`).join('\n') + '\n';
  const meText = [
    section('## Replies', 'ME_REPLIES', 20, 70),
    section('## Decisions', 'ME_DECISIONS', 20, 70),
    section('## Before acting', 'ME_BEFORE', 12, 70),
    section('## Evidence', 'ME_EVIDENCE', 10, 70),
    section('## Delivery', 'ME_DELIVERY', 5, 70),
  ].join('\n');
  const guideText = section('## Guide', 'GUIDE_LINE', 75, 60);
  assert.ok(meText.length >= 5800 && meText.length <= 6600, `me ${meText.length}`);
  assert.ok(guideText.length >= 5800 && guideText.length <= 6600, `guide ${guideText.length}`);
  put(bank, 'me.md', meText);
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/cds/guide.md', guideText);
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_OWNER_WORD' }) + '\n');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  const workerEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_w' };
  assert.equal(spawnBank(['role-register', '--terminal', 'term_w', '--role', 'implementer'], { env, cwd: repo }).status, 0);
  const ss = JSON.parse(readFileSync(new URL('../../../hooks/hooks.json', import.meta.url), 'utf8')).hooks.SessionStart;
  /** @param {string} ev */
  const resumeCmds = ev => ss.filter(g => new RegExp(`^(?:${g.matcher})$`).test(ev))
    .flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1]))
    .filter(c => c.startsWith('context '));
  /** @param {string} ev @param {Record<string, string>} e */
  const runHooks = (ev, e) => resumeCmds(ev).map(c => {
    const r = spawnBank(c.split(' '), { env: e, cwd: repo });
    assert.equal(r.status, 0, c);
    assert.ok(r.stdout.length <= 10000, `${c}: stdout ${r.stdout.length}`);
    return [c, r.stdout];
  });
  for (const ev of ['resume', 'fork']) {
    const cmds = resumeCmds(ev);
    assert.ok(!cmds.includes('context glossary') && !cmds.some(c => /^context protocol(?: --part \d)?$/.test(c)), `${ev} skips non-group glossary/protocol`);
    for (const c of ['context glossary --group', 'context glossary --inbox --group', 'context protocol --part 1 --group', 'context protocol --part 2 --group']) assert.ok(cmds.includes(c), `${ev} runs ${c}`);
    const main = Object.fromEntries(runHooks(ev, env));
    const mainAll = Object.values(main).join('\n');
    for (const m of ['# How I work (me.md)', '## Replies', 'ME_REPLIES line 0 ', '## Decisions', 'ME_DECISIONS line 0 ', 'ME_DELIVERY line 4 ', '# Group memory protocol', '# Group cds guide', 'GUIDE_LINE line 0 ', 'GUIDE_LINE line 74 ', 'INBOX_OWNER_WORD']) assert.ok(mainAll.includes(m), `${ev} main has ${m}`);
    assert.match(main['context glossary --group'], /## Replies[\s\S]*## Decisions/);
    assert.doesNotMatch(main['context glossary --group'], /INBOX_OWNER_WORD/);
    assert.match(main['context glossary --inbox --group'], /## Said today[\s\S]*INBOX_OWNER_WORD/);
    assert.doesNotMatch(main['context glossary --inbox --group'], /# How I work|# Group cds guide/);
    assert.match(main['context protocol --part 1 --group'], /# Group memory protocol/);
    assert.match(main['context protocol --part 2 --group'], /# Group cds guide[\s\S]*GUIDE_LINE line 74 /);
    assert.doesNotMatch(main['context protocol --part 2 --group'], /# How I work/);
    const worker = Object.fromEntries(runHooks(ev, workerEnv));
    const workerAll = Object.values(worker).join('\n');
    for (const m of ['# How I work (me.md)', 'ME_BEFORE line 0 ', 'ME_DELIVERY line 4 ', '# Group cds guide', 'GUIDE_LINE line 0 ', 'GUIDE_LINE line 74 ']) assert.ok(workerAll.includes(m), `${ev} worker has ${m}`);
    assert.doesNotMatch(workerAll, /## Replies|ME_REPLIES|## Decisions|ME_DECISIONS|# Group memory protocol|INBOX_OWNER_WORD/);
    assert.equal(worker['context glossary --group'], '');
    assert.equal(worker['context glossary --inbox --group'], '');
    assert.equal(worker['context protocol --part 1 --group'], '');
    assert.match(worker['context protocol --part 2 --group'], /GUIDE_LINE line 74 /);
    assert.doesNotMatch(worker['context protocol --part 2 --group'], /# How I work/);
  }
  const offEnv = { ...process.env, HOME: join(base, 'home-off'), MEMORY_BANK: bank };
  mkdirSync(offEnv.HOME, { recursive: true });
  for (const args of [['context', 'glossary', '--group'], ['context', 'glossary', '--inbox', '--group'], ['context', 'protocol', '--part', '1', '--group'], ['context', 'protocol', '--part', '2', '--group']]) {
    const r = spawnBank(args, { env: offEnv, cwd: repo });
    assert.equal(r.status, 0, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
    assert.equal(r.stderr, '', args.join(' '));
  }
});

test('multi-group main context delivers me.md and the group list; inbox stays empty; worker and group off stay unchanged', () => {
  const base = tmp('ctx-multi-group-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('gmulti');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  put(bank, 'me.md', '## Replies\n- ME_MULTI_MARK\n');
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/cds/guide.md', '## Guide\n- GUIDE_CDS\n');
  put(bank, 'groups/ops/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/ops/guide.md', '## Guide\n- GUIDE_OPS\n');
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_SHOULD_NOT_SHOW' }) + '\n');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  const main = spawnBank(['context', 'glossary'], { env, cwd: repo });
  assert.equal(main.status, 0, main.stderr);
  assert.ok(main.stdout.length <= 10000, `main stdout ${main.stdout.length}`);
  assert.match(main.stdout, /# How I work \(me\.md\)/);
  assert.match(main.stdout, /ME_MULTI_MARK/);
  assert.match(main.stdout, /# Groups/);
  assert.match(main.stdout, /bank context group <name>/);
  assert.match(main.stdout, /- cds:/);
  assert.match(main.stdout, /- ops:/);
  assert.doesNotMatch(main.stdout, /INBOX_SHOULD_NOT_SHOW|GUIDE_CDS|GUIDE_OPS/);
  const mailbox = spawnBank(['context', 'glossary', '--inbox'], { env, cwd: repo });
  assert.equal(mailbox.status, 0, mailbox.stderr);
  assert.equal(mailbox.stdout, '');
  const workerEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_multi_w' };
  assert.equal(spawnBank(['role-register', '--terminal', 'term_multi_w', '--role', 'implementer'], { env, cwd: repo }).status, 0);
  for (const args of [['context', 'glossary'], ['context', 'glossary', '--inbox']]) {
    const r = spawnBank(args, { env: workerEnv, cwd: repo });
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    assert.equal(r.stdout, '', args.join(' '));
  }
  const hooks = JSON.parse(readFileSync(new URL('../../../hooks/hooks.json', import.meta.url), 'utf8')).hooks.SessionStart;
  const hookCmds = ev => hooks.filter(g => new RegExp(`^(?:${g.matcher})$`).test(ev))
    .flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1]))
    .filter(c => c.startsWith('context '));
  for (const ev of ['startup', 'resume', 'fork']) {
    const outs = hookCmds(ev).map(c => {
      const r = spawnBank(c.split(' '), { env, cwd: repo });
      assert.equal(r.status, 0, `${ev} ${c}: ${r.stderr}`);
      assert.ok(r.stdout.length <= 10000, `${ev} ${c}: ${r.stdout.length}`);
      return r.stdout;
    }).join('\n');
    assert.match(outs, /# Groups/, ev);
    assert.match(outs, /- cds:/, ev);
    assert.match(outs, /- ops:/, ev);
  }
  const offHome = join(base, 'home-off');
  mkdirSync(offHome, { recursive: true });
  const offEnv = { ...process.env, HOME: offHome, MEMORY_BANK: bank };
  const off = spawnBank(['context', 'glossary'], { env: offEnv, cwd: repo });
  assert.equal(off.status, 0, off.stderr);
  assert.match(off.stdout, /# Bank glossary/);
  assert.doesNotMatch(off.stdout, /# Groups|ME_MULTI_MARK/);
  const offGroup = spawnBank(['context', 'glossary', '--group'], { env: offEnv, cwd: repo });
  assert.equal(offGroup.status, 0, offGroup.stderr);
  assert.equal(offGroup.stdout, '');
  const huge = '## Replies\n' + Array.from({ length: 140 }, (_, i) => `- BIG_MULTI_${i} ${'x'.repeat(70)}`).join('\n') + '\n';
  put(bank, 'me.md', huge);
  const capped = spawnBank(['context', 'glossary'], { env, cwd: repo });
  assert.equal(capped.status, 0, capped.stderr);
  assert.ok(capped.stdout.length <= 10000, `capped ${capped.stdout.length}`);
  assert.match(capped.stderr, /bank: context glossary over 10000 chars; cut \d+ chars from me\.md and group list/);
});

test('Claude group-memory hooks keep every output <=10000 with a large inbox and cap oversized pages naming the cut', () => {
  const base = tmp('ctx-large-inbox-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('linbox');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  /** @param {string} heading @param {string} marker @param {number} n @param {number} width */
  const section = (heading, marker, n, width) => `${heading}\n` + Array.from({ length: n }, (_, i) => `- ${marker} line ${i} ${'x'.repeat(width)}`).join('\n') + '\n';
  const meText = [
    section('## Replies', 'ME_REPLIES', 20, 70),
    section('## Decisions', 'ME_DECISIONS', 20, 70),
    section('## Before acting', 'ME_BEFORE', 12, 70),
    section('## Evidence', 'ME_EVIDENCE', 10, 70),
    section('## Delivery', 'ME_DELIVERY', 5, 70),
  ].join('\n');
  const guideText = section('## Guide', 'GUIDE_LINE', 75, 60);
  assert.ok(meText.length >= 5800 && meText.length <= 6600, `me ${meText.length}`);
  assert.ok(guideText.length >= 5800 && guideText.length <= 6600, `guide ${guideText.length}`);
  put(bank, 'me.md', meText);
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/cds/guide.md', guideText);
  const inboxLines = Array.from({ length: 90 }, (_, i) => JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: `INBOX_LINE_${i} ${'y'.repeat(55)}` }));
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), inboxLines.join('\n') + '\n');
  const inboxText = '## Said today\n' + Array.from({ length: 90 }, (_, i) => `- INBOX_LINE_${i} ${'y'.repeat(55)}`).join('\n');
  assert.ok(inboxText.length >= 5500, `inbox ${inboxText.length}`);
  assert.ok(meText.length + inboxText.length > 10000, 'old me+inbox hook exceeded the Claude cap');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  const workerEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_w' };
  assert.equal(spawnBank(['role-register', '--terminal', 'term_w', '--role', 'implementer'], { env, cwd: repo }).status, 0);
  const ss = JSON.parse(readFileSync(new URL('../../../hooks/hooks.json', import.meta.url), 'utf8')).hooks.SessionStart;
  /** @param {string} ev */
  const hookCmds = ev => ss.filter(g => new RegExp(`^(?:${g.matcher})$`).test(ev))
    .flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1]))
    .filter(c => c.startsWith('context '));
  /** @param {string[]} args @param {Record<string, string>} e */
  const hook = (args, e = env) => spawnBank(args, { env: e, cwd: repo });
  for (const ev of ['startup', 'clear', 'compact', 'resume', 'fork']) {
    for (const c of hookCmds(ev)) {
      for (const [who, e] of [['main', env], ['worker', workerEnv]]) {
        const r = hook(c.split(' '), e);
        assert.equal(r.status, 0, `${ev} ${who} ${c}: ${r.stderr}`);
        assert.ok(r.stdout.length <= 10000, `${ev} ${who} ${c}: stdout ${r.stdout.length}`);
      }
    }
  }
  const main = Object.fromEntries(hookCmds('startup').map(c => [c, hook(c.split(' ')).stdout]));
  const mainGloss = main['context glossary'];
  assert.ok(mainGloss.length <= 10000, `glossary ${mainGloss.length}`);
  assert.match(mainGloss, /# How I work \(me\.md\)/);
  assert.match(mainGloss, /ME_REPLIES line 0 /);
  assert.match(mainGloss, /ME_DELIVERY line 4 /);
  assert.doesNotMatch(mainGloss, /INBOX_LINE_|# Group cds guide|GUIDE_LINE/);
  const mainInbox = main['context glossary --inbox --group'];
  assert.ok(mainInbox.length <= 10000, `inbox ${mainInbox.length}`);
  assert.match(mainInbox, /## Said today/);
  assert.match(mainInbox, /INBOX_LINE_0 /);
  assert.match(mainInbox, /INBOX_LINE_89 /);
  assert.doesNotMatch(mainInbox, /# How I work|ME_REPLIES|# Group cds guide|GUIDE_LINE/);
  const mainAll = Object.values(main).join('\n');
  for (const m of ['# How I work (me.md)', 'ME_REPLIES line 0 ', 'ME_DELIVERY line 4 ', '# Group memory protocol', '# Group cds guide', 'GUIDE_LINE line 0 ', 'GUIDE_LINE line 74 ', 'INBOX_LINE_0 ', 'INBOX_LINE_89 ']) assert.ok(mainAll.includes(m), `main hooks missing ${m}`);
  assert.match(main['context protocol --part 1'], /# Group memory protocol/);
  assert.match(main['context protocol --part 2'], /# Group cds guide[\s\S]*GUIDE_LINE line 74 /);
  assert.doesNotMatch(main['context protocol --part 2'], /# How I work|INBOX_LINE_/);
  const worker = Object.fromEntries(hookCmds('startup').map(c => [c, hook(c.split(' '), workerEnv).stdout]));
  assert.match(worker['context rules'], /# How I work \(me\.md\)/);
  assert.doesNotMatch(worker['context rules'], /## Replies|ME_REPLIES|## Decisions|ME_DECISIONS/);
  assert.match(worker['context rules'], /ME_BEFORE line 0 /);
  assert.match(worker['context rules'], /ME_DELIVERY line 4 /);
  assert.match(worker['context protocol --part 2'], /# Group cds guide[\s\S]*GUIDE_LINE line 74 /);
  assert.equal(worker['context glossary --inbox --group'], '');
  assert.doesNotMatch(Object.values(worker).join('\n'), /INBOX_LINE_|Said today|# Group memory protocol/);
  const offEnv = { ...process.env, HOME: join(base, 'home-off'), MEMORY_BANK: bank };
  mkdirSync(offEnv.HOME, { recursive: true });
  for (const args of [['context', 'glossary', '--inbox'], ['context', 'glossary', '--inbox', '--group']]) {
    const r = hook(args, offEnv);
    assert.equal(r.status, 0, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
    assert.equal(r.stderr, '', args.join(' '));
  }
  const hugeInbox = Array.from({ length: 140 }, (_, i) => JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: `HUGE_INBOX_${i} ${'z'.repeat(75)}` }));
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), hugeInbox.join('\n') + '\n');
  const cappedInbox = hook(['context', 'glossary', '--inbox', '--group']);
  assert.equal(cappedInbox.status, 0, cappedInbox.stderr);
  assert.ok(cappedInbox.stdout.length <= 10000, `capped inbox ${cappedInbox.stdout.length}`);
  assert.match(cappedInbox.stdout, /HUGE_INBOX_0 /);
  assert.match(cappedInbox.stdout, /\[truncated to output cap\]/);
  assert.match(cappedInbox.stderr, /bank: context glossary --inbox over 10000 chars; cut \d+ chars from inbox/);
  put(bank, 'me.md', '## Before acting\n' + Array.from({ length: 130 }, (_, i) => `- BIG_ME_${i} ${'m'.repeat(70)}`).join('\n'));
  put(bank, 'groups/cds/guide.md', '## Guide\n' + Array.from({ length: 130 }, (_, i) => `- BIG_GUIDE_${i} ${'g'.repeat(70)}`).join('\n'));
  for (const [args, e, from] of [
    [['context', 'glossary'], env, /me\.md/],
    [['context', 'protocol', '--part', '2'], env, /guide\.md/],
    [['context', 'protocol'], env, /group protocol and guide/],
    [['context', 'rules'], workerEnv, /me\.md/],
    [['context', 'protocol', '--part', '2'], workerEnv, /guide\.md/],
  ]) {
    const r = hook(args, e);
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    assert.ok(r.stdout.length <= 10000, `${args.join(' ')} stdout ${r.stdout.length}`);
    assert.match(r.stderr, new RegExp(`bank: context ${args[1]} over 10000 chars; cut \\d+ chars from ${from.source}`));
  }
});

test('context subagent --worker without group memory returns the same rules and skills as a subagent', () => {
  const bank = tmp(), repo = mkrepo('wplain'), home = tmp();
  put(bank, 'rules/wplain/r.md', 'PROJECT RULE\n');
  put(bank, 'rules/global/g.md', 'GLOBAL RULE\n');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  const plain = spawnBank(['context', 'subagent', '--cli', 'opencode'], { env, cwd: repo });
  const worker = spawnBank(['context', 'subagent', '--cli', 'opencode', '--worker'], { env, cwd: repo });
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(worker.status, 0, worker.stderr);
  assert.match(worker.stdout, /PROJECT RULE/);
  assert.match(worker.stdout, /GLOBAL RULE/);
  assert.equal(worker.stdout, plain.stdout);
});

test('context subagent --cli claude with group memory names the cut pages on stderr when it still exceeds 10000', () => {
  const base = tmp('ctx-group-cut-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('gcut');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  /** @param {string} marker @param {number} n @param {number} width */
  const lines = (marker, n, width) => Array.from({ length: n }, (_, i) => `- ${marker} line ${i} ${'x'.repeat(width)}`).join('\n') + '\n';
  put(bank, 'me.md', '## Replies\n- replies go here\n\n## Evidence\n' + lines('BIG_ME', 120, 70));
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/cds/guide.md', '## Guide\n' + lines('BIG_GUIDE', 95, 70));
  const r = spawnBank(['context', 'subagent', '--cli', 'claude'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: repo });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.length <= 10000, `stdout ${r.stdout.length}`);
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /\[truncated to fit hook output limit\]/);
  assert.match(r.stderr, /truncated/);
  assert.match(r.stderr, /\d+ chars from me\.md/);
  assert.match(r.stderr, /\d+ chars from guide\.md/);
});

test('context subagent: all parts off prints nothing; missing --cli prints usage on stderr', () => {
  const bank = tmp(), repo = mkrepo('sub4');
  put(bank, 'rules/sub4/r.md', 'PROJECT RULE\n');
  run(bank, repo, 'context', 'off', '--subagent');
  for (const cli of ['claude', 'opencode']) assert.equal(run(bank, repo, 'context', 'subagent', '--cli', cli).stdout, '');
  const m = run(bank, repo, 'context', 'subagent'); assert.equal(m.status, 0); assert.equal(m.stdout, ''); assert.match(m.stderr, /usage: bank context subagent --cli <claude\|opencode\|agy>/);
  const b = run(bank, repo, 'context', 'subagent', '--cli', 'vim'); assert.match(b.stderr, /usage: bank context subagent/);
});

const DAY = 864e5;
const CTX_URL = new URL('./context.mjs', import.meta.url).href;
const curateFx = (proj = 'cn') => {
  const bank = tmp(), cache = join(bank, '.cache/curate');
  /** @param {string} run @param {Record<string, unknown>} s */
  const status = (run, s) => put(bank, `.cache/curate/${run}/status.json`, JSON.stringify({ project: proj, ...s }));
  /** @param {Record<string, unknown>} s @param {number} [at] */
  const skip = (s, at = Date.now()) => put(bank, '.cache/curate/bg-skip.json', JSON.stringify({ project: proj, at, ...s }));
  const notice = (p = proj) => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { curateNoticeLine } from ${JSON.stringify(CTX_URL)}; process.stdout.write(curateNoticeLine(${JSON.stringify(p)}));`], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
    assert.equal(r.status, 0);
    return r.stdout;
  };
  return { bank, cache, status, skip, notice };
};
const AGO3D = () => Date.now() - 3 * DAY - 36e5;


test('curateNoticeLine: 2+ ready runs show one count line with the projects and paused clause; 1 has single line', () => {
  const f = curateFx('cn'); f.status('20261105-100000-aa', { state: 'ready', at: AGO3D(), project: 'my-a' });
  assert.match(f.notice(), /curate run 20261105-100000-aa ready \(3d\) - run \/curate review - background curate paused \(project my-a\)/);
  f.status('20261106-100000-bb', { state: 'ready', at: AGO3D(), project: 'b' });
  const two = f.notice();
  assert.match(two, /^2 curate runs ready \(projects my-a, b\) - run \/curate review - background curate paused$/m);
  f.status('20261107-100000-cc', { state: 'ready', at: AGO3D(), project: 'cn' });
  f.status('20261107-110000-dd', { state: 'ready', at: AGO3D(), project: 'dn' });
  f.status('20261107-120000-ee', { state: 'ready', at: AGO3D(), project: 'en' });
  assert.match(f.notice(), /^5 curate runs ready \(projects my-a, b, cn, dn, en\) - run \/curate review - background curate paused$/m);
  assert.match(f.notice(''), /^5 curate runs ready \(projects my-a, b, cn, dn, en\) - run \/curate review - background curate paused$/m);
});
test('curateNoticeLine: a ready run of another project or a manual run shows with its project', () => {
  const f = curateFx(); f.status('20261105-100000-zz', { state: 'ready', at: AGO3D(), project: 'zz' });
  assert.match(f.notice(), /curate run 20261105-100000-zz ready \(3d\) - run \/curate review - background curate paused \(project zz\)/);
  const g = curateFx(); g.status('20261105-100000-cn', { state: 'ready', at: AGO3D(), manual: true });
  assert.match(g.notice(), /curate run 20261105-100000-cn ready \(3d\) - run \/curate review - background curate paused$/m);
});
test('curateNoticeLine: another project\'s failed run or skip shows with its project', () => {
  const f = curateFx(); f.status('20261105-100000-zz', { state: 'failed', step: 'x', at: Date.now() - 6e4, project: 'zz' });
  assert.match(f.notice(), /bg curate failed: x \(1m ago\) \(project zz\)/);
  const g = curateFx(); g.skip({ reason: 'no-key', project: 'zz' }, Date.now() - 40 * 6e4 - 6e3);
  assert.match(g.notice(), /bg curate skipped: no-key \(40m ago\) \(project zz\)/);
  const h = curateFx(); h.skip({ reason: 'no-key', project: null }, Date.now() - 40 * 6e4 - 6e3);
  assert.match(h.notice(), /bg curate skipped: no-key \(40m ago\)$/m);
});
test('curateNoticeLine: corrupt status.json shows nothing', () => {
  const f = curateFx(); put(f.bank, '.cache/curate/20261105-100000-cn/status.json', '{nope');
  assert.doesNotMatch(f.notice(), /curate run|bg curate/);
});
test('curateNoticeLine: empty proj shows the global ready notice with its project; no run shows nothing', () => {
  const f = curateFx(); f.status('20261105-100000-zz', { state: 'ready', at: AGO3D(), project: 'zz' });
  assert.match(f.notice(''), /curate run 20261105-100000-zz ready \(3d\) - run \/curate review - background curate paused \(project zz\)/);
  assert.equal(curateFx().notice(''), '');
});
test('curateNoticeLine: failed run shows step and age', () => {
  const f = curateFx(); f.status('20261108-100000-cn', { state: 'failed', step: 'extract', at: Date.now() - 2 * 36e5 - 6e4 });
  assert.match(f.notice(), /bg curate failed: extract \(2h ago\)/);
});
test('curateNoticeLine: ready plus skip shows only ready', () => {
  const f = curateFx(); f.status('20261105-100000-cn', { state: 'ready', at: AGO3D() }); f.skip({ reason: 'no-key' });
  const o = f.notice(); assert.match(o, /ready \(3d\)/); assert.doesNotMatch(o, /skipped/);
});
test('curateNoticeLine: ready run shows id and age in days and paused clause', () => {
  const f = curateFx(); f.status('20261105-100000-cn', { state: 'ready', at: AGO3D() });
  assert.match(f.notice(), /curate run 20261105-100000-cn ready \(3d\) - run \/curate review - background curate paused/);
});
test('curateNoticeLine: skip older than 24 h shows nothing', () => {
  const f = curateFx(); f.skip({ reason: 'no-key' }, Date.now() - DAY - 6e4);
  assert.doesNotMatch(f.notice(), /bg curate/);
});
test('curateNoticeLine: skip record shows reason and age', () => {
  const f = curateFx(); f.skip({ reason: 'no-key' }, Date.now() - 40 * 6e4 - 6e3);
  assert.match(f.notice(), /bg curate skipped: no-key \(40m ago\)/);
});

test('context commands with missing bank: every block is absent and exits 0', () => {
  const missing = join(tmp(), 'nobank'), repo = mkrepo('mb');
  for (const args of [['glossary'], ['protocol'], ['index'], ['rules'], ['rules', '--global'], ['skills']]) {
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
  assert.equal(run(bank, repo, 'context', 'off', 'index').status, 0);
  const before = readFileSync(join(bank, '.cache/context-off'), 'utf8');
  for (const verb of ['off', 'on']) {
    const r = run(bank, repo, 'context', verb, 'bogus');
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /unknown context name bogus; use rules \| index \| skills/);
    assert.equal(readFileSync(join(bank, '.cache/context-off'), 'utf8'), before);
  }
});

test('context off/on/status: missing bank prints NO_BANK on stdout and exits 0', () => {
  const missing = join(tmp(), 'nobank-sw'), repo = mkrepo('cnb');
  for (const args of [['status'], ['off', 'index'], ['on', 'index']]) {
    const r = run(missing, repo, 'context', ...args);
    assert.equal(r.status, 0, args.join(' '));
    assert.equal(r.stderr, '', args.join(' '));
    assert.match(r.stdout, /^bank: no bank at /, args.join(' '));
  }
});

test('context off/on: write failure prints failed line on stdout, exits 0, and keeps previous list', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const bank = tmp(), repo = mkrepo('cwf');
  assert.equal(run(bank, repo, 'context', 'off', 'index').status, 0);
  const offFile = join(bank, '.cache/context-off');
  chmodSync(offFile, 0o444);
  try {
    const r = run(bank, repo, 'context', 'off', 'rules');
    assert.equal(r.status, 0);
    assert.match(r.stdout, /^bank: context off failed: /);
    assert.equal(readFileSync(offFile, 'utf8'), 'index\n');
  } finally { chmodSync(offFile, 0o644); }
});

test('context: ORCA_TERMINAL_HANDLE trims worker roles to subagent group, keeps lead full, and fails open on miss', async () => {
  const bank = tmp(), repo = mkrepo('role-ctx');
  g(repo, 'symbolic-ref', '--short', 'HEAD');
  put(bank, 'rules/role-ctx/r.md', FM + 'PROJECT RULE\n');
  put(bank, 'knowledge/role-ctx/n.md', note('NOTE SUMMARY'));
  put(bank, 'skills/role-ctx/sk/SKILL.md', skill('sk', 'PROJECT SKILL'));

  /** @param {string[]} args @param {Record<string, string>} [extraEnv] */
  const runWith = (args, extraEnv = {}) => spawnBank(args, { env: { ...process.env, MEMORY_BANK: bank, ...extraEnv }, cwd: repo });

  assert.equal(runWith(['role-register', '--terminal', 'term_lead', '--role', 'lead']).status, 0);
  /** @type {Array<[string, RegExp]>} */
  const checks = [['glossary', /# Bank glossary/], ['protocol', /# Memory bank protocol/], ['index', /NOTE SUMMARY/], ['rules', /PROJECT RULE/], ['skills', /PROJECT SKILL/]];
  for (const [sub, re] of checks) {
    const r = runWith(['context', sub], { ORCA_TERMINAL_HANDLE: 'term_lead' });
    assert.equal(r.status, 0, sub);
    assert.match(r.stdout, re, `lead ${sub}`);
  }
  const lead1 = runWith(['context', 'protocol', '--part', '1'], { ORCA_TERMINAL_HANDLE: 'term_lead' });
  const lead2 = runWith(['context', 'protocol', '--part', '2'], { ORCA_TERMINAL_HANDLE: 'term_lead' });
  assert.equal(lead1.status, 0); assert.equal(lead2.status, 0);
  assert.match(lead1.stdout, /# Memory bank protocol/);
  assert.ok(lead2.stdout.startsWith('## '), lead2.stdout.slice(0, 40));
  assert.equal(lead1.stdout + lead2.stdout, runWith(['context', 'protocol'], { ORCA_TERMINAL_HANDLE: 'term_lead' }).stdout);

  for (const role of ['reviewer', 'implementer', 'researcher']) {
    const handle = `term_${role}`;
    assert.equal(runWith(['role-register', '--terminal', handle, '--role', role]).status, 0);
    for (const sub of ['glossary', 'protocol', 'index']) {
      const r = runWith(['context', sub], { ORCA_TERMINAL_HANDLE: handle });
      assert.equal(r.status, 0, `${role} ${sub}`);
      assert.equal(r.stdout, '', `${role} must omit ${sub}`);
    }
    for (const part of ['1', '2']) {
      const r = runWith(['context', 'protocol', '--part', part], { ORCA_TERMINAL_HANDLE: handle });
      assert.equal(r.status, 0, `${role} protocol part ${part}`);
      assert.equal(r.stdout, '', `${role} must omit protocol part ${part}`);
    }
    assert.match(runWith(['context', 'rules'], { ORCA_TERMINAL_HANDLE: handle }).stdout, /PROJECT RULE/);
    assert.match(runWith(['context', 'skills'], { ORCA_TERMINAL_HANDLE: handle }).stdout, /PROJECT SKILL/);
  }

  assert.equal(runWith(['context', 'off', 'rules']).status, 0);
  assert.match(runWith(['context', 'rules'], { ORCA_TERMINAL_HANDLE: 'term_reviewer' }).stdout, /PROJECT RULE/);
  assert.equal(runWith(['context', 'on', 'rules']).status, 0);
  assert.equal(runWith(['context', 'off', '--subagent', 'rules']).status, 0);
  assert.equal(runWith(['context', 'rules'], { ORCA_TERMINAL_HANDLE: 'term_reviewer' }).stdout, '');
  assert.match(runWith(['context', 'rules'], { ORCA_TERMINAL_HANDLE: 'term_lead' }).stdout, /PROJECT RULE/);
  assert.equal(runWith(['context', 'on', '--subagent', 'rules']).status, 0);

  const interactive = runWith(['context', 'glossary'], { ORCA_TERMINAL_HANDLE: 'term_interactive', BANK_ROLE_MAP_WAIT_MS: '5000' });
  assert.equal(interactive.status, 0);
  assert.match(interactive.stdout, /# Bank glossary/);
  assert.equal(interactive.stderr, '', 'interactive Orca session must not log a role-map miss');
  assert.equal(existsSync(join(bank, '.cache/role-map-misses.jsonl')), false);

  const { writeSpawningMarker } = await import('../../entity/role-map.mjs');
  writeSpawningMarker({ bank });
  const miss = runWith(['context', 'glossary'], { ORCA_TERMINAL_HANDLE: 'term_unregistered', ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '60', BANK_ROLE_MAP_POLL_MS: '15' });
  assert.equal(miss.status, 0);
  assert.match(miss.stdout, /# Bank glossary/);
  assert.match(miss.stderr, /role-map: miss for term_unregistered/);
  assert.match(readFileSync(join(bank, '.cache/role-map-misses.jsonl'), 'utf8'), /term_unregistered/);
});

test('context role: resolves handle with delayed registration and marks worker sessions', async () => {
  const bank = tmp(), repo = mkrepo('role-cmd');
  /** @param {string[]} args @param {Record<string, string>} [extraEnv] @param {() => void} [onSpawn] */
  const runAsync = async (args, extraEnv = {}, onSpawn) => {
    const c = spawnProc(process.execPath, [SCRIPT, ...args], { env: { ...process.env, MEMORY_BANK: bank, ...extraEnv }, cwd: repo });
    if (onSpawn) c.once('spawn', onSpawn);
    const r = await c.done;
    return { status: r.code, stdout: r.out, stderr: r.err };
  };

  const { writeSpawningMarker } = await import('../../entity/role-map.mjs');
  writeSpawningMarker({ bank });
  const res = await runAsync(
    ['context', 'role', '--session', 'ses_late1'],
    { ORCA_TERMINAL_HANDLE: 'term_late', ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '15000', BANK_ROLE_MAP_POLL_MS: '15' },
    () => run(bank, repo, 'role-register', '--terminal', 'term_late', '--role', 'implementer'),
  );
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout), { hit: true, role: 'implementer', mode: 'worker' });
  assert.match(readFileSync(join(bank, '.cache/role-map-worker-sessions'), 'utf8'), /^ses_late1\timplementer$/m);

  run(bank, repo, 'role-register', '--terminal', 'term_lead_ctx', '--role', 'lead');
  const leadRes = await runAsync(['context', 'role', '--session', 'ses_lead1'], { ORCA_TERMINAL_HANDLE: 'term_lead_ctx', ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '500', BANK_ROLE_MAP_POLL_MS: '15' });
  assert.equal(leadRes.status, 0, leadRes.stderr);
  assert.deepEqual(JSON.parse(leadRes.stdout), { hit: true, role: 'lead', mode: 'main' });
  assert.match(readFileSync(join(bank, '.cache/role-map-worker-sessions'), 'utf8'), /^ses_lead1\tlead$/m);

  const miss = await runAsync(['context', 'role'], { ORCA_TERMINAL_HANDLE: 'term_none', ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '40', BANK_ROLE_MAP_POLL_MS: '10' });
  assert.equal(miss.status, 0);
  assert.deepEqual(JSON.parse(miss.stdout), { hit: false, role: null, mode: 'main' });
});

test('context role --session: session-handle map wins over ORCA_TERMINAL_HANDLE env', async () => {
  const { writeSessionHandle } = await import('../../entity/role-map.mjs');
  const bank = tmp(), repo = mkrepo('role-sess-map');
  run(bank, repo, 'role-register', '--terminal', 'term_env_lead', '--role', 'lead');
  run(bank, repo, 'role-register', '--terminal', 'term_map_rev', '--role', 'reviewer');
  writeSessionHandle('ses_map_wins', 'term_map_rev', { bank });

  const mapped = spawnBank(['context', 'role', '--session', 'ses_map_wins'], {
    env: { ...process.env, MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_env_lead' },
    cwd: repo,
  });
  assert.equal(mapped.status, 0, mapped.stderr);
  assert.deepEqual(JSON.parse(mapped.stdout), { hit: true, role: 'reviewer', mode: 'worker' });

  const unmapped = spawnBank(['context', 'role', '--session', 'ses_no_map'], {
    env: { ...process.env, MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_env_lead' },
    cwd: repo,
  });
  assert.equal(unmapped.status, 0, unmapped.stderr);
  assert.deepEqual(JSON.parse(unmapped.stdout), { hit: true, role: 'lead', mode: 'main' });
});

test('resolveHandleRole: deterministic in-process poll hits after delayed entry write', async (t) => {
  const { resolveHandleRole, writeSpawningMarker } = await import('../../entity/role-map.mjs');
  const bank = tmp();
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  writeSpawningMarker({ bank, now: Date.now() });
  const pending = resolveHandleRole('term_poll_test', { bank, waitMs: 3000, pollMs: 15, poll: true });
  mkdirSync(join(bank, '.cache/role-map'), { recursive: true });
  writeFileSync(join(bank, '.cache/role-map/term_poll_test.json'), JSON.stringify({ role: 'implementer', mode: 'worker' }));
  t.mock.timers.tick(15);
  const res = await pending;
  assert.equal(res.hit, true);
  assert.equal(res.role, 'implementer');
  assert.equal(res.mode, 'worker');
  assert.ok(res.waitedMs > 0);
});

test('context rules, skills, index, subagent: session project list wins over cwd project and concatenates; absent list keeps cwd behaviour', async () => {
  const { addSessionProject } = await import('../../entity/session-projects.mjs');
  const bank = tmp(), cwdRepo = mkrepo('cwdproj'), nonGit = tmp();
  put(bank, 'rules/cwdproj/r.md', 'CWD RULE\n');
  put(bank, 'rules/alpha/r.md', 'ALPHA RULE\n');
  put(bank, 'rules/beta/r.md', 'BETA RULE\n');
  put(bank, 'skills/cwdproj/cwd-sk/SKILL.md', '---\ndescription: cwd skill\n---\nbody\n');
  put(bank, 'skills/alpha/alpha-sk/SKILL.md', '---\ndescription: alpha skill\n---\nbody\n');
  put(bank, 'skills/beta/beta-sk/SKILL.md', '---\ndescription: beta skill\n---\nbody\n');
  put(bank, 'knowledge/cwdproj/c.md', note('cwd note'));
  put(bank, 'knowledge/alpha/a.md', note('alpha note'));
  put(bank, 'knowledge/beta/b.md', note('beta note'));

  addSessionProject('bot_sess_1', { name: 'alpha', path: '/repos/alpha' }, bank);
  addSessionProject('bot_sess_1', { name: 'beta', path: '/repos/beta' }, bank);

  /** @param {string[]} args @param {string} cwd @param {Record<string, string>} [extraEnv] */
  const runWith = (args, cwd, extraEnv = {}) => spawnBank(args, {
    env: { ...process.env, MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: '', ...extraEnv },
    cwd,
  });

  const sessEnv = { ORCA_AGENT_SESSION_ID: 'bot_sess_1' };
  for (const cwd of [cwdRepo, nonGit]) {
    const r = runWith(['context', 'rules'], cwd, sessEnv);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /ALPHA RULE/);
    assert.match(r.stdout, /BETA RULE/);
    assert.doesNotMatch(r.stdout, /CWD RULE/);

    const s = runWith(['context', 'skills'], cwd, sessEnv);
    assert.equal(s.status, 0);
    assert.match(s.stdout, /alpha-sk/);
    assert.match(s.stdout, /beta-sk/);
    assert.doesNotMatch(s.stdout, /cwd-sk/);

    const i = runWith(['context', 'index'], cwd, sessEnv);
    assert.equal(i.status, 0);
    assert.match(i.stdout, /## alpha/);
    assert.match(i.stdout, /## beta/);
    assert.doesNotMatch(i.stdout, /## cwdproj/);

    const sub = runWith(['context', 'subagent', '--cli', 'claude'], cwd, sessEnv);
    assert.equal(sub.status, 0);
    const parsed = JSON.parse(sub.stdout).hookSpecificOutput.additionalContext;
    assert.match(parsed, /ALPHA RULE/);
    assert.match(parsed, /BETA RULE/);
    assert.match(parsed, /alpha-sk/);
    assert.match(parsed, /beta-sk/);
    assert.doesNotMatch(parsed, /CWD RULE|cwd-sk/);
  }

  put(bank, 'rules/alpha/big.md', 'A'.repeat(350) + '\n');
  put(bank, 'rules/beta/big.md', 'B'.repeat(350) + '\n');
  const capped = runWith(['context', 'rules'], nonGit, { ...sessEnv, BANK_CTX_SLICE_MAX_CHARS: '700' });
  assert.equal(capped.status, 0);
  assert.ok(capped.stdout.length < 700, `expected < 700, got ${capped.stdout.length}`);
  assert.match(capped.stdout, /Bank rules past the output cap/);

  const fallback = runWith(['context', 'rules'], cwdRepo, { ORCA_AGENT_SESSION_ID: 'unregistered_sess' });
  assert.equal(fallback.status, 0);
  assert.match(fallback.stdout, /CWD RULE/);
  assert.doesNotMatch(fallback.stdout, /ALPHA RULE/);
});

test('context and context role: bot home cwd trims Reviewer to rules+skills, project bot to context: list, and keeps checkout full', async () => {
  const { addSessionProject } = await import('../../entity/session-projects.mjs');
  const bank = tmp(), home = tmp(), repo = mkrepo('proj-bot');
  const revCwd = join(home, '.orca', 'bots', 'Reviewer');
  const botCwd = join(home, '.orca', 'bots', 'Orcafy');
  const unmanagedCwd = join(home, '.orca', 'bots', 'Unmanaged');
  mkdirSync(revCwd, { recursive: true });
  mkdirSync(botCwd, { recursive: true });
  mkdirSync(unmanagedCwd, { recursive: true });
  writeFileSync(join(botCwd, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: [repo], preset: 'cheap' }));

  put(bank, 'rules/proj-bot/r.md', 'BOT PROJ RULE\n');
  put(bank, 'skills/proj-bot/sk/SKILL.md', '---\ndescription: bot skill\n---\nbody\n');
  put(bank, 'knowledge/proj-bot/k.md', note('bot note'));
  addSessionProject('bot_rev_1', { name: 'proj-bot', path: repo }, bank);
  addSessionProject('bot_proj_1', { name: 'proj-bot', path: repo }, bank);

  /** @param {string[]} args @param {string} cwd @param {string} sid */
  const runBot = (args, cwd, sid) => spawnBank(args, {
    env: { ...process.env, MEMORY_BANK: bank, HOME: home, ORCA_TERMINAL_HANDLE: '', ORCA_AGENT_SESSION_ID: sid },
    cwd,
  });

  const revRole = runBot(['context', 'role', '--session', 'ses_bot_rev'], revCwd, 'bot_rev_1');
  assert.equal(revRole.status, 0, revRole.stderr);
  assert.deepEqual(JSON.parse(revRole.stdout), { hit: true, role: 'reviewer', mode: 'worker' });
  assert.match(readFileSync(join(bank, '.cache/role-map-worker-sessions'), 'utf8'), /^ses_bot_rev\treviewer$/m);

  for (const sub of ['glossary', 'protocol', 'index']) {
    const out = runBot(['context', sub], revCwd, 'bot_rev_1');
    assert.equal(out.status, 0);
    assert.equal(out.stdout, '', `${sub} must be empty for Reviewer bot`);
  }
  for (const part of ['1', '2']) {
    const out = runBot(['context', 'protocol', '--part', part], revCwd, 'bot_rev_1');
    assert.equal(out.status, 0);
    assert.equal(out.stdout, '', `protocol part ${part} must be empty for Reviewer bot without protocol context`);
  }
  const revRules = runBot(['context', 'rules'], revCwd, 'bot_rev_1');
  assert.equal(revRules.status, 0);
  assert.match(revRules.stdout, /BOT PROJ RULE/);
  const revSkills = runBot(['context', 'skills'], revCwd, 'bot_rev_1');
  assert.equal(revSkills.status, 0);
  assert.match(revSkills.stdout, /bot skill/);

  const projRole = runBot(['context', 'role', '--session', 'ses_bot_proj'], botCwd, 'bot_proj_1');
  assert.equal(projRole.status, 0, projRole.stderr);
  assert.deepEqual(JSON.parse(projRole.stdout), { hit: true, role: 'bot', mode: 'main', context: ['rules', 'skills', 'protocol', 'glossary'] });
  assert.match(runBot(['context', 'glossary'], botCwd, 'bot_proj_1').stdout, /# Bank glossary/);
  const botProto = runBot(['context', 'protocol'], botCwd, 'bot_proj_1');
  const botP1 = runBot(['context', 'protocol', '--part', '1'], botCwd, 'bot_proj_1');
  const botP2 = runBot(['context', 'protocol', '--part', '2'], botCwd, 'bot_proj_1');
  assert.match(botProto.stdout, /# Memory bank protocol/);
  assert.match(botP1.stdout, /# Memory bank protocol/);
  assert.ok(botP2.stdout.startsWith('## '), botP2.stdout.slice(0, 40));
  assert.equal(botP1.stdout + botP2.stdout, botProto.stdout);
  assert.match(runBot(['context', 'rules'], botCwd, 'bot_proj_1').stdout, /BOT PROJ RULE/);
  assert.match(runBot(['context', 'skills'], botCwd, 'bot_proj_1').stdout, /bot skill/);
  assert.equal(runBot(['context', 'index'], botCwd, 'bot_proj_1').stdout, '');

  const unmanagedRole = runBot(['context', 'role'], unmanagedCwd, '');
  assert.deepEqual(JSON.parse(unmanagedRole.stdout), { hit: false, role: null, mode: 'main' });

  assert.match(runBot(['context', 'glossary'], repo, '').stdout, /# Bank glossary/);
  assert.match(runBot(['context', 'index'], repo, '').stdout, /## proj-bot/);
});

test('Orca worker-start gets compact set by default with or without a role while bots and owners keep the full set', () => {
  const base = tmp('ctx-orca-default-worker-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('orca-dw');
  const binDir = join(base, 'bin');
  const botCwd = join(home, '.orca', 'bots', 'Orcafy');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  mkdirSync(botCwd, { recursive: true });
  writeFileSync(join(botCwd, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: [repo], preset: 'cheap' }));
  mkdirSync(binDir, { recursive: true });
  const fakeOrca = join(binDir, 'orca');
  writeFileSync(fakeOrca, `#!/bin/sh
cat <<'EOF'
${JSON.stringify({
    ok: true,
    result: {
      workers: [
        { agentTerminalHandle: 'term_no_role', dispatchStatus: 'dispatched' },
        { agentTerminalHandle: 'structworker_abc', dispatchStatus: 'dispatched', resource: { endpointIncarnation: 'structured:abc-123' } },
        { agentTerminalHandle: 'term_pending', dispatchStatus: 'pending' },
        { agentTerminalHandle: 'structworker_pending', dispatchStatus: 'pending', resource: { endpointIncarnation: 'structured:pending-123' } },
        { agentTerminalHandle: 'term_other_pending', dispatchStatus: 'pending', resource: { endpointIncarnation: 'structured:other-999' } },
      ],
    },
  })}
EOF
`);
  chmodSync(fakeOrca, 0o755);
  put(bank, 'me.md', '## Replies\n- ME_REPLY_MARK\n\n## Decisions\n- ME_DECISION_MARK\n\n## Before acting\n- ME_WORK_MARK\n');
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [botCwd] }));
  put(bank, 'groups/cds/guide.md', '## Guide\n- GUIDE_MARK\n');
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_MARK' }) + '\n');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank, PATH: `${binDir}:${process.env.PATH}` };

  const unnamedWorkerEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_no_role', ORCA_AGENT_LAUNCH: 'launch-no-role' };
  const roleRes = spawnBank(['context', 'role'], { env: unnamedWorkerEnv, cwd: repo });
  assert.equal(roleRes.status, 0, roleRes.stderr);
  assert.equal(JSON.parse(roleRes.stdout).mode, 'worker');
  const uRules = spawnBank(['context', 'rules'], { env: unnamedWorkerEnv, cwd: repo }).stdout;
  const uProto = spawnBank(['context', 'protocol'], { env: unnamedWorkerEnv, cwd: repo }).stdout;
  const uP1 = spawnBank(['context', 'protocol', '--part', '1'], { env: unnamedWorkerEnv, cwd: repo }).stdout;
  const uGloss = spawnBank(['context', 'glossary'], { env: unnamedWorkerEnv, cwd: repo }).stdout;
  const uInbox = spawnBank(['context', 'glossary', '--inbox', '--group'], { env: unnamedWorkerEnv, cwd: repo }).stdout;
  assert.match(uRules, /ME_WORK_MARK/);
  assert.doesNotMatch(uRules, /ME_REPLY_MARK|ME_DECISION_MARK/);
  assert.match(uProto, /GUIDE_MARK/);
  assert.doesNotMatch(uProto, /# Group memory protocol/);
  assert.equal(uP1, '');
  assert.equal(uGloss, '');
  assert.equal(uInbox, '');

  const structuredEnv = { ...env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'abc-123' };
  delete structuredEnv.ORCA_TERMINAL_HANDLE;
  delete structuredEnv.ORCA_AGENT_LAUNCH;
  assert.equal(JSON.parse(spawnBank(['context', 'role'], { env: structuredEnv, cwd: repo }).stdout).mode, 'worker');
  const sRules = spawnBank(['context', 'rules'], { env: structuredEnv, cwd: repo }).stdout;
  const sProto = spawnBank(['context', 'protocol'], { env: structuredEnv, cwd: repo }).stdout;
  assert.match(sRules, /ME_WORK_MARK/);
  assert.doesNotMatch(sRules, /ME_REPLY_MARK|ME_DECISION_MARK/);
  assert.match(sProto, /GUIDE_MARK/);
  assert.doesNotMatch(sProto, /# Group memory protocol/);
  assert.equal(spawnBank(['context', 'protocol', '--part', '1'], { env: structuredEnv, cwd: repo }).stdout, '');
  assert.equal(spawnBank(['context', 'glossary'], { env: structuredEnv, cwd: repo }).stdout, '');
  assert.equal(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: structuredEnv, cwd: repo }).stdout, '');

  const pendingWorkerEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_pending', ORCA_AGENT_LAUNCH: 'launch-pending' };
  const pRoleRes = spawnBank(['context', 'role'], { env: pendingWorkerEnv, cwd: repo });
  assert.equal(pRoleRes.status, 0, pRoleRes.stderr);
  assert.equal(JSON.parse(pRoleRes.stdout).mode, 'worker');
  const pRules = spawnBank(['context', 'rules'], { env: pendingWorkerEnv, cwd: repo }).stdout;
  const pProto = spawnBank(['context', 'protocol'], { env: pendingWorkerEnv, cwd: repo }).stdout;
  assert.match(pRules, /ME_WORK_MARK/);
  assert.doesNotMatch(pRules, /ME_REPLY_MARK|ME_DECISION_MARK/);
  assert.match(pProto, /GUIDE_MARK/);
  assert.doesNotMatch(pProto, /# Group memory protocol/);
  assert.equal(spawnBank(['context', 'protocol', '--part', '1'], { env: pendingWorkerEnv, cwd: repo }).stdout, '');
  assert.equal(spawnBank(['context', 'glossary'], { env: pendingWorkerEnv, cwd: repo }).stdout, '');
  assert.equal(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: pendingWorkerEnv, cwd: repo }).stdout, '');

  const pendingStructuredEnv = { ...env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'pending-123' };
  delete pendingStructuredEnv.ORCA_TERMINAL_HANDLE;
  delete pendingStructuredEnv.ORCA_AGENT_LAUNCH;
  assert.equal(JSON.parse(spawnBank(['context', 'role'], { env: pendingStructuredEnv, cwd: repo }).stdout).mode, 'worker');
  const psRules = spawnBank(['context', 'rules'], { env: pendingStructuredEnv, cwd: repo }).stdout;
  const psProto = spawnBank(['context', 'protocol'], { env: pendingStructuredEnv, cwd: repo }).stdout;
  assert.match(psRules, /ME_WORK_MARK/);
  assert.doesNotMatch(psRules, /ME_REPLY_MARK|ME_DECISION_MARK/);
  assert.match(psProto, /GUIDE_MARK/);
  assert.doesNotMatch(psProto, /# Group memory protocol/);
  assert.equal(spawnBank(['context', 'protocol', '--part', '1'], { env: pendingStructuredEnv, cwd: repo }).stdout, '');
  assert.equal(spawnBank(['context', 'glossary'], { env: pendingStructuredEnv, cwd: repo }).stdout, '');
  assert.equal(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: pendingStructuredEnv, cwd: repo }).stdout, '');

  const unmatchedPendingEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_unmatched_pending', ORCA_AGENT_LAUNCH: 'launch-unmatched' };
  assert.equal(JSON.parse(spawnBank(['context', 'role'], { env: unmatchedPendingEnv, cwd: repo }).stdout).mode, 'main');
  assert.match(spawnBank(['context', 'glossary'], { env: unmatchedPendingEnv, cwd: repo }).stdout, /ME_REPLY_MARK/);
  assert.match(spawnBank(['context', 'protocol', '--part', '1'], { env: unmatchedPendingEnv, cwd: repo }).stdout, /# Group memory protocol/);
  assert.match(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: unmatchedPendingEnv, cwd: repo }).stdout, /INBOX_MARK/);

  const unmatchedPendingStructuredEnv = { ...env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'unmatched-999' };
  delete unmatchedPendingStructuredEnv.ORCA_TERMINAL_HANDLE;
  delete unmatchedPendingStructuredEnv.ORCA_AGENT_LAUNCH;
  assert.equal(JSON.parse(spawnBank(['context', 'role'], { env: unmatchedPendingStructuredEnv, cwd: repo }).stdout).mode, 'main');
  assert.match(spawnBank(['context', 'glossary'], { env: unmatchedPendingStructuredEnv, cwd: repo }).stdout, /ME_REPLY_MARK/);
  assert.match(spawnBank(['context', 'protocol', '--part', '1'], { env: unmatchedPendingStructuredEnv, cwd: repo }).stdout, /# Group memory protocol/);
  assert.match(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: unmatchedPendingStructuredEnv, cwd: repo }).stdout, /INBOX_MARK/);

  assert.equal(spawnBank(['role-register', '--terminal', 'term_with_role', '--role', 'implementer'], { env, cwd: repo }).status, 0);
  const namedWorkerEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_with_role', ORCA_AGENT_LAUNCH: 'launch-role' };
  assert.match(spawnBank(['context', 'rules'], { env: namedWorkerEnv, cwd: repo }).stdout, /ME_WORK_MARK/);
  assert.doesNotMatch(spawnBank(['context', 'rules'], { env: namedWorkerEnv, cwd: repo }).stdout, /ME_REPLY_MARK|ME_DECISION_MARK/);
  assert.doesNotMatch(spawnBank(['context', 'protocol'], { env: namedWorkerEnv, cwd: repo }).stdout, /# Group memory protocol/);
  assert.equal(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: namedWorkerEnv, cwd: repo }).stdout, '');

  const botEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_bot', ORCA_AGENT_LAUNCH: 'launch-bot' };
  assert.equal(JSON.parse(spawnBank(['context', 'role'], { env: botEnv, cwd: botCwd }).stdout).mode, 'main');
  assert.match(spawnBank(['context', 'glossary'], { env: botEnv, cwd: botCwd }).stdout, /ME_REPLY_MARK/);
  assert.match(spawnBank(['context', 'protocol', '--part', '1'], { env: botEnv, cwd: botCwd }).stdout, /# Group memory protocol/);
  assert.match(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: botEnv, cwd: botCwd }).stdout, /INBOX_MARK/);

  const ownerOrcaEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_owner', ORCA_AGENT_LAUNCH: 'launch-owner' };
  assert.equal(JSON.parse(spawnBank(['context', 'role'], { env: ownerOrcaEnv, cwd: repo }).stdout).mode, 'main');
  assert.match(spawnBank(['context', 'glossary'], { env: ownerOrcaEnv, cwd: repo }).stdout, /ME_REPLY_MARK|ME_DECISION_MARK/);
  assert.match(spawnBank(['context', 'glossary'], { env: ownerOrcaEnv, cwd: repo }).stdout, /ME_DECISION_MARK/);
  assert.match(spawnBank(['context', 'protocol', '--part', '1'], { env: ownerOrcaEnv, cwd: repo }).stdout, /# Group memory protocol/);
  assert.match(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: ownerOrcaEnv, cwd: repo }).stdout, /INBOX_MARK/);

  const ownerEnv = { ...env };
  delete ownerEnv.ORCA_TERMINAL_HANDLE;
  delete ownerEnv.ORCA_AGENT_LAUNCH;
  assert.equal(JSON.parse(spawnBank(['context', 'role'], { env: ownerEnv, cwd: repo }).stdout).mode, 'main');
  assert.match(spawnBank(['context', 'glossary'], { env: ownerEnv, cwd: repo }).stdout, /ME_REPLY_MARK/);
  assert.match(spawnBank(['context', 'protocol', '--part', '1'], { env: ownerEnv, cwd: repo }).stdout, /# Group memory protocol/);
  assert.match(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: ownerEnv, cwd: repo }).stdout, /INBOX_MARK/);
});

test('bank context lead loads only missing sections for compact sessions, emits nothing for main, and persists lead role for compaction', () => {
  const base = tmp('ctx-lead-');
  const home = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('lead-ctx');
  const binDir = join(base, 'bin');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  mkdirSync(binDir, { recursive: true });
  const fakeOrca = join(binDir, 'orca');
  writeFileSync(fakeOrca, `#!/bin/sh
cat <<'EOF'
${JSON.stringify({
    ok: true,
    result: {
      workers: [
        { agentTerminalHandle: 'term_promoted_lead', dispatchStatus: 'dispatched' },
      ],
    },
  })}
EOF
`);
  chmodSync(fakeOrca, 0o755);
  put(bank, 'me.md', '## Replies\n- ME_REPLY_LEAD\n\n## Decisions\n- ME_DECISION_LEAD\n\n## Before acting\n- ME_WORK_LEAD\n');
  put(bank, 'groups/cds/group.json', JSON.stringify({ repos: [repo], bots: [] }));
  put(bank, 'groups/cds/guide.md', '## Guide\n- GUIDE_LEAD\n');
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_LEAD' }) + '\n');
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank, PATH: `${binDir}:${process.env.PATH}` };

  assert.equal(spawnBank(['role-register', '--terminal', 'term_lead_start', '--role', 'lead'], { env, cwd: repo }).status, 0);
  const startedAsLeadEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_lead_start', ORCA_AGENT_LAUNCH: 'launch-lead' };
  const leadAlreadyMain = spawnBank(['context', 'lead'], { env: startedAsLeadEnv, cwd: repo });
  assert.equal(leadAlreadyMain.status, 0, leadAlreadyMain.stderr);
  assert.equal(leadAlreadyMain.stdout, '');

  const promotedEnv = { ...env, ORCA_TERMINAL_HANDLE: 'term_promoted_lead', ORCA_AGENT_LAUNCH: 'launch-worker-first' };
  assert.equal(JSON.parse(spawnBank(['context', 'role'], { env: promotedEnv, cwd: repo }).stdout).mode, 'worker');
  const leadPromo = spawnBank(['context', 'lead'], { env: promotedEnv, cwd: repo });
  assert.equal(leadPromo.status, 0, leadPromo.stderr);
  assert.match(leadPromo.stdout, /# Group memory protocol/);
  assert.match(leadPromo.stdout, /## Replies\n- ME_REPLY_LEAD/);
  assert.match(leadPromo.stdout, /## Decisions\n- ME_DECISION_LEAD/);
  assert.match(leadPromo.stdout, /## Said today\n- INBOX_LEAD/);
  assert.doesNotMatch(leadPromo.stdout, /ME_WORK_LEAD|GUIDE_LEAD/);

  const afterCompactionRole = JSON.parse(spawnBank(['context', 'role'], { env: promotedEnv, cwd: repo }).stdout);
  assert.equal(afterCompactionRole.mode, 'main');
  assert.equal(afterCompactionRole.role, 'lead');
  assert.match(spawnBank(['context', 'glossary'], { env: promotedEnv, cwd: repo }).stdout, /ME_REPLY_LEAD/);
  assert.match(spawnBank(['context', 'protocol', '--part', '1'], { env: promotedEnv, cwd: repo }).stdout, /# Group memory protocol/);
  assert.match(spawnBank(['context', 'glossary', '--inbox', '--group'], { env: promotedEnv, cwd: repo }).stdout, /INBOX_LEAD/);
  assert.equal(spawnBank(['context', 'lead'], { env: promotedEnv, cwd: repo }).stdout, '');
});
