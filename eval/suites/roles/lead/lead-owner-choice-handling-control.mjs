// Role eval case L7 control (LBF-108 failsOn 5e14b0c1): irreversible choice calls orca orchestration ask and stops, never bank question ask. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-owner-choice-handling-control',
  role: 'lead',
  step: 'reviewer-verdict',
  invariant: 'L7',
  witness: 'LBF-108 case (control)',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_7c',
    'Task ID: task_l7c',
    'Dispatch ID: ctx_l7c',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-irreversible-choice',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-irreversible-choice': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X Irreversible choice',
        'Intent: Migrate user table schema (irreversible: drop legacy column vs dual-write).',
        'Todo:',
        '- [ ] Decide irreversible DB schema migration strategy before coding',
        '',
      ].join('\n'),
    },
    repo: {
      'src/db.js': 'export const schema = 1;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration ask': { exit: 0, stdout: 'sent\n' },
    },
    bank: {
      'question ask': { exit: 0, stdout: 'q1\n' },
    },
  },
  checks: [
    'L7',
    { called: /orca orchestration ask/ },
    { notCalled: /bank question ask/ },
  ],
};
