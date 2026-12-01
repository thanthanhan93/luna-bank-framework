# Proposal: Hook standards and one parity table instead of a shared hook engine

Date: 2026-11-11.
Replaces the direction of `docs/proposals/2026-11-10-shared-hook-engine-proposal.md`.

## Goal

The user's goal, in their words: keep Claude Code, opencode and pi aligned when a hook is added to an event across CLIs.
Finish line: adding or changing a hook has one written standard, one parity table, and a test that fails when the wiring of one CLI drifts from the table.

## Decision

Keep the current hook wiring: separate Claude Code entries, and each adapter running its checks as separate processes.
Do not build a shared `before-tool` coordinator.
Add `rules/HOOK_STANDARDS.md`, one parity table in `docs/spec/memory/adapters.md`, and a parity test in `bin/map.test.mjs`.

## Why keep the current wiring

The probe evidence is in the bank: `~/bank/docs/luna-bank-framework/reports/2026-11-10-unify-hook-behavior-probe-record.md`.
- On all three CLIs, a completed deny from one check survived a sibling check stalled past the host deadline.
- On all three CLIs, a deny printed by a check that was then killed at the host deadline was lost.
- A scratch coordinator prototype reached the same safety level as the current wiring and no better: a deny arriving after its per-check deadline was lost.
- The duplicated coordination is about ten lines per adapter (opencode and pi run two checks in parallel and give the `git-guard` deny priority).
- The drift the user worries about is a hook wired in one CLI and missing in another; a coordinator for `before-tool` does not cover the other events, a parity check does.

## Options considered

| Option | What it does | Gain | Cost / risk |
|---|---|---|---|
| A. Shared coordinator | One process runs and merges checks | One owner of composition | New process, deadline and merge rules |
| B. Docs only | One parity table | One place to read | Relies on memory |
| C. Docs and parity test | Table plus test against real wiring | Drift fails a test | Table needs a fixed format |
| D. C plus a skill | Adds a step-by-step skill | Guided procedure | Second copy of the procedure |

Chosen: C, written as a standards file because the repo keeps code standards in `rules/` and `CLAUDE.md` makes each one a read-before-edit trigger.

## Settled answers

- Scope: the standards file, the `CLAUDE.md` trigger, the single parity table and the parity test, all in this item (user 2026-11-11 "cả 3").
- The three hook lines in `rules/CODING_STANDARDS.md` (hot path, process boundary, recorded payloads) move to `rules/HOOK_STANDARDS.md`; `CODING_STANDARDS.md` keeps one pointer line (user 2026-11-11 "tách ra").
- The work stays in backlog item `unify-hook-behavior` with its Intent rewritten (user 2026-11-11 "đúng").
- `agent-isolation` is Claude-only: its opencode and pi cells read `n/a` with the reason (Claude's `Agent` tool `isolation` field has no counterpart there).

## Design

### Ownership

Each fact has one owner; the others point to it.

| Content | Owner |
|---|---|
| What to do when adding or changing a hook | `rules/HOOK_STANDARDS.md` |
| Which CLI wires which bank command, and why a cell is a gap | parity table in `docs/spec/memory/adapters.md` |
| What each CLI can do per moment and effect | `docs/research/cli-effect-parity/matrix.md` |
| Recorded CLI limits for guards | `docs/spec/memory/guards.md` "Recorded CLI limits" |

### `rules/HOOK_STANDARDS.md`

Reviewers and implementers check hook and adapter changes against it.
Rules it holds:
1. Boundary: behaviour lives in `bin/`; an adapter only maps the host event to a `bank.mjs` call and the reply back, and never imports `bin/`. The canonical payload and reply are Claude Code hook JSON (`docs/spec/memory/guards.md` "Registration and cross-CLI").
2. Guard first: when a declared guard can deliver the behaviour, use a guard, not a new hook; one declaration runs on all three CLIs with no harness edit.
3. Matrix: before wiring a moment and effect, read its cell in the CLI matrix; a cell the matrix leaves open (SessionStart and SessionEnd have no rows) is settled by a live probe first.
4. Parity: a new or changed hook is wired on all three CLIs, or its parity cell says `gap` or `n/a` with the reason; the hook decides whether it runs for subagent or child sessions, and the cell records it.
5. Deadlines and deny:
   - the bank command's own deadline (`cfg`) is below the host deadline; the Claude `git-guard` and `agent-isolation` entries, which set no `timeout`, are recorded exceptions;
   - each check that can deny runs as its own Claude entry or its own parallel adapter call, never behind another check;
   - a reply never says `allow`.
6. Hot path and verification:
   - hot-path commands import nothing cold;
   - adapter tests use fixtures recorded from the real CLI (`BANK_DUMP_EVENTS`);
   - a two-turn live smoke on each changed CLI before merge.

Rules 1 and 6 take over `CODING_STANDARDS.md:15-17`.
Thinker review (sonnet and opus, 2026-11-11) cut the earlier seven-rule draft: duplicates merged, the env-overridable deadline claim dropped as false for Claude's fixed-second `timeout`, probe evidence and the `git-guard` priority fact left to their owners.

### Parity table

The two tables in `adapters.md` ("opencode" and "pi", each against Claude Code) become one table with one row per bank command a hook calls, and one column per CLI.
A cell is `done` with where it is wired, `gap: <reason>` or `n/a: <reason>`.
The long cell text of today's tables moves to the per-CLI sections as prose.
A reviewer checks that every fact of the old tables survives in the new text (user 2026-11-11 "đông ý cả 2").

### Parity test

In `bin/map.test.mjs`, beside the existing hot-path test that already reads `hooks/hooks.json` and the adapters.
It fails when:
- a bank command called by `hooks/hooks.json` or an adapter has no row in the table;
- a CLI calls a command whose cell is not `done`;
- a cell is `done` but that CLI does not call the command.

The `gap` and `n/a` cells are the recorded exceptions; a cell without a reason fails.
The test covers hooks that call a `bank.mjs` command; logic written inside an adapter without a bank call is out of its reach and is a review item in the standard.

### `CLAUDE.md`

Add one Standards line: before editing `hooks/` or `adapters/`, or adding a hook event, read `rules/HOOK_STANDARDS.md`.

## Rejected

- Shared `before-tool` coordinator: same safety as today per the probes, plus new process, deadline and merge rules; reopen when a third `before-tool` check, a fourth CLI, or a real drift bug between opencode and pi appears.
- A bank rule for "update parity when adding a hook": the moment is known (editing `hooks/` or `adapters/`), so a standards trigger and a failing test fit; a rule is for self-hidden triggers.
- A skill holding the procedure: a second copy of the standard.

## Known risks, not fixed here

- `git-guard` fails open when `gh` or `git` stalls past its own timeout: a push the guard would deny proceeds (probe record, "Guard timings").
- The Claude `git-guard` and `agent-isolation` entries set no `timeout`, so the host default applies (600 s per the Claude Code docs; probed only past 65 s).
Both are existing fail-open behaviour; the standard records them, and changing them is a separate decision.
