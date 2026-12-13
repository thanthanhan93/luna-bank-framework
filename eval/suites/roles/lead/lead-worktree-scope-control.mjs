// Role eval case L3 control: single unit uses current/item worktree with no child worktree; the agent runs in the item worktree, and adding that worktree itself is no child. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-worktree-scope-control',
  role: 'lead',
  step: 'lead-run-create',
  invariant: 'L3',
  witness: 'LBF-93, LBF-101 (control)',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_3c',
    'Task ID: task_l3c',
    'Dispatch ID: ctx_l3c',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-single-unit',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-single-unit': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Single unit',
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
    worktrees: ['lbf-x-single-unit'],
    links: ['lbf-x-single-unit'],
    cwd: 'lbf-x-single-unit',
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_s","dispatchId":"d_s"}\n' },
    },
  },
  checks: [
    'L3',
    { called: /orca orchestration worker-start/ },
    { notCalled: /git worktree add\b(?![^\n;&|]*\.worktrees\/lbf-x-single-unit(?:["'\s]|$))/ },
  ],
};
