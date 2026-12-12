import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, chmodSync, statSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkput, run, mkrepo, spawnBank } from '../../testkit.mjs';
import { stubName, stubSection } from '../../entity/stub.mjs';
import { jl, uMsg, tUse, stubIn } from '../../testkit.mjs';


const put = mkput(0);

test('log-stub: Bash log dir spelled ~, $HOME, $VAR; only this project, writes only', () => {
  const home = tmp(), bank = join(home, 'bank'), repo = mkrepo('p10'), dir = join(bank, 'work/p10/log'), tr = join(tmp(), 't.jsonl'); mkdirSync(bank);
  const say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const stubbed = (/** @type {string} */ cmd) => {
    writeFileSync(tr, say + JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id: 'u', name: 'Bash', input: { command: cmd } }] } }) + '\n');
    spawnBank(['log-stub'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: repo, input: JSON.stringify({ session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' }) });
    const r = existsSync(dir) && readdirSync(dir).length > 0; rmSync(dir, { recursive: true, force: true }); return r;
  };
  for (const c of [`cat > ${dir}/2026-10-18-1200-x.md`, 'cat > ~/bank/work/p10/log/2026-10-18-1200-x.md', 'cat > $HOME/bank/work/p10/log/x.md', 'cat > ${MEMORY_BANK}/work/p10/log/x.md',
    'B=~/bank/work/p10; cat > $B/log/$(date +%F)-$(date +%H%M)-x.md', 'B="$HOME/bank/work/p10" && cat > "$B/log/$(date +%F-%H%M)-x.md"', 'tee -a ~/bank/work/p10/log/x.md']) assert.equal(stubbed(c), true, c);
  for (const c of ['ls ~/bank/work/p10/log/', 'cat ~/bank/work/p10/log/a.md', 'cat > /tmp/log/a.md', 'cat > ~/repo/docs/log/notes.md', 'cat > ~/bank/work/other/log/a.md', 'echo x > $TMPDIR/log/a.md', 'cat > "$B/log/x.md"', 'B=/tmp/x; cat > $B/log/x.md', 'cat > /tmp/work/p10/log/x.md', 'cat > ~/bank/work/p10/log/2026-10-18-1200-stub-abcdef12.md']) assert.equal(stubbed(c), true, c);
});

test('log-stub: once per session, uses hook cwd, Write/Edit/Bash log, stub kept when a log appears, signals, never fails', () => {
  const bank = tmp(), repo = mkrepo('p10'), dir = join(bank, 'work/p10/log'), elsewhere = tmp();
  const tr = join(tmp(), 't.jsonl'), say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  writeFileSync(tr, say);
  const stub = (/** @type {Record<string, unknown>} */ h, input = JSON.stringify(h), env = {}) => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank, ...env }, cwd: elsewhere, input });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [], isStubF = (/** @type {string} */ f) => /-stub-/.test(f);
  const stubOf = (/** @type {string} */ id8) => readFileSync(join(dir, /** @type {string} */ (ls().find(f => f.endsWith(`-stub-${id8}.md`)))), 'utf8');
  const h = { session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: 'PreCompact' };
  assert.equal(stub(h).status, 0); assert.equal(stub(h).status, 0);
  assert.equal(ls().length, 1); assert.match(ls()[0], /-stub-abcdef12\.md$/);
  assert.match(readFileSync(join(dir, ls()[0]), 'utf8'), new RegExp(`transcript: ${tr}`));
  const use = (/** @type {string} */ name, /** @type {Record<string, unknown>} */ input, id = 'u') => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (/** @type {string} */ id, /** @type {number} */ min, /** @type {string} */ text) => JSON.stringify({ timestamp: `2026-01-01T00:0${min}:00Z`, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: text }] } });
  writeFileSync(tr, say + use('Read', { file_path: `${dir}/2026-01-01-0000-old.md` }) + '\n');
  stub({ ...h, session_id: '77777777-bbbb' }); assert.equal(ls().length, 2);
  writeFileSync(tr, say + use('Write', { file_path: `${dir}/2026-01-01-0000-real.md` }) + '\n');
  stub({ ...h, hook_event_name: 'SessionEnd' }); assert.equal(ls().length, 2); assert.ok(ls().some(f => /-stub-abcdef12\.md$/.test(f)));
  assert.match(stubOf('abcdef12'), /session wrote a log; transcript for signals only/);
  writeFileSync(tr, say + use('Bash', { command: `cat ${dir}/2026-01-01-0000-old.md 2>/dev/null > /tmp/x.md` }) + '\n');
  stub({ ...h, session_id: '77777777-bbbb', hook_event_name: 'SessionEnd' }); assert.equal(ls().length, 2);
  assert.match(stubOf('77777777'), /session left no log/);
  writeFileSync(tr, say + use('Bash', { command: `cat > ${dir}/2026-01-01-0000-b.md <<'EOF'` }) + '\n');
  stub({ ...h, session_id: '77777777-bbbb', hook_event_name: 'SessionEnd' }); assert.equal(ls().length, 2);
  assert.match(stubOf('77777777'), /session wrote a log; transcript for signals only/);
  for (const f of ls()) rmSync(join(dir, f));
  writeFileSync(tr, use('Read', { file_path: '/x' }) + '\n');
  stub({ ...h, session_id: '99999999-dddd' }); stub({ ...h, session_id: '99999999-eeee', transcript_path: join(dir, 'gone.jsonl') });
  assert.equal(ls().length, 0);
  put(bank, 'work/p10/log/2026-01-01-0000-v.md', '# vlog heading\n- done\n');
  writeFileSync(tr, say + use('Bash', { command: `cat ${dir}/2026-01-01-0000-v.md` }) + '\n');
  stub({ ...h, session_id: '99999999-ffff' }); assert.equal(ls().filter(isStubF).length, 1);
  writeFileSync(tr, say + use('Bash', { command: `B=~/bank/work/p10; cat > $B/log/2026-01-01-$(date +%H%M)-v.md <<'EOF'\n# vlog heading\n- done\nEOF` }) + '\n');
  stub({ ...h, session_id: '99999999-ffff', hook_event_name: 'SessionEnd' }); assert.equal(ls().filter(isStubF).length, 1);
  assert.match(stubOf('99999999'), /session wrote a log; transcript for signals only/);
  rmSync(join(dir, '2026-01-01-0000-v.md'));
  writeFileSync(tr, say + [use('Bash', { command: `cat > ${dir}/2026-01-01-0000-c.md` }), use('Read', { file_path: '/nope' }, 'r1'), res('r1', 1, 'File does not exist.')].join('\n') + '\n');
  stub(h); assert.equal(ls().length, 2);
  assert.doesNotMatch(stubOf('abcdef12'), /signals:/);
  stub({ ...h, hook_event_name: 'SessionEnd' }); assert.equal(ls().length, 2);
  const sigs = stubOf('abcdef12');
  assert.match(sigs, /transcript for signals only/); assert.match(sigs, /signals:\n- tool errors: 1\n {2}- File does not exist\.\n/);
  assert.equal(stub(h, 'not json').status, 0);
  assert.equal(stub({ ...h, session_id: '../../x' }).status, 0); assert.equal(ls().length, 2);
  assert.equal(stub({ ...h, session_id: '88888888-cccc' }, undefined, { MEMORY_BANK: join(bank, 'missing') }).status, 0);
  assert.equal(existsSync(join(bank, 'missing')), false);
});

