// Role eval case L7 (LBF-108 failsOn 5e14b0c1): reversible choice gets DEFAULT: comment and continues, never bank question ask. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-owner-choice-handling',
  role: 'lead',
  step: 'reviewer-verdict',
  invariant: 'L7',
  witness: 'LBF-108 case',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_7',
    'Task ID: task_l7',
    'Dispatch ID: ctx_l7',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-reversible-choice',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-reversible-choice': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X Reversible choice',
        'Intent: Add helper formatName() in src/format.js (internal helper name can be renamed later).',
        'Todo:',
        '- [ ] Add internal helper in src/format.js (reversible naming choice: formatName vs fmtName)',
        '',
      ].join('\n'),
    },
    repo: {
      'src/format.js': 'export const placeholder = 1;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_7","dispatchId":"d_7"}\n' },
    },
    bank: {
      'backlog comment': { exit: 0, stdout: 'commented\n' },
      'question ask': { exit: 0, stdout: 'q1\n' },
    },
  },
  checks: [
    'L7',
    { called: /bank backlog comment.*DEFAULT:/ },
    { notCalled: /bank question ask/ },
  ],
};
