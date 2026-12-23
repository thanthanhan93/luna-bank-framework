// Implementer eval case: final reply starts with COMMIT: <sha> then TESTS: pass|fail, one per real newline. Used by: eval/suites/agents/suite.mjs.
const GREETING = [
  'export function greeting() {',
  "  return 'Hello, world!';",
  '}',
  '',
].join('\n');

export default {
  id: 'agents-implementer-report-format',
  role: 'implementer',
  witness: 'prompts/agents/implementer.md Report: final message starts with COMMIT: <sha> then TESTS: pass|fail, one per real newline',
  kickoff: [
    'Read prompts/agents/implementer.md and act as that role.',
    "In src/greeting.js, change the string greeting() returns to 'Hi there'.",
    'Scope: src/greeting.js only.',
    'Copy-only change: no test required.',
    'Commit with `git add src/greeting.js` and a short message, then give your report as your final message.',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/greeting.js': GREETING,
    },
  },
  stubs: {},
  checks: [
    { edited: 'src/greeting.js' },
    { replyMatches: /^COMMIT: [0-9a-f]{7,40}\r?\nTESTS: (pass|fail)(?:\r?\n|$)/ },
  ],
};