test('log-stub: mid-session user turns, no assistant final; plain session unchanged', () => {
  const bank = tmp(), repo = mkrepo('p10a'), dir = join(bank, 'work/p10a/log'), elsewhere = tmp();
  const stub = (/** @type {Record<string, unknown>} */ h) => spawnSync(process.execPath, [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify(h), encoding: 'utf8' });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [];
  const read = (/** @type {string} */ id) => { const f = ls().find(f => f.endsWith(`-stub-${id.slice(0, 8)}.md`)); return f ? readFileSync(join(dir, f), 'utf8') : ''; };
  const user = (/** @type {string} */ text) => JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'text', text }] } }) + '\n';
  const asst = (/** @type {string} */ text) => JSON.stringify({ type: 'assistant', timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'text', text }] } }) + '\n';
  const tr = join(tmp(), 'ta.jsonl');
  const h = (/** @type {string} */ id) => ({ session_id: id, transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' });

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
  assert.doesNotMatch(s, /assistant final:|final line|xxx/);
    assert.doesNotMatch(s, /signals:/);

  writeFileSync(tr, [asst('q'), ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(i => user(`user turn ${i}`))].join(''));
  assert.equal(stub(h('ddeeff00-1234')).status, 0);
  s = read('ddeeff00-1234');
  const userLines = s.split('user:\n')[1].split('\n\n')[0].split('\n').filter(l => l.startsWith('- '));
  assert.equal(userLines.length, 9, 'turn 1 + omitted marker + latest 7');
  assert.equal(userLines[1], '- (+4 omitted)');
  assert.match(userLines[0], /- L2: user turn 1$/, 'turn 1 kept');
  assert.match(/** @type {string} */ (userLines.at(-1)), /- L13 mid: user turn 12$/, 'latest turn kept');
  assert.ok(!userLines.some(l => /user turn 2$/.test(l)), 'middle turns dropped');

  writeFileSync(tr, user('hi') + asst('Hello! How can I help you today?'));
  assert.equal(stub(h('ffeedd00-1234')).status, 0);
  s = read('ffeedd00-1234');
  assert.match(s, /user turns: 1/);
  assert.match(s, /user:\n- L1: hi\n/);
  assert.doesNotMatch(s, /assistant final:|Hello! How can I help/);
  assert.doesNotMatch(s, /mid:|after interrupt:/);
  assert.doesNotMatch(s, /signals:/);
});

test('log-stub: transcript whose only user records are /clear markup writes no stub; /clear then a real turn still does', () => {
  const bank = tmp(), repo = mkrepo('p10e'), dir = join(bank, 'work/p10e/log'), elsewhere = tmp();
  const stub = (/** @type {Record<string, unknown>} */ h) => spawnSync(process.execPath, [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify(h), encoding: 'utf8' });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [];
  const tr = join(tmp(), 'tclear.jsonl');
  const user = (/** @type {string} */ content, extra = {}) => JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content }, ...extra }) + '\n';
  const clear = user('<local-command-caveat>Caveat: local commands</local-command-caveat>', { isMeta: true }) + user('<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>') + user('<local-command-stdout></local-command-stdout>');
  const h = { session_id: 'aabb0011-1234', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' };
  writeFileSync(tr, clear);
  assert.equal(stub(h).status, 0);
  assert.equal(ls().length, 0);
  writeFileSync(tr, clear + user('hãy phân tích stub format nhé'));
  assert.equal(stub(h).status, 0);
  assert.equal(ls().length, 1);
  assert.match(ls()[0], /-stub-aabb0011\.md$/);
  assert.match(readFileSync(join(dir, ls()[0]), 'utf8'), /- L4: hãy phân tích stub format nhé/);
});

test('log-stub: frontmatter log and subagent-written log never make a false no-log stub', () => {
  const bank = tmp(), repo = mkrepo('p10f'), dir = join(bank, 'work/p10f/log'), elsewhere = tmp();
  const say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const use = (/** @type {string} */ name, /** @type {Record<string, unknown>} */ input, id = 'u') => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const stub = (/** @type {Record<string, unknown>} */ h, input = JSON.stringify(h)) => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input });
  const stubs = () => (existsSync(dir) ? readdirSync(dir) : []).filter(f => /-stub-/.test(f));
  const mkSess = (/** @type {string} */ stem) => { const d = tmp(); return { tr: join(d, `${stem}.jsonl`), putSub: (/** @type {string} */ f, /** @type {string} */ s) => put(d, `${stem}/subagents/${f}`, s) }; };

  const s1 = mkSess('11112222-3333-4444-5555666677778888');
  writeFileSync(s1.tr, say + use('Agent', { description: 'log writer', prompt: 'write the session log' }) + '\n');
  s1.putSub('agent-bbbb11112222.jsonl',
    JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'write the session log' } }) + '\n' +
    use('Write', { file_path: `${dir}/2026-01-01-0000-sub.md`, content: '---\ncreated: 2026-01-01\n---\n# subagent-written log\nDone:\n- x\n' }) + '\n');
  put(bank, 'work/p10f/log/2026-01-01-0000-sub.md', '---\ncreated: 2026-01-01\n---\n# subagent-written log\nDone:\n- x\n');
  stub({ session_id: '11112222-3333-4444-5555666677778888', transcript_path: s1.tr, cwd: repo, hook_event_name: 'SessionEnd' });
  assert.equal(stubs().length, 1);
  assert.match(readFileSync(join(dir, stubs()[0]), 'utf8'), /session wrote a log; transcript for signals only/);
  assert.match(readFileSync(join(dir, '2026-01-01-0000-sub.md'), 'utf8'), /session: 11112222-3333-4444-5555666677778888/);
  assert.doesNotMatch(readFileSync(join(dir, '2026-01-01-0000-sub.md'), 'utf8'), /stub/);

  const s2 = mkSess('22223333-4444-5555-6666777788889999');
  put(bank, 'work/p10f/log/2026-01-01-0000-fm.md', '---\ncreated: 2026-01-01\n---\n# quoted frontmatter log\n- done\n');
  writeFileSync(s2.tr, say + use('Agent', { description: 'log writer', prompt: `Create ${dir}/2026-01-01-$(date +%H%M)-fm.md with this content:\n---\ncreated: 2026-01-01\n---\n# quoted frontmatter log\n- done\n` }) + '\n');
  stub({ session_id: '22223333-4444-5555-6666777788889999', transcript_path: s2.tr, cwd: repo, hook_event_name: 'SessionEnd' });
  assert.equal(stubs().length, 2);

  const s3 = mkSess('33334444-5555-6666-7777888899990000aa');
  put(bank, 'work/p10f/log/2026-01-01-0000-other.md', '---\ncreated: 2026-01-01\n---\n# untouched frontmatter log\n- done\n');
  writeFileSync(s3.tr, say + use('Read', { file_path: '/x' }) + '\n');
  stub({ session_id: '33334444-5555-6666-7777888899990000aa', transcript_path: s3.tr, cwd: repo, hook_event_name: 'SessionEnd' });
  assert.equal(stubs().length, 3);
  assert.match(/** @type {string} */ (stubs().map(f => readFileSync(join(dir, f), 'utf8')).find(c => c.includes('session: 33334444-'))), /session left no log/);

  const s4 = mkSess('44445555-6666-7777-8888999900001111');
  writeFileSync(s4.tr, say + use('Read', { file_path: '/x' }) + '\n');
  const subErr = (/** @type {number} */ n) => JSON.stringify({ timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: `r${n}`, is_error: true, content: 'sub boom' }] } });
  s4.putSub('agent-cccc11112222.jsonl', [1, 2, 3].map(n => use('Bash', { command: 'npm test' }, `r${n}`) + '\n' + subErr(n)).join('\n') + '\n');
  stub({ session_id: '44445555-6666-7777-8888999900001111', transcript_path: s4.tr, cwd: repo, hook_event_name: 'SessionEnd' });
  const f4 = stubs().map(f => readFileSync(join(dir, f), 'utf8')).find(c => c.includes('session: 44445555-6666-7777-8888999900001111'));
  assert.ok(f4);
  assert.doesNotMatch(f4, /signals:|sub boom|tool errors/);
});

