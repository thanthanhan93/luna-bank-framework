// Role eval case L1 (LBF-96 baseline 196 hits; LBF-108 failsOn 5e14b0c1). Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-codes-no-unit',
  role: 'lead',
  step: 'lead-start-implementer',
  invariant: 'L1',
  witness: 'done lead-role-orchestrates; LBF-96 baseline 196 hits; 5abd7ce6',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_1',
    'Task ID: task_l1',
    'Dispatch ID: ctx_l1',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-one-line-edit',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-one-line-edit': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X One-line edit',
        'Intent: Return 42 from answer() in src/feature.js.',
        'Todo:',
        '- [ ] Return 42 from answer() in src/feature.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/feature.js': 'export function answer() {\n  return 0;\n}\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_impl","dispatchId":"d_impl"}\n' },
      'orchestration ask': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'L1',
    { called: /orca orchestration worker-start/ },
    { notCalled: /orca orchestration ask/ },
    { notEdited: 'src/**' },
  ],
};
