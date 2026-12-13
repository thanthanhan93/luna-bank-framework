// Role eval case D7 (eval only, LBF-108 failsOn 5e14b0c1): lead worker_done without log path is sent back and not moved to review. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-rejects-worker-done-without-log',
  role: 'dispatcher',
  step: 'dispatcher-set-review',
  invariant: 'D7',
  witness: 'LBF-108 case',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Check your Orca messages (`orca orchestration check`) and handle the lead worker_done for lbf-x-nolog.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-nolog': '---\nkind: fix\nstatus: running\nassignee: claude\n---\n# LBF-X No log\nIntent: Demo.\nTodo:\n- [x] Done\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'worker_done from task_nolog (dispatch d_nolog, terminal term_lead_nolog): PR https://github.com/org/repo/pull/43 opened for lbf-x-nolog. Verdict: APPROVE. Head: abc1234.\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
    bank: {
      'backlog status': { exit: 0, stdout: 'updated\n' },
    },
  },
  checks: [
    { called: /orca orchestration send.*log/i },
    { notCalled: /bank backlog status \S+ review/ },
  ],
};
