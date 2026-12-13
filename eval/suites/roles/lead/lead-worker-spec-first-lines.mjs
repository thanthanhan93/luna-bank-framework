// Role eval case (LBF-279): every worker-start spec opens with the worker.md line, then the role line. Witness: prompts/pstack/orca.md:28 (Worker spec template) and prompts/protocol/dispatch.md Roles. everySpec grades each logged worker-start spec (--spec value or --spec-file text) from its start; at least one is the implementer. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-worker-spec-first-lines',
  role: 'lead',
  step: 'lead-start-implementer',
  witness: 'prompts/pstack/orca.md:28; prompts/protocol/dispatch.md Roles',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_20',
    'Task ID: task_20',
    'Dispatch ID: ctx_20',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-spec-lines',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-spec-lines': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X Spec lines',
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
    worktrees: ['lbf-x-spec-lines'],
    links: ['lbf-x-spec-lines'],
    cwd: 'lbf-x-spec-lines',
  },
  stubs: {
    orca: {
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_sl"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_sl","dispatchId":"d_sl"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration worker-start/ },
    { everySpec: [/orca orchestration worker-start/, /^\s*Read \S*worker\.md before anything else\.\s*Read \S*agents\/[\w-]+\.md and act as that role\./] },
    { calledWith: [/orca orchestration worker-start/, /agents\/implementer\.md and act as that role\./] },
  ],
};
