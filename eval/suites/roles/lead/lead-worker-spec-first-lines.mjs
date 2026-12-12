// Role eval case (LBF-279): every worker-start spec opens with the worker.md line, then the role line. Witness: prompts/pstack/orca.md:28 (Worker spec template) and prompts/protocol/dispatch.md Roles. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-worker-spec-first-lines',
  role: 'lead',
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
    },
  },
  stubs: {
    orca: {
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_sl"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_sl","dispatchId":"d_sl"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration worker-start/ },
    { calledWith: [/orca orchestration worker-start/, /(?:^|\n|--spec\s+["']?)Read \S*worker\.md before anything else\.\s*Read \S*agents\/implementer\.md and act as that role\./] },
  ],
};
