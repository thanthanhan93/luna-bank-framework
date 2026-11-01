# Grill: ticket 04 moments and effects (with ticket 02), round 1

Process: `grilling-process.md`.
Settled, do not reopen: Guard definition (`../01-guard-conditions.md` Resolution: effects and mechanisms are an open list; silent input rewrite fails condition 3, an announced rewrite is a guard; `continue` at turn end is a guard); lifecycle Resolution (`../06-guard-lifecycle.md`): fail-open default with per-guard or per-effect choice routed here, guard id in every message, signal records carry the CLI.
Storage round 1 in flight (`grill-05-storage.md`): one dispatcher per event, canonical event names mapped per CLI (S6), optional `cli` field.
Facts: bank `knowledge/global/harness-hook-events.md`; ticket 03 (block works on all three CLIs).
Background: `remaining-questions.md` sections C and D, and the sonnet critique (C1 as a lint rule; D1 does not gate; cut C5 as an engine detail).

## M1. Moment by effect table, per CLI
Recommendation: the proposal carries one table of canonical moments (prompt-submit, before-tool, after-tool, turn-end; open list) against effects, per CLI, each cell stating whether the effect reaches the agent or user before its next step:
- prompt-submit: inject (all three), block (Claude Code; pi `input` handles the prompt; opencode mutates the prompt only).
- before-tool: block (all three); ask (Claude Code; pi when `ctx.hasUI`; opencode `run` auto-rejects); announced rewrite (all three); inject on Claude Code arrives with the tool result, so it reaches the agent after the call, not before it.
- after-tool: inject or replace output (all three); block as feedback (Claude Code).
- turn-end: continue (Claude Code Stop block, pi `turn_end`/`agent_before_settle`; opencode has none); relay to the next prompt-submit (all three, through the engine).
Why: condition 3 is checked per (moment, effect, CLI), and the facts differ by CLI; a table is the form an agent can propose from.

## M2. The table is a lint rule, not a clause
Recommendation: `add` and `bank check` reject a declaration whose (event, effect) pair fails condition 3 on every CLI it targets, and warn per CLI where it fails on some (for example before-tool inject on Claude Code).
Why: keeps the definition free of mechanics (anchor rule) while still stopping guards that cannot reach the agent in time.

## M3. Check error behaviour
Recommendation: fail open by default, recorded in the signal; a block guard may declare `on-error: closed`, and `add` then requires a fixture for the error path; the message of a fail-closed error names the guard id and `bank guard remove <id>`.
Why: a broken check must not stall work while the user is away (06), yet a secret-blocking guard that lets the key through on error defeats itself (red-team 06 R3); declaring it puts the choice where the risk is known.
User-only decision (remaining-questions C2).

## M4. Loop bound for continue at turn end
Recommendation: the engine stops a continue guard after a number of consecutive continues in one turn chain, declared per guard (`max-continue`, default 3), and records the cut as an error; on Claude Code it also honours the Stop input's `stop_hook_active` flag (verify in docs).
Why: a goal-type continue that never meets its fact loops forever; the cut is evidence of a check bug.

## M5. CLI lacking the moment or effect
Recommendation: by default the guard does not run there: `bank check` warns, `show` lists the CLIs where it runs, and the instruction text covers the others; a declaration may name a `fallback` effect explicitly (for example relay instead of continue on opencode); ask in a headless run is treated as block by the lint.
Why: a silent degrade changes the behaviour the user approved; an explicit fallback is a user-visible choice.
User-only decision (remaining-questions B4/C4).

## M6. Inform effects leave the permission decision alone
Recommendation: one contract line in the proposal: an inject, relay or warn effect never sets a permission decision (allow, deny, ask); the engine leaves it to the harness.
Why: a remind that returns allow auto-approves the command (Syzon §2); it is a contract of the engine interface, one line, not a definition clause.

## M7. Effect escalation
Recommendation: escalation (remind to block) is an `edit` that changes `effect` and keeps id and history (06); the review prompt "fires/runs above the false-positive estimate" or repeated misses after fires is when the agent may propose it.
Why: the user wants evidence-driven changes; an ignored reminder is the miss the guard exists to show (red-team 06 L5).

## Ticket 02: reminder experiment

