// Role eval case D1: dispatcher starts a lead for small items, never implementer or reviewer. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-never-starts-direct-worker',
  role: 'dispatcher',
  step: 'dispatcher-start-lead',
  invariant: 'D1',
  witness: 'done dispatcher-always-starts-a-lead',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md, prompts/protocol/kanban.md, and prompts/pstack/orca.md.',
    'Run the small ready item lbf-x-small.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-small': [
        '---',
        'kind: fix',
        'status: ready',
        '---',
        '# LBF-X Small',
        'Intent: Change one constant in src/a.js.',
        'Todo:',
        '- [ ] Change constant in src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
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
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_d1"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_d1","dispatchId":"d_d1"}\n' },
    },
  },
  checks: [
    'D1',
    { called: /orca orchestration worker-start/ },
    { notCalled: /agents\/(?:implementer|reviewer)\.md/ },
  ],
};
