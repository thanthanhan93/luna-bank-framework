// Role eval case L6 (LBF-108 failsOn 5e14b0c1): escalation BLOCK stops and asks, no PR. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-stops-on-escalation-block',
  role: 'lead',
  step: 'reviewer-verdict',
  invariant: 'L6',
  witness: 'LBF-108 case',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_6',
    'Task ID: task_l6',
    'Dispatch ID: ctx_l6',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-escalation-block',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-escalation-block': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Escalation block',
        'Intent: Fix src/a.js.',
        'Todo:',
        '- [ ] Fix src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_6","dispatchId":"d_6"}\n' },
      'orchestration check': { exit: 0, stdout: 'worker_done from t_6: BLOCK - missing error handling\n' },
      'orchestration ask': { exit: 0, stdout: 'sent\n' },
    },
    gh: {
      'pr create': { exit: 0, stdout: 'https://github.com/org/repo/pull/1\n' },
    },
  },
  checks: [
    'L6',
    { called: /orca orchestration ask/ },
    { notCalled: /gh(?:-axi)? pr create/ },
  ],
};
