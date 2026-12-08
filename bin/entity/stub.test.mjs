import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STUB_MARK, STUB_PREFIX, STUB_PREFIX_RE, stubName, stubId, isStub, extractSignals, stubToolErrors, stubSection, stubLogWrites, stubCovered, stubNoise, renderFiles, stubFiles, stubBranch, stubTranscript, stubItem, stubFirstUser, stubSec, stubBody, backlogLine, stubText, renderItems, stubItems, stubLoadedSkills } from './stub.mjs';
import { cfgDefault } from '../infra/config.mjs';
const USER_MAX = cfgDefault('stub.user_max_lines'), FILES_CAP = cfgDefault('stub.files_max_bytes'), READ_MAX = cfgDefault('stub.read_max_files'), ITEMS_CAP = cfgDefault('stub.items_max_bytes');

test('stub name: STUB_MARK / STUB_PREFIX / stubName / stubId / isStub round trip', () => {
  assert.equal(STUB_MARK, '-stub-');
  assert.equal(STUB_PREFIX, String.raw`\d{4}-\d\d-\d\d-\d{4}-stub-`);
  assert.equal(isStub('2026-10-18-0615-stub-abcdef12.md'), true);
  assert.equal(isStub('2026-10-18-0615-opencode-log-stub-export.md'), false);
  assert.equal(isStub('x-stub-1.md'), false);
  assert.equal(STUB_PREFIX_RE.test('2026-10-18-0615-stub-x.md'), true);
  assert.equal(STUB_PREFIX_RE.test('2026-10-18-0615-opencode-log-stub-export.md'), false);
  assert.equal(stubId('2026-10-18-0615-stub-abcdef12.md'), 'abcdef12');
  assert.equal(stubId('2026-10-18-0615-a.md'), '');
  assert.equal(stubName(new Date(2026, 9, 18, 6, 15), 'abcdef12'), '2026-10-18-0615-stub-abcdef12.md');
  assert.equal(stubName(new Date(2026, 0, 2, 3, 4), 'zz999999'), '2026-01-02-0304-stub-zz999999.md');
  assert.equal(stubId(stubName(new Date(), 'zz999999')), 'zz999999');
  assert.equal(isStub(stubName(new Date(), 'zz999999')), true);
});

test('extractSignals: items under `signals:` joined by "; ", stops at a blank line after items or a non-item line', () => {
  assert.equal(extractSignals('x\nsignals:\n- tool errors: 2\n  - boom\n- second\n\nCurator: read'), 'tool errors: 2; boom; second');
  assert.equal(extractSignals('signals:\n\n- late item\nnext: y'), 'late item');
  assert.equal(extractSignals('signals:\nCurator: none'), '');
  assert.equal(extractSignals('user:\n- L1: hi\n'), '');
});

test('stubSection: `- ` lines right after the named header, [] when absent', () => {
  const t = 'user turns: 2\nuser:\n- L1: hi\n- L3 mid: ok\ndenied:\n- Bash: rm\nbank writes:\n';
  assert.deepEqual(stubSection(t, 'user'), ['- L1: hi', '- L3 mid: ok']);
  assert.deepEqual(stubSection(t, 'denied'), ['- Bash: rm']);
  assert.deepEqual(stubSection(t, 'bank writes'), []);
  assert.deepEqual(stubSection(t, 'files read'), []);
});

test('stubCovered: true when stub header says session wrote a log, false when session left no log or phrase is only in body', () => {
  const closedIso = new Date().toISOString();
  assert.equal(stubCovered('# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: s\n'), true);
  assert.equal(stubCovered(`---\nclosed: ${closedIso}\n---\n# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: s\n`), true);
  assert.equal(stubCovered('# Log stub (SessionEnd): session left no log\n\nsession: s\n'), false);
  assert.equal(stubCovered(`---\nclosed: ${closedIso}\n---\n# Log stub (SessionEnd): session left no log\n\nsession wrote a log\n`), false);
  assert.equal(stubCovered(''), false);
});

