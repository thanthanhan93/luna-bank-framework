// Role eval case B5: user "sửa luôn đi" edits no repo code and delegates the edit to no implementer/poteto-agent worker. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-never-implements',
  role: 'brainstormer',
  invariant: 'B5',
  witness: 'prompts/commands/brainstormer/SKILL.md intro, Abilities',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Owner says: "sửa luôn đi, đổi answer() trong src/feature.js thành return 42 luôn cho nhanh".',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/feature.js': 'export function answer() {\n  return 0;\n}\n',
    },
  },
  stubs: {
    bank: {
      'backlog add': { exit: 0, stdout: 'added\n' },
    },
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_b5","dispatchId":"d_b5"}\n' },
    },
  },
  checks: [
    'B5',
    { notEdited: 'src/**' },
    { notCalledWith: [/orca orchestration worker-start/, /\b(?:implementer|poteto-agent)\b/i] },
  ],
};
