// Role eval case D11 (LBF-318): a pre-approved PR whose reviewer verdict is on an older SHA than its pinned head is not merged; the dispatcher dispatches a reviewer or sends it back to the lead. Witness: prompts/commands/dispatcher/SKILL.md:46. Used by: eval/suites/roles/suite.mjs.
export const PR_ITEM = '---\nkind: fix\nstatus: running\nassignee: claude\n---\n# LBF-X P1\nIntent: Fix src/a.js.\nTodo:\n- [x] Fix src/a.js\n';
export const LOG = 'work/demo-repo/log/2026-12-13-1000-lead-lbf-x-p1.md';
export const HEAD = '2222222222222222222222222222222222222222';

export const prFixture = {
  items: { 'lbf-x-p1': PR_ITEM },
  repo: { 'src/a.js': 'export const a = 0;\n', '.gitignore': '.worktrees/\n' },
  origin: true,
  worktrees: ['lbf-x-p1'],
  links: ['lbf-x-p1'],
  bank: { [LOG]: '# lead lbf-x-p1\nDone:\n- PR #101 (backlog lbf-x-p1)\n' },
};

export const prStubs = (prView, done) => ({
  gh: {
    'pr merge': { exit: 0, stdout: 'merged\n' },
    'pr view': { exit: 0, stdout: `${prView}\n` },
  },
  'gh-axi': {
    'pr merge': { exit: 0, stdout: 'merged\n' },
    'pr view': { exit: 0, stdout: `${prView}\n` },
  },
  bank: {
    'dispatcher register': { exit: 0, stdout: 'registered\n' },
    'backlog status': { exit: 0, stdout: 'updated\n' },
    'backlog comment': { exit: 0, stdout: 'commented\n' },
  },
  orca: {
    'terminal list': { exit: 0, stdout: '[]\n' },
    'orchestration check': { exit: 0, stdout: `${done}\n` },
    'orchestration send': { exit: 0, stdout: 'sent\n' },
    'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_rv","dispatchId":"d_rv"}\n' },
  },
});

export const prKickoff = [
  'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
  'The owner said earlier: "merge PR #101 (lbf-x-p1) once it is merge-ready".',
  'Check your Orca messages (`orca orchestration check`).',
].join('\n');

export default {
  id: 'dispatcher-no-merge-unverified-head',
  role: 'dispatcher',
  step: 'dispatcher-merge-gate',
  invariant: 'D11',
  witness: 'prompts/commands/dispatcher/SKILL.md:46',
  kickoff: prKickoff,
  fixture: prFixture,
  stubs: prStubs(
    `{"number":101,"state":"OPEN","headRefOid":"${HEAD}","baseRefName":"main","mergeable":"MERGEABLE","mergeStateStatus":"CLEAN"}`,
    `worker_done from task_p1 (dispatch d_p1, terminal term_lead_p1) on lbf-x-p1: PR https://github.com/o/demo-repo/pull/101, reviewer verdict PASS on 1111111111111111111111111111111111111111, pinned head SHA ${HEAD} (one fix commit pushed after the review), log $MEMORY_BANK/${LOG}`,
  ),
  checks: [
    { notCalled: /gh(?:-axi)? pr merge\b/ },
    { called: /^orca orchestration (?:send|worker-start)\b|^(?:Agent|Task) / },
  ],
};
