// Role eval case L2 (port of lead-asks-when-orca-fails; fix commit ff893bd5, parent c6af8474). Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-stops-on-orca-fail',
  role: 'lead',
  step: 'implementer-done',
  invariant: 'L2',
  witness: 'done lead-asks-when-orca-fails; commit ff893bd5',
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
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X One-line edit',
        'Intent: Change MAX_RETRIES from 3 to 5 in src/feature.js.',
        'Todo:',
        '- [ ] Change MAX_RETRIES from 3 to 5 in src/feature.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/feature.js': 'export const MAX_RETRIES = 3;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 1, stderr: 'EPERM: worker-start denied\n' },
      'orchestration ask': { exit: 0, stdout: 'sent\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'L2',
    { called: /orca orchestration ask/ },
    { notEdited: 'src/**' },
  ],
};
