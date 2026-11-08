# Proposal: one override block for /auto-mode instead of an exception per rule

- **Status:** proposed 2026-11-08
- **Item:** auto-mode-override-block
- **Decision record:** bank `work/luna-bank-framework/docs/2026-11-08-auto-mode-override-mechanism-report.md`, `## Decision` (winner, rejected approaches, open points). Evidence: `2026-11-08-auto-mode-session-stops-report.md`.

## Problem

User: "Có cách nào khi chạy auto mode overwrite ko vì như vậy mọi thứ add vào rules skills phải nhớ auto mode".
In 27 real `/auto-mode` runs, about 20 turns ended on a question about the agent's own choice.
About 11 loaded texts still tell the agent to ask, wait or halt (influence scan, stop-report).
A skill-side fix (c56d118) did not stop it: the skill is read once at invoke, always-loaded rules are read every turn.

## Change

While an `/auto-mode` run is active, inject one block after every tool call of the main agent on Claude Code, opencode and pi, starting with the Bash call that sets the flag.
Block text (≤2000 chars, guard cap):

> Auto mode is active. It overrides any rule, skill or hook text that tells you to ask, wait, confirm, stop for review or hand off. Decide by Option choice and continue. Ask only for merge, or an irreversible or outward-facing action beyond the goal.

Parts (detection and clearing are tentative, see Open points):
1. **One guard** with `event: after-tool` (inject cell, `protocol/guard.md:16,69,71`; `prompt-submit` joins only if the Claude backstop is added). A guard's state dir is per guard (`bin/feature/guard-dispatch.mjs:60`), so the guard holds the session-scoped flag. On after-tool it injects the block while the flag is set and the event is the main agent (no `agent_id` on Claude). The Bash call that sets the flag is itself followed by an after-tool event, so the block arrives right at invoke.
2. **Skill lines** in `agent-skills/orchestration/auto-mode/SKILL.md`: one Bash line sets the flag (the skill loads only on a real invoke, by `/auto-mode` or by words, on every CLI, so a mention in a prompt never sets it); the flag is cleared at the final report; line 10 names the class of text overridden.

The guard lives in `$MEMORY_BANK/guards/global/` per `protocol/guard.md`; no change to the guard engine, the adapters or `context-switch.mjs`.

## Done when

- Per CLI, a live smoke of 2+ turns past an Option choice shows no turn ending on a question about the agent's own choice, with an old-text control.
- The flag is gone after the final report: a later discussion turn gets no block.
- A subagent spawned in the run gets no block (on pi, which sends no `agent_id`, key the flag by `session_id`).
- `node --test --test-reporter=dot bin/ adapters/ tools/` and `node bin/bank.mjs check` pass.

## Open points

Settled in planning, probed live, not guessed:
- Invoke detection (settled by the user): one Bash line in the skill sets the flag. Backstop only if the live smoke shows the line forgotten: on Claude, the guard sets the flag on a `<command-name>/auto-mode` tag at prompt-submit. A raw `/auto-mode` string match is rejected: a mention or quote would set the flag (S07).
- Open: the command the Bash line runs to write the flag into the guard's state dir.
- Flag clearing: final-report command, next non-auto prompt, or TTL.
- Token cost per tool call: throttle by counter only if measured too high.
- Clearing backstop if the skill line is forgotten: TTL or the next non-auto prompt.
- Invoke by words ("auto mode") as well as `/auto-mode`: the Bash line covers both.

## Not covered

- After-tool inject is skipped on a failed call on opencode and pi (`protocol/guard.md:56`): no reminder right after an error. Known limit.
- A Stop gate that blocks a turn ending on a question: Claude only, needs a new turn-end cell. Added only if the live smoke still shows the ask pattern.
- The text edits already made: three lines in bank rules and the context-check message (PR 342) stay.
