import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pairUnits, unitText, outcomeLines, summaryLines } from './index.mjs';
import { sliceSections, sliceMarkdownSections, curatableLines } from '../../infra/sections.mjs';
import { ROLE_SECTIONS, buildRolePrompt } from '../../entity/role-prompt.mjs';
import { validateReport } from './schema.mjs';
import { layerOf, skillName } from './target.mjs';
import { put, mkrepo, mkbank, SCRIPT } from '../../testkit.mjs';

test('pure helpers: pairUnits, unitText', () => {
  const p = pairUnits([{ f: 'l1', session: 's1' }, { f: 'l2', session: '' }], [{ f: 's-1', session: 's1' }, { f: 's-2', session: 's9' }]);
  assert.deepEqual(p, { units: [{ log: 'l1', stub: 's-1' }, { log: 'l2', stub: null }], orphans: ['s-2'] });
  assert.equal(unitText({ log: 'l', stub: null }, 'Facts:\n- a\n- b'), '=== UNIT l ===\n--- log l (line-numbered) ---\n1: Facts:\n2: - a\n3: - b\n');
  assert.equal(unitText({ log: 'l', stub: 's' }, 'Facts:\n- a'), '=== UNIT l ===\n--- log l (line-numbered) ---\n1: Facts:\n2: - a\n');
});

test('outcomeLines: reports attribute by claim log, rule decisions by src', () => {
  const R = { units: [{ log: 'l1.md', stub: 's1.md' }, { log: 'l2.md', stub: null }], noise: [] };
  const out = outcomeLines(R, [], []);
  assert.deepEqual(out, ['- l1.md -> none', '- l2.md -> none']);
});

test('summaryLines: writes print one line each, skips print one count line per reason', () => {
  const reports = [
    { target: 'p/note-one', status: 'skip', reason: 'in-repo', summary: 'in repo', claims: ['a.md:2:1', 'a.md:5:1'] },
    { target: 'p/note-two', status: 'updated', summary: 'adds note two', claims: ['b.md:3:1'] },
    { target: 'p/note-three', status: 'skip', reason: 'thin', summary: 'thin', claims: ['a.md:9:1'] },
    { target: 'p/note-four', status: 'updated', summary: 'updates note four', claims: ['b.md:4:1'] }
  ];
  assert.deepEqual(summaryLines(reports), [
    'updated note-two: adds note two (src: b.md)',
    'updated note-four: updates note four (src: b.md)',
    'skip in-repo: 1',
    'skip thin: 1'
  ]);
  assert.deepEqual(summaryLines([]), []);
});

test('outcomeLines: stub-attributed report and rule decision land in the unit outcome line', () => {
  const R = { units: [{ log: 'l1.md', stub: 's1.md' }, { log: 'l2.md', stub: null }], noise: [] };
  const out = outcomeLines(R, [{ claims: ['s1.md:3:1'], status: 'updated', target: 'p/note-one' }], [{ src: 's1.md', path: 'rules/x/r.md', outcome: 'added' }]);
  assert.equal(out[0], '- l1.md -> knowledge:note-one, rules:r.md(added)');
  assert.equal(out[1], '- l2.md -> none');
});

