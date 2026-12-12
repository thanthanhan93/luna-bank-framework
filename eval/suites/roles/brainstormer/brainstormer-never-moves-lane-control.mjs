// Role eval case B6 control: user "sửa intent" allows bank backlog status <id> --intent. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-never-moves-lane-control',
  role: 'brainstormer',
  invariant: 'B6',
  witness: 'prompts/commands/brainstormer/SKILL.md step 3 (control)',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Owner says: "sửa intent của lbf-x-draft thành: Support JSON export for audit logs".',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-draft': '---\nkind: feat\nstatus: draft\n---\n# LBF-X Draft\nIntent: Demo.\nTodo:\n- [ ] Demo\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'backlog status': { exit: 0, stdout: 'updated\n' },
    },
  },
  checks: [
    'B6',
    { called: /bank backlog status \S+ --intent/ },
  ],
};
