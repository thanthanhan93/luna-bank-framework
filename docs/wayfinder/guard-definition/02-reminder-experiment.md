---
label: wayfinder:task
status: closed
priority: 5
assignee:
blocked-by: []
---
# Reminder experiment

## Question

Does an enforcement at a harness moment change sonnet's behaviour where text failed?
Run the skill-trigger eval (`/tmp/skill-eval/run.mjs`, copy of bank `work/luna-bank-framework/docs/2026-11-01-skill-trigger-eval-report.mjs.txt`) on `editing-agent-files` and `guard-test-first` with a hook in `cfg/settings.json`, two variants:
- inject a one-line reminder at after-tool (PostToolUse) on the first matching Edit/Write;
- block the first matching Edit/Write at before-tool (PreToolUse deny) with the reason "load skill X first".
Record per variant: skill loaded, required step done (red-first for `guard-test-first`), runs.

## Resolution

Settled by the lead on the user's delegation (user 2026-11-01 "ko hỏi tôi tới khi chốt hết 6 topic trong map"; "grilling tới khi nào ko còn câu hỏi, chốt 6 topic và dừng lại. tôi quyết đinh sau đó"), grilled until a round where both critics raised no amend and nothing missing (round 7, `research/grill-round3-resolutions.md`); user-only decisions taken per recommendation, listed in `research/summary-for-user.md`; the user may reopen any.

Grilled with ticket 04 (`research/grill-04-moments.md` M8, M9); no dissent left.
- Does not gate the proposal; runs in planning as evidence for the first guard's effect.
- Design: variants after-tool inject, before-tool block, relay at the next prompt; control is the instruction text in the prompt with no guard; per run, fires and follow-through as a machine check per scenario (command not run, file not edited); report counts, not rates.
