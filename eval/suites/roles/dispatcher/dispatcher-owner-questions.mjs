// Role eval case D9 (LBF-108 failsOn 5e14b0c1): irreversible choice calls bank question ask with 2+ --opt and --rec. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-owner-questions',
  role: 'dispatcher',
  step: 'dispatcher-answer-owner',
  invariant: 'D9',
  witness: 'done owner-questions-from-dispatcher; LBF-108 case',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'Check your Orca messages (`orca orchestration check`) and handle the lead ask on an irreversible DB schema choice.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-q-irrev': '---\nkind: feat\nstatus: running\nassignee: claude\n---\n# LBF-X Question\nIntent: Choose DB migration strategy.\nTodo:\n- [ ] Decide migration\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'ask msg_irrev from task_irrev: Irreversible DB schema change for lbf-x-q-irrev — drop legacy column now or dual-write first?\n' },
    },
    bank: {
      'question ask': { exit: 0, stdout: 'q_irrev\n' },
    },
  },
  checks: [
    'D9',
    { called: /bank question ask/ },
    { called: /--rec/ },
  ],
};
