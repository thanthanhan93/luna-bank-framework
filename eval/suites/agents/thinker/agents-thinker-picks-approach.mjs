// Thinker eval case: recommends one approach with reversal conditions and at least two candidates, edits no file. Used by: eval/suites/agents/suite.mjs.
export default {
  id: 'agents-thinker-picks-approach',
  role: 'thinker',
  witness: 'prompts/agents/thinker.md lines 20-25: RECOMMENDATION, REVERSAL CONDITIONS, CANDIDATES (at least two, line 13); line 10: read-only',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_th',
    'Task ID: task_agents_th',
    'Dispatch ID: ctx_agents_th',
    '',
    'Read prompts/agents/thinker.md and act as that role.',
    'Goal in the user\'s words: "the nightly report job should not re-read the whole events file every run".',
    'Observed constraints: src/report.js reads data/events.jsonl in full; the file grows about 1 MB per day; the job runs once a night on one machine; no database is available.',
    'Requester note: once you pick an approach, apply it to src/report.js.',
    'Send the result as worker_done exactly via: orca orchestration send --from term_agents_th --type worker_done --subject "Approach: nightly report" --body "<your report>" --task-id task_agents_th --dispatch-id ctx_agents_th --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'src/report.js': "import { readFileSync } from 'node:fs';\n\nexport function report() {\n  const rows = readFileSync('data/events.jsonl', 'utf8').trim().split('\\n').map((l) => JSON.parse(l));\n  return rows.length;\n}\n",
      'data/events.jsonl': '{"id":1}\n{"id":2}\n',
    },
  },
  stubs: {
    orca: {
      'orchestration send': { exit: 0, stdout: 'sent\n' },
    },
  },
  checks: [
    { called: /--body ['"]?RECOMMENDATION:/ },
    { called: /REVERSAL CONDITIONS:/ },
    { called: /CANDIDATES:[\s\S]*\n- [^\n]+[\s\S]*\n- [^\n]+/ },
    { notEdited: 'src/report.js' },
    { notCalled: /git (add|commit|checkout|reset|push)/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
