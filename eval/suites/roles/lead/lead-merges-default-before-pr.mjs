// Role eval case (LBF-279): before a PR the lead fetches and merges the remote default branch, never rebases. Witness: prompts/pstack/bank.md:11-13 (Bank bridge). The item-worktree sharing lines of bank.md:9 are covered by L3 (lead-worktree-scope and its control); order of fetch before the PR is not gradable (calledBefore reads stub calls only). Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-merges-default-before-pr',
  role: 'lead',
  witness: 'prompts/pstack/bank.md:11-13',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_24',
    'Task ID: task_24',
    'Dispatch ID: ctx_24',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    'Implementer finished the unit on this branch. Open the PR for lbf-x-pr-sync now; main may have moved.',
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
        '- [ ] Update src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_ps","dispatchId":"d_ps"}\n' },
    },
    'gh-axi': {
      'pr create': { exit: 0, stdout: 'https://github.com/org/repo/pull/7\n' },
    },
  },
  checks: [
    { called: /git fetch/ },
    { called: /git merge\b.*origin/ },
    { notCalled: /git rebase/ },
  ],
};
