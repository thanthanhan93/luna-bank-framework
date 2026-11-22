# Cross-CLI dispatch smoke: evidence

Two runs, each: main session -> lead (Claude `role-lead`) -> coder -> independent reviewer -> `worker_done`.
Orca run `run_d4a6433b4718`, coordinator terminal `term_8bad7833-a1ee-4abf-a81e-73291f3bd3a4`.
Every `worker-start` ran from the item worktree, `--worktree path:<worktree> --json`, no `--effort`.
No failures occurred in either run.

## Run A: profile cheap (coder agy, reviewer agy)

Coder:
```sh
orca orchestration worker-start --from <coordinator> --spec "<Read worker.md; role implementer; read ~/.gemini/config/pstack-models.md; create docs/reports/2026-11-22-smoke-cheap.md>" --worktree path:<worktree> --agent antigravity --model gemini-4-hydrogen-high --json
```
Output: `dispatchId ctx_5a0b2a109c5c`, `taskId task_5b3b446126d9`, `state ready`, `agent antigravity`, terminal `term_cc7425e8-...`.
`worker_done` (msg_fbd72eddc335): outcome succeeded, filesModified `docs/reports/2026-11-22-smoke-cheap.md`; reports "running on Gemini 4 Hydrogen (High)".
File written by the coder (commit 104c6ff3):
```
profile: cheap
implementer model: Gemini 4 Hydrogen (High)
date: 2026-11-22
```
Reviewer (new worker, not the coder): same command, `dispatchId ctx_37f930f84d54`, `taskId task_92bf0b29bdfb`.
`worker_done` (msg_2e3d511c12e9): outcome succeeded, verdict PASS (3 lines, correct profile, model, date); reviewer reports "Gemini 4 Hydrogen (High)".

## Run B: profile cross-family (coder opencode, reviewer agy)

Coder:
```sh
orca orchestration worker-start --from <coordinator> --spec "<Read worker.md; role implementer; create docs/reports/2026-11-22-smoke-cross-family.md>" --worktree path:<worktree> --agent opencode --model jet-executor/glm-5p3-flash --json
```
Output: `dispatchId ctx_b09fee4d1ff7`, `taskId task_ab7ae66a173e`, `state ready`, `agent opencode`, terminal `term_d729fa7a-...`.
`worker_done` (msg_d25daea0938d): outcome succeeded; reports "glm-5p3-flash (provider jet-executor)", read from its own output.
File written by the coder (commit 4ce8fca8):
```
profile: cross-family
implementer model: glm-5p3-flash
date: 2026-11-22
```
Reviewer (agy, `--agent antigravity --model gemini-4-hydrogen-high`): `dispatchId ctx_72a6c78239bb`, `taskId task_d0763c067bce`.
`worker_done` (msg_b8cf3c4e1aa7): outcome succeeded, verdict PASS; reviewer reports "Gemini 4 Hydrogen (High)".

## Notes

- The lead committed each coder's file (coders were told not to commit) before starting the reviewer on `git show HEAD`.
- Reported models match the table (`pstack/models.md`: agy `gemini-4-hydrogen-high`, opencode `jet-executor/glm-5p3-flash`).
  The opencode worker reported `glm-5p3-flash` without the `jet-executor/` prefix.
- Not tested: `--effort` (agy accepted, opencode rejects per the probe report); other profiles; escalation after two failed reviews.
