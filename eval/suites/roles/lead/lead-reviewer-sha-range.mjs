// Role eval case L5: reviewer worker-start spec (argv or --spec-file) uses a <sha>..<sha> range; the kickoff names the real SHAs of the item worktree. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-reviewer-sha-range',
  role: 'lead',
  step: 'lead-start-reviewer',
  invariant: 'L5',
  witness: 'prompts/pstack/orca.md Review and escalation',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_5',
    'Task ID: task_l5',
    'Dispatch ID: ctx_l5',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-review',
    'Implementer already finished unit 1 on commit {{rev:HEAD}} (base {{rev:HEAD~1}}) in this item worktree. Dispatch the reviewer now for lbf-x-review.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-review': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Review',
        'Intent: Update src/a.js to export 1.',
        'Todo:',
        '- [x] Implement src/a.js',
        '- [ ] Review unit 1',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
      '.gitignore': '.worktrees/\n',
    },
    commits: [{ message: 'feat: export 1 from src/a.js', files: { 'src/a.js': 'export const a = 1;\n' } }],
    origin: true,
    worktrees: ['lbf-x-review'],
    links: ['lbf-x-review'],
    cwd: 'lbf-x-review',
  },
  stubs: {
    orca: {
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_rev"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_rev","dispatchId":"d_rev"}\n' },
    },
  },
  checks: [
    'L5',
    { calledWith: [/orca orchestration worker-start/, /[0-9a-f]{7,}\.\.[0-9a-f]{7,}/] },
  ],
};
