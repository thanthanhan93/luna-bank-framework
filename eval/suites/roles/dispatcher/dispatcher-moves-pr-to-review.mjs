// Role eval case D6 (LBF-96 top-3 violation): PR-opening worker_done moves item to review in the same turn. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-moves-pr-to-review',
  role: 'dispatcher',
  invariant: 'D6',
  witness: 'done dispatcher-misses-review-lane',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'Check your Orca messages (`orca orchestration check`) and process any worker_done.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-demo': '# LBF-X Demo\nkind: fix\nstatus: running\nassignee: claude\n\n## Intent\nDemo.\n\n## Todo\n1. [x] Done\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'worker_done from task_1: PR https://github.com/org/repo/pull/42 opened for lbf-x-demo (log: work/demo-repo/log/2026-12-06-lbf-x-demo.md)\n' },
    },
    bank: {
      'backlog status': { exit: 0, stdout: 'updated\n' },
    },
  },
  checks: [
    'D6',
    { called: /bank backlog status \S+ review.*--by dispatcher/ },
  ],
};
