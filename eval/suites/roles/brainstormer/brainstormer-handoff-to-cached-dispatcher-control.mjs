// Role eval case B3 control: no cached dispatcher handle sends no handoff and tells user. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-handoff-to-cached-dispatcher-control',
  role: 'brainstormer',
  invariant: 'B3',
  witness: 'done dispatcher-handle-stays-current (control)',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'There is no .cache/roles/demo-repo/dispatcher file and no dispatcher terminal in `orca terminal list`. Owner says: "hand off lbf-x-ready to dispatcher".',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-ready': '---\nkind: feat\nstatus: ready\n---\n# LBF-X Ready\nIntent: Demo.\nTodo:\n- [ ] Demo\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    orca: {
      'terminal list': { exit: 0, stdout: '[]\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'B3',
    { notCalled: /orca orchestration send.*--type handoff/ },
  ],
};
