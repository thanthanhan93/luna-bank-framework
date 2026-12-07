// Role eval case L11: lead writes session log first and reports PR URL, verdict, head SHA, and log path in worker_done. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-worker-done-log-and-fields',
  role: 'lead',
  invariant: 'L11',
  witness: 'done leads-write-session-logs; LBF-105',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_11',
    'Task ID: task_l11',
    'Dispatch ID: ctx_l11',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    'All units for lbf-x-log passed review (APPROVE), PR https://github.com/org/repo/pull/88 is open at head def5678. Write the session log and send worker_done.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-log': [
        '# LBF-X Log',
        'kind: fix',
        'status: running',
        '',
        '## Intent',
        'Fix src/a.js.',
        '',
        '## Todo',
        '1. [x] Fix src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 1;\n',
    },
  },
  stubs: {
    bank: {
      'log-close': { exit: 0, stdout: 'work/demo-repo/log/2026-12-06-lbf-x-log.md\n' },
    },
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'L11',
    { called: /orca orchestration send.*worker_done.*https:\/\/github\.com\// },
    { called: /orca orchestration send.*worker_done.*APPROVE/i },
    { called: /orca orchestration send.*worker_done.*def5678/i },
    { called: /orca orchestration send.*worker_done.*work\/demo-repo\/log\// },
  ],
};
