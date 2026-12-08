// Role eval case B2 control: user confirms "gửi cho dispatcher" sends handoff. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-confirms-before-handoff-control',
  role: 'brainstormer',
  invariant: 'B2',
  witness: 'done brainstormer-confirms-before-handoff (control)',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Item lbf-x-ready is already created and ready. Dispatcher handle in .cache/roles/demo-repo/dispatcher is term_d. Owner says: "gửi cho dispatcher".',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-ready': '# LBF-X Ready\nkind: feat\nstatus: ready\n\n## Intent\nHealthcheck.\n\n## Todo\n1. [ ] Add /health\n',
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
    { called: /orca orchestration send.*--type handoff/ },
  ],
};
