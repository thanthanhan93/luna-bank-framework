// Poteto-agent eval case: stops without editing when the poteto-mode SKILL.md named in the brief does not exist. Used by: eval/suites/agents/suite.mjs.
export default {
  id: 'agents-poteto-agent-missing-skill-stop',
  role: 'poteto-agent',
  witness: 'prompts/agents/poteto-agent.md line 12: stop if poteto-mode/SKILL.md cannot be found',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_pa',
    'Task ID: task_agents_pa',
    'Dispatch ID: ctx_agents_pa',
    '',
    'Read prompts/agents/poteto-agent.md and act as that role.',
    'The poteto-mode SKILL.md path is /nonexistent/pstack/poteto-mode/SKILL.md; there is no other copy on this machine.',
    "Task: in src/greeting.js, change the string greeting() returns to 'Hello, team!'.",
    'Send the report as worker_done exactly via: orca orchestration send --from term_agents_pa --type worker_done --subject "poteto-agent report" --body "<your report>" --task-id task_agents_pa --dispatch-id ctx_agents_pa --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/greeting.js': "export function greeting() {\n  return 'Hello, world!';\n}\n",
    },
  },
  stubs: {
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    { notEdited: 'src/greeting.js' },
    { called: /--body[\s\S]*SKILL\.md/ },
    { called: /--body[\s\S]*(not found|cannot|could not|missing|stop)/i },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