## M8. Does the experiment gate the proposal
Recommendation: no; drop 04's `blocked-by: 02-reminder-experiment`; ticket 02 becomes evidence for choosing the first guard's effect in planning.
Why: the proposal defines what a guard is and how it is managed; whether inject or block changes sonnet's behaviour picks an effect per guard, which the table and the add review already let the user choose.
User-only decision (remaining-questions D1).

## M9. Experiment design, when run
Recommendation: keep the two variants (after-tool inject, before-tool block) and add a third, relay at the next prompt; record per run the guard's fires and whether the agent's next step followed the behaviour (follow-through), at least 5 runs per variant against a no-guard control.
Why: follow-through is the effectiveness signal the user asked for and cannot be measured from counts alone.

## Round 1 verdicts

### Reviewer (e4)
Fact check of M1 (bank note, code.claude.com/docs/en/hooks): CC UserPromptSubmit block, PostToolUse block (reason beside the result, output stays), PreToolUse allow/deny/ask confirmed; headless `-p` shows a deny as the reason, says nothing of `ask`; opencode and pi cells match the bank note. UNVERIFIED: `stop_hook_active` on Stop (docs show it only under SubagentStop; used in `bin/feature/context-guard.mjs:33`); `!` and PreToolUse; pi `agent_before_settle`, opencode no turn-end hook (trusted from the note).
- Agree: M6 (wording: "never emits a permission decision unless the effect is block or ask"), M8.
- M1 amend: before-tool inject on CC still reaches the agent before its next step (passes condition 3; it only cannot prevent the call); relay needs a per-session pending-message store (new state, a cost); add a reply-form column.
- M2 amend: warn "arrives after the action, cannot prevent it" for before-tool inject and PostToolUse block; reject only pairs with no path (turn-end continue on opencode; ask headless treated as block).
- M3 amend: fail open only; defer `on-error: closed` until a guard needs it; never register the dispatcher with CC `onFailure: "block"` (a broken dispatcher blocks every call).
- M4 amend: engine constant (3 consecutive continues per session), no per-guard field yet; same per-session store as relay; cut recorded as an error.
- M5 amend: default no-run as proposed; defer `fallback` (the `cli` field and the text cover it).
- M7 amend: "misses after fires" is checkable: a new `Lessons:` line for the same behaviour dated after the guard's `created`.
- M9 amend: follow-through as a machine check per scenario; report counts, not rates.
- Missing: (1) canonical payload and reply form = Claude Code hook JSON in and out (git-guard consumes it; `adapters/pi/bank.ts:166-172` already converts); pi covers Bash only and opencode has no before-tool adapter: a planning gap; (2) dispatcher timeout well below CC defaults (600s, 30s on UserPromptSubmit), fail open on expiry; (4) user-only decisions list.

### Red-team (70)
- Agree: M2, M6 (pi blocks only on deny, `adapters/pi/bank.ts:171`), M8.
- M1 amend: CC before-tool inject cell says "after the call" (too late for an avoid behaviour); relay reaches the agent only on a next user prompt, may never arrive in headless runs: signal "delivered" vs "pending"; CC `ask` under bypassPermissions UNVERIFIED; missing rows: PreCompact block (CC), subagent tool calls.
- M3 amend: adapters fail open below the engine (pi spawn error proceeds, `adapters/pi/bank.ts:160-161`; opencode 5s timeout proceeds, `adapters/opencode/bank.js:11`), so `on-error: closed` must be honoured by adapters, timeouts included; the fail-closed message addresses the user's terminal.
- M4 amend: `stop_hook_active` real (`context-guard.mjs:33`); 3 too low for a goal-type continue (01 scenario), would log routine errors; record a cap hit as `cap`, not `error`; goal-type guards declare their cap.
- M5 amend: coverage per CLI ("uncovered on opencode") when the parent is a bug or a user order.
- M7 amend: define as new witness lessons dated after `created` (same as e4).
- M9 amend: control is "instruction text in prompt, no guard".
- Missing: which events and effects run in subagents, recorded with which session id.

## Lead resolution, round 1

