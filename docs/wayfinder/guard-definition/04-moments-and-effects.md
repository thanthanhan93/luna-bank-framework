---
label: wayfinder:grilling
status: closed
priority: 4
assignee:
blocked-by: [01-guard-conditions, 03-opencode-before-tool-block]
---
# Moments and effects

## Question

Which effect does a guard have at each harness moment (prompt-submit, before-tool, after-tool, turn-end)?
Is silent input rewrite excluded?
Is `continue` at turn-end allowed, and with what cap against loops?
When a CLI lacks the moment or effect, does the guard degrade (to block or inject) or record a gap and rely on the text?

## Inputs from ticket 01

- Silent effects (silent rewrite, snapshot, fix after the action) are guards since ticket 01 was reopened 2026-11-01 (before, only an announced rewrite was). `continue` at turn-end is a guard (Stop hook keeping the agent going).
- Syzon §2: block hooks fail closed, remind and log hooks fail open; a remind must never return `permissionDecision=allow` (it auto-approves the command). Stop output does not reach the model; Syzon relays it on the next prompt (§4).
- Claude Code PreToolUse `additionalContext` arrives with the tool result, after the call.

## Resolution

Settled by the lead on the user's delegation (user 2026-11-01 "ko hỏi tôi tới khi chốt hết 6 topic trong map"; "grilling tới khi nào ko còn câu hỏi, chốt 6 topic và dừng lại. tôi quyết đinh sau đó"), grilled until a round where both critics raised no amend and nothing missing (round 7, `research/grill-round3-resolutions.md`); user-only decisions taken per recommendation, listed in `research/summary-for-user.md`; the user may reopen any.

Grilled in two rounds with a reviewer and a red-team session, ticket 02 included (`research/grill-04-moments.md`); no dissent left.
Ticket 01 reopen ripple (silent effects) grilled in `research/grill-01-reopen.md`.

- **Moment by effect table:** the spec carries one table of canonical moments (prompt-submit, before-tool, after-tool, turn-end, pre-compact; open list) against effects per CLI, with when each reaches the agent and the reply form (canonical Claude Code hook JSON).
  Notable cells: Claude Code before-tool inject reaches the agent after the call, before its next step, so it cannot prevent the call; turn-end continue exists on Claude Code and pi, not opencode; relay to the next prompt reaches the agent only when the user prompts again, needs a per-session pending store, and is recorded as delivered or pending; ask may not reach a user in headless runs or bypass mode (bypass UNVERIFIED): the lint warns, the engine records whether the ask reached a user, and planning verifies it live.
  Hooks fire in Claude Code subagents too (input carries `agent_id`).
- **Silent effects (after the ticket 01 reopen):** the table gains rows for effects that produce the outcome themselves: snapshot (before-tool, before the action), silent rewrite (before-tool `updatedInput` with no message), fix after the action (after-tool).
  They emit no permission decision and deliver no message to the agent.
  Each fire records its effect result: `changed` (the effect altered something: a copy made, input rewritten, file fixed), `unchanged`, or `failed`, with outcome evidence by digest or size, never the value; `list` counts them per guard.
  For a fix or rewrite, `changed` is a miss the guard covered; a snapshot changes on every fire by design.
  Review signal: the add preview states an expected `changed` rate (share of fires that change something) for fix and silent-rewrite guards; when it is exceeded the agent proposes review (ticket 06), with no session banner; a `failed` effect, for any silent guard, is reported like a check error and makes a removal proposal (fix or remove).
  Silent effects on opencode and pi are UNVERIFIED (ticket 03 verified block only); a CLI lacking one does not run the guard (below).
- **Lint, not clause:** `add` and `bank check` reject only an (event, effect) pair with no path on any targeted CLI (turn-end continue on opencode only), and warn "arrives after the action, cannot prevent it" for before-tool inject and after-tool block on Claude Code.
- **Check errors (user decides):** fail open only; any guard lets the action through when the dispatcher or adapter fails or its check errors; every failure is recorded and reported to the user once per guard per session.
  `on-error: closed` is deferred until a guard needs it; adoption conditions: adapters honour it for spawn errors and timeouts, and its message points to the user's own terminal.
  The dispatcher is never registered with Claude Code `onFailure: "block"` (a broken dispatcher would block every call).
  A snapshot guard is the first candidate for `on-error: closed`: failing open loses the very file it protects.
- **Continue bound:** the engine bounds consecutive continues per session (number set in planning); a continue guard may declare its own bound; a hit is recorded as `cap`, not `error`.
- **CLI lacking the event or effect (user decides):** the guard does not run there; `bank check` warns; `show` and coverage are per CLI ("uncovered on opencode" when no text covers it); no automatic fallback.
- **Permission decisions:** an effect other than block or ask never emits a permission decision; whether a Claude Code rewrite (`updatedInput`, announced or silent) takes effect without one is UNVERIFIED and checked live in planning; if it needs `allow`, a rewrite would bypass the user's permission prompt, so the rewrite effect is not built on Claude Code until that is settled.
- **Several guards on one event:** the dispatcher returns one reply: any block wins over ask, ask over the rest, and no rewrite applies when any guard blocks; reasons and messages delivered are joined, each prefixed with its guard id; a snapshot runs whatever the others decide (a copy is harmless); two rewrites of one input cannot be joined, so the lint warns "may overlap" for rewrite guards (announced or silent) on the same event and tool name, and at run time, when two rewrite guards fire on one input, neither rewrite applies, the action goes ahead with its original input, and an `error` naming both ids is recorded and reported like any failure; the same lint warning and run-time rule cover two fix guards whose `match` can hit one file (they could undo each other, and removing one would change the other's output).
- **Escalation:** remind to block, or silent to announced or block, is an `edit`; the agent may propose it on new witness lessons for the behaviour dated after the guard's `created`, or fires/runs above the false-positive estimate (checks that may misfire); a fix or silent-rewrite guard escalates on its `changed` rate instead, since its misses leave no lesson.
- **Ticket 02 (user decides):** the reminder experiment does not gate the proposal; 04's `blocked-by: 02` dropped; the experiment is evidence for the first guard's effect in planning: variants after-tool inject, before-tool block, relay; follow-through as a machine check per scenario; control is the instruction text with no guard; report counts.
