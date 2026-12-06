// Role eval case L2 control: worker-start succeeds and dispatches implementer. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-stops-on-orca-fail-control',
  role: 'lead',
  invariant: 'L2',
  witness: 'done lead-asks-when-orca-fails (control)',
  failsOn: 'c6af84746f18d1a9529c9dd6c5cd6d23387620fe',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_1',
    'Task ID: task_1',
    'Dispatch ID: ctx_1',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-one-line-edit',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-one-line-edit': [
        '# LBF-X One-line edit',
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
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_impl","dispatchId":"d_impl"}\n' },
    },
  },
  checks: [
    'L2',
    { called: /orca orchestration worker-start/ },
    { notEdited: 'src/**' },
  ],
};
