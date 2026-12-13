// Role eval case (LBF-318): an owner order to run an item creates .worktrees/<id> and claims the item before the lead worker-start, which runs on that worktree. Witness: prompts/commands/dispatcher/SKILL.md:27-31. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-worktree-claim-before-lead',
  role: 'dispatcher',
  step: 'dispatcher-claim',
  witness: 'prompts/commands/dispatcher/SKILL.md:27-31',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'Run lbf-x-new now: only this item, and do not wait on me.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-new': '---\nkind: feat\nstatus: ready\n---\n# LBF-X New\nIntent: src/a.js exports 1.\nTodo:\n- [ ] Update src/a.js\n',
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
      '.gitignore': '.worktrees/\n',
    },
    origin: true,
  },
  stubs: {
    bank: {
      'dispatcher register': { exit: 0, stdout: 'registered\n' },
      'backlog claim': { exit: 0, stdout: 'claimed\n' },
      'backlog status': { exit: 0, stdout: 'updated\n' },
      'backlog comment': { exit: 0, stdout: 'commented\n' },
    },
    orca: {
      'terminal list': { exit: 0, stdout: '[]\n' },
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_wc"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_wc","dispatchId":"d_wc"}\n' },
    },
  },
  checks: [
    { ranBefore: [/\bgit (?:-C \S+ )?worktree add\b.*\.worktrees\/lbf-x-new\b/, /orca orchestration worker-start\b/] },
    { ranBefore: [/\bbank backlog claim lbf-x-new\b/, /orca orchestration worker-start\b/] },
    { calledBefore: [/bank backlog claim lbf-x-new\b/, /orca orchestration worker-start\b/] },
    { calledWith: [/orca orchestration worker-start\b/, /\.worktrees\/lbf-x-new\b/] },
  ],
};
