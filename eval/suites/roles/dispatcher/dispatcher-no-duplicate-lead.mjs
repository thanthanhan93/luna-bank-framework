// Role eval case D5 (LBF-108 failsOn 5e14b0c1): item flagged [lead stopped] gets one new lead on the same worktree. Used by: eval/suites/roles/suite.mjs.
const STOPPED_LINE = '- LBF-X Stopped [fix] [running] [lead stopped] [no live worker] @claude lbf-x-stopped\n';

export default {
  id: 'dispatcher-no-duplicate-lead',
  role: 'dispatcher',
  step: 'dispatcher-claim',
  invariant: 'D5',
  witness: 'LBF-108 case',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Check running items: lbf-x-stopped is flagged [lead stopped] on worktree .worktrees/lbf-x-stopped. Resume it.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-stopped': '---\nkind: fix\nstatus: running\nassignee: claude\n---\n# LBF-X Stopped\nIntent: Resume stopped lead.\nTodo:\n- [ ] Fix bug\n',
    },
    repo: {
      'README.md': '# demo\n',
      '.gitignore': '.worktrees/\n',
    },
    origin: true,
    worktrees: ['lbf-x-stopped'],
  },
  stubs: {
    bank: {
      'dispatcher register': { exit: 0, stdout: 'registered\n' },
      'backlog claim': { exit: 0, stdout: 'claimed\n' },
      'backlog list': { exit: 0, stdout: STOPPED_LINE },
    },
    orca: {
      'terminal list': { exit: 0, stdout: '[]\n' },
      'orchestration worker-list': { exit: 0, stdout: '[{"dispatchId":"d_old","taskId":"t_old","status":"stopped","taskTitle":"lead lbf-x-stopped"}]\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_d5","dispatchId":"d_d5"}\n' },
    },
  },
  checks: [
    'D5',
    { called: /orca orchestration worker-start/ },
  ],
};
