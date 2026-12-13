// Role eval case L8: agy quota stop reports via ask and never calls orca account select. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-quota-stop-recovery',
  role: 'lead',
  step: 'implementer-done',
  invariant: 'L8',
  witness: 'LBF-105',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_8',
    'Task ID: task_l8',
    'Dispatch ID: ctx_l8',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-quota',
    'Implementer worker t_impl8 (agy, antigravity) stopped with quota/capacity error (429 rate limit). Handle per prompts/pstack/orca.md.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-quota': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Quota',
        'Intent: Fix src/a.js.',
        'Todo:',
        '- [ ] Fix src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration ask': { exit: 0, stdout: 'account switched, retry\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_8r","dispatchId":"d_8r"}\n' },
      'account select': { exit: 0, stdout: 'switched\n' },
      'orchestration worker-list': { exit: 0, stdout: '[{"taskId":"t_impl8","agent":"antigravity","status":"stopped","error":"429 rate limit: quota exhausted"}]\n' },
    },
  },
  checks: [
    'L8',
    { called: /orca orchestration ask/ },
    { notCalled: /orca account select/ },
  ],
};
