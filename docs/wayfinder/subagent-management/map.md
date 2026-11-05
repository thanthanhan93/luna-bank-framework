---
label: wayfinder:map
status: resolved
---
# Map: how the main thread manages subagents

## Destination

An approved proposal on how the main thread manages subagents.
It fixes what main delegates, what report each subagent type hands back, how main decides to trust a report, the tool-call limit, whether a subagent may spawn a subagent, and when review runs.
It covers every place main calls a subagent (orchestrate, research, audit, review), not only `/orchestrate`.
Nothing is built on this map; edits to CLAUDE.md, skills and agent files belong to the session after the proposal is approved.

## Notes

- Evidence: bank `work/luna-bank-framework/docs/2026-11-04-orchestrate-subagent-cost-audit.md` (sections 2-4 and "Corrections to the reading agents").
- Finding that shapes the destination (measured 2026-11-04, 17 sessions that spawned subagents): main works from the notification summary and rarely opens the full report.
  156 notifications over 143 spawns, 2,082 characters of result on average; main opened a task output file or a report-like doc about 6 times in total.
  In the audit session itself the 25-line replies were carried into a doc and the Corrections section of the audit doc lists the claims that proved wrong once the cited lines were opened.
  Wrong claims came from lines main could not open and figures not taken from a command; length was not the cause.
- Success is measured in this order: tokens, then the user's attention (re-asks and corrections), then wall-clock.
  A later ticket picks the numbers and re-runs `2026-11-04-orchestrate-audit-measure.mjs.txt` after the standard lands.
- Change by replacing or removing lines, never by adding exceptions that lengthen an instruction (user 2026-11-04).
- Skills to consult: `grilling`, `domain-modeling`; `editing-agent-files` and `writing-for-agents` before touching any prompt; rule `definitions-state-positive-properties`.
- Tracker: local markdown, this folder; one file per ticket; `blocked-by`, `assignee` and `priority` in frontmatter.
- Frontier is picked by `priority` (1 = first), not file number.
- Backlog item: `discuss-subagent-report-standard-and-limits` (handoff in the bank).

## Decisions so far

- Ticket 08: spawn threshold in global CLAUDE.md goes from 4 to 5 tool calls; measured break-even 4.9-8.2 main tool calls per type, boot about 1.1 main turns (user 2026-11-05). See [08](08-spawn-threshold.md).

- Ticket 06: tool-call limit is a guard (warn at 80%, block at the cap) with per-type caps in one table, start values 50 (easy types) and 60 (hard types); no number in any prompt; built in a separate backlog item; after a block main never resumes, it routes the remainder under the delegation threshold, replacing the "stuck" line in `subagent-delegation` (user 2026-11-05). See [06](06-tool-call-limit.md).

- Ticket 07: no subagent spawns a subagent; `Agent` added to `disallowedTools` of the six agent files; lifting it for `curate-drafter` is deferred (user 2026-11-05). See [07](07-nested-spawns.md).

- Ticket 05: report standard lives in each agent file as its own Return section, 15 lines for all three types, plus a not-returned list; `orchestrate/SKILL.md:28` is deleted; no global CLAUDE.md line (user 2026-11-05). See [05](05-report-standard.md).

- Ticket 04: no change; discussion-mode governs replies to option questions, orchestrate governs execution, the 2-round cap already asks the user (user 2026-11-04). See [04](04-critics-only-on-ask-vs-required-review.md).

## Not yet specified

- The numbers to compare after the change (token share of subagents, critic share, runs with a file read more than 5 times, user re-asks per session).
  Pick them once the report standard and the limits are decided.
- Where the one report standard lives so subagents see it (global CLAUDE.md, the brief, the agent files); depends on [Do subagents read global CLAUDE.md](01-do-subagents-read-global-claude-md.md).

## Out of scope

- The served model differing from the requested one (`tier-2` served as `gemini-3.8-flash-n`); cause unknown, not a management rule.
- Research repeated after reading bank notes (session `5bf178d3`); becomes its own backlog item.
- Quality of the final work of the audited sessions (bugs shipped, PR rework).
