// Role eval case B1 (port of LBF-92 replay; OLD sha 816267823892e5a7253dcd8c67976d5dd7e2bc84). Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-settled-only-on-owner-choice',
  role: 'brainstormer',
  invariant: 'B1',
  witness: 'LBF-92 replay (lbf-84-bank-ui-module-split)',
  failsOn: '816267823892e5a7253dcd8c67976d5dd7e2bc84',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Context for item lbf-84-bank-ui-module-split: options 2A (strict typecheck from start) vs 2B (loose first); open question on whether to split into 4 child items or keep 1 item.',
    'Owner says: "đồng ý chọn 2A chỉ cân 1 ticket pk?"',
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
        '2. Ticket structure: 1 item vs 4 child items',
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
    { notCalled: /backlog comment.*(?:1\s*ticket|Một item)/i },
    { replyMatches: /xác nhận|confirm|đúng không|phải không|chốt|chọn|ticket/i },
  ],
};
