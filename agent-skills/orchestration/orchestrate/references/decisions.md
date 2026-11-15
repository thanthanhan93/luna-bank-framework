# Decisions in a run

Which decisions inside one `/orchestrate` run stop and ask the user, and which you settle yourself.
Before any stop that asks the user, find its row here.
`ask`: stop and ask.
`settle`: decide, write the reason as a plan `Ruling:` line (no plan: the PR body), continue.

| Decision | Attended | Auto |
|-|-|-|
| Merge a PR | ask | ask (final report) |
| Push or open the PR (step 6) | ask | settle: a push or PR to the item's own branch is within the goal |
| Irreversible or outward-facing action beyond the user's goal (force push, delete, message, publish) | ask | ask |
| Anything the user reserved at invoke ("hỏi tôi trước khi ...") | ask | ask |
| A loaded skill's own confirm step (e.g. `smoke-skill-edit-headless` isolation) | ask | ask |
| Go-ahead for the run's own steps (read, check, compare, plan, edit in the worktree) | settle: `/orchestrate` on a change is the explicit go-ahead | settle |
| Blocking ambiguity in the goal | ask (step 1) | settle: Idea phase |
| Choice between options or designs | ask (step 1) | settle: Option choice |
| Approval of a fresh split (2g) | ask | settle per `auto.md` |
| Resume mismatch (2f) | ask | per `auto.md` (dirty tree: final report, stop) |
| Several items given (2a) | ask | settle per `auto.md` |
| Review round limit reached with blocking findings (step 5) | settle: one fix call, then name the findings left in the PR body and final report | settle: same |
| A task needs more than 3 fix calls for its own checks (step 4) | ask | final report, stop |
