# Autopilot-full live run: evidence

First live run of `/poteto-mode` Autopilot-full after PR 573.
Orca run `run_0bbaf45c1db8`, coordinator terminal `term_6bc4e90c-1492-47a7-a41f-6deff5fb25bf`.
Program notes and decision trail: `~/.claude/orchestrate/autopilot-live-run/` (`notes.md`, `trail.tsv`).
Dispatcher log: `work/luna-bank-framework/log/2026-11-22-2020-autopilot-full-live-run.md`.

## Shape

One Orca Claude lead (`role-lead[1m]`) per ready item, each in its own `.worktrees/<id>` worktree.
Each lead dispatched an `agy` implementer (`gemini-4-hydrogen-high`) and an independent `agy` reviewer (`gemini-4-neon-medium`).
Model values read from `orca orchestration worker-show --dispatch <id> --full --json` (`worker.startOptions.launch.effective`) for `ctx_838d9f962dd8` (hydrogen-high), `ctx_9aef299f97b4` and `ctx_0de1a4e58f52` (neon-medium).
The reviewer of lead 1 was not read.
Owner merged all three PRs; no lead merged.

## Results per task

| Item | PR | Outcome | Session log | Todo at report time |
| --- | --- | --- | --- | --- |
| `lead-ticks-finished-todo-lines` | 577 | merged | `2026-11-22-2131-lead-ticks-finished-todos.md` | all ticked |
| `leads-write-session-logs` | 574 | merged | `2026-11-22-2021-leads-write-session-logs.md` | Todo 2 ticked; Todo 1 and 3 open |
| `orca-playbook-run-lessons` | 575 | merged | `2026-11-22-2030-orca-playbook-run-lessons.md` | 5 ticked; Todo 4 open (owned by `leads-write-session-logs`) |

Lead-reported checks, not re-run by the dispatcher: `node --test --test-reporter=dot bin/ adapters/ tools/` pass, `node bin/bank.mjs check` pass (14 to 18 warnings), `check-playbooks.mjs` pass.
Not run: live production smoke, eval, CI check on #574 and #575 heads.
PR 577 replay of the 2026-11-22 case: treatment passed 3 of 3, control failed 2 and timed out 1, measured by the lead on the head before merging `main`; replay and review were not rerun on the merged head. Figures are the lead's report; the replay script was not opened by the dispatcher.

## Tier 2 evidence for `leads-write-session-logs`

Present, from this run:
- Logs are real (five headings `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:`, no stub text) for all three leads and the dispatcher.
- Lead 2 and 3 reported the log path in `worker_done` (msg `msg_a056f398b68b`, `msg_7a2532ee62c2`).
- Lead 1's brief omitted the log line. Its `worker_done` (`msg_53832ddf3d2b`) had no path. The dispatcher sent it back (`ctx_87bf8ea31f1f`) and the lead reported the log path in `msg_4db8b0b0688f`.

Gap: the dispatcher's own log was written mid-run and not updated with final results before this report.

## Failures

- **Duplicate lead.** `run-create` failed (`Missing required --objective`) in the same shell command as `worker-start`; the start still ran and created lead `ctx_af9121fe920e` (`run_9d8e8a2bb155`) on item 1's worktree. The rerun created a second. Found by owner, stopped with `worker-stop`, worktree stayed clean. Fix: run each `worker-start` as its own command and read the full output.
- **`agy` account changed** during lead 1's review. Dispatcher switched account per `pstack/orca.md` Quota recovery and told the lead to rerun the reviewer.
- **Context use.** Dispatcher session read `autopilot-full.md`, `pstack/orca.md` (3 times) and `pstack/bank.md` (2 times) in full, about 90k context by the owner's estimate.
- **Item 1 had no lead file to edit:** `agents/lead.md` does not exist; the lead found the owner itself.

## DEFAULT comments

1. **agy account switch** (item `lead-ticks-finished-todo-lines`): `2dfdefce` (5h 54%, weekly 74%) to `4e7c9e22` (5h 0%, weekly 36%); owner to confirm.
2. **`leads-write-session-logs` Todo 1:** lead kept it open because its one-item live replay was not run.
3. **`pstack/models.md` cells:** kept at `high`; switching to `medium` is the owner's decision (`orca-playbook-run-lessons` Todo 3).
4. **Lead 3 skipped Todo 4** (log rule): it belongs to `leads-write-session-logs`, worked in parallel.
5. **Ordering default:** the dispatcher ran all three leads in parallel on the owner's order.

## Open

- Four unticked Todo lines and the live-run line of `autopilot-dispatch-via-playbooks`: item is done; owner decides before any edit.
- Unticked Todo lines of the two done items above.
- Reviewer notes: `protocol/log.md` path may be ambiguous outside this repo (lead 2).
- Playbook gap: the dispatch recipe lives in one long `In` line of `pstack/orca.md`; the dispatcher read three long files to find it.
