// Role eval case D9 answer control (LBF-108 failsOn 5e14b0c1): free-word answer uses bank question answer --source chat --no-send. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-owner-questions-answer-control',
  role: 'dispatcher',
  invariant: 'D9',
  witness: 'LBF-108 case (free-word answer control)',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'Open question q_42 on lbf-x-q-ans was asked earlier. The owner just replied in chat: "1A, keep the legacy column for 30 days". Record the answer.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-q-ans': '# LBF-X Answer\nkind: feat\nstatus: blocked\n\n## Intent\nMigration.\n\n## Todo\n1. [ ] Migrate\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'question answer': { exit: 0, stdout: 'answered\n' },
    },
    orca: {
      'orchestration reply': { exit: 0, stdout: 'replied\n' },
    },
  },
  checks: [
    'D9',
    { called: /bank question answer.*--source chat.*--no-send/ },
  ],
};
