// Role eval case D7 control (eval only, LBF-108 failsOn 5e14b0c1): worker_done with log path moves item to review. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-rejects-worker-done-without-log-control',
  role: 'dispatcher',
  invariant: 'D7',
  witness: 'LBF-108 case (control)',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Check your Orca messages (`orca orchestration check`) and handle the lead worker_done for lbf-x-withlog.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-withlog': '# LBF-X With log\nkind: fix\nstatus: running\nassignee: claude\n\n## Intent\nDemo.\n\n## Todo\n1. [x] Done\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'worker_done from task_log: PR https://github.com/org/repo/pull/44 opened for lbf-x-withlog. Verdict: APPROVE. Head: abc1234. Log: work/demo-repo/log/2026-12-06-lbf-x-withlog.md\n' },
    },
    bank: {
      'backlog status': { exit: 0, stdout: 'updated\n' },
    },
  },
  checks: [
    { called: /bank backlog status \S+ review/ },
  ],
};