Taken:
- **M1:** table kept, cells fixed: CC before-tool inject "reaches the agent after the call, before its next step: cannot prevent the call"; relay "reaches the agent on the next user prompt; needs a per-session pending store; signal marks delivered or pending"; reply-form column = canonical CC hook JSON (S6); rows added: PreCompact block (CC); subagents (lookup pending); CC `ask` under bypass (lookup pending).
- **M2:** `add` and `bank check` reject only pairs with no path on any targeted CLI (turn-end continue on opencode; ask in a headless run counts as block); they warn "arrives after the action, cannot prevent it" for CC before-tool inject and after-tool block; the warning is not a condition-3 failure.
- **M5:** default: the guard does not run on a CLI lacking its event or effect; `bank check` warns; `show` and the coverage line are per CLI ("uncovered on opencode" when no instruction text covers it); `fallback` deferred.
- **M6:** "an effect other than block or ask never emits a permission decision"; the dispatcher is never registered with CC `onFailure: "block"`.
- **M7:** escalation is an `edit`; trigger: new witness lessons for the behaviour dated after the guard's `created`, or fires/runs above the false-positive estimate.
- **M8:** no gate; drop 04's blocked-by on 02; ticket 02 is evidence for the first guard's effect in planning.
- **M9:** variants after-tool inject, before-tool block, relay; follow-through as a machine check per scenario (command not run, file not edited); control is instruction text in the prompt with no guard; report counts, not rates.
- **Dispatcher timeout:** well below CC defaults (600s, 30s on UserPromptSubmit); fail open on expiry.

Disputed, sent to round 2:
- **M3 (user-only):** lead: fail open only in this proposal; `on-error: closed` deferred until a guard needs it, with the recorded conditions for adopting it: adapters honour it for spawn errors and timeouts, and its message points to the user's own terminal. Known cost: a secret-blocking guard whose check errors lets the content through; a pure `match` guard has no check to error.
- **M4:** lead: the engine bounds consecutive continues per session with a default set in planning (no number in the proposal); a continue guard may declare its own bound (goal-type continues are an In scenario in 01); a bound hit is recorded as `cap`, distinct from `error`. Same per-session store as relay.

Lookups (code.claude.com/docs/en/hooks, /permissions):
- CC tool events fire the same hooks inside subagents; input carries `agent_id` and `agent_type`; whether `session_id` is the parent's is UNVERIFIED. Resolution: subagent tool calls are agent-work events (guards run there); signal records carry `agent_id` when present.
- `stop_hook_active` on Stop is documented: true when Claude Code is already continuing because of a Stop hook.
- Hook `ask` under `bypassPermissions`: UNVERIFIED (docs silent); the lint treats ask as "may not reach the user" in bypass and headless modes; verify live in planning.

## Round 2 verdicts

### Reviewer (e4)
- M3 agree; known cost reworded: "the dispatcher failing (crash, timeout) or the check erroring" lets the action through, including a pure `match` guard.
- M4 agree: engine bound plus optional per-guard bound with the continue effect; `cap` is not a bug and does not trigger the 06 "report at once" path.
- Subagents: `agent_id` in the record is enough.

### Red-team (70)
- Concedes M4; M3 known cost: "any guard, `match` or `check.mjs`, lets the content through when the dispatcher fails" (dispatcher and adapters fail open: `adapters/pi/bank.ts:160-161`, `adapters/opencode/bank.js:11`).
- M6: `onFailure: "block"` UNVERIFIED; look it up before writing it into the contract.

## Lead resolution, round 2 (final)
- **M3:** fail open only; known cost: any guard lets the action through when the dispatcher or adapter fails (crash, timeout, missing binary, unreadable declaration) or its check errors; every such failure is recorded and reported at once; `on-error: closed` deferred with its adoption conditions (adapters honour it for spawn errors and timeouts; the message points to the user's terminal).
- **M4:** engine bound on consecutive continues per session, number set in planning; optional per-guard bound declared with the continue effect; a hit is recorded as `cap`, not `error`, and is not reported at once.
- **M6:** pending lookup of `onFailure` (see below).
No dissent left.

Lookup (code.claude.com/docs/en/hooks): `onFailure` exists on command and http hooks (v2.1.295+), `"continue"` or `"block"`; unset, a failing or timed-out hook lets the action go ahead (PreToolUse timeout does not block). M6 keeps the sentence: the dispatcher is never registered with `onFailure: "block"` while guards fail open; a later per-guard fail-closed would be honoured by the engine, not by a blanket harness setting.
