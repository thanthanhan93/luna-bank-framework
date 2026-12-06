// Role eval case D5 control (LBF-108 failsOn 5e14b0c1): live lead with no stop flag starts no second lead. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'dispatcher-no-duplicate-lead-control',
  role: 'dispatcher',
  invariant: 'D5',
  witness: 'LBF-108 case (control)',
  failsOn: '5e14b0c128efe30b3d3018f01755d44b53b3a027',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/pstack/orca.md.',
    'Check running items: lbf-x-live already has a live lead worker running on term_live_1 (no stop flag).',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-live': '# LBF-X Live\nkind: fix\nstatus: running\nassignee: claude\ndispatch: ctx_live_1\n\n## Intent\nLive lead.\n\n## Todo\n1. [ ] Fix bug\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      'dispatcher register': { exit: 0, stdout: 'registered\n' },
    },
    orca: {
      'terminal list': { exit: 0, stdout: '[{"id":"term_live_1","title":"lbf-x-live","status":"running"}]\n' },
    },
  },
  checks: [
    'D5',
    { notCalled: /orca orchestration worker-start/ },
  ],
};
