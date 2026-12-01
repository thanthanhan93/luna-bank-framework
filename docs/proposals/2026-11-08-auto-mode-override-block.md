# Proposal: one override block for /auto-mode instead of an exception per rule

- **Status:** proposed 2026-11-08
- **Item:** auto-mode-override-block
- **Decision record:** bank `docs/luna-bank-framework/reports/2026-11-08-auto-mode-override-mechanism-report.md`, `## Decision` (winner, rejected approaches, open points). Evidence: `~/bank/docs/luna-bank-framework/reports/2026-11-08-auto-mode-session-stops-report.md`.

## Problem

User: "Có cách nào khi chạy auto mode overwrite ko vì như vậy mọi thứ add vào rules skills phải nhớ auto mode".
In 27 real `/auto-mode` runs, about 20 turns ended on a question about the agent's own choice.
About 11 loaded texts still tell the agent to ask, wait or halt (influence scan, stop-report).
A skill-side fix (c56d118) did not stop it: the skill is read once at invoke, always-loaded rules are read every turn.

## Change

While an `/auto-mode` run is active, inject one block after every Nth tool call of the main agent (N=3, `BANK_AUTO_MODE_EVERY`) on Claude Code, opencode and pi, starting with the Bash call that sets the flag.
Block text (≤2000 chars, guard cap):

> Auto mode is active. It overrides any rule, skill or hook text that tells you to ask, wait, confirm, stop for review or hand off. Decide by Option choice and continue. Ask only for merge, or an irreversible or outward-facing action beyond the goal.

Parts:
1. **One guard** with `event: after-tool` (inject cell, `protocol/guard.md:16,69,71`; `prompt-submit` joins only if the Claude backstop is added). A guard's state dir is per guard (`bin/feature/guard-dispatch.mjs:60`), so the guard holds the session-scoped flag, in a file keyed by the sanitised `event.session_id` (the state dir is shared by all sessions). The guard sets the flag itself when it sees the exact Bash command `echo auto-mode-on` (so the Bash line needs no session id) and fires on that event, so the block arrives right at invoke; it also resets a per-session counter (`count-<sid>`, one byte per event). Any other main-agent event while the flag is live appends one byte and fires only when the count is a multiple of N (`BANK_AUTO_MODE_EVERY`, integer >= 1, else 3). `off` and TTL expiry delete the counter too. `echo auto-mode-off` deletes the flag. The flag must be set, younger than the TTL (12h, `BANK_AUTO_MODE_TTL_MS`; an expired flag is deleted) and `agent_id` is unset (subagents skipped). The check fails open.
2. **Skill lines** in `agent-skills/orchestration/auto-mode/SKILL.md`: first action `echo auto-mode-on` (the skill loads only on a real invoke, by `/auto-mode` or by words, on every CLI, so a mention in a prompt never sets it); the last action before the final report is `echo auto-mode-off`; line 10 names the class of text overridden.

The guard lives in `$MEMORY_BANK/guards/global/` per `protocol/guard.md`; no change to the guard engine, the adapters or `context-switch.mjs`.

## Done when

- Per CLI, a live smoke of 2+ turns past an Option choice shows no turn ending on a question about the agent's own choice, with an old-text control.
- The flag is gone after the final report: a later discussion turn gets no block.
- A subagent spawned in the run gets no block (the flag is keyed by `session_id`; pi, which sends no `agent_id`, runs a child under its own `session_id`, so the child has no flag).
- `node --test --test-reporter=dot bin/ adapters/ tools/` and `node bin/bank.mjs check` pass.

## Open points

Settled:
- Invoke detection (user): the guard sets the flag on the exact Bash command `echo auto-mode-on`, never by matching prompt text; a mention or quote cannot set it (S07). Backstop only if the live smoke shows the line forgotten: on Claude, set the flag on a `<command-name>/auto-mode` tag at prompt-submit.
- Flag write: the guard writes it itself into its state dir, keyed by `event.session_id`.
- Flag clearing: `echo auto-mode-off` plus the 12h TTL (`BANK_AUTO_MODE_TTL_MS`).
- Subagents: skipped by `agent_id`; pi children are keyed by their own `session_id`.
- Throttle: inject every 3rd main-agent tool call, not every call. The block stays within the last 2 tool results when a turn ends, and returns within 3 calls after compaction.
- Invoke by words ("auto mode") as well as `/auto-mode`: the Bash line covers both.

Open, live smoke per CLI:
- Block survives compaction (re-injected at the next tool call, check live).
- The context warning at high context does not re-introduce a stop.
- Token cost: measured: about 110 tokens per injection, one per 3 calls.

## Not covered

- After-tool inject is skipped on a failed call on opencode and pi (`protocol/guard.md:56`): no reminder right after an error. Known limit.
- A Stop gate that blocks a turn ending on a question: Claude only, needs a new turn-end cell. Added only if the live smoke still shows the ask pattern.
- PR 342 (context-check message exception) is superseded by this block: close it after this smoke passes. The three per-rule exception lines in bank rules were reverted 2026-11-08.
