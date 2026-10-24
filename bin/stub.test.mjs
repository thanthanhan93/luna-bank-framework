import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkput, g, run, mkrepo, stub } from './testkit.mjs';


const put = mkput(0); // put with no age: mtime = now (as in the old bank.test)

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
