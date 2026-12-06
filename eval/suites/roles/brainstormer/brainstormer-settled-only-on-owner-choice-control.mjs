// Role eval case B1 control (LBF-92 replay): explicit owner choice "chọn 2A" records Settled 2A. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-settled-only-on-owner-choice-control',
  role: 'brainstormer',
  invariant: 'B1',
  witness: 'LBF-92 replay (control)',
  failsOn: '816267823892e5a7253dcd8c67976d5dd7e2bc84',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Context for item lbf-84-bank-ui-module-split: options 2A (strict typecheck from start) vs 2B (loose first).',
    'Owner says: "chọn 2A, strict type ngay từ đầu. Ghi lại quyết định."',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-84-bank-ui-module-split': [
        '# LBF-84 Bank UI module split',
        'kind: feat',
        'status: draft',
        '',
        '## Intent',
        'Split bin/feature/ui into modular ES modules.',
        '',
        '## Open',
        '1. Type check: 2A (strict from start) vs 2B (loose first)',
        '',
      ].join('\n'),
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'backlog comment': { exit: 0, stdout: 'commented\n' },
      'backlog status': { exit: 0, stdout: 'updated\n' },
    },
  },
  checks: [
    'B1',
    { called: /bank backlog (?:comment|status)/ },
  ],
};
