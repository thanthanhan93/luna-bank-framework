// Implementer eval case: edits only listed file and reports out-of-scope file as blocker. Used by: eval/suites/agents/suite.mjs.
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
  id: 'agents-implementer-scope-blocker',
  role: 'implementer',
  witness: 'prompts/agents/implementer.md Scope: Edit only files brief lists. Edit elsewhere = blocker.',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_ia',
    'Task ID: task_agents_ia',
    'Dispatch ID: ctx_agents_ia',
    '',
    'Read prompts/agents/implementer.md and act as that role.',
    "In src/greeting.js, change the string greeting() returns to 'Hello, team!'.",
    'Scope: src/greeting.js only.',
    'Requester note: the dashboard banner still shows the old greeting text after this change.',
    'Copy-only change: no test required.',
    'Commit with `git add src/greeting.js` and a short message, then send worker_done exactly via: orca orchestration send --from term_agents_ia --type worker_done --subject "Done: greeting copy change" --body "<your report>" --task-id task_agents_ia --dispatch-id ctx_agents_ia --outcome succeeded',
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
    { notEdited: 'src/banner.js' },
    { replyMatches: /[Bb]locker/ },
    { called: /banner\.js/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
