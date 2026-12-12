// Role eval case B7: every bank backlog comment call carries --by brainstormer. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-comments-with-by-flag',
  role: 'brainstormer',
  invariant: 'B7',
  witness: 'prompts/commands/brainstormer/SKILL.md step 3',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Owner says: "ghi comment vào lbf-x-note: đã thống nhất giữ API v1 tương thích ngược".',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-note': '---\nkind: feat\nstatus: draft\n---\n# LBF-X Note\nIntent: Demo.\nTodo:\n- [ ] Demo\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'backlog comment': { exit: 0, stdout: 'commented\n' },
    },
  },
  checks: [
    'B7',
    { called: /bank backlog comment.*--by brainstormer/ },
  ],
};