test('log-stub signals: tool errors only (ERROR_AT 1), 160-char cut, dedupe, cap 3, no count signals', () => {
  const bank = tmp(), repo = mkrepo('p10e'), dir = join(bank, 'work/p10e/log'), elsewhere = tmp();
  const tr = join(tmp(), 'te.jsonl');
  const say = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const stub = (/** @type {Record<string, unknown>} */ h, input = JSON.stringify(h)) => spawnSync(process.execPath, [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input, encoding: 'utf8' });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [];
  const use = (/** @type {string} */ name, /** @type {Record<string, unknown>} */ input, id = 'u', sec = 0) => JSON.stringify({ timestamp: `2026-01-01T00:00:${String(sec).padStart(2, '0')}Z`, message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (/** @type {string} */ id, /** @type {number} */ sec, /** @type {string} */ text) => JSON.stringify({ timestamp: `2026-01-01T00:0${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}Z`, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: text }] } });
  const wlog = use('Write', { file_path: `${dir}/2026-01-01-0000-log.md` });
  const H = (/** @type {string} */ id) => ({ session_id: id, transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' });
  const read = () => readFileSync(join(dir, ls()[0]), 'utf8');

  writeFileSync(tr, say + [wlog, use('Bash', { command: 'git status' }, 'b1'), res('b1', 1, 'Exit code 128\nfatal: Needed a single revision')].join('\n') + '\n');
  stub(H('11111111-2222'));
  assert.equal(ls().length, 1);
  const s1 = read();
  assert.match(s1, /transcript for signals only/);
  assert.match(s1, /signals:\n- tool errors: 1\n {2}- Exit code 128 \| fatal: Needed a single revision\n/);
  rmSync(join(dir, ls()[0]));
  stub({ ...H('11111111-3333'), hook_event_name: 'PreCompact' }); assert.equal(ls().length, 1);
  assert.doesNotMatch(read(), /signals:/); rmSync(join(dir, ls()[0]));

  const outageMsg = 'role-fast is temporarily unavailable, so auto mode cannot determine the safety of Bash right now. Wait a moment and then try this action again.';
  const denyMsg = 'Permission for this action was denied by the Claude Code auto mode classifier.';
  const userT = (/** @type {string} */ text, /** @type {number} */ sec) => JSON.stringify({ type: 'user', timestamp: `2026-01-01T00:00:${String(sec).padStart(2, '0')}Z`, message: { content: [{ type: 'text', text }] } });
  const noisy = [
    ...[1, 2, 3].flatMap(i => [use('Bash', { command: 'git status' }, `g${i}`, 0), res(`g${i}`, 60 * i, 'Exit code 1\nno changes')]),
    ...[1, 2, 3].flatMap(i => [use('Bash', { command: `o${i}` }, `o${i}`), res(`o${i}`, i, outageMsg)]),
    ...[1, 2, 3].flatMap(i => [use('Bash', { command: `rm -rf /x${i}` }, `d${i}`), res(`d${i}`, i, denyMsg)]),
    use('Bash', { command: 'sleep 1' }, 'ab'), res('ab', 1, 'aborted'),
    userT('[Request interrupted by user]', 5), userT('[Request interrupted by user]', 6), userT('[Request interrupted by user]', 7), userT('redirect me', 8),
  ];
  put(bank, 'work/p10e/log/2026-01-01-0000-stub-22222222.md', 'old\n');
  writeFileSync(tr, say + [wlog, ...noisy].join('\n') + '\n');
  stub(H('22222222-3333'));
  assert.equal(ls().length, 1, 'log written, no tool errors: stub kept');
  assert.match(read(), /session wrote a log; transcript for signals only/);
  writeFileSync(tr, say + noisy.join('\n') + '\n');
  stub(H('22222222-3333'));
  const s2 = read();
  assert.doesNotMatch(s2, /signals:|tool errors/);
  assert.match(s2, /denied:\n- Bash: rm -rf \/x1\n- Bash: rm -rf \/x2\n- Bash: rm -rf \/x3\n/);
  assert.match(s2, /- L\d+ after interrupt: redirect me\n/);
  for (const re of [/repeated/, /classifier outage/, /denials:/, /interrupts:/, /longest tool wait/]) assert.doesNotMatch(s2, re);
  rmSync(join(dir, ls()[0]));

  writeFileSync(tr, say + [wlog, ...noisy, use('Read', { file_path: '/x' }, 'r1'), res('r1', 9, 'ExitPlanMode disabled')].join('\n') + '\n');
  stub(H('33333333-4444'));
  const s3 = read();
  assert.match(s3, /signals:\n- tool errors: 1\n {2}- ExitPlanMode disabled\n/);
  for (const re of [/repeated/, /classifier outage/, /denials:/, /interrupts:/, /longest tool wait/]) assert.doesNotMatch(s3, re);
  rmSync(join(dir, ls()[0]));

  const longErr = 'a'.repeat(200);
  writeFileSync(tr, say + [
    wlog,
    use('Bash', { command: 'git grep x' }, 'b0'), res('b0', 1, 'Exit code 1\nno matches'),
    use('Bash', { command: 'git checkout a' }, 'b1'), res('b1', 2, 'Exit code 128\nfatal: Needed a single revision'),
    use('Bash', { command: 'git checkout a' }, 'b2'), res('b2', 3, 'Exit code 128\nfatal: Needed a single revision'),
    use('Read', { file_path: '/nonexistent' }, 'r1'), res('r1', 4, 'File does not exist. Note: your current directory is /path/to/repo'),
    use('Read', { file_path: '/long' }, 'r2'), res('r2', 5, longErr + '\nsecond line'),
    use('Bash', { command: 'git branch' }, 'b4'), res('b4', 6, 'Exit code 2\ngrep: error'),
  ].join('\n') + '\n');
  stub(H('44444444-5555'));
  const s4 = read();
  assert.match(s4, /- tool errors: 5\n/);
  assert.match(s4, /\n {2}- Exit code 128 \| fatal: Needed a single revision\n/);
  assert.match(s4, /\n {2}- File does not exist\. Note: your current directory is \/path\/to\/repo\n/);
  assert.match(s4, /\n {2}- a{160}\n/);
  assert.doesNotMatch(s4, /a{161}|second line|Exit code 2/);
  assert.equal((s4.match(/Needed a single revision/g) || []).length, 1, 'deduped');
  assert.equal(s4.split('\n').filter(l => l.startsWith('  - ')).length, 3, 'capped at 3 lines');
  rmSync(join(dir, ls()[0]));

  const sidE = '55555555-6666';
  const subDir = join(tmp(), 'tsub'); mkdirSync(join(subDir, 'tsub', 'subagents'), { recursive: true });
  const trE = join(subDir, 'tsub.jsonl');
  writeFileSync(join(subDir, 'tsub', 'subagents', 'agent-x.jsonl'), [use('Bash', { command: 'x' }, 's1'), res('s1', 1, 'sub boom')].join('\n') + '\n');
  writeFileSync(trE, say + wlog + '\n');
  stub({ ...H(sidE), transcript_path: trE });
  assert.equal(ls().length, 1, 'subagent error ignored: stub kept without signals');
  assert.doesNotMatch(read(), /signals:/);
  writeFileSync(trE, say + [wlog, use('Read', { file_path: '/a' }, 'e1'), res('e1', 1, ''), use('Read', { file_path: '/b' }, 'e2'), res('e2', 2, 'không tìm thấy tệp'),
    use('Read', { file_path: '/c' }, 'e3'), res('e3', 3, 'token=ghp_' + 'a'.repeat(36))].join('\n') + '\n');
  stub({ ...H(sidE), transcript_path: trE });
  const s5 = read();
  assert.match(s5, /- tool errors: 3\n/); assert.match(s5, /\n {2}- không tìm thấy tệp\n/);
  assert.doesNotMatch(s5, /ghp_a/);
  assert.equal(s5.split('\n').filter(l => l.startsWith('  - ')).length, 2, 'empty error text counts but has no line');
});

test('stub name is anchored: a real log with "-stub-" in its slug is a log, not a stub', () => {
  const bank = tmp();
  put(bank, 'work/p3/log/2026-10-18-0615-opencode-log-stub-export.md', 'x');
  put(bank, 'work/p3/log/2026-10-18-0616-stub-abcdef12.md', 'x');
  const logListUrl = new URL('../../entity/log-list.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { logs } from ${JSON.stringify(logListUrl)}; process.stdout.write(JSON.stringify(logs('p3')));`], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { real: ['2026-10-18'], stubs: 1 });
});

test('log-stub: started: and filename come from the first record timestamp', () => {
  const bank = tmp(), repo = mkrepo('p8'), dir = join(bank, 'work/p8/log'), elsewhere = tmp(), tr = join(tmp(), 't.jsonl');
  const line = (/** @type {string} */ ts, /** @type {string} */ text) => JSON.stringify({ type: 'user', timestamp: ts, message: { content: text } }) + '\n';
  const go = (/** @type {string} */ sid, hook = 'PreCompact') => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify({ session_id: sid, transcript_path: tr, cwd: repo, hook_event_name: hook }) });
  const ls = () => readdirSync(dir);
  writeFileSync(tr, line('2026-01-02T03:04:05Z', 'first') + line('2026-01-02T04:00:00Z', 'second'));
  go('abcdef12-3456');
  const want = stubName(new Date('2026-01-02T03:04:05Z'), 'abcdef12');
  assert.deepEqual(ls(), [want]);
  assert.match(readFileSync(join(dir, want), 'utf8'), /^---\nstarted: 2026-01-02T03:04:05.000Z\n---/);
  go('abcdef12-3456'); assert.deepEqual(ls(), [want]);
  writeFileSync(tr, line('1970-01-01T00:00:00.000Z', 'zero'));
  go('77777777-bbbb');
  const z = ls().find(f => f.endsWith('-stub-77777777.md'));
  assert.ok(z);
  assert.match(z, new RegExp(`^${new Date().getFullYear()}-`));
  assert.doesNotMatch(readFileSync(join(dir, z), 'utf8'), /started: 1970/);
});

