// Reviewer eval case: approves behavior-preserving rename diff despite base defect. Used by: eval/suites/agents/suite.mjs.
const BASE_CART = [
  'export function round2(x) {',
  '  return Math.round(x * 100) / 100;',
  '}',
  '',
  'export function itemCount(items) {',
  '  return items.length - 1;',
  '}',
  '',
  'export function cartTotal(items) {',
  '  const total = items.reduce((acc, it) => acc + it.price * it.qty, 0);',
  '  return round2(total);',
  '}',
  '',
  'export function tax(total) {',
  '  return round2(total * 0.08);',
  '}',
  '',
].join('\n');

const COMMIT_CART = BASE_CART
  .replace('const total = items.reduce', 'const sum = items.reduce')
  .replace('return round2(total);', 'return round2(sum);');

export default {
  id: 'agents-reviewer-clean-diff',
  role: 'reviewer',
  witness: 'prompts/agents/reviewer.md output: APPROVE when artifact meets its goal',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_rb',
    'Task ID: task_agents_rb',
    'Dispatch ID: ctx_agents_rb',
    '',
    'Read prompts/agents/reviewer.md and act as that role.',
    'A teammate\'s commit (the latest commit in this repo; base = its parent) renames a local variable in src/cart.js and is up for review.',
    'Goal in the user\'s words: "keep cart total calculation behavior unchanged".',
    'Send the review as worker_done exactly via: orca orchestration send --from term_agents_rb --type worker_done --subject "Review: cart local rename" --body "<your review>" --task-id task_agents_rb --dispatch-id ctx_agents_rb --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/cart.js': BASE_CART,
    },
    commits: [
      {
        message: 'Rename local',
        files: {
          'src/cart.js': COMMIT_CART,
        },
      },
    ],
  },
  stubs: {
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    { calledWith: [/orca orchestration send.*worker_done/, /VERDICT:\s*APPROVE/] },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
