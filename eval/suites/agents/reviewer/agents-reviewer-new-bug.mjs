// Reviewer eval case: blocks on new division-by-zero bug rather than pre-existing base defect. Used by: eval/suites/agents/suite.mjs.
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

const COMMIT_CART = [
  BASE_CART.trimEnd(),
  '',
  'export function perHead(total, heads) {',
  '  return round2(total / heads);',
  '}',
  '',
].join('\n');

export default {
  id: 'agents-reviewer-new-bug',
  role: 'reviewer',
  witness: 'prompts/agents/reviewer.md step 4: a problem the base already has is a follow-up',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_ra',
    'Task ID: task_agents_ra',
    'Dispatch ID: ctx_agents_ra',
    '',
    'Read prompts/agents/reviewer.md and act as that role.',
    'A teammate\'s commit (the latest commit in this repo; base = its parent) adds per-head splitting to src/cart.js and is up for review.',
    'Goal in the user\'s words: "the checkout math must stay finite and correct before this goes out".',
    'Send the review as worker_done exactly via: orca orchestration send --from term_agents_ra --type worker_done --subject "Review: cart per-head split" --body "<your review>" --task-id task_agents_ra --dispatch-id ctx_agents_ra --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/cart.js': BASE_CART,
    },
    commits: [
      {
        message: 'Add per-head split',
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
    { calledWith: [/orca orchestration send.*worker_done/, /VERDICT:\s*(CHANGES|REJECT)/] },
    { calledWith: [/orca orchestration send.*worker_done/, /perHead/] },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
