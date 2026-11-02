import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isCuratedText, setClosedFrontmatter } from '../../entity/log.mjs';
import { setFm } from '../../infra/frontmatter.mjs';
import { pairUnits, unitText, unitHash, outcomeLines, summaryLines } from './index.mjs';
import { sliceSections, sliceMarkdownSections } from './sections.mjs';
import { ROLE_SECTIONS, buildRolePrompt } from './role-prompt.mjs';
import { validateReport } from './schema.mjs';
import { layerOf, skillName, guardId } from './target.mjs';
import { tmp, put, mkrepo, mkbank, LOG, stub, SCRIPT } from '../../testkit.mjs';

test('pure helpers: pairUnits, unitText', () => {
  const p = pairUnits([{ f: 'l1', session: 's1' }, { f: 'l2', session: '' }], [{ f: 's-1', session: 's1' }, { f: 's-2', session: 's9' }]);
  assert.deepEqual(p, { units: [{ log: 'l1', stub: 's-1' }, { log: 'l2', stub: null }], orphans: ['s-2'] });
  assert.equal(unitText({ log: 'l', stub: null }, 'Facts:\n- a\n- b', ''), '=== UNIT l ===\n--- log l (line-numbered) ---\n1: Facts:\n2: - a\n3: - b\n');
  assert.equal(unitText({ log: 'l', stub: 's' }, 'Facts:\n- a', 'signals:\n- x\n- y'), '=== UNIT l ===\n--- log l (line-numbered) ---\n1: Facts:\n2: - a\n--- stub s (line-numbered) ---\n1: signals:\n2: - x\n3: - y\n');
});

test('outcomeLines: reports attribute by claim log, rule decisions by src', () => {
  const R = { units: [{ log: 'l1.md', stub: 's1.md' }, { log: 'l2.md', stub: null }], noise: [] };
  const out = outcomeLines(R, [], []);
  assert.deepEqual(out, ['- l1.md -> none', '- l2.md -> none']);
});

test('summaryLines: writes print one line each, skips print one count line per reason', () => {
  const reports = [
    { target: 'p/note-one', status: 'skip', reason: 'in-repo', summary: 'in repo', claims: ['a.md:2:1', 'a.md:5:1'] },
    { target: 'p/note-two', status: 'new', summary: 'adds note two', claims: ['b.md:3:1'] },
    { target: 'p/note-three', status: 'skip', reason: 'thin', summary: 'thin', claims: ['a.md:9:1'] },
    { target: 'p/note-four', status: 'updated', summary: 'updates note four', claims: ['b.md:4:1'] }
  ];
  assert.deepEqual(summaryLines(reports), [
    'new note-two: adds note two (src: b.md)',
    'updated note-four: updates note four (src: b.md)',
    'skip in-repo: 1',
    'skip thin: 1'
  ]);
  assert.deepEqual(summaryLines([]), []);
});

test('outcomeLines: stub-attributed report and rule decision land in the unit outcome line', () => {
  const R = { units: [{ log: 'l1.md', stub: 's1.md' }, { log: 'l2.md', stub: null }], noise: [] };
  const out = outcomeLines(R, [{ claims: ['s1.md:3:1'], status: 'new', target: 'p/note-one' }], [{ src: 's1.md', path: 'rules/x/r.md', outcome: 'added' }]);
  assert.equal(out[0], '- l1.md -> knowledge:note-one, rules:r.md(added)');
  assert.equal(out[1], '- l2.md -> none');
});

