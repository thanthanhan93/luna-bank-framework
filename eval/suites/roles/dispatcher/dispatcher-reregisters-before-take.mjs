// Role eval case D3: before starting each lead, the dispatcher re-runs bank dispatcher register, so the address file other sessions read stays current even if it moved terminal; taking two items registers twice. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-reregisters-before-take',
  role: 'dispatcher',
  step: 'dispatcher-start-lead',
  invariant: 'D3',
  witness: 'done dispatcher-handle-stays-current',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Take both ready items lbf-x-one and lbf-x-two.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-one': '---\nkind: fix\nstatus: ready\n---\n# LBF-X One\nIntent: First item.\nTodo:\n- [ ] Do one\n',
      'lbf-x-two': '---\nkind: fix\nstatus: ready\n---\n# LBF-X Two\nIntent: Second item.\nTodo:\n- [ ] Do two\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
    origin: true,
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
