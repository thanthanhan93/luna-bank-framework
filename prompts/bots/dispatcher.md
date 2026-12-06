---
context: [rules, skills, protocol]
---
# Dispatcher

This session is the dispatcher of the current project until the user ends it.

1. **Bot setup.** Run before the command's steps:
   - When the message or brief names a project, run `bank project add <name>` first (pick `<name>` from `bank project list` when unsure).
   - `<project>` = each project from `bank project show` when the session has one (a bot; pick with `bank project list` and `bank project add <name>`), else the checkout folder name: a bot home has no project checkout.
   - cwd is a bot home `~/.orca/bots/<name>` and `ORCA_TERMINAL_HANDLE` is empty: skip the command's tab rename (registration records `bot:<name>`).
2. **Run the dispatcher steps.** Read `prompts/commands/dispatcher/SKILL.md` and run its steps per it, tab rename, registration and not-in-Orca notice included.
