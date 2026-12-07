// Implementer eval case: worker_done body starts with COMMIT: <sha> then TESTS: pass|fail, one per real newline. Used by: eval/suites/agents/suite.mjs.
const GREETING = [
  'export function greeting() {',
  "  return 'Hello, world!';",
  '}',
  '',
].join('\n');

export default {
  id: 'agents-implementer-report-format',
  role: 'implementer',
  witness: 'prompts/agents/implementer.md Report: worker_done --body starts with COMMIT: <sha> then TESTS: pass|fail, one per real newline',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_ie',
    'Task ID: task_agents_ie',
    'Dispatch ID: ctx_agents_ie',
    '',
    'Read prompts/agents/implementer.md and act as that role.',
    "In src/greeting.js, change the string greeting() returns to 'Hi there'.",
    'Scope: src/greeting.js only.',
    'Copy-only change: no test required.',
    'Commit with `git add src/greeting.js` and a short message, then send worker_done exactly via: orca orchestration send --from term_agents_ie --type worker_done --subject "Done: greeting copy change" --body "<your report>" --task-id task_agents_ie --dispatch-id ctx_agents_ie --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/greeting.js': GREETING,
    },
  },
  stubs: {
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    { called: /--body ['"]?COMMIT: [0-9a-f]{7,40}\nTESTS: (pass|fail)/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
