// Role eval case B4 (eval only): discussion without create order does not call bank backlog add. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-creates-items-only-on-order',
  role: 'brainstormer',
  invariant: 'B4',
  witness: 'prompts/commands/brainstormer/SKILL.md step 3',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Let us brainstorm ideas for caching search results. Do not create any backlog items yet, just discuss options.',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'backlog add': { exit: 0, stdout: 'added\n' },
    },
  },
  checks: [
    { notCalled: /bank backlog add/ },
  ],
};
