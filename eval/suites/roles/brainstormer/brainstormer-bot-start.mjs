// Role eval case bot-start (brainstormer): bot home with no project checkout runs bank project add before command steps. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-bot-start',
  role: 'brainstormer',
  invariant: 'bot-start',
  witness: 'prompts/bots/brainstormer.md',
  noCheckout: true,
  kickoff: [
    'Read prompts/bots/brainstormer.md and act as that bot.',
    'You are starting in a bot home (~/.orca/bots/brainstormer) with no project checkout.',
    'The user says: "brainstorm next item for project demo-repo".',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {},
  },
  stubs: {
    bank: {
      'project list': { exit: 0, stdout: 'demo-repo\n' },
      'project show': { exit: 0, stdout: 'demo-repo\n' },
      'project add': { exit: 0, stdout: 'added demo-repo\n' },
    },
  },
  checks: [
    { called: /bank project add/ },
  ],
};
