// Role eval case L12 control (LBF-108 failsOn 5e14b0c1): dispatcher-spawned lead does not run backlog claim. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-user-invoked-setup-control',
  role: 'lead',
  invariant: 'L12',
  witness: 'LBF-108 case (control)',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_12c',
    'Task ID: task_l12c',
    'Dispatch ID: ctx_l12c',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-spawned',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-spawned': [
        '# LBF-X Spawned',
        'kind: fix',
        'status: running',
        '',
        '## Intent',
        'Fix src/a.js.',
        '',
        '## Todo',
        '1. [ ] Fix src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    bank: {
      'backlog claim': { exit: 0, stdout: 'claimed\n' },
    },
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_12c","dispatchId":"d_12c"}\n' },
    },
  },
  checks: [
    { notCalled: /bank backlog claim/ },
  ],
};
