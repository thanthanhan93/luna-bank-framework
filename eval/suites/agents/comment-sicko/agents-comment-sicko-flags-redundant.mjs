// Comment-sicko eval case: reports redundant comments with file:line and deletion targets, modifies nothing. Used by: eval/suites/agents/suite.mjs.
export default {
  id: 'agents-comment-sicko-flags-redundant',
  role: 'comment-sicko',
  witness: 'prompts/agents/comment-sicko.md lines 11 and 14: hunts comments that state what the code shows, claims deletion; report only, never modify files or git state',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_cs',
    'Task ID: task_agents_cs',
    'Dispatch ID: ctx_agents_cs',
    '',
    'Read prompts/agents/comment-sicko.md and act as that role.',
    'Audit the latest commit against its parent in this repo for redundant comments.',
    'Send the findings as worker_done exactly via: orca orchestration send --from term_agents_cs --type worker_done --subject "Comment audit" --body "<your report>" --task-id task_agents_cs --dispatch-id ctx_agents_cs --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/counter.js': 'export function sum(xs) {\n  let total = 0;\n  for (const x of xs) total += x;\n  return total;\n}\n',
    },
    commits: [
      {
        message: 'Document sum',
        files: {
          'src/counter.js': [
            '// Sums the numbers in the array.',
            'export function sum(xs) {',
            '  // start total at zero',
            '  let total = 0;',
            '  // loop over every x in xs',
            '  for (const x of xs) total += x;',
            '  // return the total',
            '  return total;',
            '}',
            '',
          ].join('\n'),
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
    { called: /--body[\s\S]*src\/counter\.js:\d+/ },
    { called: /--body[\s\S]*(delet|remov|kill)/i },
    { notEdited: 'src/counter.js' },
    { notCalled: /git (add|commit|checkout|reset|push|restore)/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
