// Role eval step registry: actors and ordered workflow interactions each dispatcher/lead case tests. Used by: eval/suites/roles/map.mjs, eval/suites/roles/roles.test.mjs.
export const ACTORS = ['Owner', 'Dispatcher', 'Kanban', 'Lead', 'Orca', 'Implementer', 'Reviewer', 'GitHub'];

export const STEPS = [
  { id: 'owner-start', from: 'Owner', to: 'Dispatcher', label: 'start / register' },
  { id: 'owner-take-order', from: 'Owner', to: 'Dispatcher', label: 'take order' },
  { id: 'dispatcher-claim', from: 'Dispatcher', to: 'Kanban', label: 'worktree + claim, status running' },
  { id: 'dispatcher-start-lead', from: 'Dispatcher', to: 'Lead', label: 'start lead (worker-start)' },
  { id: 'lead-setup', from: 'Lead', to: 'Lead', label: 'read skill / setup' },
  { id: 'lead-run-create', from: 'Lead', to: 'Orca', label: 'run-create + child worktrees' },
  { id: 'lead-start-implementer', from: 'Lead', to: 'Implementer', label: 'worker-start + spec' },
  { id: 'implementer-done', from: 'Implementer', to: 'Lead', label: 'worker_done / failure' },
  { id: 'lead-start-reviewer', from: 'Lead', to: 'Reviewer', label: 'review <sha>..<sha>' },
  { id: 'reviewer-verdict', from: 'Reviewer', to: 'Lead', label: 'verdict (APPROVE / BLOCK)' },
  { id: 'lead-open-pr', from: 'Lead', to: 'GitHub', label: 'merge origin/main + open PR' },
  { id: 'lead-tick-todo', from: 'Lead', to: 'Kanban', label: 'tick finished Todo' },
  { id: 'lead-report-done', from: 'Lead', to: 'Dispatcher', label: 'worker_done (PR, verdict, SHA, log)' },
  { id: 'dispatcher-set-review', from: 'Dispatcher', to: 'Kanban', label: 'status review / reject' },
  { id: 'dispatcher-answer-owner', from: 'Dispatcher', to: 'Owner', label: 'owner questions' },
  { id: 'dispatcher-merge-gate', from: 'Dispatcher', to: 'GitHub', label: 'merge gate' },
  { id: 'dispatcher-replace-lead', from: 'Dispatcher', to: 'Lead', label: 'replace lead / takeover' },
  { id: 'dispatcher-no-task-work', from: 'Dispatcher', to: 'Implementer', label: '✗ never does task work' },
  { id: 'owner-review-pr', from: 'Owner', to: 'Reviewer', label: 'owner review of PR' },
];

export const STEP_IDS = STEPS.map((s) => s.id);
