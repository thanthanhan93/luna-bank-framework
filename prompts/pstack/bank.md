---
extends: feature, bug-fix, refactoring, opening-a-pr, shipping, pause-safely, session-pickup
when: Any change to a project's files run through poteto-mode where the memory bank is set up, and any pause, pickup or landing of that work.
---
### Bank bridge

When the run works a backlog item, move it through its statuses per `prompts/protocol/kanban.md`, starting before the playbook's first step.

- **Replace** "**Give every file-writing delegate its own worktree** (spawn it with `isolation: "worktree"`, or hand it an exclusive branch), and do not write files or run a suite in a worktree a delegate still holds. On Claude Code, `isolation: "worktree"` branches from the remote default branch unless the `worktree.baseRef` setting is `"head"`. When the delegate builds on commits the default branch lacks, commit them, create its worktree with `git worktree add <path> -b <delegate-branch> HEAD`, and name that base commit in the brief." with: Share the item worktree at `.worktrees/<id>` across the lead, a single implementer and reviewers: name that path in the brief and spawn without `isolation`. Only parallel file-writing implementations of the same item get child worktrees at `.worktrees/<child-branch>`, branched from the item branch; do not write files or run a suite in a child worktree a delegate still holds.
- **Replace** "Work from a git worktree off trunk" with: Work from the item worktree at `.worktrees/<id>`, branched from the remote default branch (`origin/<default-branch>`, e.g. `origin/HEAD`) after `git fetch`; start the backlog item per `prompts/protocol/kanban.md` Steps
- **Replace** "Rebase into small, landable commits." with: Commit liberally. Before opening a PR, `git fetch` and merge the remote default branch (`origin/<default-branch>`) into the branch; never rebase a pushed branch.
- **Replace** "Rebase into small, ordered commits." with: Commit liberally. Before opening a PR, `git fetch` and merge the remote default branch (`origin/<default-branch>`) into the branch; never rebase a pushed branch.
- **Replace** "Rebase into small ordered commits." with: Commit liberally. Before opening a PR, `git fetch` and merge the remote default branch (`origin/<default-branch>`) into the branch; never rebase a pushed branch.
- **After** "Body: a one-minute briefing under 40 lines" add: Add an `## Asked vs delivered` section at the end (`Request: <the request in plain words>`, then a `| Asked | Result |` table with one row per requested item: `done`, `already done`, or `not done`).
- **After** "Open PRs ready" add: Move the item to `review` per `prompts/protocol/kanban.md` Review.
- **Before** "Land bottom-up, one PR at a time." add: Ask the owner before each merge to trunk, one PR per approval; an approval covers that PR only.
- **After** "Land bottom-up, one PR at a time." add: After each merge, remove the PR's worktree with `git worktree remove`.
- **Replace** "Write the resume note off-context. Capture intent, what you were doing, progress and what's verified, current state, next steps, key files, and gotchas. Use the canonical checkpoint directory from [Resume storage](../references/resume-storage.md), which defines the shared writer/reader locator for every runtime." with: Write the handoff in the session log's `Handoff:` section per the bank protocol's Log section and `log.md`.
- **Replace** "otherwise save the requested material beside the resume note and link it" with: otherwise save it in the item's bank work docs and link it
- **Replace** "Publish the checkpoint through `resume.mjs`, which verifies links and files before atomically updating the project pointer. Then read it using only the project directory and check the requested contents before declaring the checkpoint ready." with: Read the session log back and check the requested contents are reachable before declaring the checkpoint ready.
- **Replace** "Read the project checkpoint first" with: Read the previous session log's `Handoff:` section (`bank recent`) and any claimed item (`bank backlog show`) first