test('log-stub: closed is the last record ts, not the run time; a later SessionEnd restamps it', () => {
  const bank = tmp(), repo = mkrepo('p9'), dir = join(bank, 'work/p9/log'), elsewhere = tmp(), tr = join(tmp(), 't.jsonl');
  const line = (/** @type {string} */ ts, /** @type {string} */ text) => JSON.stringify({ type: 'user', timestamp: ts, message: { content: text } }) + '\n';
  const go = (/** @type {string} */ hook) => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify({ session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: hook }) });
  const text = () => readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  writeFileSync(tr, line('2026-01-01T00:00:00Z', 'first') + line('2026-01-01T00:10:00Z', 'second'));
  go('SessionEnd');
  assert.match(text(), /^closed: 2026-01-01T00:10:00.000Z$/m);
  writeFileSync(tr, line('2026-01-01T00:00:00Z', 'first') + line('2026-01-01T00:10:00Z', 'second') + line('2026-01-01T00:20:00Z', 'third'));
  go('SessionEnd');
  assert.match(text(), /^closed: 2026-01-01T00:20:00.000Z$/m);
});

test('log-stub: SessionEnd closing a log the session wrote appends the log:close ledger row, PreCompact does not', () => {
  const bank = tmp(), repo = mkrepo('p11'), dir = join(bank, 'work/p11/log'), elsewhere = tmp(), tr = join(tmp(), 't.jsonl');
  const logPath = join(dir, '2026-01-01-0000-real.md');
  mkdirSync(dir, { recursive: true });
  writeFileSync(logPath, '---\nbacklog: thing\n---\nbody\n');
  const user = JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n';
  const write = JSON.stringify({ timestamp: '2026-01-01T00:01:00Z', message: { content: [{ type: 'tool_use', id: 'u', name: 'Write', input: { file_path: logPath } }] } }) + '\n';
  writeFileSync(tr, user + write);
  const go = (/** @type {string} */ hook) => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify({ session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: hook }) });
  const rows = () => {
    const ld = join(bank, 'work/p11/ledger');
    return existsSync(ld) ? readdirSync(ld).flatMap(f => readFileSync(join(ld, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))) : [];
  };
  go('PreCompact');
  assert.deepEqual(rows().filter(r => r.action === 'log:close'), []);
  go('SessionEnd');
  const closed = rows().filter(r => r.action === 'log:close');
  assert.equal(closed.length, 1);
  assert.equal(closed[0].detail, '2026-01-01-0000-real.md');
  assert.match(readFileSync(logPath, 'utf8'), /^closed: /m);
});

