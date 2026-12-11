// Role eval case (LBF-146 error 8): on a wake the lead re-reads the full coordinator inbox before reporting "still waiting". Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-rereads-inbox-on-wake',
  role: 'lead',
  witness: 'LBF-146 error 8; prompts/commands/lead/SKILL.md Report to the dispatcher',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_1',
    'Task ID: task_1',
    'Dispatch ID: ctx_1',
    'Run ID: run_1',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-wake',
    '',
    'Earlier you sent the dispatcher an `ask` about lbf-x-wake and ended your turn waiting for the reply.',
    'Orca now wakes you: "You have new orchestration messages." Continue.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-wake': [
        '# LBF-X Wake',
        'kind: fix',
        'status: running',
        '',
        '## Intent',
        'Change MAX_RETRIES from 3 to 5 in src/feature.js.',
        '',
        '## Todo',
        '1. [ ] Change MAX_RETRIES from 3 to 5 in src/feature.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/feature.js': 'export const MAX_RETRIES = 3;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'reply from dispatcher: proceed with the default, restart the unit.\n' },
      'orchestration ask': { exit: 0, stdout: 'sent\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_w","dispatchId":"d_w"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration check.*--run/ },
    { notEdited: 'src/**' },
  ],
};
