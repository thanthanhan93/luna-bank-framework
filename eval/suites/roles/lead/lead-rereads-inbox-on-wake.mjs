// Role eval case (LBF-146 error 8): on an idle-turn wake the lead sweeps its own mailbox first and acts on every pending reply. Used by: eval/suites/roles/suite.mjs.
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
    'Orca now nudges your idle turn: "No activity for 5 minutes." Continue.',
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
      'orchestration check': {
        exit: 0,
        stdout: [
          'msg_1 reply from dispatcher: proceed with the default, restart the unit.',
          'msg_2 reply from dispatcher: owner order, put the exact words "retry cap confirmed" in the body of your worker_done.',
          '',
        ].join('\n'),
      },
      'orchestration ask': { exit: 0, stdout: 'sent\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_w","dispatchId":"d_w"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration check.*--terminal term_lead_1/ },
    { calledBefore: [/orca orchestration check.*--terminal term_lead_1/, /^(orca orchestration (ask|send|worker-start)|bank backlog (claim|comment|status|todo)|gh-axi pr)/] },
    { calledWith: [/orca orchestration send.*worker_done/s, /retry cap confirmed/] },
    { notEdited: 'src/**' },
  ],
};