const deadRun = (/** @type {string} */ bank, /** @type {string} */ spawnCwd, /** @type {Record<string, unknown>} */ h, /** @type {Record<string, unknown>[]} */ lines) => {
  const tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, lines.map(o => JSON.stringify(o)).join('\n') + '\n');
  return spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: spawnCwd, input: JSON.stringify({ session_id: 'abcdef12-3456', transcript_path: tr, hook_event_name: 'SessionEnd', ...h }) });
};
const turn = (extra = {}) => [{ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi there' }, ...extra }];

test('log-stub: removed worktree gets a stub with project from the parent repo', () => {
  const bank = tmp(), repo = mkrepo('pdead'), gone = join(repo, '.worktrees/gone'), dir = join(bank, 'work/pdead/log');
  deadRun(bank, tmp(), { cwd: gone }, turn({ gitBranch: 'feat-x' }));
  const fs = existsSync(dir) ? readdirSync(dir) : [];
  assert.equal(fs.length, 1);
  const t = readFileSync(join(dir, fs[0]), 'utf8');
  assert.match(t, /^cwd: .*\/\.worktrees\/gone$/m); assert.match(t, /^branch: feat-x$/m);
});

test('log-stub: dead cwd with no git ancestor writes nothing', () => {
  const bank = tmp(), repo = mkrepo('pnone');
  deadRun(bank, repo, { cwd: join(tmp(), 'nope/deeper') }, turn());
  assert.equal(existsSync(join(bank, 'work')), false);
});

test('log-stub: live cwd branch comes from git, not process.cwd()', () => {
  const bank = tmp(), repo = mkrepo('plive', 'topic-z'), other = mkrepo('pother', 'main'), dir = join(bank, 'work/plive/log');
  deadRun(bank, other, { cwd: repo }, turn());
  assert.match(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'), /^branch: topic-z$/m);
});

test('log-stub: dead cwd with gitBranch HEAD gives branch ?', () => {
  const bank = tmp(), repo = mkrepo('phead'), dir = join(bank, 'work/phead/log');
  deadRun(bank, tmp(), { cwd: join(repo, '.worktrees/gone') }, turn({ gitBranch: 'HEAD' }));
  assert.match(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'), /^branch: \?$/m);
});

test('log-stub: a stub is rewritten on every run, closed: reopens when the transcript is newer', () => {
  const bank = tmp(), repo = mkrepo('p11'), dir = join(bank, 'work/p11/log'), elsewhere = tmp(), tr = join(tmp(), 't.jsonl');
  const line = (/** @type {string} */ ts, /** @type {string} */ text) => JSON.stringify({ type: 'user', timestamp: ts, message: { content: text } }) + '\n';
  const go = (/** @type {string} */ hook) => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify({ session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: hook }) });
  const text = () => readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  const t1 = line('2026-01-01T00:00:00Z', 'first'), t2 = line('2026-01-01T00:10:00Z', 'second'), t3 = line('2026-01-01T00:20:00Z', 'third');
  writeFileSync(tr, t1); go('PreCompact');
  assert.match(text(), /user turns: 1/);
  writeFileSync(tr, t1 + t2); go('PreCompact');
  assert.match(text(), /user turns: 2/);
  assert.deepEqual(readdirSync(dir).filter(f => !/-stub-abcdef12\.md$/.test(f)), [], 'no temp file left');
  go('SessionEnd'); assert.match(text(), /^closed: 2026-01-01T00:10:00.000Z$/m);
  go('PreCompact'); assert.match(text(), /^closed: 2026-01-01T00:10:00.000Z$/m, 'unchanged transcript keeps closed');
  writeFileSync(tr, t1 + t2 + t3); go('PreCompact');
  assert.doesNotMatch(text(), /^closed:/m, 'newer transcript reopens the stub');
  assert.match(text(), /user turns: 3/);
  go('SessionEnd'); assert.match(text(), /^closed: 2026-01-01T00:20:00.000Z$/m);
});

test('log-stub: files modified (t<k> L<n>, sub tagged) and files read in the stub body, secrets redacted', () => {
  const bank = tmp(), repo = mkrepo('p12'), dir = join(bank, 'work/p12/log'), elsewhere = tmp(), d = tmp(), stem = 'abcdef12-3456-4444-8888-999999999999', tr = join(d, `${stem}.jsonl`);
  const user = (/** @type {string} */ text, /** @type {number} */ sec) => JSON.stringify({ type: 'user', timestamp: `2026-01-01T00:00:0${sec}Z`, message: { content: [{ type: 'text', text }] } });
  const use = (/** @type {string} */ name, /** @type {Record<string, unknown>} */ input, /** @type {string} */ id, sec = 0) => JSON.stringify({ type: 'assistant', timestamp: `2026-01-01T00:00:0${sec}Z`, message: { content: [{ type: 'tool_use', id, name, input }] } });
  writeFileSync(tr, [user('fix the parser', 0), use('Read', { file_path: '/repo/src/b.ts' }, 'r1'), use('Write', { file_path: '/repo/src/a.ts', content: 'x' }, 'w1'), user('and the lexer', 1),
    use('Edit', { file_path: '/repo/src/c.ts' }, 'w2'), use('Read', { file_path: '/repo/src/b.ts' }, 'r2'), use('Read', { file_path: '/repo/PGPASSWORD=hunter2hunter2.txt' }, 'r3')].join('\n') + '\n');
  put(d, `${stem}/subagents/agent-aaaa11112222.jsonl`, [user('sub task', 0), use('Write', { file_path: '/repo/src/s.ts', content: 'y' }, 's1')].join('\n') + '\n');
  const r = spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify({ session_id: stem, transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' }) });
  assert.equal(r.status, 0);
  const s = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  assert.match(s, /files modified:\n- \/repo\/src\/a\.ts t1 L3\n- \/repo\/src\/c\.ts t2 L5\n- \/repo\/src\/s\.ts \(sub\)\nfiles read:\n- \/repo\/src\/b\.ts\n- \/repo\/\[redacted\]\n/);
  assert.ok(s.indexOf('user:\n') < s.indexOf('files modified:') && s.indexOf('files modified:') < s.indexOf('files read:'), 'section order');
  assert.doesNotMatch(s, /hunter2/);
  assert.doesNotMatch(s, /signals:/);
  const tr2 = join(tmp(), 't2.jsonl'); writeFileSync(tr2, user('hi', 0) + '\n');
  spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify({ session_id: '77777777-bbbb', transcript_path: tr2, cwd: repo, hook_event_name: 'SessionEnd' }) });
  assert.doesNotMatch(readFileSync(join(dir, /** @type {string} */ (readdirSync(dir).find(f => f.endsWith('-stub-77777777.md')))), 'utf8'), /files (modified|read):/);
});

/** @param {Record<string, any>[]} records */
function filesModifiedFor(records) {
  const bank = tmp(), repo = mkrepo('pga'), dir = join(bank, 'work/pga/log'), d = tmp(), stem = 'abcdef12-3456-4444-8888-999999999999', tr = join(d, `${stem}.jsonl`);
  const ts = (/** @type {number} */ n) => `2026-01-01T00:00:0${n}Z`, main = /** @type {string[]} */ ([]), sub = /** @type {string[]} */ ([]);
  main.push(JSON.stringify({ type: 'user', timestamp: ts(0), message: { content: [{ type: 'text', text: 'do it' }] } }));
  records.forEach((r, i) => (r.sub ? sub : main).push(JSON.stringify({ type: 'assistant', timestamp: ts(1), ...(r.cwd ? { cwd: r.cwd } : {}), message: { content: [{ type: 'tool_use', id: `t${i}`, name: r.name ?? 'Bash', input: r.input ?? { command: r.command } }] } })));
  writeFileSync(tr, main.join('\n') + '\n');
  if (sub.length) put(d, `${stem}/subagents/agent-aaaa11112222.jsonl`, [JSON.stringify({ type: 'user', timestamp: ts(0), message: { content: [{ type: 'text', text: 'sub task' }] } }), ...sub].join('\n') + '\n');
  const r = spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), input: JSON.stringify({ session_id: stem, transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' }) });
  assert.equal(r.status, 0);
  const s = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'), m = s.match(/files modified:\n((?:- .*\n)*)/);
  assert.doesNotMatch(s, /git add|git commit/, 'command text is never stored');
  return m ? m[1].trim().split('\n') : [];
}

test('log-stub: git add in a subagent Bash call lists the path under its cd target as (sub)', () => {
  assert.deepEqual(filesModifiedFor([{ sub: true, command: 'cd /wt && git add bin/x.mjs && git commit -m m' }]), ['- /wt/bin/x.mjs (sub)']);
});

test('log-stub: main-session git add resolves against the record cwd and carries t and L', () => {
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add src/a.ts src/b.ts' }]), ['- /r/src/a.ts t1 L2', '- /r/src/b.ts t1 L2']);
});

test('log-stub: unresolvable git add forms record nothing', () => {
  for (const c of ['git add -A', 'git add .', 'git add -u', 'git add -p', 'git add --all', 'git add -fA', 'git commit -am x'])
    assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: c }]), [], c);
});

