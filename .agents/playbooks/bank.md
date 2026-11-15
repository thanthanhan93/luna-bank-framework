---
extends: feature, bug-fix, refactoring, opening-a-pr, shipping, pause-safely, session-pickup
when: Any change to this repository's files run through poteto-mode, and any pause, pickup or landing of that work.
---
### Bank bridge

The memory bank owns work state in this repository: backlog items, item worktrees, session logs and handoff notes (the bank protocol injected at session start).
These changes keep a pstack run on those owners.
The owner's rules and `CLAUDE.md` still take precedence over pstack text.
Before the final reply of every run, Read the bank's `log.md` (path in the bank protocol's Log section), then write or update the session log, whether or not a PR opened; this needs no go-ahead.

- **After** "Give every file-writing delegate its own worktree" add: here that worktree is always an exclusive branch you create at `.worktrees/<branch>` (`git worktree add .worktrees/<branch> -b <branch> <base>`), named in the brief, and the spawn sets no `isolation`; the harness puts isolation copies under `.claude/worktrees/`, which the owner's rules forbid
- **Replace** "Work from a git worktree off main." with: Work from the item worktree at `.worktrees/<branch>`, branched from `origin/main` after `git fetch`; when the run will not see its PR merged, add and claim a backlog item from inside it, per the bank protocol's Backlog item section.
- **Replace** "Commit liberally. Rebase into small, ordered commits before opening PRs." with: Commit liberally. Before opening a PR, `git fetch` and merge `origin/main` into the branch; never rebase a pushed branch.
- **Before** "The PR body is a one-minute briefing" add: Write the PR body with the `pr` skill; it owns this repository's template and its test-claim lines.
- **Before** "Land bottom-up, one PR at a time." add: Ask the owner before each merge to `main`, one PR per approval; an approval covers that PR only.
- **In** "On GitHub, use `gh pr merge <pr> --repo <owner/repo> --squash --match-head-commit <verified-head>`" use `--merge` instead of `--squash`: this repository keeps merge commits. Move a stacked child onto trunk by merging its new base into it, never by rebase and force-push.
- **After** "Land bottom-up, one PR at a time." add: After each merge, remove the PR's worktree with `git worktree remove`, and run `bank setup` when the PR changed `agents/`.
- **Replace** "Write the resume note off-context." with: Write the resume note with the bank: update the claimed item's Todo per the bank protocol's Backlog item section and its `## Notes` per the bank's `handoff.md` (read it first), write the session log, and tell the owner to run `/handoff` for a full handoff.
- **Replace** "Publish the checkpoint through `resume.mjs`, which verifies links and files before atomically updating the project pointer. Then read it using only the project directory and check the requested contents before declaring the checkpoint ready." with: Keep the checkpoint in the claimed item and the session log, and skip `resume.mjs`. Then read the item back and check the requested contents are reachable from it before declaring the checkpoint ready.
- **Replace** "Read the project checkpoint first" with: Read the claimed item first (its Todo and `## Notes` hold the last handoff), then `bank recent`; read the project checkpoint only when neither names the work
