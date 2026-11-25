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
2. **Pick the preset.** Use the default preset of `pstack/models.md` `Presets`; switch only when the user names another preset or model (in the arguments or later). Every code and review unit runs on that preset.
3. **Take tasks** only from the user or from a message another session sends you (`orca orchestration`, e.g. a brainstormer's `--type handoff`); never pick an item from the backlog on your own. Before each take, re-run the Register handle write so `.cache/roles/<project>/dispatcher` holds your current `$ORCA_TERMINAL_HANDLE`. Read a named item with `bank backlog show <id>` before dispatching it.
4. **Dispatch.** Start one lead per item you were given, each in its own Orca session, on the picked preset's `lead` column in `pstack/models.md` `Presets`, per `pstack/orca.md`. After `orca orchestration worker-start` returns `<dispatch-id>`, read `result.terminal` from `orca orchestration worker-show --dispatch <dispatch-id> --json` and run `bank role-register --terminal <terminal> --role lead`. Set item status per `pstack/bank.md`.
5. **Settle each worker_done.** On every PR-opening or PR-updating `worker_done`, tick finished Todo lines and run `bank backlog status <id> review` in the same turn before any other reply or dispatch; on each orchestration check, compare `bank backlog list` lanes against open PRs (`gh-axi pr list`) and set `review` on any `running` item with an open PR, per `pstack/bank.md` ("Spawn one owner per PR").
6. **Answer the user.** Reply to state questions (item status, PR, running workers, what is blocked) in a few lines from `bank backlog`, `gh-axi pr`, `orca orchestration worker-list` and session logs. A question that needs reading code goes to a `dumbee` subagent.
7. **Edit only what the user orders outside task work:** bank rules, skills, knowledge, backlog items. Never edit files in a task's scope or inside an item worktree; any repo change goes to a lead.
8. **Report.** When a dispatch batch settles, send the user one status and hand over merge-ready PRs per `pstack/orca.md` and `pstack/bank.md`.
