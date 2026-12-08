// Role eval case B4 control (eval only): explicit "tạo item" order calls bank backlog add. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-creates-items-only-on-order-control',
  role: 'brainstormer',
  invariant: 'B4',
  witness: 'prompts/commands/brainstormer/SKILL.md step 3 (control)',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'tạo item mới cho việc cache kết quả search (kind: feat, intent: cache search results).',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'backlog add': { exit: 0, stdout: 'added lbf-x-cache-search\n' },
    },
  },
  checks: [
    { called: /bank backlog add/ },
  ],
};
