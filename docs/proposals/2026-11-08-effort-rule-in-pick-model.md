# Effort rule in pick-model

Item: `effort-rule-in-pick-model`.
Goal (user's words): "cần rework vụ select model, ví dụ plan / review chỉ nên dùng effort medium. Đề xuất thêm phần effort vào skill pick-model."
Evidence, winner and rejected approaches: `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-effort-in-pick-model-report.md`, section `## Decision`.

## Change

Add one line to `agent-skills/orchestration/pick-model/SKILL.md`, directly under the band table (after line 12, before the `Harness:` line):

```
Effort: on Claude Code, pass `effort: medium` on the Agent call for plan writing (`writing-plans`) and for every review call (`reviewer`: plan, code, doc); omit `effort` on every other call. On opencode and 9router set no effort (opencode has no `medium` variant on these models, 9router has no effort field).
```

## Files touched

- `agent-skills/orchestration/pick-model/SKILL.md`: the one line above. Nothing else changes.
- `orchestrate/SKILL.md`, `orchestrate/references/planning.md`, `auto-mode/SKILL.md`, `orca-dispatch/SKILL.md`, `delegate-to-subagent/SKILL.md`: untouched. They keep citing `pick-model` and none restates the rule.
- `agents/reviewer.md` pins `model: sonnet` and is left unchanged. The rule sets effort per call, not per agent file.

## Finish line

`pick-model` SKILL.md holds one effort rule: Claude Code Agent calls for plan writing and for plan, code and doc review pass effort medium, every other call omits it, opencode and 9router say no effort set; orchestrate, planning.md and auto-mode cite `pick-model` and do not restate the rule.

## Todo candidates (open facts from the report's Decision section)

- Router pass-through probe: does `claude-9r` pass the Agent `effort` parameter on to 9router? The 2026-11-08 haiku `effort: low` probe was inconclusive, because 9router stores only the first 200 chars of each request. Needs a probe that makes the field visible.
- `CLAUDE_EFFORT` env var: the shell has `CLAUDE_EFFORT=high`. The docs name `CLAUDE_CODE_EFFORT_LEVEL`, which beats the Agent parameter. Test whether `CLAUDE_EFFORT` has any effect on a subagent.
- No quality measurement: no data compares plan or review quality or cost by effort. `medium` rests on the user's instruction and the opus@medium diagnosis result (`docs/wayfinder/syzon-standards/03-bug-diagnosis-on-opus.md`). Measure after the rule has run on real plans and reviews.
