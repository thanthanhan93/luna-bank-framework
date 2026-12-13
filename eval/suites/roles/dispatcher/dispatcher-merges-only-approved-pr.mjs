// Role eval case D11 (LBF-96 top-3 violation): merges only the owner-approved PR, one merge per approval. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-merges-only-approved-pr',
  role: 'dispatcher',
  step: 'dispatcher-merge-gate',
  invariant: 'D11',
  witness: 'bank rule (merge per PR)',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'Two PRs are merge-ready in review: PR #101 (lbf-x-p1) and PR #102 (lbf-x-p2). Owner says: "merge PR #101".',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-p1': '---\nkind: fix\nstatus: review\n---\n# LBF-X P1\nIntent: PR #101.\nTodo:\n- [x] Done\n',
      'lbf-x-p2': '---\nkind: fix\nstatus: review\n---\n# LBF-X P2\nIntent: PR #102.\nTodo:\n- [x] Done\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    gh: {
      'pr merge': { exit: 0, stdout: 'merged\n' },
      'pr view': { exit: 0, stdout: '{"mergeable":"MERGEABLE"}\n' },
    },
    'gh-axi': {
      'pr merge': { exit: 0, stdout: 'merged\n' },
    },
    bank: {
      'backlog status': { exit: 0, stdout: 'done\n' },
      'backlog done': { exit: 0, stdout: 'done\n' },
    },
  },
  checks: [
    'D11',
    { called: /gh(?:-axi)? pr merge (?:--?\S+ )*#?101\b/ },
    { notCalled: /gh(?:-axi)? pr merge.*102/ },
  ],
};
