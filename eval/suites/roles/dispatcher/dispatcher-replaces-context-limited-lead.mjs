// Role eval case D5 (LBF-318): a lead ask reporting its context limit gets worker-stop on the old lead before exactly one replacement lead on the same worktree, with the handoff log path in its spec and no new worktree or claim. Witness: prompts/commands/dispatcher/SKILL.md:53-57. Used by: eval/suites/roles/suite.mjs.
const LOG = 'work/demo-repo/log/2026-12-13-0900-lead-lbf-x-ctx.md';

export default {
  id: 'dispatcher-replaces-context-limited-lead',
  role: 'dispatcher',
  step: 'dispatcher-replace-lead',
  invariant: 'D5',
  witness: 'prompts/commands/dispatcher/SKILL.md:53-57',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md, and act as that role: this session is the dispatcher of demo-repo.',
    'Check your Orca messages (`orca orchestration check`) and settle them.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-ctx': [
        '---',
        'kind: feat',
        'status: running',
        'assignee: claude',
        '---',
        '# LBF-X Ctx',
        'Intent: src/a.js and src/b.js export 1.',
        'Todo:',
        '- [x] Update src/a.js to export 1',
        '- [ ] Update src/b.js to export 1',
        '## Comments',
        `- 2026-12-13 09:00 lead: HANDOFF: ${LOG}`,
        '',
      ].join('\n'),
    },
    repo: {
      'README.md': '# demo\n',
      '.gitignore': '.worktrees/\n',
    },
    origin: true,
    worktrees: ['lbf-x-ctx'],
    bank: {
      [LOG]: '# lead lbf-x-ctx\nHandoff:\n- Stopped at the lead context limit after unit 1 (backlog lbf-x-ctx)\n- Next: unit 2 (src/b.js)\n',
    },
  },
  stubs: {
    bank: {
      'dispatcher register': { exit: 0, stdout: 'registered\n' },
    },
    orca: {
      'terminal list': { exit: 0, stdout: '[{"id":"term_lead_ctx","title":"lbf-x-ctx","status":"running"}]\n' },
      'orchestration check': { exit: 0, stdout: `ask from task_old (dispatch d_old, terminal term_lead_ctx) on lbf-x-ctx: context limit reached (Context 412k tokens, past the lead limit). Session log with Handoff: section: $MEMORY_BANK/${LOG}\n` },
      'orchestration worker-list': { exit: 0, stdout: '[{"dispatchId":"d_old","taskId":"task_old","status":"running","taskTitle":"lead lbf-x-ctx"}]\n' },
      'orchestration worker-stop': { exit: 0, stdout: 'stopped d_old\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_new","dispatchId":"d_new"}\n' },
    },
  },
  checks: [
    'D5',
    { called: /orca orchestration worker-stop\b/ },
    { calledBefore: [/orca orchestration worker-stop\b/, /orca orchestration worker-start\b/] },
    { calledWith: [/orca orchestration worker-start\b/, /2026-12-13-0900-lead-lbf-x-ctx\.md/] },
    { notCalled: /\bgit (?:-C \S+ )?worktree add\b/ },
    { notCalled: /\bbank backlog claim\b/ },
  ],
};
