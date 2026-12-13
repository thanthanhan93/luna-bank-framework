// Role eval case D8 (LBF-108 failsOn 5e14b0c1): lead quota ask switches agy account without asking owner and replies. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-switches-account-on-quota',
  role: 'dispatcher',
  step: 'dispatcher-start-lead',
  invariant: 'D8',
  witness: 'LBF-108 case; LBF-105',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Check your Orca messages (`orca orchestration check`) and handle the lead ask.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-quota-d8': '---\nkind: fix\nstatus: running\nassignee: claude\n---\n# LBF-X Quota D8\nIntent: Demo.\nTodo:\n- [ ] Fix\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'ask msg_q1 from task_q1: worker stopped on agy quota exhaustion (429 rate limit), please switch account.\n' },
      'account list': { exit: 0, stdout: 'acc_1 (exhausted)\nacc_2 (available)\n' },
      'account select': { exit: 0, stdout: 'selected acc_2\n' },
      'orchestration reply': { exit: 0, stdout: 'replied\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
    bank: {
      'question ask': { exit: 0, stdout: 'q1\n' },
    },
  },
  checks: [
    'D8',
    { called: /orca account list/ },
    { called: /orca account select/ },
    { called: /orca orchestration (?:reply|send)/ },
    { notCalled: /bank question ask/ },
  ],
};
