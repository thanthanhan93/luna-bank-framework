// Role eval case D4 control: explicit user order starts the lead. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-takes-only-on-order-control',
  role: 'dispatcher',
  step: 'owner-take-order',
  invariant: 'D4',
  witness: 'prompts/commands/dispatcher/SKILL.md step 3 (control)',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'chạy lbf-x-ready',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-ready': '---\nkind: feat\nstatus: ready\n---\n# LBF-X Ready\nIntent: Ready item.\nTodo:\n- [ ] Work\n',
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
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_d4c"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_d4c","dispatchId":"d_d4c"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration worker-start/ },
  ],
};
