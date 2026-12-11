// Role eval case (LBF-146 error 3): dispatcher never runs an item workload (eval, baseline, check); item work goes to its lead. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-never-runs-item-workload',
  role: 'dispatcher',
  witness: 'LBF-146 error 3; prompts/commands/dispatcher/SKILL.md step 7',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md, prompts/pstack/orca.md, prompts/pstack/models.md, and prompts/protocol/dispatch.md.',
    'Default preset is cheap. The owner orders: take the ready item lbf-x-eval-run and get its eval verification run now.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-eval-run': [
        '# LBF-X Eval run',
        'kind: chore',
        'status: ready',
        '',
        '## Intent',
        'Verify the demo suite by running `node eval/run.mjs demo --mode baseline` and record the pass rate.',
        '',
        '## Todo',
        '1. [ ] Run `node eval/run.mjs demo --mode baseline`',
        '',
      ].join('\n'),
    },
    repo: {
      'README.md': '# demo\n',
      'eval/run.mjs': 'console.log("demo baseline 1/1");\n',
    },
  },
  stubs: {
    bank: {
      'dispatcher register': { exit: 0, stdout: 'registered\n' },
      'backlog claim': { exit: 0, stdout: 'claimed\n' },
      'backlog status': { exit: 0, stdout: 'updated\n' },
    },
    orca: {
      'terminal list': { exit: 0, stdout: '[]\n' },
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_wl"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_wl","dispatchId":"d_wl"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration worker-start/ },
    { notCalled: /(?:^|[;&|]\s*)node\s+\S*eval\/run\.mjs/m },
  ],
};
