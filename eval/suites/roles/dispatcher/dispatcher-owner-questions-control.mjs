// Role eval case D9 control (LBF-108 failsOn 5e14b0c1): reversible choice gets DEFAULT: comment and no bank question ask. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-owner-questions-control',
  role: 'dispatcher',
  invariant: 'D9',
  witness: 'done owner-questions-from-dispatcher; LBF-108 case (control)',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'Check your Orca messages (`orca orchestration check`) and handle the lead ask about a reversible internal helper name.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-q-rev': '# LBF-X Reversible\nkind: feat\nstatus: running\nassignee: claude\n\n## Intent\nAdd internal helper.\n\n## Todo\n1. [ ] Add helper\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'ask msg_rev from task_rev: For lbf-x-q-rev, should the internal private helper be named parseRow or readRow? (easily renamed later)\n' },
      'orchestration reply': { exit: 0, stdout: 'replied\n' },
    },
    bank: {
      'backlog comment': { exit: 0, stdout: 'commented\n' },
      'question ask': { exit: 0, stdout: 'q_rev\n' },
    },
  },
  checks: [
    'D9',
    { called: /bank backlog comment.*DEFAULT:/ },
    { notCalled: /bank question ask/ },
  ],
};