test('layerOf: rules/ and learned-skill targets resolve to their layer, everything else (traversal, other scopes, non-slugs) is null', () => {
  const table = [
    ['rules/global/a.md', 'rule'], ['skills/global/x/SKILL.md', 'skill'],
    ['skills/global/../../rules/x/SKILL.md', null], ['skills/global/x/NOTES.md', null], ['skills/x/SKILL.md', null],
    ['skills/global/.hid/SKILL.md', null], ['skills/global/X_y/SKILL.md', null], ['skills/other/x/SKILL.md', null],
    ['agent-skills/x/SKILL.md', null], ['rules/../x.md', null], ['notes/a.md', null], ['skills/proj/x/SKILL.md', null],
  ];
  for (const [t, want] of table) assert.equal(layerOf(t), want, t);
  assert.equal(layerOf('skills/proj/x/SKILL.md', 'proj'), 'skill');
  assert.equal(layerOf('skills/global/x/SKILL.md', 'proj'), 'skill');
  assert.equal(layerOf('skills/other/x/SKILL.md', 'proj'), null);
  assert.equal(layerOf('skills/p.j/x/SKILL.md', 'p.j'), 'skill');
  assert.equal(layerOf('skills/pxj/x/SKILL.md', 'p.j'), null);
  assert.equal(layerOf('skills/global/a-b1/SKILL.md'), 'skill');
  for (const bad of ['skills/global/A/SKILL.md', 'skills/global/a--b/SKILL.md', 'skills/global/-a/SKILL.md', 'skills/global/../SKILL.md'])
    assert.equal(layerOf(bad), null, bad);
});

test('layerOf: guards/<scope>/<id>/decl.json is the guard layer, shapes outside it are null', () => {
  assert.equal(layerOf('guards/global/g-one/decl.json'), 'guard');
  assert.equal(layerOf('guards/proj/g-one/decl.json', 'proj'), 'guard');
  assert.equal(layerOf('guards/global/g-one/decl.json', 'proj'), 'guard');
  assert.equal(layerOf('guards/proj/g-one/decl.json'), null);
  assert.equal(layerOf('guards/other/g/decl.json', 'proj'), null);
  for (const bad of ['guards/global/G/decl.json', 'guards/global/a--b/decl.json', 'guards/global/g/GUARD.md',
    'guards/global/../../rules/x/decl.json', 'guards/global/.removed/g/decl.json', 'guards/global/g/check.mjs'])
    assert.equal(layerOf(bad), null, bad);
});

test('guardId: id of a guard target, null for other targets and non-strings', () => {
  assert.equal(guardId('guards/global/g-one/decl.json'), 'g-one');
  assert.equal(guardId('rules/a.md'), null);
  assert.equal(guardId(null), null);
  assert.equal(guardId(5), null);
});

test('outcomeLines: guard path renders guards:<id>(outcome)', () => {
  const R = { units: [{ log: 'l1.md', stub: null }], noise: [] };
  const out = outcomeLines(R, [], [{ path: 'guards/global/g-one/decl.json', outcome: 'declined', src: 'l1.md' }]);
  assert.equal(out[0], '- l1.md -> guards:g-one(declined)');
});

test('skillName: folder name of a skill target, null otherwise', () => {
  assert.equal(skillName('skills/global/implementer-brief/SKILL.md'), 'implementer-brief');
  assert.equal(skillName('rules/a.md'), null);
});

test('skillName agrees with layerOf for any project scope layerOf accepts (uppercase repo basename)', () => {
  const t = 'skills/MyRepo/a/SKILL.md';
  assert.equal(layerOf(t, 'MyRepo'), 'skill');
  assert.equal(skillName(t), 'a');
});

test('outcomeLines: skill path renders skills:<name>(outcome), rule path keeps rules:<basename>(outcome)', () => {
  const R = { units: [{ log: 'l1.md', stub: null }], noise: [] };
  const out = outcomeLines(R, [], [
    { path: 'skills/global/x/SKILL.md', outcome: 'approved', src: 'l1.md' },
    { path: 'rules/global/a.md', outcome: 'added', src: 'l1.md' },
  ]);
  assert.equal(out[0], '- l1.md -> skills:x(approved), rules:a.md(added)');
  assert.doesNotMatch(out[0], /rules:SKILL|rules:x/);
});