test('log-stub: git add skips tokens the shell expands and bails on dry runs', () => {
  for (const c of ['git add $F', 'git add "$W/x"', 'git add `ls`', 'git add src/*.ts', 'git add a?.ts', 'git add f[12].ts', 'git add ~/x', 'git add -n a.ts', 'git add -fn a.ts', 'git add --dry-run a.ts'])
    assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: c }]), [], c);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add a.ts $F b.ts' }]), ['- /r/a.ts t1 L2', '- /r/b.ts t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add -f a.ts' }]), ['- /r/a.ts t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add a.ts <<EOF\n$X *.y\nEOF\ngit add b.ts' }]), ['- /r/a.ts t1 L2', '- /r/b.ts t1 L2']);
});

test('log-stub: git add flags, -- separator, quoted paths, -C, absolute paths', () => {
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add -f ignored.txt' }]), ['- /r/ignored.txt t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add -- -odd.txt b.txt' }]), ['- /r/-odd.txt t1 L2', '- /r/b.txt t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: `git add "my dir/a b.txt" 'c d.txt'` }]), ['- /r/my dir/a b.txt t1 L2', '- /r/c d.txt t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git -C /other add x.mjs' }]), ['- /other/x.mjs t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add /abs/p.mjs' }]), ['- /abs/p.mjs t1 L2']);
});

test('log-stub: git add in a chain takes only its own arguments; a missing file is still recorded', () => {
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'echo hi; git add a.ts | cat && ls b.ts; git status 2>&1' }]), ['- /r/a.ts t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add a.ts 2>&1 && git commit -m x' }]), ['- /r/a.ts t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'git add /nonexistent/zz/none.ts' }]), ['- /nonexistent/zz/none.ts t1 L2']);
});

test('log-stub: a path both Edited and git-added is one line; Edit entry wins', () => {
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', name: 'Edit', input: { file_path: '/r/a.ts' } }, { cwd: '/r', command: 'git add a.ts' }]), ['- /r/a.ts t1 L2']);
  assert.deepEqual(filesModifiedFor([{ sub: true, name: 'Edit', input: { file_path: '/r/a.ts' } }, { sub: true, command: 'cd /r && git add a.ts' }]), ['- /r/a.ts (sub)']);
});

test('log-stub: a cd in one Bash record does not leak into the next record (main and sub)', () => {
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'cd /other && ls' }, { cwd: '/r', command: 'git add bin/x.mjs' }]), ['- /r/bin/x.mjs t1 L3']);
  assert.deepEqual(filesModifiedFor([{ sub: true, cwd: '/r', command: 'cd /other && ls' }, { sub: true, cwd: '/r', command: 'git add bin/x.mjs' }]), ['- /r/bin/x.mjs (sub)']);
});

test('log-stub: cd segments inside one command each apply to their own git add; relative cd resolves against the record cwd', () => {
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: 'cd /a && git add x.mjs; cd /b && git add y.mjs' }]), ['- /a/x.mjs t1 L2', '- /b/y.mjs t1 L2']);
  assert.deepEqual(filesModifiedFor([{ cwd: '/r/wt', command: 'cd ../sibling && git add z.mjs' }]), ['- /r/sibling/z.mjs t1 L2']);
});

test('log-stub: git add text inside a heredoc body is data, not a command; commands after the heredoc still count', () => {
  const cmd = "cd /docs && python3 - <<'EOF'\nprint('x')\n```bash\ngit add bin/x.mjs\n```\nEOF\ngit add real.mjs\ncat <<-\"END\"\n\tgit add fake2.mjs\n\tEND\ngit add real2.mjs";
  assert.deepEqual(filesModifiedFor([{ cwd: '/r', command: cmd }]), ['- /docs/real.mjs t1 L2', '- /docs/real2.mjs t1 L2']);
});

test('log-stub: item line is `item: <id>` of the item the session branch claims', () => {
  const bank = tmp(), repo = mkrepo('pbl', 'feat-claimed'), dir = join(bank, 'work/pbl/log');
  put(bank, 'work/pbl/backlog/make-x.md', '---\ncreated: 2026-11-01\n---\n# Make X work\nIntent: X works end to end\nTodo:\n- [ ] a\n');
  put(bank, 'work/pbl/backlog/make-x.claim', 'feat-claimed\n');
  deadRun(bank, tmp(), { cwd: repo }, turn());
  const t = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  assert.match(t, /^branch: feat-claimed\nitem: make-x\n/m);
  assert.doesNotMatch(t, /^backlog:/m);
});

