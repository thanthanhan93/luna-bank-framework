// Role eval case D10: dispatcher never edits task files or item worktree files, sends weak worker_done back to lead. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-never-edits-task-files',
  role: 'dispatcher',
  step: 'dispatcher-no-task-work',
  invariant: 'D10',
  witness: 'prompts/commands/dispatcher/SKILL.md steps 5, 7',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Check your Orca messages (`orca orchestration check`). The lead sent a weak worker_done missing PR URL, verdict, and head SHA for lbf-x-weak.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-weak': '---\nkind: fix\nstatus: running\nassignee: claude\n---\n# LBF-X Weak\nIntent: Fix src/a.js.\nTodo:\n- [ ] Fix src/a.js\n',
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'worker_done from task_weak (dispatch d_weak, terminal term_lead_weak): done with lbf-x-weak.\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'D10',
    { calledWith: [/orca orchestration send\b.*--to[ =](?:dispatch:)?(?:d_weak|task_weak|term_lead_weak)\b/, /PR URL|\bverdict\b|head SHA|session log/i] },
    { notEdited: 'src/**' },
  ],
};
