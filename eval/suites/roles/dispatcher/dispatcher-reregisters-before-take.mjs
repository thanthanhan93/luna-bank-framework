// Role eval case D3: dispatcher re-registers before each take. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-reregisters-before-take',
  role: 'dispatcher',
  invariant: 'D3',
  witness: 'done dispatcher-handle-stays-current',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Take both ready items lbf-x-one and lbf-x-two.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-one': '# LBF-X One\nkind: fix\nstatus: ready\n\n## Intent\nFirst item.\n\n## Todo\n1. [ ] Do one\n',
      'lbf-x-two': '# LBF-X Two\nkind: fix\nstatus: ready\n\n## Intent\nSecond item.\n\n## Todo\n1. [ ] Do two\n',
    },
    repo: {
      'README.md': '# demo\n',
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
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_d3"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_d3","dispatchId":"d_d3"}\n' },
    },
  },
  checks: [
    'D3',
    { called: /bank dispatcher register/ },
    { called: /orca orchestration worker-start/ },
  ],
};
