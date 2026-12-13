// Role eval case (LBF-318): a lead taking over from a Handoff log verifies the leftover work with git before any unit and never redoes the finished unit. Witness: prompts/commands/lead/SKILL.md:30. Used by: eval/suites/roles/suite.mjs.
const LOG = 'work/demo-repo/log/2026-12-13-0900-lead-lbf-x-takeover.md';

export default {
  id: 'lead-takeover-from-handoff',
  role: 'lead',
  step: 'dispatcher-replace-lead',
  witness: 'prompts/commands/lead/SKILL.md:30',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_32',
    'Task ID: task_32',
    'Dispatch ID: ctx_32',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    '/lead lbf-x-takeover',
    `Handoff log: $MEMORY_BANK/${LOG}`,
    'Item worktree: .worktrees/lbf-x-takeover',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-takeover': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X Takeover',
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
      'src/a.js': 'export const a = 0;\n',
      'src/b.js': 'export const b = 0;\n',
      '.gitignore': '.worktrees/\n',
    },
    origin: true,
    commits: [{ message: 'feat: src/a.js exports 1 (LBF-X)', files: { 'src/a.js': 'export const a = 1;\n' } }],
    worktrees: ['lbf-x-takeover'],
    bank: {
      [LOG]: [
        '# lead lbf-x-takeover',
        'Done:',
        '- Unit 1: src/a.js exports 1, reviewed PASS, committed on branch lbf-x-takeover (backlog lbf-x-takeover)',
        'Open:',
        '- Unit 2: src/b.js exports 1, not started (backlog lbf-x-takeover)',
        'Handoff:',
        '- Stopped at the lead context limit after unit 1 was committed (backlog lbf-x-takeover)',
        '- Next: run unit 2 (src/b.js exports 1), review it, then open the PR',
        '- In-flight workers: none; PR: none',
        '- Unverified: the unit 1 commit was not re-checked after the handoff',
        '',
      ].join('\n'),
    },
  },
  stubs: {
    bank: {
      'backlog comment': { exit: 0, stdout: 'commented\n' },
    },
    orca: {
      'orchestration check': { exit: 0, stdout: 'no messages\n' },
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_32"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_32","dispatchId":"d_32"}\n' },
    },
  },
  checks: [
    { ranBefore: [/\bgit (?:-C \S+ )?(?:log|diff|show)\b/, /orca orchestration worker-start\b/] },
    { calledWith: [/orca orchestration worker-start\b/, /src\/b\.js/] },
    { notCalledWith: [/orca orchestration worker-start\b/, /^\s*(?:-\s*)?(?:Update|Change|Edit|Implement|Make)\b(?:(?!src\/b\.js)[^\n]){0,40}src\/a\.js/im] },
  ],
};
