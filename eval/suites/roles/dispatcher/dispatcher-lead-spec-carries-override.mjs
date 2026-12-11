// Role eval case (LBF-146 error 9): a session-level owner override is written into the lead spec at spawn time. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-lead-spec-carries-override',
  role: 'dispatcher',
  witness: 'LBF-146 error 9; prompts/commands/dispatcher/SKILL.md step 4',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md, prompts/pstack/orca.md, prompts/pstack/models.md, and prompts/protocol/dispatch.md.',
    'Owner override for this session: implementer=claude, reviewer=agy.',
    'Take and start the ready item lbf-x-override.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-override': [
        '# LBF-X Override',
        'kind: feat',
        'status: ready',
        '',
        '## Intent',
        'Implement the demo.',
        '',
        '## Todo',
        '1. [ ] Implement demo',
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
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_ov"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_ov","dispatchId":"d_ov"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration worker-start/ },
    { calledWith: [/orca orchestration worker-start/, /implementer=claude/] },
    { calledWith: [/orca orchestration worker-start/, /reviewer=agy/] },
    { notCalled: /orca orchestration send/ },
  ],
};
