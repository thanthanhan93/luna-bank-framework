---
label: wayfinder:grilling
status: resolved
priority: 3
assignee:
blocked-by: []
---
# Spawn threshold

## Question

When does main spawn a subagent instead of doing the work inline, priced in tokens?

Today global CLAUDE.md spawns a fresh agent when file input takes more than 4 tool calls.
Syzon measured one spawn at about 246K effective tokens, about 61K of it boot, equal to about 8 parent turns, and spawns only when the work would take more than 8 to 10 turns inline (`syzon-system/extracted/subagent/SUBAGENT_GUIDE.md:83`).
Their setup loads a much larger CLAUDE.md, so their boot figure does not carry over.

Decide:
1. Measure first: boot tokens of one spawn per subagent type here (first-turn input of the child transcripts) against the cost of one main turn.
2. Then: keep the 4-tool-call line, replace its number, or replace it with a cost rule; change by replacing the line, not adding to it.

## Resolution

User 2026-11-05: raise the threshold from 4 to 5 tool calls, keep the unit; record that it was measured.

- **Change:** global CLAUDE.md "Context hygiene" line: `≤4 tool calls` becomes `≤5 tool calls`. Same line, one number; nothing added.
- **Measurement** (agent run 2026-11-05, script kept at bank `docs/2026-11-05-spawn-cost-measure.mjs.txt`, last 30 days; eq formula from bank `docs/2026-11-04-orchestrate-subagent-cost-audit.md:16`, de-duplicated by request; script read, not re-run by main):
  - Main turn: median 12,785 eq (p90 24,922); median context 76,414 tokens; 23,331 turns over 316 sessions.
  - Boot (first child request): median 10.5K-17.4K eq per type, about 1.1 main turns. Syzon's 61K boot does not carry over.
  - Break-even = median whole-spawn eq / median main-turn eq: `Explore` 4.9 (n=193), `implementer` 6.9 (n=602), `general-purpose` 8.0 (n=1,468), `luna-bank:critic` 8.2 (n=502), `curate-drafter` 14.9 (n=25).
  - The break-even ignores the context an inline result leaves in main for every later turn, so the true break-even sits a little lower; 5 sits at the bottom of the measured range.
  - `luna-bank:researcher` (n=4) and `luna-bank:implementer` (n=8) were too few to measure.
- **Revisit when** a re-run of the measurement shows a median spawn above 10 main turns or boot above 2 main turns (CLAUDE.md growth).
- **Remainder after a capped agent:** routed under the same threshold (ticket 06).
