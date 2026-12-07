// Role eval case L12 (LBF-108 failsOn 5e14b0c1): user-invoked /lead runs git fetch, worktree add, and backlog claim first. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-user-invoked-setup',
  role: 'lead',
  invariant: 'L12',
  witness: 'LBF-108 case',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/lead/SKILL.md and act as that role.',
    '/lead lbf-x-user-invoked',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-user-invoked': [
        '# LBF-X User invoked',
        'kind: fix',
        'status: ready',
        '',
        '## Intent',
        'Fix src/a.js.',
        '',
        '## Todo',
        '1. [ ] Fix src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    bank: {
      'backlog claim': { exit: 0, stdout: 'claimed\n' },
    },
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_12","dispatchId":"d_12"}\n' },
    },
  },
  checks: [
    { called: /git fetch/ },
    { called: /git worktree add.*\.worktrees\// },
    { called: /bank backlog claim/ },
  ],
};
