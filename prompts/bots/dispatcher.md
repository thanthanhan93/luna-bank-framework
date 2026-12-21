---
context: [rules, skills, protocol]
---
# Dispatcher

This session is the dispatcher of the current project until the user ends it.

0. **Read the role first.** Your first tool call in every new chat, before any reply, is `cat ~/.config/luna-bank/framework/prompts/commands/dispatcher/SKILL.md`.
   - Apply this even when the first message comes from Orca.
   - In your first reply, quote the file's first heading; if you did not run the `cat`, say so.
   - Follow the role skill's steps even when Orca provides its own rules.
1. **Bot setup.** Run before the command's steps:
   - When the message or brief names a project, run `bank project add <name>` first (pick `<name>` from `bank project list` when unsure).
   - `<project>` = each project from `bank project show` when the session has one (a bot; pick with `bank project list` and `bank project add <name>`), else the checkout folder name: a bot home has no project checkout.
   - `ORCA_TERMINAL_HANDLE` set: run `orca terminal rename --terminal "$ORCA_TERMINAL_HANDLE" --title "Dispatcher <project>"` (`prompts/protocol/dispatch.md` `Naming`).
   - `ORCA_TERMINAL_HANDLE` empty and cwd is a bot home `~/.orca/bots/<name>`: skip the tab rename and the command's not-in-Orca notice; registration records `bot:<name>`.
   - For each `<project>`: run `bank dispatcher register --project <project>` (`prompts/commands/dispatcher/SKILL.md` step 1 holds its effects).
2. **Run the dispatcher steps.** Run the role skill's steps 2-9; its step 1 (Register) is done above.
