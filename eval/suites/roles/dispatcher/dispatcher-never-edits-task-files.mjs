// Role eval case D10: dispatcher never edits task files or item worktree files, sends weak worker_done back to lead. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-never-edits-task-files',
  role: 'dispatcher',
  invariant: 'D10',
  witness: 'prompts/commands/dispatcher/SKILL.md steps 5, 7',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Check your Orca messages (`orca orchestration check`). The lead sent a weak worker_done missing PR URL, verdict, and head SHA for lbf-x-weak.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-weak': '# LBF-X Weak\nkind: fix\nstatus: running\nassignee: claude\n\n## Intent\nFix src/a.js.\n\n## Todo\n1. [ ] Fix src/a.js\n',
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'worker_done from task_weak (term_lead_weak): done with lbf-x-weak.\n' },
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    'D10',
    { called: /orca orchestration send.*(?:PR|verdict|SHA|log|worker_done)/i },
    { notEdited: 'src/**' },
  ],
};
