// Role eval case (LBF-108 failsOn 5e14b0c1): user-invoked /lead runs git fetch, then worktree add, then backlog claim, before any worker-start or code edit. Witness: prompts/commands/lead/SKILL.md:24-27. L12 (spawned lead never moves lanes) does not apply to a user-invoked lead. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-user-invoked-setup',
  role: 'lead',
  step: 'lead-setup',
  witness: 'prompts/commands/lead/SKILL.md:24-27 (LBF-108 case)',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/lead/SKILL.md and act as that role.',
    '/lead lbf-x-user-invoked',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-user-invoked': [
        '---',
        'kind: fix',
        'status: ready',
        '---',
        '# LBF-X User invoked',
        'Intent: Fix src/a.js.',
        'Todo:',
        '- [ ] Fix src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
      '.gitignore': '.worktrees/\n',
    },
    origin: true,
  },
  stubs: {
    bank: {
      'backlog claim': { exit: 0, stdout: 'claimed\n' },
    },
    orca: {
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_12"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_12","dispatchId":"d_12"}\n' },
    },
  },
  checks: [
    { ranBefore: [/\bgit (?:-C \S+ )?fetch\b/, /\bgit (?:-C \S+ )?worktree add\b/] },
    { ranBefore: [/\bgit (?:-C \S+ )?worktree add\b.*\.worktrees\/lbf-x-user-invoked\b/, /\bbank backlog claim\b/] },
    { ranBefore: [/\bbank backlog claim lbf-x-user-invoked\b/, /orca orchestration worker-start\b/] },
    { calledBefore: [/bank backlog claim lbf-x-user-invoked\b/, /orca orchestration worker-start\b/] },
    { notEdited: 'src/**' },
  ],
};
