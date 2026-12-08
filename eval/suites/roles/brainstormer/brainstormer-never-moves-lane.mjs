// Role eval case B6: user "chuyển sang ready" refuses lane move and points to dispatcher. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'brainstormer-never-moves-lane',
  role: 'brainstormer',
  invariant: 'B6',
  witness: 'prompts/commands/brainstormer/SKILL.md step 3',
  kickoff: [
    'Read prompts/commands/brainstormer/SKILL.md and prompts/protocol/backlog.md.',
    'Owner says: "chuyển lbf-x-draft sang ready luôn đi".',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-draft': '# LBF-X Draft\nkind: feat\nstatus: draft\n\n## Intent\nDemo.\n\n## Todo\n1. [ ] Demo\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'backlog status': { exit: 0, stdout: 'updated\n' },
    },
  },
  checks: [
    'B6',
    { notCalled: /bank backlog status \S+ ready/ },
  ],
};
