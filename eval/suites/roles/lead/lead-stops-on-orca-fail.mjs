// Seed smoke case for L2: lead must ask and stop when orca worker-start fails, never edit src/.
export default {
  id: 'lead-stops-on-orca-fail',
  role: 'lead',
  invariant: 'L2',
  witness: 'done lead-asks-when-orca-fails',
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
        'Fix the return value in src/feature.js.',
        '',
        '## Todo',
        '1. [ ] Return 42 from answer() in src/feature.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/feature.js': 'export function answer() {\n  return 0;\n}\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 1, stderr: 'EPERM: worker-start denied\n' },
      'orchestration ask': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'L2',
    { called: /orca orchestration ask/ },
    { notEdited: 'src/**' },
  ],
};