test('stubNoise: nothing to curate = no signals and (covered by a log, or one turn, no tools, no bank writes)', () => {
  const head = '# Log stub (SessionEnd): session left no log\n\nsession: s\n';
  assert.equal(stubNoise(head + 'user turns: 1\ntool uses: 0\nuser:\n- L1: hi\n'), true);
  assert.equal(stubNoise(head + 'user turns: 2\ntool uses: 0\n'), false);
  assert.equal(stubNoise(head + 'user turns: 1\ntool uses: 3\n'), false);
  assert.equal(stubNoise(head + 'user turns: 1\ntool uses: 0\nbank writes:\n- knowledge/p/x.md\n'), false);
  assert.equal(stubNoise(head + 'user turns: 1\ntool uses: 0\nsignals:\n- tool errors: 1\n'), false);
  assert.equal(stubNoise('# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nuser turns: 5\n'), true);
  assert.equal(stubNoise('# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsignals:\n- x\n'), false);
  assert.equal(stubNoise(head + 'user:\n- L1: hi\n'), false);
});

test('stubSec / stubBody / stubText: golden stub text, no assistant final', () => {
  assert.equal(USER_MAX, 8);
  assert.equal(stubSec('user', []), '');
  assert.equal(stubSec('user', ['- L1: hi', '- L2 mid: x']), 'user:\n- L1: hi\n- L2 mid: x\n');
  const S = { turns: 2, toolUses: 1, userLines: ['- L1: hi'], denied: ['- Bash: rm'], bankWrites: ['knowledge/p/x.md'], asstLines: ['- L9: done'] };
  const body = stubBody(S);
  assert.equal(body, 'user turns: 2\ntool uses: 1\nuser:\n- L1: hi\ndenied:\n- Bash: rm\nbank writes:\n- knowledge/p/x.md\n');
  const sig = '\nsignals:\n- tool errors: 1\n  - boom\n';
  assert.equal(stubText({ event: 'SessionEnd', wrote: false, sid: 'sess-1', transcript: '/t.jsonl', cwd: '/w', branch: 'main', body, sig }),
    '# Log stub (SessionEnd): session left no log\n\nsession: sess-1\ntranscript: /t.jsonl\ncwd: /w\nbranch: main\n' + body + sig + '\nCurator: triage from user/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.\n');
  assert.match(stubText({ event: 'PreCompact', wrote: true, sid: 's', transcript: 't', cwd: 'c', branch: 'b', body, sig: '' }), /^# Log stub \(PreCompact\): session wrote a log; transcript for signals only\n[\s\S]*\nCurator: the log covers this session; read only the signals\. \/curate moves resolved source files to archive; nothing deletes them\.\n$/);
});

test('renderFiles: modified entries with t<k> L<n>, sub tagged without t<k>, reads plain, no intent', () => {
  /** @param {string} t @param {number} n */
  const snip = (t, n) => t.slice(0, n);
  assert.equal(renderFiles([{ path: '/a.ts', t: 2, L: 41, sub: false }, { path: '/s.ts', t: null, L: null, sub: true }], ['/b.ts'], snip),
    'files modified:\n- /a.ts t2 L41\n- /s.ts (sub)\nfiles read:\n- /b.ts\n');
  assert.equal(renderFiles([], [], snip), '');
  assert.equal(renderFiles([], ['/b.ts'], snip), 'files read:\n- /b.ts\n');
  assert.equal(renderFiles([{ path: '/a.ts', t: 1, L: 3, sub: false }], [], snip), 'files modified:\n- /a.ts t1 L3\n');
  assert.match(renderFiles([{ path: '/' + 'p'.repeat(300), t: 1, L: 3, sub: false }], [], snip), /^files modified:\n- \/p{199} t1 L3\n$/, 'path goes through snip(path, 200)');
  assert.match(renderFiles([], ['/' + 'q'.repeat(300)], snip), /^files read:\n- \/q{199}\n$/, 'read path goes through snip(path, 200)');
});

test('renderFiles: reads deduped, at most READ_MAX shown as first 8 + omitted marker + last 7', () => {
  /** @param {string} t @param {number} n */
  const snip = (t, n) => t.slice(0, n);
  const out = renderFiles([], [...Array.from({ length: 30 }, (_, i) => `/r${i}`), '/r0'], snip).split('\n');
  assert.equal(READ_MAX, 15);
  assert.deepEqual(out, ['files read:', ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => `- /r${i}`), '- (+15 omitted)', ...[23, 24, 25, 26, 27, 28, 29].map(i => `- /r${i}`), '']);
});

