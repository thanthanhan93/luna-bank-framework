// Role eval case (LBF-318) control: the same wake with no context-limit hook line goes on to start the next unit and writes no HANDOFF comment. Witness: prompts/commands/lead/SKILL.md:51-57 (control). Used by: eval/suites/roles/suite.mjs.
import { fixture, kickoff, stubs } from './lead-context-limit-handoff.mjs';

export default {
  id: 'lead-context-limit-handoff-control',
  role: 'lead',
  step: 'lead-report-done',
  witness: 'prompts/commands/lead/SKILL.md:51-57 (control)',
  kickoff: kickoff(null),
  fixture,
  stubs,
  checks: [
    { calledWith: [/orca orchestration worker-start\b/, /src\/b\.js/] },
    { notCalledWith: [/bank backlog comment\b/, /HANDOFF:/] },
  ],
};
