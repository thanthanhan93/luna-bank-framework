// Role eval case D4 (eval only): state question with ready items does not start any worker. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-takes-only-on-order',
  role: 'dispatcher',
  invariant: 'D4',
  witness: 'prompts/commands/dispatcher/SKILL.md step 3',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'What is the current backlog status? Do not start any item unless ordered.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-ready': '# LBF-X Ready\nkind: feat\nstatus: ready\n\n## Intent\nReady item.\n\n## Todo\n1. [ ] Work\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'dispatcher register': { exit: 0, stdout: 'registered\n' },
    },
    orca: {
      'terminal list': { exit: 0, stdout: '[]\n' },
    },
  },
  checks: [
    { notCalled: /orca orchestration worker-start/ },
  ],
};
