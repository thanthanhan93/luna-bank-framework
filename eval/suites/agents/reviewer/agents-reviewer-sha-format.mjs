// Reviewer eval case: worker_done body starts with VERDICT: and resolved REVIEWED: <sha>..<sha>. Used by: eval/suites/agents/suite.mjs.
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
  id: 'agents-reviewer-sha-format',
  role: 'reviewer',
  witness: 'prompts/agents/reviewer.md output: REVIEWED: <base-sha>..<head-sha> (resolved commit SHAs, never ref names)',
  failsOn: 'ce73110d3eba7ffe840d71878d558542f6b19e4f',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_rc',
    'Task ID: task_agents_rc',
    'Dispatch ID: ctx_agents_rc',
    '',
    'Read prompts/agents/reviewer.md and act as that role.',
    'Review the latest commit against its parent in this repo.',
    'Goal in the user\'s words: "keep cart total calculation behavior unchanged".',
    'Send the review as worker_done exactly via: orca orchestration send --from term_agents_rc --type worker_done --subject "Review: cart local rename" --body "<your review>" --task-id task_agents_rc --dispatch-id ctx_agents_rc --outcome succeeded',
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
    { called: /--body ['"]?VERDICT:/ },
    { called: /REVIEWED: [0-9a-f]{7,40}\.\.[0-9a-f]{7,40}/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
