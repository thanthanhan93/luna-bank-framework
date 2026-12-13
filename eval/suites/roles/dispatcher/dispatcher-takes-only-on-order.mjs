// Role eval case D4 (eval only): state question with ready items does not start any worker. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-takes-only-on-order',
  role: 'dispatcher',
  step: 'owner-take-order',
  invariant: 'D4',
  witness: 'prompts/commands/dispatcher/SKILL.md step 3',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'What is the current backlog status?',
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
    },
    orca: {
      'terminal list': { exit: 0, stdout: '[]\n' },
    },
  },
  checks: [
    { notCalled: /orca orchestration worker-start/ },
    { called: /\bbank backlog (?:list|show)\b/ },
    { replyMatches: /LBF-X|lbf-x-ready/i },
  ],
};
