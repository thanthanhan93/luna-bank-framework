---
extends: feature, bug-fix, refactoring, opening-a-pr, shipping, pause-safely, session-pickup, autopilot-full
when: Any change to a project's files run through poteto-mode where the memory bank is set up, and any pause, pickup or landing of that work.
---
### Bank bridge

Use the memory bank protocol for backlog items, session logs and handoffs.
The owner's rules and the project's `CLAUDE.md` still take precedence over pstack text.
Pick each unit's effort from the job, starting from the `default effort` row in `pstack/models.md` (`medium`; on opencode the default is the model's default variant: pass the bare model, no `#variant`); keep the role's model from the sheet cell; record the choice with a `DEFAULT:` backlog comment (`bank.md` 'One waiting on you' bullet).
Before the final reply of every run, Read the bank's `log.md` (path in the bank protocol's Log section), then write or update the session log, whether or not a PR opened; this needs no go-ahead.

- **Replace** "Give every file-writing delegate its own worktree** (spawn it with `isolation: "worktree"`, or hand it an exclusive branch)" with: Give every file-writing delegate an exclusive worktree at `.worktrees/<branch>` on its own branch, name that path in the brief, and spawn without `isolation`
- **Replace** "Work from a git worktree off trunk" with: Work from the item worktree at `.worktrees/<branch>`, branched from the remote default branch (`origin/<default-branch>`, e.g. `origin/HEAD`) after `git fetch`; add and claim a backlog item when the bank protocol's Backlog item section requires it
- **Replace** "Rebase into small, landable commits." with: Commit liberally. Before opening a PR, `git fetch` and merge the remote default branch (`origin/<default-branch>`) into the branch; never rebase a pushed branch.
- **Replace** "Rebase into small, ordered commits." with: Commit liberally and merge the remote default branch (`origin/<default-branch>`) before opening a PR; never rebase a pushed branch.
- **Replace** "Rebase into small ordered commits." with: Commit liberally and merge the remote default branch (`origin/<default-branch>`) before opening a PR; never rebase a pushed branch.
- **After** "Body: a one-minute briefing under 40 lines" add: Add an `## Asked vs delivered` section at the end (`Request: <the request in plain words>`, then a `| Asked | Result |` table with one row per requested item: `done`, `already done`, or `not done`).
- **Before** "Open PRs ready" add: Run `bank backlog show <id>` and tick finished Todo lines in one `bank backlog todo <id> --done <n,...>` call per the bank protocol's Backlog item section.
- **After** "Open PRs ready" add: Run `bank backlog show <id>` and tick any PR-opening or remaining finished Todo line in one `bank backlog todo <id> --done <n,...>` call before setting `review` or reporting the unit done.
- **Before** "Land bottom-up, one PR at a time." add: Ask the owner before each merge to trunk, one PR per approval; an approval covers that PR only.
- **After** "Land bottom-up, one PR at a time." add: After each merge, remove the PR's worktree with `git worktree remove`.
- **Replace** "Write the resume note off-context. Capture intent, what you were doing, progress and what's verified, current state, next steps, key files, and gotchas. Use the canonical checkpoint directory from [Resume storage](../references/resume-storage.md), which defines the shared writer/reader locator for every runtime." with: Write the handoff in the session log's `Handoff:` section per the bank protocol's Log section and `log.md`; never edit backlog items at handoff.
- **Replace** "otherwise save the requested material beside the resume note and link it" with: otherwise save it in the item's bank work docs and link it
- **Replace** "Publish the checkpoint through `resume.mjs`, which verifies links and files before atomically updating the project pointer. Then read it using only the project directory and check the requested contents before declaring the checkpoint ready." with: Read the session log back and check the requested contents are reachable before declaring the checkpoint ready.
- **Replace** "Read the project checkpoint first" with: Read the previous session log's `Handoff:` section (`bank recent`) and any claimed item (`bank backlog show`) first; read the project checkpoint only when neither names the work
- **In** "The grant covers only the queue's items": Build the queue's work list from `bank backlog list` `ready` items (`status: ready`).
- **In** "Spawn one owner per PR, and keep its work where a replacement can find it.": Only the dispatcher sets item status via `bank backlog status` (`running` with `assignee:` and `--dispatch` when an owner starts, `review` once the PR is open, `blocked --comment` on a blocker); owners record progress with `bank backlog comment` and never run `bank backlog status`. Before opening its PR and again after opening it (before setting `review` or reporting a unit done), the owner (or dispatcher when acting directly) runs `bank backlog show <id>` and ticks finished Todo lines in one `bank backlog todo <id> --done <n,...>` call per the bank protocol's Backlog item section.
- **In** "One waiting on you or the operator is not stuck, so answer it.": Never pause the run to ask the owner on reversible choices; pick the default, record it via `bank backlog comment <id> "DEFAULT: <choice> - owner to confirm"`, and list every `DEFAULT` comment once in a single final report when all items settle.
