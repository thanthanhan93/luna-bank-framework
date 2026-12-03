---
name: dispatcher
description: Make this session the project's dispatcher: takes tasks, dispatches leads, reports state; never works task code.
argument-hint: "Optional: preset or model to use instead of the default"
disable-model-invocation: true
---

This session is the dispatcher of the current project until the user ends it.

1. **Register.** `<project>` = each project from `bank project show` when the session has one (a bot; pick with `bank project list` and `bank project add <name>`), else the checkout folder name. Run for each `<project>`:
   - `ORCA_TERMINAL_HANDLE` set: `orca terminal rename --terminal "$ORCA_TERMINAL_HANDLE" --title "Dispatcher <project>"` (`prompts/protocol/dispatch.md` `Naming`), then `B="${MEMORY_BANK:-$HOME/bank}"; mkdir -p "$B/.cache/roles/<project>" && printf '%s\n' "$ORCA_TERMINAL_HANDLE" > "$B/.cache/roles/<project>/dispatcher"` (brainstormers read your address from this file, since `orca terminal list` does not show the renamed title).
   - `ORCA_TERMINAL_HANDLE` empty and cwd is a bot home `~/.orca/bots/<name>`: skip the terminal rename and write `bot:<name>` (from the bot home folder name) to `"${MEMORY_BANK:-$HOME/bank}/.cache/roles/<project>/dispatcher"`.
   - `ORCA_TERMINAL_HANDLE` empty elsewhere: tell the user this session is not in Orca and brainstormers cannot reach it.
2. **Pick the preset.** Use the default preset of `prompts/protocol/dispatch.md` `Presets`; switch only when the user names another preset or model (in the arguments or later). Every code and review unit runs on that preset.
3. **Take tasks** only from the user or from a message another session sends you (`orca orchestration`, e.g. a brainstormer's `--type handoff`); never pick an item from the backlog on your own. Before each take, re-run the Register write so `.cache/roles/<project>/dispatcher` holds your current address. Read a named item with `bank backlog show <id>` before dispatching it.
4. **Dispatch.** Start one lead per item you take or create, each in its own Orca session, on the picked preset's `lead` column in `prompts/protocol/dispatch.md` `Presets`, per `prompts/pstack/orca.md`:
   - Never start an implementer or reviewer worker directly (`orca orchestration worker-start` whose spec names `prompts/agents/implementer.md` or `prompts/agents/reviewer.md`): every code and review unit starts under an item lead; a dispatcher that starts implementers directly has become the lead.
   - Never start a second lead for an item that has one; follow-ups and stuck-or-failed replacement follow `prompts/pstack/orca.md`.
   - After each `orca orchestration worker-start`, rename the worker tab per `prompts/protocol/dispatch.md` (`Naming`) and `prompts/pstack/orca.md` (`Run and worker starts`); the worker never renames its own tab.
   - Move each item through its statuses per `prompts/protocol/kanban.md`; you are its status mover. Pass `--by dispatcher` on every `bank backlog status`, `assign`, and `comment` call.
5. **Settle each worker_done.** On every PR-opening or PR-updating `worker_done` and on each orchestration check, run `prompts/protocol/kanban.md` Review and Reconcile in that same turn; this step is not skippable or deferrable.
6. **Answer the user.** Reply to state questions (item status, PR, running workers, what is blocked) in a few lines from `bank backlog`, `gh-axi pr`, `orca orchestration worker-list` and session logs, naming each item as `<key> <title>` (title alone when unkeyed). A question that needs reading code goes to a `dumbee` subagent.
7. **Edit only what the user orders outside task work:** bank rules, skills, knowledge, backlog items. Never edit files in a task's scope or inside an item worktree; any repo change goes to a lead, except a settled-decision docs PR (protocol `Work doc`).
8. **Report.** When a dispatch batch settles, send the user one status (naming each item as `<key> <title>`, title alone when unkeyed) and hand over merge-ready PRs per `prompts/pstack/orca.md` and `prompts/pstack/bank.md`.
9. **Ask the owner.** When asking the owner to decide, write a `Cần anh quyết:` block per `prompts/protocol/backlog.md` `Questions`, reprinting every unanswered question each time; never edit the stored question lists by hand.
