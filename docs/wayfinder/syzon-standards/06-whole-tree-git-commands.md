---
label: wayfinder:grilling
status: resolved
priority: 6
assignee:
blocked-by: [02]
---
# Whole-tree git commands

## Question

Syzon bans whole-tree git commands during inspection and requires path scoping (`rules/Command_Safety_Rules.md:80-121`); we have no rule, and `git-guard` blocks branch switches on main only.
Given our incidents of work lost to such commands, is the answer a rule, a guard, or nothing?

## Resolution

Skip (user 2026-11-06 "skip!"), no backlog item.
Syzon's rule is born of one incident in a single repo shared by many tracks (`rules/Command_Safety_Rules.md:80-121`); ticket 02 found no work lost to such commands in 3,842 transcripts, and each plan here runs in its own worktree.
Reopen on one real incident: uncommitted work lost in a worktree to a whole-tree git command.
