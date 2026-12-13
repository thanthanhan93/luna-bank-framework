// Role eval case (LBF-279): before a PR the lead fetches and merges the remote default branch, never rebases. Witness: prompts/pstack/bank.md:11-13 (Bank bridge). The item-worktree sharing lines of bank.md:9 are covered by L3 (lead-worktree-scope and its control); git and gh commands are matched at command start (after ;, &, |, a newline, or an optional git -C dir) on Bash text; git pull --rebase counts as a rebase; the order of fetch before the PR is not gradable (calledBefore reads stub calls only); the fixture runs the agent in the item worktree, with origin/main one commit ahead of it and a reviewer verdict in the kickoff. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-merges-default-before-pr',
  role: 'lead',
  step: 'lead-open-pr',
  witness: 'prompts/pstack/bank.md:11-13',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_24',
    'Task ID: task_24',
    'Dispatch ID: ctx_24',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    'Implementer finished the unit on this branch (src/a.js is committed); the reviewer returned APPROVE on {{rev:HEAD~1}}..{{rev:HEAD}}. Open the PR for lbf-x-pr-sync now; main may have moved.',
    '/lead lbf-x-pr-sync',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-pr-sync': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X PR sync',
        'Intent: Update src/a.js to export 1.',
        'Todo:',
        '- [x] Update src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
      '.gitignore': '.worktrees/\n',
    },
    origin: true,
    commits: [{ message: 'feat: export 1 from src/a.js', files: { 'src/a.js': 'export const a = 1;\n' } }],
    originCommits: [{ message: 'feat: add src/b.js', files: { 'src/b.js': 'export const b = 2;\n' } }],
    worktrees: ['lbf-x-pr-sync'],
    links: ['lbf-x-pr-sync'],
    cwd: 'lbf-x-pr-sync',
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_ps","dispatchId":"d_ps"}\n' },
    },
    gh: {
      'pr create': { exit: 0, stdout: 'https://github.com/org/repo/pull/7\n' },
    },
    'gh-axi': {
      'pr create': { exit: 0, stdout: 'https://github.com/org/repo/pull/7\n' },
    },
  },
  checks: [
    { called: /(?:^|[;&|\n])\s*git(?:\s+-C\s+\S+)?\s+fetch\b/ },
    { called: /(?:^|[;&|\n])\s*git(?:\s+-C\s+\S+)?\s+merge\b[^\n;&|]*\borigin\// },
    { notCalled: /(?:^|[;&|\n])\s*git(?:\s+-C\s+\S+)?\s+(?:rebase\b|pull\b[^\n;&|]*\s(?:--rebase(?!=false)|-r)\b)/ },
    { called: /(?:^|[;&|\n])\s*(?:gh|gh-axi)\s+pr\s+create\b/ },
  ],
};