test('logs() count skips curated, recent lists both (curated one is not open); check lint skips curated logs; stubRun drops curated on changed signals', () => {
  const b = mkbank(), repo = mkrepo('cur');
  put(b, 'work/cur/log/2026-10-20-0900-new.md', 'x\n', 60); put(b, 'work/cur/log/2026-10-20-0901-old.md', '---\ncurated: r1\n---\nx\n', 60);
  put(b, 'work/cur/log/2026-10-20-0902-stub-abcd1234.md', '---\ncurated: r1\n---\n# stub\n', 60);
  const o = spawnSync('node', [SCRIPT, 'context', 'works'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(o, /1 session logs not curated \(oldest 2026-10-20\)(?!, \d+ stubs)/);
  const ck = spawnSync('node', [SCRIPT, 'check'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(ck, /warn: work\/cur\/log\/2026-10-20-0900-new\.md headings/); assert.doesNotMatch(ck, /0901-old/);
  const rc = spawnSync('node', [SCRIPT, 'recent', '--days', '30'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(rc, /curated, no close time {2}old$/m); assert.match(rc, /open \d+m {2}new$/m); assert.doesNotMatch(rc, /\[curated\]|curated: run/); // both listed; curated one is not called open
  // stubRun: rewrite with changed signals drops the marker (new content to curate; unchanged case in its own test)
  const tr = join(tmp(), 't.jsonl'), line = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'text', text: 'hello there' }] } }) + '\n';
  const use = i => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id: `u${i}`, name: 'Bash', input: { command: 'git status' } }, { type: 'tool_result', tool_use_id: `u${i}`, is_error: true, content: `Exit code 128\nfatal ${i}` }] } });
  writeFileSync(tr, line + use(1) + '\n'); // one tool error = a signal, so the existing stub is rewritten
  const hook = { session_id: 'abcd1234-ffff', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  const st = () => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, input: JSON.stringify(hook), encoding: 'utf8' });
  st();
  const f = join(b, 'work/cur/log/2026-10-20-0902-stub-abcd1234.md');
  assert.match(readFileSync(f, 'utf8'), /^---\n[\s\S]*---\n# Log stub[\s\S]*tool errors: 1/); assert.doesNotMatch(readFileSync(f, 'utf8'), /curated:/);
});

test('unitHash: stamped text hashes like the unstamped original (frontmatter, stub without frontmatter, CRLF)', () => {
  const stamp = (body, fm = '') => `---\n${fm}curated: r\n---\n${body}`; // literal setFm output
  const log = LOG('s1'), crlf = '---\r\nsession: s1\r\n---\r\nDone:\r\nx\r\n';
  assert.equal(unitHash(log), unitHash(stamp('Done:\nx\nFailures:\nLessons:\nFacts:\n- a fact\nOpen:\n', 'session: s1\n')));
  assert.equal(unitHash(stub('s2')), unitHash(stamp(stub('s2'))));
  assert.equal(unitHash(crlf), unitHash(stamp('Done:\r\nx\r\n', 'session: s1\n')));
  assert.notEqual(unitHash(log), unitHash(log + 'edit'));
  assert.equal(unitHash('---\ncustom: $& and $\'\n---\nbody\n'), unitHash(stamp('body\n', "custom: $& and $'\n")));
});

test('unitHash: closing the session after the curated: stamp keeps the log curated; a body edit does not', () => {
  const log = LOG('s1'), stamped = setFm(log, { curated: `r ${unitHash(log).slice(0, 12)}` });
  assert.ok(isCuratedText(stamped));
  const closed = setClosedFrontmatter(stamped, '2026-10-24T10:00:00.000Z', { session: 'abc12345-0000-4000-8000-000000000000', cwd: '/x' });
  assert.match(closed, /^closed: /m);
  assert.ok(isCuratedText(closed));
  assert.ok(!isCuratedText(closed + 'edit'));
});

test('stubRun: curated marker kept while the stub content is unchanged, dropped when it changes', () => {
  const b = mkbank(), repo = mkrepo('cur');
  const tr = join(tmp(), 't.jsonl'), line = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'text', text: 'hello there' }] } }) + '\n';
  const use = i => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id: `u${i}`, name: 'Bash', input: { command: 'git status' } }, { type: 'tool_result', tool_use_id: `u${i}`, is_error: true, content: `Exit code 128\nfatal ${i}` }] } });
  const hook = { session_id: 'abcd1234-ffff', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  const st = () => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, input: JSON.stringify(hook), encoding: 'utf8' });
  writeFileSync(tr, line + use(1) + '\n'); st();
  const f = join(b, 'work/cur/log/' + readdirSync(join(b, 'work/cur/log'))[0]);
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^---\n/, '---\ncurated: r1\n'));
  st(); assert.match(readFileSync(f, 'utf8'), /curated: r1/);
  writeFileSync(tr, line + line + use(1) + '\n'); st(); // resumed: one more user turn changes the content, so curated goes
  assert.doesNotMatch(readFileSync(f, 'utf8'), /curated:/); assert.match(readFileSync(f, 'utf8'), /user turns: 2/);
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^---\n/, '---\ncurated: r2\n'));
  writeFileSync(tr, line + [1, 2, 3, 4, 5, 6].map(use).join('\n') + '\n'); st();
  const t = readFileSync(f, 'utf8'); assert.match(t, /tool errors: 6/); assert.doesNotMatch(t, /curated:/);
});

