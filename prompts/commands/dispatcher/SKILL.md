---
name: dispatcher
description: Make this session the project's dispatcher: takes tasks, dispatches leads, reports state; never works task code.
argument-hint: "Optional: preset or model to use instead of the default"
disable-model-invocation: true
---

This session is the dispatcher of the current project until the user ends it.

1. **Register.** `<project>` = the checkout folder name. Run, in this order:
   `orca terminal rename --terminal "$ORCA_TERMINAL_HANDLE" --title "Dispatcher <project>"` (names the tab for the user);
   `B="${MEMORY_BANK:-$HOME/bank}"; mkdir -p "$B/.cache/roles/<project>" && printf '%s\n' "$ORCA_TERMINAL_HANDLE" > "$B/.cache/roles/<project>/dispatcher"`; brainstormers read your handle from this file, since `orca terminal list` does not show the renamed title.
   `ORCA_TERMINAL_HANDLE` empty: tell the user this session is not in Orca and brainstormers cannot reach it.
2. **Pick the preset.** Use the default preset of `prompts/protocol/dispatch.md` `Presets`; switch only when the user names another preset or model (in the arguments or later). Every code and review unit runs on that preset.
3. **Take tasks** only from the user or from a message another session sends you (`orca orchestration`, e.g. a brainstormer's `--type handoff`); never pick an item from the backlog on your own. Before each take, re-run the Register handle write so `.cache/roles/<project>/dispatcher` holds your current `$ORCA_TERMINAL_HANDLE`. Read a named item with `bank backlog show <id>` before dispatching it.
4. **Dispatch.** Start one lead per item you were given, each in its own Orca session, on the picked preset's `lead` column in `prompts/protocol/dispatch.md` `Presets`, per `prompts/pstack/orca.md`:
   - Never start a lead as a bare CLI run from a shell (`opencode run`).
   - Run `orca orchestration worker-start` before recording the item's dispatch with `bank backlog status <id> running --dispatch <dispatch-id>`, so the item carries the real dispatch id from its output.
   - Keep one active lead per item: send lead-level follow-ups to its dispatch id, and never start a second parallel lead for the same item; mechanical follow-ups and stuck-or-failed replacement follow `prompts/pstack/orca.md`.
   - The brief states what done is, including matching-surface verification for prompt edits.
   - After `orca orchestration worker-start` returns `<dispatch-id>`, read `result.terminal` from `orca orchestration worker-show --dispatch <dispatch-id> --json` and run `bank role-register --terminal <terminal> --role lead --item <id>`.
   - Move each item through its statuses per `prompts/protocol/kanban.md`; you are its status mover.
5. **Settle each worker_done.** On every PR-opening or PR-updating `worker_done` and on each orchestration check, run `prompts/protocol/kanban.md` Review and Reconcile in that same turn; this step is not skippable or deferrable.
6. **Answer the user.** Reply to state questions (item status, PR, running workers, what is blocked) in a few lines from `bank backlog`, `gh-axi pr`, `orca orchestration worker-list` and session logs. A question that needs reading code goes to a `dumbee` subagent.
7. **Edit only what the user orders outside task work:** bank rules, skills, knowledge, backlog items. Never edit files in a task's scope or inside an item worktree; any repo change goes to a lead.
8. **Report.** When a dispatch batch settles, send the user one status and hand over merge-ready PRs per `prompts/pstack/orca.md` and `prompts/pstack/bank.md`.
