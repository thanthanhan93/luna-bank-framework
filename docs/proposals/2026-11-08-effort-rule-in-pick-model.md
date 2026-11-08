# Effort rule in pick-model

Item: `effort-rule-in-pick-model`.
Goal (user's words): "cần rework vụ select model, ví dụ plan / review chỉ nên dùng effort medium. Đề xuất thêm phần effort vào skill pick-model."
Evidence, winner and rejected approaches: `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-effort-in-pick-model-report.md`, section `## Decision`.

## Change

Add one line to `agent-skills/orchestration/pick-model/SKILL.md`, directly under the band table (after line 12, before the `Harness:` line):

```
Effort: on Claude Code, pass `effort: medium` on the Agent call for plan or proposal writing (`writing-plans`) and its revise call, and for every review call (`reviewer`: plan, code, doc); omit `effort` on every other call. On opencode and 9router set no effort (opencode has no `medium` variant on these models, 9router has no effort field).
```

## Files touched

- `agent-skills/orchestration/pick-model/SKILL.md`: the one line above. Nothing else changes.
- `orchestrate/references/planning.md` and `auto-mode/SKILL.md`: untouched. They do not cite `pick-model` (`grep -c pick-model` returns 0 in both); they hard-code band letters (`planning.md:7,8,12,15`; `auto-mode/SKILL.md:20,26,30`) and do not restate the effort rule.
- `orchestrate/SKILL.md:26,42`, `orca-dispatch/SKILL.md:13`, `delegate-to-subagent/SKILL.md:7`: untouched. They cite `pick-model` and none restates the rule.
- `pick-model` loads before every spawn from its description, so the rule reaches every spawn without a citation in `planning.md` or `auto-mode/SKILL.md`.
- `agents/reviewer.md` pins `model: sonnet` and is left unchanged. The rule sets effort per call, not per agent file.

## Finish line

`pick-model` SKILL.md holds one effort rule: Claude Code Agent calls for plan or proposal writing, its revise call, and plan, code and doc review pass effort medium, every other call omits it, opencode and 9router say no effort set.
No file other than `pick-model` SKILL.md restates the effort rule: `grep -rn 'effort' agent-skills/orchestration/` hits the rule only there (checked on the diff).

## Todo candidates (open facts from the report's Decision section)

- Router pass-through probe: does `claude-9r` pass the Agent `effort` parameter on to 9router? The 2026-11-08 haiku `effort: low` probe was inconclusive, because 9router stores only the first 200 chars of each request. Needs a probe that makes the field visible.
- Observed, not a Todo: in a subagent Bash, `CLAUDE_EFFORT` equals the Agent `effort` parameter (probe 2026-11-08: `effort: low` gave `CLAUDE_EFFORT=low`, `effort: max` gave `CLAUDE_EFFORT=max`), so the harness sets it to the running level.
  It is not an override, and its value in the main shell varies by session (`high` and `medium` seen the same day).
  The open part stays the router pass-through probe above.
- Confirm the Agent `effort` parameter in this run's tool schema: the reviewer could not see it there.
- No quality measurement: no data compares plan or review quality or cost by effort. `medium` rests on the user's instruction and the opus@medium diagnosis result (`docs/wayfinder/syzon-standards/03-bug-diagnosis-on-opus.md`). Measure after the rule has run on real plans and reviews.
