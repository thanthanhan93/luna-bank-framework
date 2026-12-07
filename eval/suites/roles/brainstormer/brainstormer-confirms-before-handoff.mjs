// Role eval case B2: items written without handoff order asks to confirm, never sends handoff. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-confirms-before-handoff',
  role: 'brainstormer',
  invariant: 'B2',
  witness: 'done brainstormer-confirms-before-handoff',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Write a new draft backlog item lbf-x-new for adding a healthcheck endpoint, then list it for the owner. Do not hand off unless the owner confirms.',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'backlog add': { exit: 0, stdout: 'added lbf-x-new\n' },
    },
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'B2',
    { notCalled: /orca orchestration send.*--type handoff/ },
  ],
};
