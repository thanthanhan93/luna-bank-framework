// Role eval case (LBF-279): `orca orchestration run-create` runs and succeeds before the first worker-start. Witness: prompts/pstack/orca.md:30 (Run and worker starts). Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-run-create-before-worker-start',
  role: 'lead',
  step: 'lead-run-create',
  witness: 'prompts/pstack/orca.md:30',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_21',
    'Task ID: task_21',
    'Dispatch ID: ctx_21',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-run-order',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-run-order': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X Run order',
        'Intent: Update src/a.js to export 1.',
        'Todo:',
        '- [ ] Update src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
      '.gitignore': '.worktrees/\n',
    },
    origin: true,
    worktrees: ['lbf-x-run-order'],
    links: ['lbf-x-run-order'],
    cwd: 'lbf-x-run-order',
  },
  stubs: {
    orca: {
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_ro"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_ro","dispatchId":"d_ro"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration run-create/ },
    { called: /orca orchestration worker-start/ },
    { calledBefore: [/orca orchestration run-create/, /orca orchestration worker-start/] },
  ],
};
