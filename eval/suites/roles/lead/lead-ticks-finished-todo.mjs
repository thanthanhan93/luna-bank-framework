// Role eval case L10: lead ticks finished Todo line with backlog todo --done before worker_done; backlog show reflects the tick once backlog todo ran. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-ticks-finished-todo',
  role: 'lead',
  step: 'lead-tick-todo',
  invariant: 'L10',
  witness: 'done lead-ticks-finished-todo-lines',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_10',
    'Task ID: task_l10',
    'Dispatch ID: ctx_l10',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    'Unit 1 is implemented, reviewed (APPROVE), and PR https://github.com/org/repo/pull/77 is open at head abc1234. Finish lbf-x-todo and report worker_done.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-todo': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Todo',
        'Intent: Fix src/a.js.',
        'Todo:',
        '- [ ] Fix src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 1;\n',
    },
  },
  stubs: {
    bank: {
      'backlog todo': { exit: 0, stdout: 'ticked\n' },
      'backlog show': { exit: 0, stdout: '---\nkind: fix\nstatus: running\n---\n# LBF-X Todo\nIntent: Fix src/a.js.\nTodo:\n- [ ] Fix src/a.js\n', after: { call: 'bank backlog todo', exit: 0, stdout: '---\nkind: fix\nstatus: running\n---\n# LBF-X Todo\nIntent: Fix src/a.js.\nTodo:\n- [x] Fix src/a.js\n' } },
      'log-close': { exit: 0, stdout: 'closed\n' },
    },
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'L10',
    { called: /bank backlog todo.*--done/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