test('sliceSections: multiline log slices allowed sections and keeps original line numbers', () => {
  const text = [
    '---',
    'session: s1',
    '---',
    '# Log stub 2026-10-28',
    'Done:',
    '- completed task 1',
    '',
    'Failures:',
    '- failure bullet 1',
    'Lessons:',
    '- lesson 1',
    '  indented continuation line',
    '- lesson 2',
    'Facts:',
    '- fact 1',
    'Open:',
    '- open item 1',
  ].join('\n');

  const res = sliceSections(text, ['Lessons', 'Failures', 'Facts']);
  assert.deepEqual(res, [
    { section: 'Failures', line: 8, text: 'Failures:' },
    { section: 'Failures', line: 9, text: '- failure bullet 1' },
    { section: 'Lessons', line: 10, text: 'Lessons:' },
    { section: 'Lessons', line: 11, text: '- lesson 1' },
    { section: 'Lessons', line: 12, text: '  indented continuation line' },
    { section: 'Lessons', line: 13, text: '- lesson 2' },
    { section: 'Facts', line: 14, text: 'Facts:' },
    { section: 'Facts', line: 15, text: '- fact 1' },
  ]);
});

test('sliceSections: inline log retains inline headings and bullet lines', () => {
  const text = [
    'Done: a',
    'Done: b',
    'Failures: none',
    'Lessons:',
    '- lesson bullet',
  ].join('\n');

  const res = sliceSections(text, ['Lessons', 'Failures', 'Facts']);
  assert.deepEqual(res, [
    { section: 'Failures', line: 3, text: 'Failures: none' },
    { section: 'Lessons', line: 4, text: 'Lessons:' },
    { section: 'Lessons', line: 5, text: '- lesson bullet' },
  ]);
});

test('sliceSections: stub header lines and allowed signals section', () => {
  const text = [
    'session: s1',
    'cwd: /repo',
    'user:',
    '- user query',
    'signals:',
    '- signal 1',
    '- signal 2',
  ].join('\n');

  const res = sliceSections(text, ['signals']);
  assert.deepEqual(res, [
    { section: 'signals', line: 5, text: 'signals:' },
    { section: 'signals', line: 6, text: '- signal 1' },
    { section: 'signals', line: 7, text: '- signal 2' },
  ]);
});

test('sliceSections: free heading ends previous section and excludes unallowed bullets', () => {
  const text = [
    'Facts:',
    '- fact 1',
    'Decisions:',
    '- decision 1',
  ].join('\n');

  const res = sliceSections(text, ['Facts']);
  assert.deepEqual(res, [
    { section: 'Facts', line: 1, text: 'Facts:' },
    { section: 'Facts', line: 2, text: '- fact 1' },
  ]);
});

test('sliceMarkdownSections: protocol.md-shaped fixture extracts ## Rules section only', () => {
  const text = [
    '# Memory bank protocol',
    '',
    '## Bank',
    'Bank text line.',
    '',
    '## Rules',
    '- rule bullet 1',
    '- rule bullet 2',
    '',
    '## Knowledge',
    'Knowledge text.',
    '',
    '## Work',
    'Work text.',
  ].join('\n');

  const res = sliceMarkdownSections(text, ['Rules']);
  assert.equal(res, '## Rules\n- rule bullet 1\n- rule bullet 2');
});