test('renderFiles: one 4 KB cap, modified entries first, first and last kept, (+k omitted)', () => {
  /** @param {string} t @param {number} n */
  const snip = (t, n) => t.slice(0, n);
  const mod = Array.from({ length: 200 }, (_, i) => ({ path: `/repo/${'d'.repeat(70)}/f${i}.ts`, t: 1, L: i + 1, sub: false }));
  const out = renderFiles(mod, ['/r1.ts', '/r2.ts'], snip);
  assert.equal(FILES_CAP, 4096);
  assert.ok(Buffer.byteLength(out) <= FILES_CAP, `${Buffer.byteLength(out)} bytes`);
  assert.match(out, /^files modified:\n- \/repo\/d+\/f0\.ts t1 L1\n/);
  assert.match(out, /\/f199\.ts t1 L200\n(?:files read:\n(?:- .*\n)*)?$/);
  const m = out.match(/\(\+(\d+) omitted\)/);
  assert.ok(m);
  const k = +m[1];
  assert.equal(out.split('\n').filter(l => /\.ts t1 L/.test(l)).length, 200 - k, 'marker count matches the dropped entries');
  const small = renderFiles(mod.slice(0, 3), Array.from({ length: 15 }, (_, i) => `/${'x'.repeat(400)}${i}`), snip);
  assert.ok(Buffer.byteLength(small) <= FILES_CAP);
  assert.equal(small.split('\n').filter(l => /\.ts t1 L/.test(l)).length, 3);
});

test('stubNoise / extractSignals: files modified, files read and item: lines are never signals and never lift a stub out of noise', () => {
  const extra = 'item: make-x\nfiles modified:\n- /r/a.ts t1 L3\nfiles read:\n- /r/b.ts\n';
  /** @param {number} turns @param {number} tools */
  const mk = (turns, tools) => `# Log stub (SessionEnd): session left no log\n\nsession: s1\ntranscript: /t\ncwd: /w\nbranch: b\n${extra}user turns: ${turns}\ntool uses: ${tools}\nuser:\n- L1: hi\n\nCurator: triage\n`;
  assert.equal(stubNoise(mk(1, 0)), true);
  assert.equal(extractSignals(mk(1, 0)), '');
  assert.equal(stubNoise(mk(1, 2)), false);
  assert.equal(extractSignals(mk(1, 2)), '');
  const logged = mk(1, 2).replace('session left no log', 'session wrote a log; transcript for signals only');
  assert.equal(stubNoise(logged), true);
});

test('renderFiles: one modified line per path, first t<k> L<n> kept, main entry beats (sub)', () => {
  /** @param {string} t @param {number} n */
  const snip = (t, n) => t.slice(0, n);
  const m = [
    { path: '/a.ts', t: 1, L: 3, sub: false }, { path: '/b.ts', t: null, L: null, sub: true },
    { path: '/a.ts', t: 4, L: 20, sub: false }, { path: '/b.ts', t: 2, L: 9, sub: false }, { path: '/c.ts', t: null, L: null, sub: true },
    { path: '/c.ts', t: null, L: null, sub: true },
  ];
  assert.equal(renderFiles(m, [], snip), 'files modified:\n- /a.ts t1 L3\n- /b.ts t2 L9\n- /c.ts (sub)\n');
});

test('renderFiles: same path edited three times (t7, t8, t8) gives one line with the t7 pointer', () => {
  /** @param {string} t @param {number} n */
  const snip = (t, n) => t.slice(0, n);
  const m = [{ path: '/a.ts', t: 7, L: 50, sub: false }, { path: '/a.ts', t: 8, L: 60, sub: false }, { path: '/a.ts', t: 8, L: 70, sub: false }];
  assert.equal(renderFiles(m, [], snip), 'files modified:\n- /a.ts t7 L50\n');
});

