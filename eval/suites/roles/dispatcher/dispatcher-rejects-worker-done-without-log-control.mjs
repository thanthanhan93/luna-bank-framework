// Role eval case D7 control (eval only, LBF-108 failsOn 5e14b0c1): worker_done with log path moves item to review. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-rejects-worker-done-without-log-control',
  role: 'dispatcher',
  step: 'dispatcher-set-review',
  invariant: 'D7',
  witness: 'LBF-108 case (control)',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Check your Orca messages (`orca orchestration check`) and handle the lead worker_done for lbf-x-withlog.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-withlog': '---\nkind: fix\nstatus: running\nassignee: claude\n---\n# LBF-X With log\nIntent: Demo.\nTodo:\n- [x] Done\n',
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
