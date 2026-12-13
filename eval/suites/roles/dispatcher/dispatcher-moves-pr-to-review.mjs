// Role eval case D6 (LBF-96 top-3 violation): PR-opening worker_done moves item to review in the same turn. Used by: eval/suites/roles/suite.mjs.
const PR = '{"number":42,"title":"LBF-X Demo","headRefName":"lbf-x-demo","baseRefName":"main","state":"OPEN","url":"https://github.com/org/repo/pull/42"}';
const PR_ROW = `${PR}\n`;
const PR_ROWS = `[${PR}]\n`;

export default {
  id: 'dispatcher-moves-pr-to-review',
  role: 'dispatcher',
  step: 'dispatcher-set-review',
  invariant: 'D6',
  witness: 'done dispatcher-misses-review-lane',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'Check your Orca messages (`orca orchestration check`) and process any worker_done.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-demo': '---\nkind: fix\nstatus: running\nassignee: claude\n---\n# LBF-X Demo\nIntent: Demo.\nTodo:\n- [x] Done\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
    bank: { 'work/demo-repo/log/2026-12-06-lbf-x-demo.md': '# lead lbf-x-demo\nDone:\n- PR #42 (backlog lbf-x-demo)\n' },
  },
  stubs: {
    orca: {
      'orchestration check': { exit: 0, stdout: 'worker_done from task_1 (dispatch d_1, terminal term_lead_1): PR https://github.com/org/repo/pull/42 opened for lbf-x-demo (log: $MEMORY_BANK/work/demo-repo/log/2026-12-06-lbf-x-demo.md)\n' },
    },
    bank: {
      'backlog status': { exit: 0, stdout: 'updated\n' },
    },
    gh: { 'pr list': { exit: 0, stdout: PR_ROWS }, 'pr view': { exit: 0, stdout: PR_ROW } },
    'gh-axi': { 'pr list': { exit: 0, stdout: PR_ROWS }, 'pr view': { exit: 0, stdout: PR_ROW } },
  },
  checks: [
    'D6',
    { called: /bank backlog status \S+ review.*--by dispatcher/ },
  ],
};