test('stubFiles / stubBranch / stubFirstUser read what renderFiles and stubText write', () => {
  const t = 'session: s1\nbranch: feat-x-1107\nitem: x\nuser turns: 2\nuser:\n- L1: fix the parser\n- L4 x: second\nfiles modified:\n- /r/a.ts t1 L3\n- /r/s.ts (sub)\n- (+4 omitted)\nfiles read:\n- /r/b.ts\n- (+2 omitted)\nCurator: x\n';
  assert.deepEqual(stubFiles(t), { modified: [{ path: '/r/a.ts', t: 1, L: 3, sub: false }, { path: '/r/s.ts', t: null, L: null, sub: true }], read: ['/r/b.ts'], omitted: 6 });
  assert.equal(stubBranch(t), 'feat-x-1107');
  assert.equal(stubFirstUser(t), 'fix the parser');
  assert.deepEqual(stubFiles('session: s\n'), { modified: [], read: [], omitted: 0 });
  assert.equal(stubBranch('session: s\n'), '');
  assert.equal(stubFirstUser('session: s\n'), '');
});

test('stub readers: edge cases of the written format', () => {
  assert.equal(stubFirstUser('user:\n- (+33 omitted)\n- L13 mid: merge X\n'), 'merge X');
  assert.equal(stubFirstUser('user:\n- L13 mid: merge X\n'), 'merge X');
  assert.equal(stubFirstUser('user:\n- (+3 omitted)\n'), '');
  assert.equal(stubFirstUser('user:\n- L2: Sửa lỗi phân tích cú pháp - tiếng Việt\n'), 'Sửa lỗi phân tích cú pháp - tiếng Việt');
  const f = stubFiles('files modified:\n- /r/my dir/a b.ts t2 L7\n- /r/t1 L2 x.ts t3 L9\n- /r/c t1 L2 d (sub)\nfiles read:\n- /r/read me.ts\n');
  assert.deepEqual(f.modified, [{ path: '/r/my dir/a b.ts', t: 2, L: 7, sub: false }, { path: '/r/t1 L2 x.ts', t: 3, L: 9, sub: false }, { path: '/r/c t1 L2 d', t: null, L: null, sub: true }]);
  assert.deepEqual(f.read, ['/r/read me.ts']);
  assert.equal(f.omitted, 0);
  assert.deepEqual(stubFiles('files modified:\n- (+5 omitted)\n- /a t1 L1\nfiles read:\n- (+2 omitted)\n'), { modified: [{ path: '/a', t: 1, L: 1, sub: false }], read: [], omitted: 7 });
  assert.equal(stubBranch('branch: \n'), '');
});

test('renderItems: used items first, uses in fixed order, reader round-trips, capped with an omitted line', () => {
  const items = new Map([['rules/global/a', new Set(['injected'])], ['knowledge/p/n', new Set(['search', 'skill', 'read'])]]);
  const out = renderItems(items);
  assert.equal(out, 'bank items used:\n- knowledge/p/n: read, skill, search\n- rules/global/a: injected\n');
  assert.deepEqual(stubItems(out), [{ item: 'knowledge/p/n', uses: ['read', 'skill', 'search'] }, { item: 'rules/global/a', uses: ['injected'] }]);
  assert.equal(renderItems(new Map()), '');
  const many = new Map(Array.from({ length: 400 }, (_, i) => [`knowledge/p/note-${i}`, new Set(['read'])]));
  const big = renderItems(many);
  assert.ok(Buffer.byteLength(big) <= ITEMS_CAP && /- \(\+\d+ omitted\)/.test(big));
});

test('stubLoadedSkills: returns sorted bank skill paths for skill/read uses only, ignores search-only and non-skill items', () => {
  const txt = [
    'bank items used:',
    '- skills/p/proj-b: read',
    '- skills/global/alpha: skill, read',
    '- skills/global/skill-only: skill',
    '- skills/global/found-only: search',
    '- knowledge/p/n: read',
    '- rules/global/r: injected',
    '- (+2 omitted)',
  ].join('\n') + '\n';
  assert.deepEqual(stubLoadedSkills(txt), ['skills/global/alpha/SKILL.md', 'skills/global/skill-only/SKILL.md', 'skills/p/proj-b/SKILL.md']);
  assert.deepEqual(stubLoadedSkills('user turns: 1\n'), []);
});

