---
label: wayfinder:map
---
# Map: background curate for Claude Code, opencode and pi

## Destination

The proposal `work/luna-bank-framework/docs/2026-11-08-background-curate-cli-neutral-proposal.md` in the bank carries a settled answer for each of: runner, trigger, how ready runs wait and stack, lock scope, the review model, and what happens to PR 195.
The user gives a go or no-go on building it; nothing is built on this map.

## Notes

- User goal (2026-11-08): "Background curate là 1 điểm đáng giá, proposal hiện tại ko giải quyết đc cho opencode hay pi ... quan trọng là balance cost + hiệu quả; rules + skills vẫn do người dùng duyệt, nhưng nếu chạy được background, một thời điểm người dùng duyệt 1 lần + phải đợi cũng là 1 option tốt."
- User concerns (same session):
  - "dễ bị đè curate lên nhau với multi session? vì user mở tab mới liên tục"
  - "cron quan trọng là có report run?"
  - "user ko duyệt 1 lần sau 4 5 curate chạy"
  - "script nối thẳng thì curate có các context của bank ko? rồi điều phối sao?"
- Evidence and thinker decisions: the bank report `work/luna-bank-framework/docs/2026-11-08-background-curate-cli-neutral-report.md`. R1-R4 hold the evidence, and `## Decision` holds the picks.
- Skills to consult: `grilling`, `domain-modeling`.
- Tracker: local markdown in this folder, one file per ticket, with `blocked-by` and `priority` in frontmatter.
- Item: background-curate-outside-the-main-session

## Decisions so far

- [Probe the claude runner from pi and opencode children](01-probe-claude-runner-children.md): `claude -p --bare` runs detached on 9router; env inherited from a zsh-started CLI; opencode needs its own per-session Set; no hook recursion.
- [Ready runs that wait for review](04-ready-run-wait.md): no expiry; the user reviews when they choose (user answer).
- [Pick the runner](02-pick-runner.md): `claude -p --bare` on 9router behind a runner seam (user delegated to thinkers).
- [Pick the trigger](03-pick-trigger.md): session start in all three CLIs plus manual; no cron (user delegated to thinkers).
- [Lock scope](05-lock-scope.md): one global atomic lock; each run claims its settled logs, so two sessions cannot curate the same log (user agreed).
- [Review model](06-review-model.md): notes promoted unless vetoed; rules and skills y/n/e; one commit, when the user chooses (user agreed).
- [One pipeline for in-session and background curate](07-one-pipeline.md): one Node driver; agent files keep their tools; staged writer (user delegated to thinkers).
- [Fate of PR 195](08-pr-195.md): close it when the new PR opens; port its ideas and tests (user delegated to thinkers).

## Not yet specified

- none: every ticket is resolved; the plan's task split is the item's next step.

## Out of scope

- Building the change: that is the item's next step after the user's go.
- The episodic capture format (topic 1).
