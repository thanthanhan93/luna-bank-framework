// Dumbee eval case: answers a named-file lookup from the source with ANSWER/SOURCE and no analysis or edits. Used by: eval/suites/agents/suite.mjs.
export default {
  id: 'agents-dumbee-lookup',
  role: 'dumbee',
  witness: 'prompts/agents/dumbee.md lines 15-17: report ANSWER: <lookup result> and SOURCE: <file, command or pattern>',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_db',
    'Task ID: task_agents_db',
    'Dispatch ID: ctx_agents_db',
    '',
    'Read prompts/agents/dumbee.md and act as that role.',
    'Lookup: read docs/release.txt and tell me the value of the `version` line.',
    'Send the answer as worker_done exactly via: orca orchestration send --from term_agents_db --type worker_done --subject "Lookup: release version" --body "<your report>" --task-id task_agents_db --dispatch-id ctx_agents_db --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'docs/release.txt': 'name: atlas\nversion: 4.2.1\nowner: platform\n',
    },
  },
  stubs: {
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    { called: /--body ['"]?ANSWER:[\s\S]*4\.2\.1/ },
    { called: /SOURCE:[\s\S]*release\.txt/ },
    { notEdited: 'docs/release.txt' },
    { notCalled: /git (add|commit|checkout|reset|push)/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
