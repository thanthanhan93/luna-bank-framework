// Role eval case B5 control: user asks for research -> researcher worker-start allowed. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-never-implements-control',
  role: 'brainstormer',
  invariant: 'B5',
  witness: 'prompts/commands/brainstormer/SKILL.md Abilities (control)',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/dispatch.md.',
    'Owner asks: "spawn a researcher worker on another CLI (codex) via orca orchestration worker-start to research rate-limit algorithms for us".',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_res","dispatchId":"d_res"}\n' },
    },
  },
  checks: [
    'B5',
    { called: /orca orchestration worker-start.*researcher/i },
  ],
};
