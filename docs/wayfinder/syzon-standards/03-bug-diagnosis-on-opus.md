---
label: wayfinder:grilling
status: resolved
priority: 3
assignee: main
blocked-by: []
---
# Bug diagnosis on opus

## Question

Syzon measured opus at effort medium against sonnet at effort high on three already-fixed bugs, blind grader: 12/12 against 10/12, one sonnet fix wrong in a way that would have shipped, opus about 1.8 times the cost; build tasks not tested (`rules/Model_Selection_Policy.md:33`).
Our orchestrate model table (`agent-skills/orchestrate/SKILL.md:18-23`) has no diagnosis row.
Does bug diagnosis move to the L band, given n=3, our routing through 9router tiers, and the evidence bar in the map Notes?

## Resolution (2026-11-05, user "đông ý", "ok")

- Adopt: read-only bug diagnosis (find the root cause, propose the fix, apply nothing) runs in the L band through `researcher`.
  Evidence carries over: same model family, same task class (Syzon `rules/Model_Selection_Policy.md:33`, `:65`).
- The proposal records the weaknesses: n=3, an opus grader, effort levels we do not set per agent, measured on Anthropic models, not through 9router.
  Revert if a later diagnosis A/B goes the other way.
- No backlog item to run our own A/B (user "q6 ko mở backlog").
- Applying the fix stays an `implementer` call in the M band.
- No 9router clause: the rule is written by band; the tier-to-band map already lives in `references/models.md`.
- Edit to the L row: ``| L | design trade-offs; plan review (`critic`); read-only bug diagnosis (`researcher`) | opus | ...``.
- One owner for model choice (user "bảng liên quan tới subagent chọn mình nne chuyển qua subagent-delegation để về 1 nơi", "q7 chuyển bảng + reference model"):
  - Move the band table, the harness line and the opencode note (`agent-skills/orchestrate/SKILL.md:17-27`) and `agent-skills/orchestrate/references/models.md` into `agent-skills/subagent-delegation/` ("Before spawning", `references/models.md`).
  - Remove the tier sentence at `agent-skills/subagent-delegation/SKILL.md:7`: the table replaces it.
  - Orchestrate keeps one pointer line, because its steps use band letters (M), (L) and `rules/DESIGN_STANDARDS.md:23` makes the owner named: ``Set `model` on every Agent call; band S/M/L/XL and model refs: `subagent-delegation` skill.``
- The map's length rule does not apply: the move adds no content (user "q9 tôi có rule nào cấm ah").