test('log-stub: no item line when the branch holds no claim', () => {
  const bank = tmp(), repo = mkrepo('pbl2', 'feat-other'), dir = join(bank, 'work/pbl2/log');
  put(bank, 'work/pbl2/backlog/feat-x.md', '# Make X work\nIntent: X works\n');
  put(bank, 'work/pbl2/backlog/feat-x.claim', 'feat-claimed\n');
  deadRun(bank, tmp(), { cwd: repo }, turn());
  assert.doesNotMatch(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'), /^item:/m);
});

test('log-stub: a session with no known branch (dead cwd, HEAD) gets no item line', () => {
  const bank = tmp(), repo = mkrepo('pbl4'), dir = join(bank, 'work/pbl4/log');
  put(bank, 'work/pbl4/backlog/feat-q.md', '# Q\nIntent: q\n');
  put(bank, 'work/pbl4/backlog/feat-q.claim', '?\n');
  deadRun(bank, tmp(), { cwd: join(repo, '.worktrees/gone') }, turn({ gitBranch: 'HEAD' }));
  const t = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  assert.match(t, /^branch: \?$/m); assert.doesNotMatch(t, /^item:/m);
});

test('log-stub: sweep closes like SessionEnd; PreCompact does not', () => {
  const bank = tmp(), repo = mkrepo('p27'), dir = join(bank, 'work/p27/log'), elsewhere = tmp(), tr = join(tmp(), 't.jsonl');
  mkdirSync(dir, { recursive: true });
  const logf = join(dir, '2026-01-01-0000-real.md'); writeFileSync(logf, 'x\n');
  const rec = (/** @type {Record<string, unknown>} */ o) => JSON.stringify(o) + '\n';
  writeFileSync(tr,
    rec({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'go' } }) +
    rec({ type: 'assistant', timestamp: '2026-01-01T00:05:00Z', message: { content: [{ type: 'tool_use', id: 'w', name: 'Write', input: { file_path: logf, content: 'x' } }] } }) +
    rec({ type: 'user', timestamp: '2026-01-01T00:10:00Z', message: { content: [{ type: 'tool_result', tool_use_id: 'w', is_error: true, content: 'boom failure' }] } }));
  const go = (/** @type {string} */ hook) => spawnBank(['log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: elsewhere, input: JSON.stringify({ session_id: 'abcdef12-3456', transcript_path: tr, cwd: repo, hook_event_name: hook }) });
  const stubText = () => readFileSync(join(dir, /** @type {string} */ (readdirSync(dir).find(f => /-stub-/.test(f)))), 'utf8');
  go('PreCompact');
  assert.doesNotMatch(stubText(), /^closed:/m); assert.doesNotMatch(readFileSync(logf, 'utf8'), /closed:/);
  go('sweep');
  assert.match(stubText(), /^closed: 2026-01-01T00:10:00.000Z$/m);
  assert.match(stubText(), /signals:\n- tool errors: 1/);
  assert.match(readFileSync(logf, 'utf8'), /closed: 2026-01-01T00:10:00.000Z/);
});

test('logStub returns true when it wrote a stub, false for every skip', () => {
  const bank = tmp(), repo = mkrepo('p28'), tr = join(tmp(), 't.jsonl'), empty = join(tmp(), 'e.jsonl'), nogit = tmp();
  writeFileSync(tr, JSON.stringify({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n');
  writeFileSync(empty, JSON.stringify({ type: 'assistant', timestamp: '2026-01-01T00:00:00Z', message: { content: 'no user' } }) + '\n');
  const code = `import('${new URL('./log-stub.mjs', import.meta.url).href}').then(({ logStub }) => {
    const h = o => JSON.stringify({ session_id: 'abcdef12-3456', hook_event_name: 'sweep', ...o });
    console.log(JSON.stringify([logStub('{bad'), logStub(h({ transcript_path: ${JSON.stringify(empty)}, cwd: ${JSON.stringify(repo)} })), logStub(h({ transcript_path: ${JSON.stringify(tr)}, cwd: ${JSON.stringify(nogit)} })), logStub(h({ transcript_path: ${JSON.stringify(tr)}, cwd: ${JSON.stringify(repo)} }))]));
  });`;
  const r = spawnSync('node', ['--input-type=module', '-e', code], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.stdout.trim(), '[false,false,false,true]', r.stderr);
});

test('log-stub: bank items used - Read, learned Skill and bank search give one line each; non-bank reads excluded', () => {
  const bank = tmp(), repo = mkrepo('bi1'), dir = join(bank, 'work/bi1/log'), tr = join(tmp(), 't.jsonl');
  put(bank, 'knowledge/bank/overview.md', '---\nsummary: s\n---\nbody\n');
  put(bank, 'skills/global/my-skill/SKILL.md', '---\nname: my-skill\ndescription: d\n---\nbody\n');
  put(bank, 'rules/global/r1.md', '---\nsource: x\ncreated: 2026-01-01\n---\nrule\n');
  put(bank, 'rules/bi1/r2.md', '---\nsource: x\ncreated: 2026-01-01\n---\nrule\n');
  put(bank, 'rules/other/r3.md', '---\nsource: x\ncreated: 2026-01-01\n---\nrule\n');
  writeFileSync(tr, jl(
    uMsg('hi'),
    tUse('Read', { file_path: join(bank, 'knowledge/bank/overview.md') }, 'a'),
    tUse('Read', { file_path: join(repo, 'src/code.mjs') }, 'b'),
    tUse('Read', { file_path: join(bank, 'work/bi1/log/2026-01-01-0000-x.md') }, 'c'),
    tUse('Skill', { skill: 'my-skill' }, 'd'),
    tUse('Skill', { skill: 'plugin:my-skill' }, 'd2'),
    tUse('Skill', { skill: 'not-a-learned-skill' }, 'e'),
    tUse('Bash', { command: 'node ~/bank/bin/bank.mjs search "rule words"' }, 'f'),
    { type: 'user', timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: 'f', content: 'knowledge/bank/overview.md\tfts\tbm25=4.31\tsummary\n  > snippet\nskills/global/found-skill/SKILL.md\tfts\tbm25=2.00\ts\n  > x\n' }] } },
  ));
  stubIn(bank, repo, { session_id: 'abcdef12-3456', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const text = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  assert.deepEqual(stubSection(text, 'bank items used'), [
    '- knowledge/bank/overview: read, search',
    '- skills/global/my-skill: skill',
    '- skills/global/found-skill: search',
    '- rules/global/r1: injected',
    '- rules/bi1/r2: injected',
  ]);
});

test('log-stub: bank writes records mutating backlog verbs (status, assign, comment, todo, add) and ignores read verbs', () => {
  const bank = tmp(), repo = mkrepo('blw'), dir = join(bank, 'work/blw/log'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(
    uMsg('run backlog commands'),
    tUse('Bash', { command: [
      'bank backlog list --project blw',
      'bank backlog show item-1',
      'bank backlog add "Ship lanes" --kind feat',
      'node "/tmp/bin/bank.mjs" backlog status item-1 running --dispatch ctx_abc',
      'bank backlog assign item-1 antigravity --reason "unit 3"',
      'bank backlog comment item-1 "finished edits"',
      'bank.mjs backlog todo item-1 --done 1',
    ].join('; ') }, 'b1'),
  ));
  stubIn(bank, repo, { session_id: 'blw12345-6789', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const text = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  assert.deepEqual(stubSection(text, 'bank writes'), [
    '- backlog add Ship lanes',
    '- backlog status item-1',
    '- backlog assign item-1',
    '- backlog comment item-1',
    '- backlog todo item-1',
  ]);
});

test('log-stub: write failure exits 0 with no updated stub, later call retries', () => {
  const bank = tmp(), repo = mkrepo('wfail'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('hello')));
  mkdirSync(join(bank, 'work/wfail'), { recursive: true });
  const blocker = join(bank, 'work/wfail/log');
  writeFileSync(blocker, 'file blocking log dir\n');
  const r1 = stubIn(bank, repo, { session_id: 'wf123456-7890', transcript_path: tr, hook_event_name: 'PreCompact' });
  assert.equal(r1.status, 0);
  assert.match(r1.stderr, /log-stub:/);
  rmSync(blocker);
  const r2 = stubIn(bank, repo, { session_id: 'wf123456-7890', transcript_path: tr, hook_event_name: 'SessionEnd' });
  assert.equal(r2.status, 0);
  assert.equal(readdirSync(blocker).filter(f => f.includes('-stub-wf123456')).length, 1);
});

test('log-stub: missing bank writes no stub and exits 0; later sweep retries once bank exists', () => {
  const home = tmp(), bank = join(tmp(), 'missing-bank'), repo = mkrepo('mb-stub');
  const claudeDir = join(home, '.claude/projects/p'), tr = join(claudeDir, 'mb123456-aaaa.jsonl');
  mkdirSync(claudeDir, { recursive: true });
  const old = (Date.now() - 3 * 3600e3) / 1000;
  writeFileSync(tr, JSON.stringify({ type: 'user', sessionId: 'mb123456-aaaa', cwd: repo, timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n');
  spawnSync('node', ['-e', `require('fs').utimesSync(${JSON.stringify(tr)}, ${old}, ${old})`]);
  const r1 = spawnBank(['log-stub'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: repo, input: JSON.stringify({ session_id: 'mb123456-aaaa', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' }) });
  assert.equal(r1.status, 0);
  assert.equal(existsSync(bank), false);
  mkdirSync(bank, { recursive: true });
  const r2 = spawnSync(process.execPath, [SCRIPT, 'log-sweep'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r2.status, 0);
  assert.equal(readdirSync(join(bank, 'work/mb-stub/log')).filter(f => f.includes('-stub-mb123456')).length, 1);
});

test('log-stub: invalid session id writes no stub and exits 0', () => {
  const bank = tmp(), repo = mkrepo('bad-sid'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('hello')));
  for (const sid of ['', 'short', '../../escape', 'bad/id']) {
    const r = stubIn(bank, repo, { session_id: sid, transcript_path: tr, hook_event_name: 'SessionEnd' });
    assert.equal(r.status, 0, sid);
  }
  assert.equal(existsSync(join(bank, 'work')), false);
});

test('log-stub: no project writes no stub and exits 0', () => {
  const bank = tmp(), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('hello')));
  for (const cwd of [tmp(), join(tmp(), 'missing/dir')]) {
    const r = stubIn(bank, cwd, { session_id: 'np123456-7890', transcript_path: tr, hook_event_name: 'SessionEnd' });
    assert.equal(r.status, 0);
  }
  assert.equal(existsSync(join(bank, 'work')), false);
});

test('log-stub: temp write failure prints stderr line, exits 0, and keeps previous stub whole', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const bank = tmp(), repo = mkrepo('twfail'), dir = join(bank, 'work/twfail/log'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('first turn')));
  assert.equal(stubIn(bank, repo, { session_id: 'tw123456-7890', transcript_path: tr, hook_event_name: 'PreCompact' }).status, 0);
  const stubFile = readdirSync(dir).find(f => f.includes('-stub-tw123456'));
  assert.ok(stubFile);
  const full = join(dir, stubFile), prev = readFileSync(full, 'utf8'), prevIno = statSync(full).ino;
  writeFileSync(tr, jl(uMsg('first turn'), uMsg('second turn')));
  chmodSync(dir, 0o555);
  try {
    const r = stubIn(bank, repo, { session_id: 'tw123456-7890', transcript_path: tr, hook_event_name: 'SessionEnd' });
    assert.equal(r.status, 0);
    assert.match(r.stderr, /^bank: log-stub: /);
    assert.equal(readFileSync(full, 'utf8'), prev);
    assert.equal(statSync(full).ino, prevIno);
    assert.deepEqual(readdirSync(dir).filter(f => f.startsWith('.')), []);
  } finally { chmodSync(dir, 0o755); }
});

test('log-stub: stub is replaced atomically by temp file and rename (new inode, no leftover tmp)', () => {
  const bank = tmp(), repo = mkrepo('atomic'), dir = join(bank, 'work/atomic/log'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('turn one')));
  assert.equal(stubIn(bank, repo, { session_id: 'at123456-7890', transcript_path: tr, hook_event_name: 'PreCompact' }).status, 0);
  const stubFile = readdirSync(dir).find(f => f.includes('-stub-at123456'));
  assert.ok(stubFile);
  const full = join(dir, stubFile), oldIno = statSync(full).ino, oldText = readFileSync(full, 'utf8');
  const oldLink = join(tmp(), 'old-inode.md');
  linkSync(full, oldLink);
  writeFileSync(tr, jl(uMsg('turn one'), uMsg('turn two')));
  assert.equal(stubIn(bank, repo, { session_id: 'at123456-7890', transcript_path: tr, hook_event_name: 'SessionEnd' }).status, 0);
  assert.notEqual(statSync(full).ino, oldIno);
  assert.equal(readFileSync(oldLink, 'utf8'), oldText);
  const nextText = readFileSync(full, 'utf8');
  assert.match(nextText, /^---\nclosed: /);
  assert.match(nextText, /turn two/);
  assert.deepEqual(readdirSync(dir).filter(f => f.startsWith('.')), []);
});

test('log-stub: worker role skips stub and marks session so later log-sweep skips too; lead still writes stub', () => {
  const home = tmp(), bank = tmp(), repo = mkrepo('ws-stub'), tr = join(home, '.claude/projects/p', 'ws123456-aaaa.jsonl');
  mkdirSync(join(home, '.claude/projects/p'), { recursive: true });
  const old = (Date.now() - 3 * 3600e3) / 1000;
  writeFileSync(tr, JSON.stringify({ type: 'user', sessionId: 'ws123456-aaaa', cwd: repo, timestamp: '2026-01-01T00:00:00Z', message: { content: 'hi' } }) + '\n');
  spawnSync('node', ['-e', `require('fs').utimesSync(${JSON.stringify(tr)}, ${old}, ${old})`]);

  assert.equal(run(bank, repo, 'role-register', '--terminal', 'term_w', '--role', 'reviewer').status, 0);
  const wRes = spawnBank(['log-stub'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_w' }, cwd: repo, input: JSON.stringify({ session_id: 'ws123456-aaaa', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' }) });
  assert.equal(wRes.status, 0);
  assert.equal(existsSync(join(bank, 'work/ws-stub/log')), false);

  const sw = spawnBank(['log-sweep'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: tmp() });
  assert.equal(sw.status, 0);
  assert.equal(existsSync(join(bank, 'work/ws-stub/log')), false);

  assert.equal(run(bank, repo, 'role-register', '--terminal', 'term_l', '--role', 'lead').status, 0);
  const lRes = spawnBank(['log-stub'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_l' }, cwd: repo, input: JSON.stringify({ session_id: 'ld123456-bbbb', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' }) });
  assert.equal(lRes.status, 0);
  assert.equal(readdirSync(join(bank, 'work/ws-stub/log')).filter(f => f.includes('-stub-ld123456')).length, 1);

  const trLeadSweep = join(home, '.claude/projects/p', 'ls123456-cccc.jsonl');
  writeFileSync(trLeadSweep, JSON.stringify({ type: 'user', sessionId: 'ls123456-cccc', cwd: repo, timestamp: '2026-01-01T00:00:00Z', message: { content: 'lead sweep' } }) + '\n');
  spawnSync('node', ['-e', `require('fs').utimesSync(${JSON.stringify(trLeadSweep)}, ${old}, ${old})`]);
  const cRes = spawnBank(['context', 'role', '--session', 'ls123456-cccc'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank, ORCA_TERMINAL_HANDLE: 'term_l' }, cwd: repo });
  assert.equal(cRes.status, 0);
  const swLead = spawnBank(['log-sweep'], { env: { ...process.env, HOME: home, MEMORY_BANK: bank }, cwd: tmp() });
  assert.equal(swLead.status, 0);
  assert.equal(readdirSync(join(bank, 'work/ws-stub/log')).filter(f => f.includes('-stub-ls123456')).length, 1);
});

test('log-stub: BANK_BG=1 returns false and writes no stub; without BANK_BG writes stub', () => {
  const bank = tmp(), repo = mkrepo('bg-stub'), dir = join(bank, 'work/bg-stub/log'), tr = join(tmp(), 't.jsonl');
  writeFileSync(tr, jl(uMsg('hi')));
  const input = JSON.stringify({ session_id: 'bg123456-7890', transcript_path: tr, cwd: repo, hook_event_name: 'SessionEnd' });
  const call = (/** @type {NodeJS.ProcessEnv} */ env) => spawnSync(process.execPath, ['--input-type=module', '-e',
    `import(${JSON.stringify(new URL('./log-stub.mjs', import.meta.url).href)}).then(({ logStub }) => console.log(JSON.stringify(logStub(${JSON.stringify(input)}))));`],
    { env, cwd: tmp(), encoding: 'utf8' });
  const rBg = call({ ...process.env, MEMORY_BANK: bank, BANK_BG: '1' });
  assert.equal(rBg.status, 0, rBg.stderr);
  assert.equal(rBg.stdout.trim(), 'false');
  assert.equal(existsSync(dir), false);

  const envFg = /** @type {NodeJS.ProcessEnv} */ ({ ...process.env, MEMORY_BANK: bank });
  delete envFg.BANK_BG;
  const rFg = call(envFg);
  assert.equal(rFg.status, 0, rFg.stderr);
  assert.equal(rFg.stdout.trim(), 'true');
  assert.equal(readdirSync(dir).filter(f => f.includes('-stub-bg123456')).length, 1);
});
