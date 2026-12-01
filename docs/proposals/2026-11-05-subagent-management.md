# How the main thread manages subagents

Status: spec edits pending (user review)
Backlog: `discuss-subagent-report-standard-and-limits`
Map: `docs/wayfinder/subagent-management/map.md` (tickets 04-08 hold each decision, its evidence and what is unchecked).

## Problem

Main delegates through `/orchestrate`, research, audit and review, with no single rule for what comes back or how long a subagent runs.
The report length is stated in three places with two numbers (15 and 20 lines).
No tool-call limit exists: of 266 subagent runs above 40 tool calls, 68 ended with a complete report, and the 10 longest runs all ended without one.
Subagents spawn subagents (11 at depth 2, 2 at depth 3, in four sessions) with no rule saying they may.
Success is measured tokens first, then the user's attention, then wall-clock.
Every change replaces or removes a line; none adds an exception that lengthens an instruction (user 2026-11-04).

## Decisions

1. **Review stays as it is** (ticket 04).
   `discussion-mode` governs replies to option questions, `orchestrate` governs execution; the plan critic stays required and the 2-round cap already asks the user.
2. **Each agent file owns its report** (ticket 05).
   `researcher`, `implementer` and `critic` each keep their own frame, at most 15 lines, returned as the final message.
   Not returned: pasted code (use `file:line`), an account of the journey; a claim without evidence goes under UNVERIFIED.
   `orchestrate` no longer restates the format; `subagent-delegation:12` already says the agent file owns it.
   `general-purpose` and `Explore` get no agent file for now.
3. **A guard caps tool calls per subagent** (ticket 06).
   A before-tool guard counts one subagent's tool calls by `agent_id`; caps are per type in one table the hook reads, with a default.
   Starting values: 50 for `critic`, `researcher`, `Explore`; 60 for `implementer`, `general-purpose`, `curate-drafter` and any other type.
   At 80% of the cap the hook injects "start the report"; at the cap it blocks with "budget spent: report now, what is done and what remains".
   No number is written into any prompt or agent file.
   After a block, main never resumes the capped agent: the remainder is a new task under the delegation threshold.
   Built in its own backlog item, not in this PR.
4. **No subagent spawns a subagent** (ticket 07).
   `Agent` goes into `disallowedTools` (read by Claude Code) and `task: deny` into `permission` (read by opencode, which ignores `disallowedTools`) of the six agent files; whether `curate-drafter` may spawn is decided in `fix-curate-agent-failures`.
5. **Delegation threshold goes from 4 to 5 tool calls** (ticket 08).
   Measured over 30 days: boot of one spawn is 10.5K-17.4K eq, about 1.1 main turns; a median spawn equals 4.9 (`Explore`) to 8.2 (`luna-bank:critic`) main tool calls.
   The break-even ignores the context an inline result leaves in main, so 5 sits at the bottom of the measured range.
   Script: bank `docs/luna-bank-framework/reports/2026-11-05-spawn-cost-measure.mjs.txt`.

## Edits (PR 1, prompts only)

| File | Line | Change |
|---|---|---|
| `agents/researcher.md` | 15 | `Report, as your final message (the whole report, no file, no code dumps):` becomes `Report, as your final message, ≤15 lines (the whole report, no file, no code dumps, no account of the journey):` |
| `agents/implementer.md` | 32 | Append to the same line: `no code dumps (file:line), no account of the journey; no report file: the report is your final message.` |
| `agents/critic.md` | 28 | `Output ≤20 lines:` becomes `Output ≤15 lines, as your final message (no code dumps, no account of the journey):`; UNVERIFIED is already required at :26 |
| `agent-skills/orchestrate/SKILL.md` | 28 | Delete `Every subagent prompt states output format and size (≤15 lines, file:line, no code dumps).` |
| `agent-skills/subagent-delegation/SKILL.md` | 20 | `When an agent is stuck, read where it stalled and send concrete feedback (file order, time box) before killing it.` becomes `When an agent stops at its tool-call cap, its report says what remains: route the remainder as a new task under the CLAUDE.md delegation threshold; never resume the capped agent.` |
| `agents/researcher.md`, `agents/implementer.md`, `agents/critic.md`, `agent-skills/curate/agents/curate-drafter.md`, `curate-extractor.md`, `curate-writer.md` | 4 | Add `Agent` to `disallowedTools`; add `task: deny` under `permission:` (new block in `implementer` and the three curate files) |

Outside the repo, done when PR 1 merges: `~/.claude/CLAUDE.md:8` `≤4 tool calls` becomes `≤5 tool calls`.
After merge: skills are live through the symlink; agent files need `bank setup` (plugin cache).

## Before merge (live smoke)

- Done 2026-11-05: throwaway agents on both CLIs, then the edited `researcher` and `implementer` files. Claude Code with `disallowedTools: Agent` had no Agent tool. opencode v2.2.5 spawned despite `disallowedTools: Agent` and refused with `permission: task: deny`.
- Skipped by the user: a `/curate` run to show the curate agents still start.

## Later

- **Guard item** (new backlog item on approval): probe first that a subagent's hook event carries `agent_type` and that an injected or blocking message reaches the subagent's model; check `critic` vs `luna-bank:critic` naming; then build test-first.
- **Re-measure** about a week after merge: re-run `~/bank/docs/luna-bank-framework/reports/2026-11-04-orchestrate-audit-measure.mjs.txt` and the spawn-cost script; create an agent file for `general-purpose` if it still does research or audit work; revisit the threshold if a median spawn exceeds 10 main turns or boot exceeds 2.

## Not checked

- `critic` and the three curate files were not probed one by one; they carry the same two keys as the probed files.
- The opencode tool name `Task` may differ in another opencode version; probed on v2.2.5 only.
- Whether `/curate` relies on `curate-drafter` spawning (agent definitions read, `agent-skills/curate/` skill not read); one depth-2 spawn by the drafter was observed.

## Rejected

- **One report rule in global CLAUDE.md:** agent files run on Claude Code and opencode and every defined agent reads its own file; a global line would be a second owner.
- **Budget number in the prompt:** Syzon measured no gain (8 prompts); the guard tells the agent instead.
- **`maxTurns` / `steps` as the cap:** they count turns, need two fields for two CLIs, and give no warning before the stop.
- **Report written to a file (Syzon's contract):** it guards against silent cap kills, which the 80% warning already covers.
- **Resume a capped agent:** the guard counts by `agent_id`, and the longest runs were loops.
- **"Settled" and "tried" fields in every brief:** dropped by the user 2026-11-05.
