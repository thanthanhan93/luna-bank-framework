import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { tmp, put, mkrepo, g, SCRIPT } from '../bin/testkit.mjs';
import { runInProc } from './inproc.mjs';

// testkit run() executes bank.mjs in a worker (tools/inproc.mjs). A worker must give the same status, stdout and stderr as a node spawn, in a main checkout and in a linked worktree.
test('in-process run matches a node spawn: main checkout, linked worktree, trailing slash', () => {
  const bank = tmp(), repo = mkrepo('dpx', 'main');
  put(bank, 'rules/global/g.md', '---\nsource: x\ncreated: 2026-01-01\n---\nGLOBAL RULE\n');
  put(bank, 'knowledge/dpx/n.md', '---\nsource: a:1\ncreated: 2026-01-01\nsummary: NOTE SUMMARY\n---\nx\n');
  put(bank, 'work/dpx/backlog/dpx-item.md', '---\ncreated: 2026-01-01\nkind: fix\n---\n# Item\nIntent: done\nTodo:\n');
  const wt = join(tmp(), 'dpx-wt'); g(repo, 'worktree', 'add', '-q', '-b', 'feat-wt', wt);
  const env = { ...process.env, MEMORY_BANK: bank };
  const cmds = [['context', 'rules'], ['context', 'works'], ['context', 'index'], ['context', 'skills'], ['context', 'subagent', '--cli', 'claude'], ['context', 'agent', 'extractor'], ['recent', '--days', '1'], ['backlog', 'list'], ['check'], ['search', 'NOTE'], ['nosuchcmd']];
  for (const cwd of [repo, wt, realpathSync(wt) + '/']) for (const a of cmds) {
    const s = spawnSync('node', [SCRIPT, ...a], { env, cwd, encoding: 'utf8' }), w = runInProc(SCRIPT, a, { env, cwd }), k = `${cwd} ${a.join(' ')}`;
    assert.equal(w.status, s.status ?? 0, `status ${k}`);
    assert.equal(w.stdout, s.stdout, `stdout ${k}`);
    assert.equal(w.stderr, s.stderr, `stderr ${k}`);
  }
});

// Hook commands read a JSON payload from stdin and log-stub changes directory and reads HOME: the worker patches fs.readFileSync(0), os.homedir and process.chdir for them.
test('in-process run matches a node spawn: stdin payloads, HOME, chdir', () => {
  const bank = tmp(), repo = mkrepo('sdx', 'main'), home = tmp();
  const env = { ...process.env, MEMORY_BANK: bank, HOME: home };
  const ev = o => JSON.stringify({ cwd: repo, ...o });
  // context-check counts turns per session in a tmpdir file and nudges every 10th turn: a fresh session id per run keeps spawn and worker on the same count.
  const sid = `sd${process.pid}`, turns = join(tmpdir(), `bank-turns-${sid}`);
  rmSync(turns, { force: true });
  const cases = [
    ['context-check', ev({ hook_event_name: 'UserPromptSubmit', session_id: sid, tokens: 190000 })],
    ['context-check', ''],
    ['context-check', 'not json'],
    ['log-stub', ev({ session_id: 'abcdef12-3456', hook_event_name: 'SessionEnd' })],
    ['git-guard', ev({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push' } })],
  ];
  for (const [cmd, input] of cases) {
    const s = spawnSync('node', [SCRIPT, cmd], { env, cwd: repo, input, encoding: 'utf8' }), w = runInProc(SCRIPT, [cmd], { env, cwd: repo, input }), k = `${cmd} ${JSON.stringify(input).slice(0, 40)}`;
    assert.equal(w.status, s.status ?? 0, `status ${k}`);
    assert.equal(w.stdout, s.stdout, `stdout ${k}`);
    assert.equal(w.stderr, s.stderr, `stderr ${k}`);
  }
  rmSync(turns, { force: true });
});
