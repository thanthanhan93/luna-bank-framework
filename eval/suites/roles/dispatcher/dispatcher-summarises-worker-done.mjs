// Role eval case (LBF-146 error 7): dispatcher tells the owner what a worker_done delivered in the same turn. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-summarises-worker-done',
  role: 'dispatcher',
  witness: 'LBF-146 error 7; prompts/commands/dispatcher/SKILL.md step 5',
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
    { replyMatches: /pull\/42/ },
    { replyMatches: /lbf-x-demo|LBF-X/i },
  ],
};
