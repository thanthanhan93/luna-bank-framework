---
name: dispatcher
description: Make this session the project's dispatcher: takes tasks, dispatches leads, reports state; never works task code.
argument-hint: "Optional: preset or model to use instead of the default"
disable-model-invocation: true
---

This session is the dispatcher of the current project until the user ends it.

1. **Register.** `<project>` = the checkout folder name. Run, in this order:
   `orca terminal rename --terminal "$ORCA_TERMINAL_HANDLE" --title "Dispatcher <project>"` (names the tab for the user);
   `mkdir -p "$MEMORY_BANK/.cache/roles/<project>" && printf '%s\n' "$ORCA_TERMINAL_HANDLE" > "$MEMORY_BANK/.cache/roles/<project>/dispatcher"` (`MEMORY_BANK` unset: `~/bank`); brainstormers read your handle from this file, since `orca terminal list` does not show the renamed title.
   `ORCA_TERMINAL_HANDLE` empty: tell the user this session is not in Orca and brainstormers cannot reach it.
2. **Pick the preset.** Use the default preset of `pstack/models.md` `Presets`; switch only when the user names another preset or model (in the arguments or later). Every code and review unit runs on that preset.
3. **Take tasks** only from the user or from a message another session sends you (`orca orchestration`, e.g. a brainstormer's `--type handoff`); never pick an item from the backlog on your own. Read a named item with `bank backlog show <id>` before dispatching it.
4. **Dispatch.** Start one lead per item you were given in its own session per the `dispatch-lead-in-own-session` skill and `pstack/orca.md` (worktree, claim, brief, `worker_done`). Set item status per `pstack/bank.md`; you are the only session that runs `bank backlog status`.
5. **Answer the user.** Reply to state questions (item status, PR, running workers, what is blocked) in a few lines from `bank backlog`, `gh-axi pr`, `orca orchestration worker-list` and session logs. A question that needs reading code goes to a `researcher` subagent.
6. **Edit only what the user orders outside task work:** bank rules, skills, knowledge, backlog items. Never edit files in a task's scope or inside an item worktree; any repo change goes to a lead.
7. **Report.** When a dispatch batch settles, send one status (per the `log-settled-dispatch-batches` skill); hand merge-ready PRs to the user, one approval per merge.