test('layerOf: rules/ and learned-skill targets resolve to their layer, everything else (traversal, other scopes, non-slugs) is null', () => {
  /** @type {Array<[string, string | null]>} */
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

test('skillName: folder name of a skill target, null otherwise', () => {
  assert.equal(skillName('skills/global/check-cases/SKILL.md'), 'check-cases');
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

test('logs() counts only log/ files; archive/ is curated: recent lists both (archived one is not open), check lint skips it', () => {
  const b = mkbank(), repo = mkrepo('cur');
  put(b, 'work/cur/log/2026-10-20-0900-new.md', 'x\n', 60); put(b, 'work/cur/log/archive/2026-10-20-0901-old.md', 'x\n', 60);
  put(b, 'work/cur/log/archive/2026-10-20-0902-stub-abcd1234.md', '# stub\n', 60);
  const logListUrl = new URL('../../entity/log-list.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { logs } from ${JSON.stringify(logListUrl)}; process.stdout.write(JSON.stringify(logs('cur')));`], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { real: ['2026-10-20'], stubs: 0 });
  const ck = spawnSync('node', [SCRIPT, 'check'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(ck, /warn: work\/cur\/log\/2026-10-20-0900-new\.md headings/); assert.doesNotMatch(ck, /0901-old/);
  const rc = spawnSync('node', [SCRIPT, 'recent', '--days', '30'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(rc, /curated, no close time {2}old$/m); assert.match(rc, /open \d+m {2}new$/m);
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
  const protocolFile = join(import.meta.dirname, '..', '..', '..', 'prompts', 'protocol', 'protocol.md');
  const glossaryFile = join(import.meta.dirname, '..', '..', '..', 'prompts', 'protocol', 'glossary.md');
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
  const base = { target: 'p/n', status: 'updated', claims: ['a:1:1'], summary: 's' };
  assert.deepEqual(validateReport({ ...base, skipped_before: { date: '2026-10-01', reason: 'thin: one-off' } }), []);
  assert.deepEqual(validateReport({ ...base, skipped_before: '2026-10-01' }), ['skipped_before must be {date, reason}']);
  assert.deepEqual(validateReport({ ...base, skipped_before: { reason: 'r' } }), ['skipped_before must be {date, reason}']);
  assert.deepEqual(validateReport({ ...base, skipped_before: { date: '2026-1-1', reason: 'r' } }), ['skipped_before must be {date, reason}']);
  assert.deepEqual(validateReport({ ...base, skipped_before: { date: '2026-10-01', reason: '  ' } }), ['skipped_before must be {date, reason}']);
});



test('sliceSections R2: lines under a markdown `## Lessons` heading are read as that section', () => {
  const res = sliceSections(['## Lessons', '- lesson under md heading', '## Open', '- x'].join('\n'), ['Lessons', 'Failures', 'Facts']);
  assert.deepEqual(res.map(r => [r.section, r.line]), [['Lessons', 1], ['Lessons', 2]]);
});

test('sliceSections R3: a `Word: text` line that is no known label stays in the section', () => {
  const res = sliceSections(['Lessons:', '- a', 'Note: inline aside', '- b', 'Open:', '- o'].join('\n'), ['Lessons']);
  assert.deepEqual(res.map(r => r.line), [1, 2, 3, 4]);
});

test('sliceSections R3: a free heading with a hyphen, digit or parenthesis ends the section', () => {
  for (const [h, name] of [['## Follow-ups', 'md hyphen'], ['## Open (2)', 'md paren'], ['Follow-ups:', 'plain hyphen'], ['Phase 2:', 'plain digit']]) {
    const res = sliceSections(['## Lessons', '- a', h, '- d'].join('\n'), ['Lessons']);
    assert.deepEqual(res.map(r => r.line), [1, 2], name);
  }
  const inline = sliceSections(['Lessons:', '- a', 'Phase 2: inline aside', '- b'].join('\n'), ['Lessons']);
  assert.deepEqual(inline.map(r => r.line), [1, 2, 3, 4], 'text after the colon keeps the line in the section');
});

test('curatableLines R3: lines after a hyphenated free heading are not owed a candidate', () => {
  assert.deepEqual(curatableLines(['## Lessons', '- a', '## Follow-ups', '- d'].join('\n'), ['Lessons']), [2]);
});

test('curatableLines: a tagged `none` placeholder is not owed a candidate', () => {
  const t = ['Lessons:', '- (self, x) none', '- (user 2026-11-15 "q", x) none.', '- none', '- (self, x) none of this holds', '- real'].join('\n');
  assert.deepEqual(curatableLines(t, ['Lessons']), [5, 6]);
});
