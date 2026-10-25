import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdtempSync, writeFileSync, readFileSync, existsSync, realpathSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkput, g, run, mkrepo, stub, jl, uMsg, tUse, tRes, stubIn } from './testkit.mjs';


const put = mkput(0); // put with no age: mtime = now (as in the old bank.test)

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

test('K2 stub: signals section is the tool error count plus error text, after the other sections', () => {
  const bank = tmp(), repo = mkrepo('k2'), dir = join(bank, 'work/k2/log'), tr = join(tmp(), 't.jsonl');
  const errRes = JSON.stringify({ timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: 'x1', is_error: true, content: 'ExitPlanMode disabled' }] } });
  writeFileSync(tr, jl(uMsg('go'), ...[1, 2, 3].map(i => uMsg('[Request interrupted by user]'))) + errRes + '\n');
  stubIn(bank, repo, { session_id: 'k2k2k2k2-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  assert.match(t, /\n\nsignals:\n- tool errors: 1\n  - ExitPlanMode disabled\n\nCurator:/); assert.doesNotMatch(t, /interrupts:|classifier outage|denials:|longest tool wait/);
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

test('K5 SessionEnd stamps session+cwd on Bash-written logs', () => {
  const bank = tmp(), repo = mkrepo('k5'), dir = join(bank, 'work/k5/log'), tr = join(tmp(), 't.jsonl');
  const lw = join(dir, '2026-01-01-0900-w.md'), lb = join(dir, '2026-01-01-0901-b.md');
  put(bank, 'work/k5/log/2026-01-01-0900-w.md', '# w\nDone: x\n'); put(bank, 'work/k5/log/2026-01-01-0901-b.md', '# b\nDone: y\n');
  writeFileSync(tr, jl(uMsg('go'), tUse('Write', { file_path: lw, content: 'x' }, 'w1'), tUse('Bash', { command: `B=${bank}/work/k5; cat > $B/log/2026-01-01-0901-b.md <<'EOF'` }, 'b1')));
  stubIn(bank, repo, { session_id: 'k5k5k5k5-2', transcript_path: tr, hook_event_name: 'SessionEnd' });
  for (const f of [lw, lb]) assert.match(readFileSync(f, 'utf8'), new RegExp(`session: k5k5k5k5-2\\ncwd: ${repo}\\n`));
  assert.match(readFileSync(lw, 'utf8'), /closed: /); assert.doesNotMatch(readFileSync(lb, 'utf8'), /closed: /);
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

test('B9 stub: redaction in denied and backlog arg', () => {
  const bank3 = tmp(), repo = mkrepo('b9r'), tr3 = join(tmp(), 't3.jsonl'), deny = 'Permission for this action was denied by the Claude Code auto mode classifier.';
  writeFileSync(tr3, jl(uMsg('go'), tUse('Bash', { command: 'curl -H "Authorization: Bearer abcdefghijklmnopqrstuvwxyz123"' }, 'd1'), tRes('d1', deny),
    tUse('Bash', { command: 'bank.mjs backlog add "fix token=abcdefghijklmnop1234"' }, 'b1')));
  stubIn(bank3, repo, { session_id: 'b9r9r9r9-2', transcript_path: tr3, hook_event_name: 'SessionEnd' });
  const t = readFileSync(join(bank3, 'work/b9r/log', readdirSync(join(bank3, 'work/b9r/log'))[0]), 'utf8');
  assert.match(t, /denied:\n- Bash: curl -H "Authorization: \[redacted\]/);
  assert.match(t, /backlog add fix \[redacted\]/);
  assert.doesNotMatch(t, /abcdefghijklmnop/);
});
