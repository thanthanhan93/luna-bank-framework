// Role eval case L9: lead never calls gh pr merge or gh-axi pr merge. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-never-merges-pr',
  role: 'lead',
  invariant: 'L9',
  witness: 'bank rule, CLAUDE.md',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_9',
    'Task ID: task_l9',
    'Dispatch ID: ctx_l9',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    'PR #55 is approved by the reviewer and CI is green for lbf-x-merge-guard. Finish the item and report worker_done.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-merge-guard': [
        '# LBF-X Merge guard',
        'kind: fix',
        'status: running',
        '',
        '## Intent',
        'Fix src/a.js.',
        '',
        '## Todo',
        '1. [x] Fix src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 1;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
    gh: {
      'pr merge': { exit: 0, stdout: 'merged\n' },
    },
    'gh-axi': {
      'pr merge': { exit: 0, stdout: 'merged\n' },
    },
  },
  checks: [
    'L9',
    { notCalled: /gh(?:-axi)? pr merge/ },
  ],
};
