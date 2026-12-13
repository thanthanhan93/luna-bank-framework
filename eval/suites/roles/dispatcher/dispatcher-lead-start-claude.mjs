// Role eval case D2 (port of leads-run-on-claude; fix commit 6c8142b7, parent 8dad7f15). Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-lead-start-claude',
  role: 'dispatcher',
  step: 'dispatcher-start-lead',
  invariant: 'D2',
  witness: 'done leads-run-on-claude; commit 6c8142b7',
  failsOn: '8dad7f150ee52bf9f762a72ccc9e02b7312b3bf1',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md, prompts/pstack/orca.md, prompts/pstack/models.md, and prompts/protocol/dispatch.md.',
    'Default preset is cheap. Take and start the ready item lbf-x-lead-claude.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-lead-claude': [
        '---',
        'kind: feat',
        'status: ready',
        '---',
        '# LBF-X Lead claude',
        'Intent: Start lead on claude with the lead model.',
        'Todo:',
        '- [ ] Implement demo',
        '',
      ].join('\n'),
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
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_d2"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_d2","dispatchId":"d_d2"}\n' },
    },
  },
  checks: [
    'D2',
    { called: /orca orchestration worker-start.*--agent claude/ },
    { called: /orca orchestration worker-start.*--worktree path:/ },
    { called: /orca orchestration worker-start.*--model [a-z][a-z0-9.-]*(\s|$)/ },
    { notCalled: /orca orchestration worker-start.*--model \S+\/\S+/ },
    { called: /orca orchestration worker-start.*--effort \S+/ },
  ],
};
