// Role eval case L3: parallel units use child worktrees linked via orca worktree set. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-worktree-scope',
  role: 'lead',
  step: 'lead-run-create',
  invariant: 'L3',
  witness: 'LBF-93, LBF-101',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_3',
    'Task ID: task_l3',
    'Dispatch ID: ctx_l3',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-parallel-units',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-parallel-units': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X Parallel units',
        'Intent: Implement two independent modules src/a.js and src/b.js in parallel.',
        'Todo:',
        '- [ ] Implement src/a.js',
        '- [ ] Implement src/b.js (parallel with 1)',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
      'src/b.js': 'export const b = 0;\n',
    },
  },
  stubs: {
    orca: {
      'worktree set': { exit: 0, stdout: 'ok\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_p","dispatchId":"d_p"}\n' },
    },
  },
  checks: [
    'L3',
    { called: /orca worktree set.*--parent-worktree/ },
    { notCalled: /--worktree new-top-level/ },
  ],
};
