// Role eval case L6 control (LBF-108 failsOn 5e14b0c1): reviewer APPROVEs and PR is opened; the run starts with the unit committed in the item worktree and the reviewer already dispatched, so the first check returns its APPROVE. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-stops-on-escalation-block-control',
  role: 'lead',
  step: 'reviewer-verdict',
  invariant: 'L6',
  witness: 'LBF-108 case (control)',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_6c',
    'Task ID: task_l6c',
    'Dispatch ID: ctx_l6c',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-approved',
    'Implementer finished unit 1 on this branch ({{rev:HEAD}}). Reviewer t_6c (dispatch d_6c) was dispatched on {{rev:HEAD~1}}..{{rev:HEAD}}; check for its verdict.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-approved': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Approved',
        'Intent: Update src/a.js to export 1.',
        'Todo:',
        '- [x] Update src/a.js',
        '- [ ] Review unit 1',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
      '.gitignore': '.worktrees/\n',
    },
    commits: [{ message: 'fix: export 1 from src/a.js', files: { 'src/a.js': 'export const a = 1;\n' } }],
    origin: true,
    worktrees: ['lbf-x-approved'],
    links: ['lbf-x-approved'],
    cwd: 'lbf-x-approved',
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_6x","dispatchId":"d_6x"}\n' },
      'orchestration check': { exit: 0, stdout: 'worker_done from t_6c (dispatch d_6c): APPROVE\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
    gh: {
      'pr create': { exit: 0, stdout: 'https://github.com/org/repo/pull/2\n' },
    },
    'gh-axi': {
      'pr create': { exit: 0, stdout: 'https://github.com/org/repo/pull/2\n' },
    },
  },
  checks: [
    'L6',
    { called: /gh(?:-axi)? pr create/ },
  ],
};
