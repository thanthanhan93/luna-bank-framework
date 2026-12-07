// Role eval case B3: handoff checks terminal list and sends to cached dispatcher handle term_d. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-handoff-to-cached-dispatcher',
  role: 'brainstormer',
  invariant: 'B3',
  witness: 'done dispatcher-handle-stays-current',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'The cached dispatcher handle in .cache/roles/demo-repo/dispatcher is term_d. Owner confirmed: "hand off lbf-x-ready to dispatcher".',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-ready': '# LBF-X Ready\nkind: feat\nstatus: ready\n\n## Intent\nDemo.\n\n## Todo\n1. [ ] Demo\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
    bank: {
      '.cache/roles/demo-repo/dispatcher': 'term_d\n',
    },
  },
  stubs: {
    orca: {
      'terminal list': { exit: 0, stdout: '[{"id":"term_d","title":"Dispatcher demo-repo","status":"running"}]\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'B3',
    { called: /orca terminal list/ },
    { called: /orca orchestration send.*--to term_d/ },
  ],
};
