import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnBank } from './testkit.mjs';

test('bank --help lists top-level command groups and summaries', () => {
  const r = spawnBank(['--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /usage: bank <command> \[args\]/);
  assert.match(r.stdout, /agent:/);
  assert.match(r.stdout, /admin:/);
  assert.match(r.stdout, /hooks \(internal, read hook JSON on stdin\):/);
});

test('audited non-backlog commands expose required args, valid values, and prerequisites in --help', () => {
  const cases = [
    ['search', [/--fts-only\|--sem-only/, /N >= 1/, /requires non-operator terms/]],
    ['recent', [/N >= 1, default 2/, /mutually exclusive with --file/, /requires git repo/]],
    ['handoff', [/no whitespace in <log-path>/, /list \[--project <p>\]/]],
    ['ledger', [/--since <YYYY-MM-DD\|Nd\|ISO>/, /requires git repo or --project/, /\[--actor <h>\] \[--role <r>\]/, /--action required/]],
    ['log-close', [/missing or omitted file exits 0/]],
    ['check', [/\(no args\)/, /requires bank/]],
    ['project', [/requires ORCA_AGENT_SESSION_ID/, /name from list/]],
    ['question', [/\[--session <id>\] \[--project <p>\]/, />=2 --opt and --rec required/, /rejects items with ## Skipped until unskip/, /\[--by <author>\]/, /X skips; --by defaults to user/, /unskip <id\|key> \[--session <id>\]/]],
    ['dispatcher', [/requires git repo or --project/, /--address or ORCA_TERMINAL_HANDLE or bot cwd/]],
    ['sync', [/--msg requires <file> path/]],
    ['skills-sync', [/\[--hook\]/, /SessionStart reloadSkills JSON/]],
    ['curate', [/apply --run <id>.*requires ready state/, /commit --run <id>.*requires ready or reviewed state/]],
    ['context', [/agent <extractor\|writer\|drafter>/]],
    ['guard', [/run <prompt-submit\|before-tool\|after-tool\|pre-compact\|subagent-start> --cli <claude\|opencode>/, /\[--guard <g>\].*\[--detail <d>\].*\[--sid <id>\] \[--cwd <dir>\]/]],
  ];

  for (const [cmd, patterns] of cases) {
    const r = spawnBank([cmd, '--help']);
    assert.equal(r.status, 0, `${cmd} --help failed: ${r.stderr}`);
    for (const pattern of patterns) {
      assert.match(r.stdout, pattern, `${cmd} --help missing ${pattern}`);
    }
  }
});
