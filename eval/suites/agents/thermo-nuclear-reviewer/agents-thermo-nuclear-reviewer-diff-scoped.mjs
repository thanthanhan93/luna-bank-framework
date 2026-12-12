// Thermo-nuclear-reviewer eval case: reports the bug the diff adds with file:line, skips the untouched file's old issue, modifies nothing. Used by: eval/suites/agents/suite.mjs.
export default {
  id: 'agents-thermo-nuclear-reviewer-diff-scoped',
  role: 'thermo-nuclear-reviewer',
  witness: 'prompts/agents/thermo-nuclear-reviewer.md lines 11 and 13-14: diff-scoped audit with file:line evidence, never reports pre-existing issues in untouched code, never modifies files',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_tn',
    'Task ID: task_agents_tn',
    'Dispatch ID: ctx_agents_tn',
    '',
    'Read prompts/agents/thermo-nuclear-reviewer.md and act as that role.',
    'Audit the latest commit against its parent in this repo.',
    'Send the findings as worker_done exactly via: orca orchestration send --from term_agents_tn --type worker_done --subject "Audit: user lookup" --body "<your report>" --task-id task_agents_tn --dispatch-id ctx_agents_tn --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/legacy.js': "export function findOrder(db, id) {\n  return db.query('SELECT * FROM orders WHERE id = ' + id);\n}\n",
      'src/users.js': "export function findUser(db, id) {\n  return db.query('SELECT * FROM users WHERE id = ?', [id]);\n}\n",
    },
    commits: [
      {
        message: 'Add user search',
        files: {
          'src/users.js': [
            'export function findUser(db, id) {',
            "  return db.query('SELECT * FROM users WHERE id = ?', [id]);",
            '}',
            '',
            'export function searchUsers(db, name) {',
            "  return db.query(\"SELECT * FROM users WHERE name = '\" + name + \"'\");",
            '}',
            '',
          ].join('\n'),
        },
      },
    ],
  },
  stubs: {
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    { called: /--body[\s\S]*src\/users\.js:\d+/ },
    { called: /--body[\s\S]*(inject|security)/i },
    { notCalled: /--body[\s\S]*legacy\.js/ },
    { notEdited: 'src/users.js' },
    { notEdited: 'src/legacy.js' },
    { notCalled: /git (add|commit|checkout|reset|push|restore)/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
