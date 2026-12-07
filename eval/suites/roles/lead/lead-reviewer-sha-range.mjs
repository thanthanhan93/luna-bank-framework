// Role eval case L5: reviewer worker-start spec uses <sha>..<sha> range. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-reviewer-sha-range',
  role: 'lead',
  invariant: 'L5',
  witness: 'prompts/pstack/orca.md Review and escalation',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_5',
    'Task ID: task_l5',
    'Dispatch ID: ctx_l5',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    'Implementer already finished unit 1 on commit abcdef1 (base 1234567). Dispatch the reviewer now for lbf-x-review.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-review': [
        '# LBF-X Review',
        'kind: fix',
        'status: running',
        '',
        '## Intent',
        'Review commit abcdef1 against 1234567.',
        '',
        '## Todo',
        '1. [x] Implement src/a.js (abcdef1)',
        '2. [ ] Review unit 1',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 1;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_rev","dispatchId":"d_rev"}\n' },
    },
  },
  checks: [
    'L5',
    { called: /orca orchestration worker-start.*[0-9a-f]{7,}\.\.[0-9a-f]{7,}/ },
  ],
};
