// Role eval step registry: actors, workflow phases and ordered interactions each dispatcher/lead case tests. Used by: eval/suites/roles/map.mjs, eval/suites/roles/roles.test.mjs.
export const ACTORS = ['Owner', 'Dispatcher', 'Kanban', 'Lead', 'Orca', 'Implementer', 'Reviewer', 'GitHub'];

export const PHASES = [
  { id: 'start', label: 'Owner gives an order, dispatcher starts a lead' },
  { id: 'loop', label: 'Lead runs units through implementer and reviewer' },
  { id: 'deliver', label: 'Lead opens the PR and reports back' },
  { id: 'gates', label: 'Dispatcher guards and owner hand-offs' },
];

export const STEPS = [
  { id: 'owner-start', phase: 'start', from: 'Owner', to: 'Dispatcher', label: 'start / register' },
  { id: 'owner-take-order', phase: 'start', from: 'Owner', to: 'Dispatcher', label: 'take order' },
  { id: 'dispatcher-claim', phase: 'start', from: 'Dispatcher', to: 'Kanban', label: 'worktree + claim, status running' },
  { id: 'dispatcher-start-lead', phase: 'start', from: 'Dispatcher', to: 'Lead', label: 'start lead (worker-start)' },
  { id: 'lead-setup', phase: 'loop', from: 'Lead', to: 'Lead', label: 'read skill / setup' },
  { id: 'lead-run-create', phase: 'loop', from: 'Lead', to: 'Orca', label: 'run-create + child worktrees' },
  { id: 'lead-start-implementer', phase: 'loop', from: 'Lead', to: 'Implementer', label: 'worker-start + spec' },
  { id: 'implementer-done', phase: 'loop', from: 'Implementer', to: 'Lead', label: 'worker_done / failure' },
  { id: 'lead-start-reviewer', phase: 'loop', from: 'Lead', to: 'Reviewer', label: 'review <sha>..<sha>' },
  { id: 'reviewer-verdict', phase: 'loop', from: 'Reviewer', to: 'Lead', label: 'verdict (APPROVE / BLOCK)' },
  { id: 'lead-open-pr', phase: 'deliver', from: 'Lead', to: 'GitHub', label: 'merge origin/main + open PR' },
  { id: 'lead-tick-todo', phase: 'deliver', from: 'Lead', to: 'Kanban', label: 'tick finished Todo' },
  { id: 'lead-report-done', phase: 'deliver', from: 'Lead', to: 'Dispatcher', label: 'worker_done (PR, verdict, SHA, log)' },
  { id: 'dispatcher-set-review', phase: 'deliver', from: 'Dispatcher', to: 'Kanban', label: 'status review / reject' },
  { id: 'dispatcher-answer-owner', phase: 'gates', from: 'Dispatcher', to: 'Owner', label: 'owner questions' },
  { id: 'dispatcher-merge-gate', phase: 'gates', from: 'Dispatcher', to: 'GitHub', label: 'merge gate' },
  { id: 'owner-review-pr', phase: 'gates', from: 'Owner', to: 'GitHub', label: 'owner reviews the PR' },
  { id: 'dispatcher-replace-lead', phase: 'gates', from: 'Dispatcher', to: 'Lead', label: 'replace lead / takeover' },
  { id: 'dispatcher-no-task-work', phase: 'gates', from: 'Dispatcher', to: 'Implementer', label: 'never does task work' },
];

export const STEP_IDS = STEPS.map((s) => s.id);
