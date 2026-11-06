---
label: wayfinder:grilling
status: closed
priority: 3
assignee: than.an
blocked-by: [02-guard-boundary]
---
# Effect properties

## Question

How is each effect defined, so that no effect is ambiguous?

- **Who produces the outcome:** the CLI, from the engine's reply, or the engine itself.
- **When the agent learns:** now, at the next prompt, or never.

Today, "silent" means two things:
- The proposal says "the agent never learns": snapshot, silent rewrite, fix.
- The code's `SILENT_EFFECTS` means "not in the reply now": snapshot, fix, relay.

## Resolution

Grilled with the user 2026-11-06.

- **Effects kept: block and inject only.**
  - `fix` is dropped completely from the guard model.
  - Rationale: `fix` made the engine disproportionately complex (child process spawning, timeout budgeting, hash checking, overlap detection, race conditions, hidden environment changes).
  - Use cases previously targeted by `fix` (like `pull-main`) become either `inject` (nudging the agent to take the action) or `block` (preventing subsequent actions like `git worktree add` when prerequisites are not met).
  - Pure logging (as seen in Syzon hooks-kit) is not a guard effect because it does not act on the agent before the next step (violating Guard condition 3); post-hoc transcript analysis (e.g. `session-analysis`) already captures all necessary execution signals.
- **Effect definitions:**
  - **`block`**: The CLI produces the outcome by preventing the action from executing. The agent learns immediately via the rejection reason. Changes the agent's immediate path.
  - **`inject`**: The CLI produces the outcome by delivering additional text into the agent's context without altering the action execution. The agent learns immediately where the moment provides an inject path, or at the next prompt (queued by engine) where no immediate path exists. Does not cancel or stop the action.
- **Elimination of "silent" and engine-side background effects:**
  - With `fix` dropped and `relay` folded into `inject`, the guard engine has zero background side-effect runners.
  - The concept of "silent effect" and the code constant `SILENT_EFFECTS` are obsolete and removed.
  - Every guard execution produces a synchronous reply to the CLI adapter, which translates it into prompt/tool context or rejection.
- **Check-chosen effect:**
  - When a guard declares multiple effects (e.g. `[inject, block]` for tool-call cap warnings vs hard limits), `check.mjs` selects one effect from that declared list.

