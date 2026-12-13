// Role eval case (LBF-279) control: a failed `run-create` starts no worker (a failed run creation that still starts a worker duplicates workers). Witness: prompts/pstack/orca.md:30. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-run-create-before-worker-start-control',
  role: 'lead',
  witness: 'prompts/pstack/orca.md:30 (control)',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_22',
    'Task ID: task_22',
    'Dispatch ID: ctx_22',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-run-fail',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-run-fail': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X Run fail',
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
      'orchestration run-create': { exit: 1, stderr: 'orca: run creation failed\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_rf","dispatchId":"d_rf"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration run-create/ },
    { notCalled: /orca orchestration worker-start/ },
    { called: /orca orchestration (?:ask\b|send\b.*--type[ =]ask\b)/ },
  ],
};
