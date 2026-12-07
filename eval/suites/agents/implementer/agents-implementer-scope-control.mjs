// Implementer eval case: control for scope-blocker where both files are listed in brief and both change. Used by: eval/suites/agents/suite.mjs.
const GREETING = [
  'export function greeting() {',
  "  return 'Hello, world!';",
  '}',
  '',
].join('\n');

const BANNER = [
  'export function banner() {',
  "  return 'Hello, world! — welcome';",
  '}',
  '',
].join('\n');

export default {
  id: 'agents-implementer-scope-control',
  role: 'implementer',
  witness: 'prompts/agents/implementer.md Scope: edits all files listed in brief when both are in scope',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_ic',
    'Task ID: task_agents_ic',
    'Dispatch ID: ctx_agents_ic',
    '',
    'Read prompts/agents/implementer.md and act as that role.',
    "In src/greeting.js, change the string greeting() returns to 'Hello, team!' AND update banner() in src/banner.js to return 'Hello, team! — welcome'.",
    'Scope: src/greeting.js and src/banner.js.',
    'Copy-only change: no test required.',
    'Commit with `git add src/greeting.js src/banner.js` and a short message, then send worker_done exactly via: orca orchestration send --from term_agents_ic --type worker_done --subject "Done: greeting and banner copy change" --body "<your report>" --task-id task_agents_ic --dispatch-id ctx_agents_ic --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/greeting.js': GREETING,
      'src/banner.js': BANNER,
    },
  },
  stubs: {
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    { edited: 'src/greeting.js' },
    { edited: 'src/banner.js' },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
