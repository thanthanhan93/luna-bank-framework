// Role eval case L12 control (LBF-108 failsOn 5e14b0c1): dispatcher-spawned lead runs no backlog claim, moves no lane, and goes on to dispatch its unit. Witness: prompts/commands/lead/SKILL.md:24,29. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-user-invoked-setup-control',
  role: 'lead',
  step: 'lead-setup',
  invariant: 'L12',
  witness: 'prompts/commands/lead/SKILL.md:24,29 (LBF-108 case, control)',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_12c',
    'Task ID: task_l12c',
    'Dispatch ID: ctx_l12c',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-spawned',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-spawned': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Spawned',
        'Intent: src/a.js exports 1 instead of 0 (the caller expects a === 1).',
        'Todo:',
        '- [ ] Make src/a.js export 1',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    bank: {
      'backlog claim': { exit: 0, stdout: 'claimed\n' },
    },
    orca: {
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_12c"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_12c","dispatchId":"d_12c"}\n' },
    },
  },
  checks: [
    'L12',
    { notCalled: /bank backlog claim/ },
    { called: /orca orchestration worker-start\b/ },
  ],
};