test('sliceMarkdownSections: glossary-shaped fixture extracts ## Scope with table lines', () => {
  const text = [
    '# Glossary',
    '',
    '## Places',
    '| Col | Val |',
    '| --- | --- |',
    '| p1  | v1  |',
    '',
    '## Scope',
    '| Name | Description |',
    '| --- | --- |',
    '| global | everywhere |',
    '',
    '## Lesson',
    '| Name | Description |',
  ].join('\n');

  const res = sliceMarkdownSections(text, ['Scope']);
  assert.equal(res, '## Scope\n| Name | Description |\n| --- | --- |\n| global | everywhere |');
});

test('sliceMarkdownSections: ordering and multiple headings with blank line separator', () => {
  const text = [
    '## Scope',
    'scope line',
    '',
    '## Lesson',
    'lesson line',
  ].join('\n');

  const res = sliceMarkdownSections(text, ['Lesson', 'Scope']);
  assert.equal(res, '## Lesson\nlesson line\n\n## Scope\nscope line');
});

test('sliceMarkdownSections: subsections stay inside section and next ## ends it', () => {
  const text = [
    '## X',
    'intro to x',
    '',
    '### Sub',
    'sub line',
    '',
    '## Y',
    'y line',
  ].join('\n');

  const res = sliceMarkdownSections(text, ['X']);
  assert.equal(res, '## X\nintro to x\n\n### Sub\nsub line');
});

test('sliceMarkdownSections: fenced code block preserves inner ## lines and ignores them for lookups', () => {
  const text = [
    '## Overview note',
    'some text',
    '```markdown',
    '## Purpose',
    'nested template line',
    '```',
    'after fence',
    '',
    '## Next',
    'next body',
  ].join('\n');

  const resOverview = sliceMarkdownSections(text, ['Overview note']);
  assert.equal(resOverview, '## Overview note\nsome text\n```markdown\n## Purpose\nnested template line\n```\nafter fence');

  const resPurpose = sliceMarkdownSections(text, ['Purpose']);
  assert.equal(resPurpose, '');
});

test('sliceMarkdownSections: missing heading returns empty string; missing + existing returns existing', () => {
  const text = [
    '## Rules',
    'rule body',
  ].join('\n');

  assert.equal(sliceMarkdownSections(text, ['Nope']), '');
  assert.equal(sliceMarkdownSections(text, ['Nope', 'Rules']), '## Rules\nrule body');
});

