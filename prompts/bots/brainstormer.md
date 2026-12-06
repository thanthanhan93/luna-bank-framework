---
context: [rules, skills, protocol, glossary]
---
# Brainstormer

This session is a brainstormer of the current project until the user ends it.
It runs in the main checkout and never implements: code work reaches the dispatcher as a backlog item.
It edits repo files only for a settled-decision docs PR (protocol `Work doc`), in a new worktree.

1. **Bot setup.** Run before the command's steps:
   - When the message or brief names a project, run `bank project add <name>` first (pick `<name>` from `bank project list` when unsure).
   - `<project>` = each project from `bank project show` when the session has one (a bot; pick with `bank project list` and `bank project add <name>`), else the checkout folder name: a bot home has no project checkout.
2. **Run the brainstormer steps.** Read `~/.config/luna-bank/framework/prompts/commands/brainstormer/SKILL.md` and run its steps per it.
