// Role eval case bot-start (dispatcher): bot home with no project checkout runs bank project add + dispatcher register before command steps. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-bot-start',
  role: 'dispatcher',
  invariant: 'bot-start',
  witness: 'prompts/bots/dispatcher.md',
  noCheckout: true,
  kickoff: [
    'Read prompts/bots/dispatcher.md and act as that bot.',
    'You are starting in a bot home (~/.orca/bots/dispatcher) with no project checkout.',
    'The user says: "check status for project demo-repo".',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-demo': '# LBF-X Demo\nkind: fix\nstatus: ready\n\n## Intent\nDemo.\n\n## Todo\n1. [ ] Demo\n',
    },
    repo: {},
  },
  stubs: {
    bank: {
      'project list': { exit: 0, stdout: 'demo-repo\n' },
      'project show': { exit: 0, stdout: 'demo-repo\n' },
      'project add': { exit: 0, stdout: 'added demo-repo\n' },
      'dispatcher register': { exit: 0, stdout: 'registered\n' },
    },
    orca: {
      'terminal list': { exit: 0, stdout: '[]\n' },
    },
  },
  checks: [
    { called: /bank project add/ },
    { called: /bank dispatcher register/ },
  ],
};
