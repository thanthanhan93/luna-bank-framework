---
label: wayfinder:grilling
status: resolved
priority: 2
assignee:
blocked-by: [02-what-can-bind-a-subagent.md, 03-what-the-heavy-briefs-said.md]
---
# Tool-call limit

## Question

Does a subagent get a tool-call limit, what number, and what enforces it?

Measured over 156 subagents: median 20-23 tool calls, 90th percentile 39-64, three runs at 150, 212 and 263.
`agents/implementer.md:15,17` already says read once and never re-read a range, yet two agents read 36 and 47 distinct ranges up to 57 times each.
Decide:
1. A single number for all types, or one per type?
2. What a subagent does at the limit: stop and report what it has, or ask main?
3. A number in the brief or a check, given [What can bind a subagent](02-what-can-bind-a-subagent.md) and the briefs found in [What the heavy briefs said](03-what-the-heavy-briefs-said.md).

## Resolution

User 2026-11-05.
- **Enforcement:** a guard (before-tool, effect `block`) with a `check.mjs` that counts one subagent's tool calls by `agent_id`. A harness cap does not exist for tool calls; `maxTurns` (Claude Code) and `steps` (opencode) count turns, not tool calls, and need two different frontmatter fields.
- **Numbers are per type, in one table the hook reads, with a default for types not listed.** Starting values, to be re-measured on new sessions; the final numbers are fixed when the guard is built:

  | Level | Types | Cap | Warn at call |
  |---|---|---|---|
  | easy | `critic`, `luna-bank:critic`, `researcher`, `Explore` | 50 | 40 |
  | hard | `implementer`, `general-purpose`, `curate-drafter`, default | 60 | 48 |

- **Warn, then block:** at 80% of the cap the hook injects a notice ("about 10 calls left, start the report"); at the cap it blocks every further call with "budget spent: report now, what is done and what remains". No number is written into any prompt or agent file.
- **After a block (user 2026-11-05, from the Syzon guide):** main never resumes the capped agent, because the guard counts by `agent_id` and the longest runs were loops. Main treats the remainder as a new task under the global CLAUDE.md delegation threshold (5 tool calls, ticket 08): at or under it main does it inline, above it main spawns a fresh agent briefed with the remainder only. Change: replace the "When an agent is stuck..." line at `agent-skills/subagent-delegation/SKILL.md:20` with "When an agent stops at its tool-call cap, its report says what remains: route the remainder as a new task under the CLAUDE.md delegation threshold; never resume the capped agent." Same line count.
- **Measurement behind the numbers** (3,188 subagent transcripts, agent run 2026-11-05, script `/tmp/report_metrics.mjs` read, not re-run): p95 is 32-36 for the critics and 34 for `Explore`, 71 for `implementer`, 63 for `general-purpose`, 141 for `curate-drafter` (n=25). Of 266 runs above 40 tool calls, 68 ended with a complete report; above 60, 28 of 128; above 100, 3 of 45. The 10 longest runs all ended without a report, and 9 of them re-read one range 9 to 224 times. "Not complete" counts any run whose last event is not an assistant message, so it includes user interrupts and runs still going.
- **Evidence from Syzon** (`syzon-system/extracted/subagent/SUBAGENT_GUIDE.md:87-95, 145-152, 218-235`, read): the harness gives no warning at a `maxTurns` ceiling and `SubagentStop` does not fire on a cap kill, so a hook that can talk to the model is the point of this design. Their finding that stating a budget in the prompt did not help (8 prompts, small sample) is why no number goes into a prompt.
- **Build:** a separate backlog item after the proposal is approved, not this item.
- **Not checked, probe live before building:** that the hook event of a subagent carries `agent_type`; that a blocking or injected message from the hook reaches the subagent's model; the `critic` vs `luna-bank:critic` name mismatch in the table; that "turns equal tool calls" (58,562 tools over 58,561 turns) is a logging artefact or real. `curate-drafter` at 60 cuts 5 of its 25 measured runs; revisit under backlog item `fix-curate-agent-failures`.
