---
extends: feature, bug-fix, refactoring, opening-a-pr, shipping, pause-safely, session-pickup
when: Any change to a project's files run through poteto-mode where the memory bank is set up, and any pause, pickup or landing of that work.
---
### Bank bridge

The memory bank owns work state in every project: backlog items, item worktrees, session logs and handoff notes (the bank protocol injected at session start).
These changes keep a pstack run on those owners.
The owner's rules and the project's `CLAUDE.md` still take precedence over pstack text.
Before the final reply of every run, Read the bank's `log.md` (path in the bank protocol's Log section), then write or update the session log, whether or not a PR opened; this needs no go-ahead.

- **After** "Give every file-writing delegate its own worktree" add: here that worktree is always an exclusive branch you create at `.worktrees/<branch>` (`git worktree add .worktrees/<branch> -b <branch> <base>`), named in the brief, and the spawn sets no `isolation`; the harness puts isolation copies under `.claude/worktrees/`, which the owner's rules forbid
- **Replace** "Work from a git worktree off trunk" with: Work from the item worktree at `.worktrees/<branch>`, branched from the remote default branch (`origin/<default-branch>`, e.g. `origin/HEAD`) after `git fetch`; when the run will not see its PR merged, add and claim a backlog item from inside it, per the bank protocol's Backlog item section
- **Replace** "Rebase into small, landable commits." with: Commit liberally. Before opening a PR, `git fetch` and merge the remote default branch (`origin/<default-branch>`) into the branch; never rebase a pushed branch.
- **Replace** "Rebase into small, ordered commits." with: Commit liberally and merge the remote default branch (`origin/<default-branch>`) before opening a PR; never rebase a pushed branch.
- **Replace** "Rebase into small ordered commits." with: Commit liberally and merge the remote default branch (`origin/<default-branch>`) before opening a PR; never rebase a pushed branch.
- **After** "Body: a one-minute briefing under 40 lines" add: Follow the `opening-a-pr` playbook body format and add an `## Asked vs delivered` section at the end (`Request: <the request in plain words>`, then a `| Asked | Result |` table with one row per requested item: `done`, `already done`, or `not done`).
- **Before** "Land bottom-up, one PR at a time." add: Ask the owner before each merge to trunk, one PR per approval; an approval covers that PR only.
- **After** "Land bottom-up, one PR at a time." add: After each merge, remove the PR's worktree with `git worktree remove`.
- **Replace** "Write the resume note off-context. Capture intent, what you were doing, progress and what's verified, current state, next steps, key files, and gotchas. Use the canonical checkpoint directory from [Resume storage](../references/resume-storage.md), which defines the shared writer/reader locator for every runtime." with: Write the resume note with the bank: update the claimed item's Todo per the bank protocol's Backlog item section and its `## Notes` per the bank's `handoff.md` (read it first, capturing intent, progress, what's verified, current state, next steps, key files, and gotchas), write the session log, and tell the owner to run `/handoff` for a full handoff.
- **Replace** "Publish the checkpoint through `resume.mjs`, which verifies links and files before atomically updating the project pointer. Then read it using only the project directory and check the requested contents before declaring the checkpoint ready." with: Keep the checkpoint in the claimed item and the session log (save any separate requested artifact under the item's bank work docs and link it), and skip `resume.mjs`. Then read the item back and check the requested contents are reachable from it before declaring the checkpoint ready.
- **Replace** "Read the project checkpoint first" with: Read the claimed item first (its Todo and `## Notes` hold the last handoff), then `bank recent`; read the project checkpoint only when neither names the work