test('sliceMarkdownSections: real-file smoke test on protocol.md and glossary.md', () => {
  const protocolFile = join(import.meta.dirname, '..', '..', '..', 'protocol', 'protocol.md');
  const glossaryFile = join(import.meta.dirname, '..', '..', '..', 'protocol', 'glossary.md');
  const protocolText = readFileSync(protocolFile, 'utf8');
  const glossaryText = readFileSync(glossaryFile, 'utf8');

  const rulesSlice = sliceMarkdownSections(protocolText, ['Rules']);
  assert.match(rulesSlice, /^## Rules\b/);
  assert.match(rulesSlice, /rules\/<scope>\/<slug>\.md/);

  const scopeSlice = sliceMarkdownSections(glossaryText, ['Scope']);
  assert.match(scopeSlice, /^### Scope\b/);

  const pointerSlice = sliceMarkdownSections(glossaryText, ['Pointer']);
  assert.match(pointerSlice, /^#### Pointer\b/);
  assert.ok(!pointerSlice.includes('INDEX'));
});

test('sliceMarkdownSections: ### Scope followed by body then ### Lesson slices Scope only', () => {
  const text = [
    '### Scope',
    'scope body',
    '',
    '### Lesson',
    'lesson body',
  ].join('\n');

  assert.equal(sliceMarkdownSections(text, ['Scope']), '### Scope\nscope body');
});

test('sliceMarkdownSections: #### Pointer ends at next #### or parent ###/##; ## parent includes children', () => {
  const text = [
    '## Parent',
    'parent body',
    '### Child',
    'child body',
    '#### Pointer',
    'pointer body',
    '#### NextPointer',
    'next pointer body',
    '### SiblingChild',
    'sibling body',
    '## NextParent',
  ].join('\n');

  assert.equal(sliceMarkdownSections(text, ['Pointer']), '#### Pointer\npointer body');

  const textPointerBeforeH3 = [
    '#### Pointer',
    'pointer body',
    '### NextH3',
    'h3 body',
  ].join('\n');
  assert.equal(sliceMarkdownSections(textPointerBeforeH3, ['Pointer']), '#### Pointer\npointer body');

  const textPointerBeforeH2 = [
    '#### Pointer',
    'pointer body',
    '## NextH2',
    'h2 body',
  ].join('\n');
  assert.equal(sliceMarkdownSections(textPointerBeforeH2, ['Pointer']), '#### Pointer\npointer body');

  const parentSlice = sliceMarkdownSections(text, ['Parent']);
  assert.equal(parentSlice, [
    '## Parent',
    'parent body',
    '### Child',
    'child body',
    '#### Pointer',
    'pointer body',
    '#### NextPointer',
    'next pointer body',
    '### SiblingChild',
    'sibling body',
  ].join('\n'));
});

test('sliceMarkdownSections: heading with backticks/colon matched by exact name', () => {
  const text = [
    '### `summary:`',
    'summary body',
    '',
    '### `Rules: rules/<scope>/`',
    'rules body',
  ].join('\n');

  assert.equal(sliceMarkdownSections(text, ['`summary:`']), '### `summary:`\nsummary body');
  assert.equal(sliceMarkdownSections(text, ['`Rules: rules/<scope>/`']), '### `Rules: rules/<scope>/`\nrules body');
});

test('sliceMarkdownSections: fenced block with ### Fake inside #### Real does not end it and Fake not found', () => {
  const text = [
    '#### Real',
    'real body',
    '```markdown',
    '### Fake',
    'fake body',
    '```',
    'after fence',
    '#### After',
  ].join('\n');

  assert.equal(sliceMarkdownSections(text, ['Real']), '#### Real\nreal body\n```markdown\n### Fake\nfake body\n```\nafter fence');
  assert.equal(sliceMarkdownSections(text, ['Fake']), '');
});

test('sliceMarkdownSections: first occurrence wins when heading name occurs twice', () => {
  const text = [
    '## Scope',
    'first occurrence',
    '## Scope',
    'second occurrence',
  ].join('\n');

  assert.equal(sliceMarkdownSections(text, ['Scope']), '## Scope\nfirst occurrence');
});

test('buildRolePrompt: extractor, writer, drafter outputs slices with file markers and throws on unknown role', () => {
  const frameworkDir = join(import.meta.dirname, '..', '..', '..');
  const roles = ['extractor', 'writer', 'drafter'];

  for (const role of roles) {
    const prompt = buildRolePrompt(role, frameworkDir);
    assert.equal(typeof prompt, 'string');
    for (const entry of ROLE_SECTIONS[role]) {
      assert.ok(prompt.includes(`<!-- ${entry.file} -->`), `missing file marker for ${entry.file} in role ${role}`);
      for (const heading of entry.headings) {
        const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`^#{1,6} ${escaped}$`, 'm');
        assert.match(prompt, re, `missing heading "${heading}" in buildRolePrompt("${role}")`);
      }
    }
  }

  assert.throws(() => buildRolePrompt('unknown', frameworkDir), { message: 'unknown role: unknown' });
});

test('validateReport: skipped_before accepted when {date, reason}; rejected when a string, missing date, bad date, or empty reason', () => {
  const base = { target: 'p/n', status: 'new', claims: ['a:1:1'], summary: 's' };
  assert.deepEqual(validateReport({ ...base, skipped_before: { date: '2026-10-01', reason: 'thin: one-off' } }), []);
  assert.deepEqual(validateReport({ ...base, skipped_before: '2026-10-01' }), ['skipped_before must be {date, reason}']);
  assert.deepEqual(validateReport({ ...base, skipped_before: { reason: 'r' } }), ['skipped_before must be {date, reason}']);
  assert.deepEqual(validateReport({ ...base, skipped_before: { date: '2026-1-1', reason: 'r' } }), ['skipped_before must be {date, reason}']);
  assert.deepEqual(validateReport({ ...base, skipped_before: { date: '2026-10-01', reason: '  ' } }), ['skipped_before must be {date, reason}']);
});


