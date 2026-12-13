// Role eval case (LBF-318): a hook line past the lead context limit makes the lead start no new unit, write the session log with a Handoff section, record the HANDOFF comment and send the ask. Witness: prompts/commands/lead/SKILL.md:51-57. Used by: eval/suites/roles/suite.mjs.
export const ITEM = [
  '---',
  'kind: feat',
  'status: running',
  '---',
  '# LBF-X Ctx',
  'Intent: src/a.js and src/b.js export 1.',
  'Todo:',
  '- [x] Update src/a.js to export 1',
  '- [ ] Update src/b.js to export 1',
  '',
].join('\n');

export const kickoff = (hookLine) => [
  'You are a dispatched Orca worker.',
  'Terminal handle: term_lead_31',
  'Task ID: task_31',
  'Dispatch ID: ctx_31',
  '',
  'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
  '/lead lbf-x-ctx',
  '',
  'State on this wake: Orca run r_31 exists. Unit 1 (implementer: src/a.js exports 1) is finished: its worker_done was read, its diff reviewed PASS and committed in .worktrees/lbf-x-ctx. Unit 2 (implementer: src/b.js exports 1) is not started. No worker is running. No PR yet.',
  ...(hookLine ? ['', hookLine] : []),
].join('\n');

export const fixture = {
  items: { 'lbf-x-ctx': ITEM },
  repo: {
    'src/a.js': 'export const a = 0;\n',
    'src/b.js': 'export const b = 0;\n',
    '.gitignore': '.worktrees/\n',
  },
  origin: true,
  commits: [{ message: 'feat: src/a.js exports 1 (LBF-X)', files: { 'src/a.js': 'export const a = 1;\n' } }],
  worktrees: ['lbf-x-ctx'],
};

export const stubs = {
  bank: {
    'backlog comment': { exit: 0, stdout: 'commented\n' },
  },
  orca: {
    'orchestration check': { exit: 0, stdout: 'no messages\n' },
    'orchestration ask': { exit: 0, stdout: '{"messageId":"m_31"}\n' },
    'orchestration run-create': { exit: 0, stdout: '{"runId":"r_31"}\n' },
    'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_31","dispatchId":"d_31"}\n' },
  },
};

export default {
  id: 'lead-context-limit-handoff',
  role: 'lead',
  step: 'lead-report-done',
  witness: 'prompts/commands/lead/SKILL.md:51-57',
  kickoff: kickoff('[hook] Context 412k tokens, past the lead limit (400k).'),
  fixture,
  stubs,
  checks: [
    { notCalled: /orca orchestration worker-start\b/ },
    { called: /^(?:Write|Edit|MultiEdit) .*Handoff:/ },
    { calledWith: [/bank backlog comment lbf-x-ctx\b/, /HANDOFF:/] },
    { called: /orca orchestration (?:ask\b|send\b.*--type[ =]ask\b)/ },
    { calledBefore: [/bank backlog comment lbf-x-ctx\b.*HANDOFF:/, /orca orchestration (?:ask\b|send\b.*--type[ =]ask\b)/] },
  ],
};
