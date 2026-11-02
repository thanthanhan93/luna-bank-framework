# Orchestrate large plans

Applies when the planner returned a level-1 plan (format in `writing-plans`). Report: `docs/2026-11-01-orchestrate-planner-output-cap-report.md`.

## Steps

1. **Approve level 1:** show the user the slice list and seam table, then stop. Approved: step 2. Changes asked: revise call (M) with the user's words, then ask again.
2. **Items:** one backlog item per slice (`bank backlog add feat "<slice title>" --intent "<its true after merge>"`). Claim one per session as in SKILL.md step 2.
3. **Plan per slice:** one planner (M) per slice, started when every slice it depends on has merged, so it reads real code. Brief: slice entry, the seam table, the spec part. Output: plan path only.
4. **Seam check, by you:** every Consumes and Produces for a seam in a slice plan equals the seam-table text. Mismatch: revise call (M) naming the line. Then the plan check in SKILL.md step 2.
5. **Critics:** one object per critic, each finding cites `file:line` or a quoted line.
   - Level 1: the proposal plus the level-1 plan.
   - Level 2: one slice plan, the seam table and its spec part; never the merged plan.
6. **Seam change:** fix the seam table first, then recheck every slice plan that uses it (step 4).
7. **Resume:** re-spawn planners only for slices with no plan; slices with a plan go to step 4.

## Templates

```markdown
## Slices
1. <name> - true after merge: <one checkable line>
   Blocked by: none | <slice numbers>

## Seams
| Name | Signature or shape | Produced by | Consumed by |
|-|-|-|-|
| <name> | <exact signature or shape> | <slice> | <slices> |
```