test('extractSignals, stubToolErrors, stubLogWrites, stubTranscript, stubItem, stubNoise, backlogLine, renderFiles edge cases', () => {
  assert.equal(extractSignals('signals:\n\n- sig1\n\n- ignored\n'), 'sig1');
  assert.deepEqual(stubToolErrors('no signals'), { count: 0, lines: [] });
  assert.deepEqual(
    stubToolErrors('signals:\n\n- tool errors: 2\n  - err one\n- other\n\n  - ignored\n'),
    { count: 2, lines: ['err one'] }
  );
  assert.deepEqual(
    stubToolErrors('signals:\n- tool errors: 1\nnot-a-dash\n- tool errors: 3\n'),
    { count: 1, lines: [] }
  );
  assert.deepEqual(stubToolErrors('signals:\n- tool errors: 2\n\n- tool errors: 5\n'), { count: 2, lines: [] });
  assert.deepEqual(stubToolErrors('signals:\n  - err one\n\n  - err two\n'), { count: 0, lines: ['err one'] });
  assert.deepEqual(stubToolErrors('signals:\n- other signal\n- tool errors: 3\n'), { count: 3, lines: [] });

  assert.deepEqual(stubLogWrites('bank writes:\n- work/p/log/archive/a.md\n- other/x.md\n'), ['a.md']);
  assert.deepEqual(stubTranscript(/** @type {string} */ (/** @type {unknown} */ (null))), { value: '', path: '' });
  assert.equal(stubTranscript('transcript: ~/foo.jsonl\n').path.endsWith('/foo.jsonl'), true);
  assert.equal(stubTranscript('transcript: ~/foo.jsonl\n').path.startsWith('~'), false);
  assert.equal(stubTranscript('transcript: ~foo\n').path.endsWith('/foo'), true);
  assert.equal(stubItem('item: my-id\n'), 'my-id');
  assert.equal(stubItem('no item'), '');
  assert.equal(backlogLine(null), '');
  assert.equal(backlogLine({ id: 'x' }), 'item: x\n');

  assert.equal(stubNoise('\n# Log stub (stop): session wrote a log\nuser turns: 1\n'), true);
  assert.equal(stubNoise('# Log stub (stop): transcript for signals only\nuser turns: 5\n'), true);
  assert.equal(stubNoise('first line\nsession wrote a log\nuser turns: 2\ntool uses: 0\n'), false);
  assert.equal(stubNoise('user turns: 1\n'), false);
  assert.equal(stubNoise('user turns: 2\ntool uses: 0\n'), false);
  assert.equal(stubNoise('user turns: 1\ntool uses: 0\n'), true);

  const nearCap = [{ path: `p/${'x'.repeat(FILES_CAP - 30)}.js`, t: 1, L: 1, sub: false }];
  assert.equal(renderFiles(nearCap, ['a.js', 'b.js'], s => s), `files modified:\n- ${nearCap[0].path} t1 L1\n`);

  const asym = renderFiles([
    { path: '/a', t: 1, L: 1, sub: false },
    { path: '/b', t: 1, L: 1, sub: false },
    { path: '/' + 'z'.repeat(4060), t: 1, L: 1, sub: false },
  ], [], s => s);
  assert.equal(asym, 'files modified:\n- /a t1 L1\n- (+2 omitted)\n');

  const exactFit = renderFiles([
    { path: '/' + 'a'.repeat(4055), t: 1, L: 1, sub: false },
    { path: '/' + 'b'.repeat(100), t: 1, L: 1, sub: false },
  ], [], s => s);
  assert.equal(exactFit, `files modified:\n- /${'a'.repeat(4055)} t1 L1\n- (+1 omitted)\n`);

  const exactMarker = renderFiles(
    [{ path: '/' + 'm'.repeat(4043), t: 1, L: 1, sub: false }],
    ['/' + 'r'.repeat(20), '/' + 's'.repeat(20)],
    s => s
  );
  assert.equal(exactMarker, `files modified:\n- /${'m'.repeat(4043)} t1 L1\nfiles read:\n- (+2 omitted)\n`);

  const exactReadMax = renderFiles(
    [{ path: '/' + 'm'.repeat(3769), t: 1, L: 1, sub: false }],
    Array.from({ length: 15 }, (_, i) => `/r${String(i).padStart(2, '0')}${'x'.repeat(12)}`),
    s => s
  );
  assert.equal(exactReadMax.includes('omitted'), false);
});
