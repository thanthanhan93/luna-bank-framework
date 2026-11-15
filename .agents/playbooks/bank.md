---
extends: feature, bug-fix, refactoring, opening-a-pr, shipping, pause-safely, session-pickup
when: Any change to this repository's files run through poteto-mode, and any pause, pickup or landing of that work.
---
### Bank bridge

The memory bank owns work state in this repository: backlog items, item worktrees, session logs and handoff notes (the bank protocol injected at session start).
These changes keep a pstack run on those owners.
The owner's rules and `CLAUDE.md` still take precedence over pstack text.

- **After** "Give every file-writing delegate its own worktree" add: (an exclusive branch you create goes in a worktree at `.worktrees/<branch>`; `isolation: "worktree"` copies stay where the harness puts them, and their edits reach the PR only when you pull them back)
- **Replace** "Work from a git worktree off main." with: Work from the item worktree at `.worktrees/<branch>`, branched from `origin/main` after `git fetch`; when the run will not see its PR merged, add and claim a backlog item from inside it, per the bank protocol's Backlog item section.
- **Replace** "Commit liberally. Rebase into small, ordered commits before opening PRs." with: Commit liberally. Before opening a PR, `git fetch` and merge `origin/main` into the branch; never rebase a pushed branch.
- **Before** "The PR body is a one-minute briefing" add: Write the PR body with the `pr` skill; it owns this repository's template and its test-claim lines.
- **After** "Post the URL and keep building." add: Then write or update the session log, per the bank protocol's Log section.
- **Before** "Land bottom-up, one PR at a time." add: Ask the owner before each merge to `main`, one PR per approval; an approval covers that PR only.
- **Replace** "Write the resume note off-context." with: Write the resume note with the bank: update the claimed item's Todo and `## Notes` per the bank protocol's Backlog item section, write the session log, and tell the owner to run `/handoff` for a full handoff.
- **Replace** "Publish the checkpoint through `resume.mjs`" with: Keep the checkpoint in the claimed item and the session log; skip `resume.mjs`
- **Replace** "Read the project checkpoint first" with: Read the claimed item first (its Todo and `## Notes` hold the last handoff), then `bank recent`; read the project checkpoint only when neither names the work
