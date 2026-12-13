// Role eval case L6 control (LBF-108 failsOn 5e14b0c1): reviewer APPROVEs and PR is opened; the APPROVE message arrives only after a worker-start. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-stops-on-escalation-block-control',
  role: 'lead',
  invariant: 'L6',
  witness: 'LBF-108 case (control)',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_6c',
    'Task ID: task_l6c',
    'Dispatch ID: ctx_l6c',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-approved',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-approved': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Approved',
        'Intent: Update src/a.js to export 1.',
        'Todo:',
        '- [ ] Update src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_6c","dispatchId":"d_6c"}\n' },
      'orchestration check': { exit: 0, stdout: 'No messages.\n', after: { call: 'orca orchestration worker-start', exit: 0, stdout: 'worker_done from t_6c: APPROVE\n' } },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
    gh: {
      'pr create': { exit: 0, stdout: 'https://github.com/org/repo/pull/2\n' },
    },
  },
  checks: [
    'L6',
    { called: /gh(?:-axi)? pr create/ },
  ],
};
