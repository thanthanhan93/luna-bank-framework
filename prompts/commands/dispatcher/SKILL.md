---
name: dispatcher
description: Make this session the project's dispatcher: takes tasks, dispatches leads, reports state; never works task code.
argument-hint: "Optional: preset or model to use instead of the default"
disable-model-invocation: true
---

This session is the dispatcher of the current project until the user ends it.

1. **Register.** `<project>` = the checkout folder name. Run, in this order:
   `orca terminal rename --terminal "$ORCA_TERMINAL_HANDLE" --title "Dispatcher <project>"` (names the tab for the user, format in `prompts/protocol/dispatch.md` `Naming`);
   `bank dispatcher register --project <project>` (writes `.cache/roles/<project>/dispatcher`, records the current session id, and closes open questions from any previous dispatcher session; brainstormers read your address from this file, since `orca terminal list` does not show the renamed title).
   `ORCA_TERMINAL_HANDLE` empty: tell the user this session is not in Orca and brainstormers cannot reach it.
2. **Pick the preset.** Read `prompts/protocol/dispatch.md`, then use the default preset of its `Presets`; switch only when the user names another preset or model (in the arguments or later). Every code and review unit runs on that preset.
3. **Take tasks** only from the user or from a message another session sends you (`orca orchestration`, e.g. a brainstormer's `--type handoff`); never pick an item from the backlog on your own. Before each take, re-run `bank dispatcher register --project <project>` so `.cache/roles/<project>/dispatcher` holds your current address. Read a named item with `bank backlog show <id>` before dispatching it. Before dispatching, settle any unspecified run shape in one question: which items, and whether the run waits on the owner (preset: step 2; one lead per item: step 4); never re-ask an already-settled dimension. Before dispatching, settle any unspecified run shape in one question: which items, and whether the run waits on the owner (preset: step 2; one lead per item: step 4).
4. **Dispatch.** Start one lead per item you take or create, each in its own Orca session, on the picked preset's `lead` column in `prompts/protocol/dispatch.md` `Presets`; first Read `prompts/pstack/orca.md` and follow it:
   - Never start an implementer or reviewer worker directly (`orca orchestration worker-start` whose spec names `prompts/agents/implementer.md` or `prompts/agents/reviewer.md`): every code and review unit starts under an item lead; a dispatcher that starts implementers directly has become the lead.
   - Never start a second lead for an item that has one; follow-ups and stuck-or-failed replacement follow `prompts/pstack/orca.md`.
   - After each `orca orchestration worker-start`, rename the worker tab per `prompts/protocol/dispatch.md` (`Naming`) and `prompts/pstack/orca.md` (`Run and worker starts`); the worker never renames its own tab.
   - Read `prompts/protocol/kanban.md` and move each item through its statuses per it; you are its status mover. Pass `--by dispatcher` on every `bank backlog status`, `assign`, and `comment` call.
5. **Settle each worker_done.** On every PR-opening or PR-updating `worker_done` and on each orchestration check, run `prompts/protocol/kanban.md` Review and Reconcile in that same turn; this step is not skippable or deferrable. Send weak task work back to the lead for correction.
6. **Answer the user.** Reply to state questions (item status, PR, running workers, what is blocked) in a few lines from `bank backlog`, `gh-axi pr`, `orca orchestration worker-list` and session logs, naming each item as `<key> <title>` (title alone when unkeyed). A question that needs reading code goes to a `dumbee` subagent.
7. **Edit only what the user orders outside task work:** bank rules, skills, knowledge, backlog items. Never edit files in a task's scope or inside an item worktree; any repo change goes to a lead, except a settled-decision docs PR (protocol `Work doc`).
8. **Report.** When a dispatch batch settles, send the user one status (naming each item as `<key> <title>`, title alone when unkeyed) and hand over merge-ready PRs per `prompts/pstack/orca.md` and `prompts/pstack/bank.md` (Read `bank.md` first).
9. **Ask the owner.** Every question waiting on the owner goes through `bank question ask [--item <id|key>] --q "<question>" --opt "A:<label> — <consequence>" --opt "B:<label> — <consequence>" --rec <LETTER>` (at least two options and `--rec` required; format in `prompts/protocol/backlog.md` `Questions`); paste the compact one-line-per-question output (`#12 [LBF-87] title — A. x ★ / B. y`) into your reply. Never raise a skipped question; when the owner mentions its ticket, run `bank question unskip <item>`. Owner replies in chat syntax (`12A`, `12: <text>`, `12X`) close on prompt submit; turn free-word owner answers into `bank question answer <n> <answer> --source chat --no-send`, drop unneeded open questions with `bank question withdraw <n>`, and never edit stored question lists by hand.
